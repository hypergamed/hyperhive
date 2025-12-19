import type { FastifyPluginAsync, FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import fp from "fastify-plugin";
import type { WebSocket } from "ws";
import type {
  Drone,
  DroneStatus,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
  CompleteEvent,
} from "@hyperhive/colony";
import type {
  WebSocketPluginOptions,
  PluginHooks,
  ClientMessage,
  ServerMessage,
  DroneIdParams,
  HookContext,
} from "../types.js";
import { getColony, createContext, normalizePrefix } from "../helpers/index.js";

/**
 * Event handler function type.
 */
type EventHandler = (...args: unknown[]) => void | Promise<void>;

/**
 * Helper to send typed messages via WebSocket.
 */
function sendMessage(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

/**
 * Set up event handlers for drone.
 */
function setupDroneEventHandlers(
  socket: WebSocket,
  drone: Drone,
  hooks: PluginHooks,
  context: HookContext,
  pendingInputs: Map<string, ToolInputEvent>
): Map<string, EventHandler> {
  const handlers = new Map<string, EventHandler>();

  // message:partial - Streaming content
  const partialHandler = (chunk: string) => {
    sendMessage(socket, { type: "message:partial", chunk });
  };
  drone.on("message:partial", partialHandler);
  handlers.set("message:partial", partialHandler as EventHandler);

  // message - Complete message
  const messageHandler = (msg: AssistantMessage) => {
    sendMessage(socket, { type: "message", data: msg });
    if (hooks.onMessage) {
      void Promise.resolve(hooks.onMessage(drone, msg, context));
    }
  };
  drone.on("message", messageHandler);
  handlers.set("message", messageHandler as EventHandler);

  // tool:start
  const toolStartHandler = (event: ToolStartEvent) => {
    sendMessage(socket, { type: "tool:start", data: event });
    if (hooks.onToolStart) {
      void Promise.resolve(hooks.onToolStart(drone, event, context));
    }
  };
  drone.on("tool:start", toolStartHandler);
  handlers.set("tool:start", toolStartHandler as EventHandler);

  // tool:end
  const toolEndHandler = (event: ToolEndEvent) => {
    sendMessage(socket, { type: "tool:end", data: event });
    if (hooks.onToolEnd) {
      void Promise.resolve(hooks.onToolEnd(drone, event, context));
    }
  };
  drone.on("tool:end", toolEndHandler);
  handlers.set("tool:end", toolEndHandler as EventHandler);

  // tool:input - Interactive tool requesting user input
  const toolInputHandler = (event: ToolInputEvent) => {
    // Store the event for later responding
    pendingInputs.set(event.id, event);

    // Send to client
    sendMessage(socket, {
      type: "tool:input",
      data: {
        id: event.id,
        toolId: event.toolId,
        tool: event.tool,
        input: event.input,
        timeoutMs: event.timeoutMs,
      },
    });

    // Call hook
    if (hooks.onToolInput) {
      void Promise.resolve(hooks.onToolInput(drone, event, context));
    }
  };
  drone.on("tool:input", toolInputHandler);
  handlers.set("tool:input", toolInputHandler as EventHandler);

  // status
  const statusHandler = (status: DroneStatus) => {
    sendMessage(socket, { type: "status", status });
  };
  drone.on("status", statusHandler);
  handlers.set("status", statusHandler as EventHandler);

  // complete
  const completeHandler = (data: CompleteEvent) => {
    sendMessage(socket, { type: "complete", data });
    if (hooks.onComplete) {
      void Promise.resolve(hooks.onComplete(drone, data, context));
    }
  };
  drone.on("complete", completeHandler);
  handlers.set("complete", completeHandler as EventHandler);

  // error
  const errorHandler = (error: Error) => {
    sendMessage(socket, { type: "error", error: error.message });
    if (hooks.onError) {
      void Promise.resolve(hooks.onError(drone, error, context));
    }
  };
  drone.on("error", errorHandler);
  handlers.set("error", errorHandler as EventHandler);

  return handlers;
}

/**
 * Clean up event handlers.
 */
function cleanupEventHandlers(drone: Drone, handlers: Map<string, EventHandler>): void {
  for (const [event, handler] of handlers) {
    // Type assertion needed because Drone uses typed event emitter
    drone.off(event as Parameters<typeof drone.off>[0], handler as never);
  }
  handlers.clear();
}

/**
 * Handle client messages via WebSocket.
 */
async function handleClientMessage(
  socket: WebSocket,
  drone: Drone,
  data: Buffer,
  hooks: PluginHooks,
  context: HookContext,
  pendingInputs: Map<string, ToolInputEvent>
): Promise<void> {
  let message: ClientMessage;

  try {
    message = JSON.parse(data.toString()) as ClientMessage;
  } catch {
    sendMessage(socket, {
      type: "error",
      error: "Invalid message format",
      code: "INVALID_FORMAT",
    });
    return;
  }

  switch (message.type) {
    case "buzz":
      if (drone.status !== "idle") {
        sendMessage(socket, {
          type: "error",
          error: `Drone is busy (status: ${drone.status})`,
          code: "DRONE_BUSY",
        });
        return;
      }

      try {
        await drone.buzz(message.content);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Buzz failed";
        sendMessage(socket, { type: "error", error: errorMessage });
        if (hooks.onError) {
          await hooks.onError(
            drone,
            error instanceof Error ? error : new Error(errorMessage),
            context
          );
        }
      }
      break;

    case "interrupt":
      drone.interrupt();
      sendMessage(socket, { type: "interrupted" });
      break;

    case "ping":
      sendMessage(socket, { type: "pong" });
      break;

    case "tool:respond": {
      const event = pendingInputs.get(message.id);
      if (!event) {
        sendMessage(socket, {
          type: "error",
          error: `No pending tool input with id: ${message.id}`,
          code: "NOT_FOUND",
        });
        return;
      }

      if (event.responded) {
        sendMessage(socket, {
          type: "error",
          error: "Tool input already responded to",
          code: "ALREADY_RESPONDED",
        });
        return;
      }

      try {
        event.respond(message.result);
        pendingInputs.delete(message.id);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Failed to respond";
        sendMessage(socket, { type: "error", error: errorMessage });
      }
      break;
    }

    case "tool:skip": {
      const skipEvent = pendingInputs.get(message.id);
      if (!skipEvent) {
        sendMessage(socket, {
          type: "error",
          error: `No pending tool input with id: ${message.id}`,
          code: "NOT_FOUND",
        });
        return;
      }

      if (skipEvent.responded) {
        sendMessage(socket, {
          type: "error",
          error: "Tool input already responded to",
          code: "ALREADY_RESPONDED",
        });
        return;
      }

      try {
        skipEvent.skip(message.reason);
        pendingInputs.delete(message.id);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Failed to skip";
        sendMessage(socket, { type: "error", error: errorMessage });
      }
      break;
    }

    default: {
      const unknownType = (message as { type: string }).type;
      sendMessage(socket, {
        type: "error",
        error: `Unknown message type: ${unknownType}`,
        code: "UNKNOWN_TYPE",
      });
    }
  }
}

/**
 * Drone WebSocket plugin implementation.
 *
 * Provides WebSocket endpoint for real-time drone streaming.
 *
 * Routes:
 * - GET /:id/ws - WebSocket upgrade for drone streaming
 */
const droneWebSocketPluginImpl: FastifyPluginAsync<WebSocketPluginOptions> = async (
  fastify: FastifyInstance,
  options: WebSocketPluginOptions
): Promise<void> => {
  const { prefix, hooks = {}, decoratorName, maxPayload = 1048576 } = options;
  const normalizedPrefix = normalizePrefix(prefix);

  // Register @fastify/websocket plugin
  const websocketPlugin = await import("@fastify/websocket");
  await fastify.register(websocketPlugin.default, {
    options: {
      maxPayload,
    },
  });

  // GET /:id/ws - WebSocket connection for real-time streaming
  fastify.get<{ Params: DroneIdParams }>(
    `${normalizedPrefix}/:id/ws`,
    { websocket: true },
    (socket: WebSocket, request: FastifyRequest<{ Params: DroneIdParams }>) => {
      const colony = getColony(fastify, decoratorName);
      const drone = colony.getDrone(request.params.id);

      if (!drone) {
        sendMessage(socket, {
          type: "error",
          error: "Drone not found",
          code: "NOT_FOUND",
        });
        socket.close(4404, "Drone not found");
        return;
      }

      // Create a mock context for hooks (WebSocket has no reply)
      const context: HookContext = createContext(request, undefined as unknown as FastifyReply);

      // Send initial connected message
      sendMessage(socket, {
        type: "connected",
        droneId: drone.id,
        sessionId: drone.sessionId,
      });

      // Map to track pending tool input events for responding
      const pendingInputs = new Map<string, ToolInputEvent>();

      // Set up drone event listeners
      const eventHandlers = setupDroneEventHandlers(socket, drone, hooks, context, pendingInputs);

      // Handle incoming messages
      socket.on("message", (data: Buffer) => {
        handleClientMessage(socket, drone, data, hooks, context, pendingInputs).catch(
          (error: unknown) => {
            fastify.log.error(error, "WebSocket message handling error");
          }
        );
      });

      // Clean up on close
      socket.on("close", () => {
        cleanupEventHandlers(drone, eventHandlers);
        pendingInputs.clear();
      });

      socket.on("error", (error) => {
        fastify.log.error(error, "WebSocket error");
        cleanupEventHandlers(drone, eventHandlers);
        pendingInputs.clear();
      });
    }
  );
};

/**
 * Drone WebSocket plugin - provides real-time streaming for drone operations.
 *
 * Must be registered after hyperhiveCorePlugin.
 */
export const droneWebSocketPlugin = fp(droneWebSocketPluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/websocket",
});
