import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { WebSocket } from "ws";
import type {
  AIColony,
  Drone,
  DroneStatus,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
} from "@hyperhive/colony";
import type {
  WebSocketOptions,
  PluginHooks,
  ClientMessage,
  ServerMessage,
  DroneIdParams,
  HookContext,
} from "../types.js";

/**
 * Register the @fastify/websocket plugin.
 */
export async function registerWebSocket(
  fastify: FastifyInstance,
  options: WebSocketOptions
): Promise<void> {
  const websocketPlugin = await import("@fastify/websocket");
  await fastify.register(websocketPlugin.default, {
    options: {
      maxPayload: options.maxPayload ?? 1048576,
    },
  });
}

/**
 * Register WebSocket route for drone streaming.
 */
export function registerWebSocketRoute(
  fastify: FastifyInstance,
  prefix: string,
  hooks: PluginHooks
): void {
  const getColony = (): AIColony => {
    return (fastify as unknown as { colony: AIColony }).colony;
  };

  // GET /drones/:id/ws - WebSocket connection for real-time streaming
  fastify.get<{ Params: DroneIdParams }>(
    `${prefix}/:id/ws`,
    { websocket: true },
    (socket: WebSocket, request: FastifyRequest<{ Params: DroneIdParams }>) => {
      const colony = getColony();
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
      const context: HookContext = {
        request,
        reply: undefined as unknown as FastifyReply,
      };

      // Send initial connected message
      sendMessage(socket, {
        type: "connected",
        droneId: drone.id,
        sessionId: drone.sessionId,
      });

      // Set up drone event listeners
      const eventHandlers = setupDroneEventHandlers(socket, drone, hooks, context);

      // Handle incoming messages
      socket.on("message", (data: Buffer) => {
        handleClientMessage(socket, drone, data, hooks, context).catch((error: unknown) => {
          fastify.log.error(error, "WebSocket message handling error");
        });
      });

      // Clean up on close
      socket.on("close", () => {
        cleanupEventHandlers(drone, eventHandlers);
      });

      socket.on("error", (error) => {
        fastify.log.error(error, "WebSocket error");
        cleanupEventHandlers(drone, eventHandlers);
      });
    }
  );
}

/**
 * Helper to send typed messages via WebSocket.
 */
function sendMessage(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

/**
 * Event handler function type.
 */
type EventHandler = (...args: unknown[]) => void | Promise<void>;

/**
 * Set up event handlers for drone.
 */
function setupDroneEventHandlers(
  socket: WebSocket,
  drone: Drone,
  hooks: PluginHooks,
  context: HookContext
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
  context: HookContext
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
