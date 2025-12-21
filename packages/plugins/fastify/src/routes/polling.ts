import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type {
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
  CompleteEvent,
  Drone,
} from "@hyperhive/colony";
import type {
  PollingPluginOptions,
  DroneIdParams,
  ErrorResponse,
  StartBuzzBody,
  StartBuzzResponse,
  BuzzStatusResponse,
  PendingInputsResponse,
  ToolRespondBody,
  ToolSkipBody,
  ToolCallIdParams,
  ToolExecutionInfo,
  ServerMessage,
  PluginHooks,
  HookContext,
} from "../types.js";
import { getColony, createContext, normalizePrefix } from "../helpers/index.js";
import { getPollingStateManager, PollingStateManager } from "../state/index.js";
import { ErrorCodes, handleError } from "../errors.js";

/**
 * Set up event listeners for a drone that accumulate events for polling.
 */
function setupPollingEventListeners(
  drone: Drone,
  operationId: string,
  stateManager: PollingStateManager,
  hooks: PluginHooks,
  context: HookContext
): {
  cleanup: () => void;
  toolsInProgress: Map<string, ToolExecutionInfo>;
  tools: ToolExecutionInfo[];
  pendingToolInputs: Map<string, ToolInputEvent>;
} {
  const tools: ToolExecutionInfo[] = [];
  const toolsInProgress = new Map<string, ToolExecutionInfo>();
  const pendingToolInputs = new Map<string, ToolInputEvent>();
  let responseMessage = "";
  let usage = { inputTokens: 0, outputTokens: 0 };
  let durationMs = 0;

  const partialHandler = (chunk: string) => {
    stateManager.addEvent(operationId, { type: "message:partial", chunk });
  };

  const messageHandler = (msg: AssistantMessage) => {
    responseMessage = msg.content;
    stateManager.addEvent(operationId, { type: "message", data: msg });
    if (hooks.onMessage) {
      void Promise.resolve(hooks.onMessage(drone, msg, context));
    }
  };

  const toolStartHandler = (event: ToolStartEvent) => {
    const toolExec: ToolExecutionInfo = {
      id: event.id,
      tool: event.tool,
      input: event.input,
    };
    toolsInProgress.set(event.id, toolExec);
    tools.push(toolExec);
    stateManager.addEvent(operationId, { type: "tool:start", data: event });
    if (hooks.onToolStart) {
      void Promise.resolve(hooks.onToolStart(drone, event, context));
    }
  };

  const toolEndHandler = (event: ToolEndEvent) => {
    const toolExec = toolsInProgress.get(event.id);
    if (toolExec) {
      toolExec.result = event.result;
      toolExec.isError = event.isError;
      toolExec.durationMs = event.durationMs;
      toolsInProgress.delete(event.id);
    }
    stateManager.addEvent(operationId, { type: "tool:end", data: event });
    if (hooks.onToolEnd) {
      void Promise.resolve(hooks.onToolEnd(drone, event, context));
    }
  };

  const toolInputHandler = (event: ToolInputEvent) => {
    pendingToolInputs.set(event.id, event);
    stateManager.addPendingInput(operationId, {
      id: event.id,
      toolId: event.toolId,
      tool: event.tool,
      input: event.input,
      timeoutMs: event.timeoutMs,
    });
    stateManager.addEvent(operationId, {
      type: "tool:input",
      data: {
        id: event.id,
        toolId: event.toolId,
        tool: event.tool,
        input: event.input,
        timeoutMs: event.timeoutMs,
      },
    });
    if (hooks.onToolInput) {
      void Promise.resolve(hooks.onToolInput(drone, event, context));
    }
  };

  const statusHandler = (status: string) => {
    stateManager.addEvent(operationId, {
      type: "status",
      status: status as ServerMessage extends { type: "status"; status: infer S } ? S : never,
    });
  };

  const completeHandler = (data: CompleteEvent) => {
    usage = data.usage;
    durationMs = data.durationMs;
    stateManager.addEvent(operationId, { type: "complete", data });
    stateManager.completeOperation(operationId, {
      message: responseMessage,
      sessionId: drone.sessionId ?? drone.id,
      droneId: drone.id,
      tools,
      usage,
      durationMs,
    });
    if (hooks.onComplete) {
      void Promise.resolve(hooks.onComplete(drone, data, context));
    }
  };

  const errorHandler = (error: Error) => {
    stateManager.addEvent(operationId, { type: "error", error: error.message });
    stateManager.failOperation(operationId, error.message);
    if (hooks.onError) {
      void Promise.resolve(hooks.onError(drone, error, context));
    }
  };

  drone.on("message:partial", partialHandler);
  drone.on("message", messageHandler);
  drone.on("tool:start", toolStartHandler);
  drone.on("tool:end", toolEndHandler);
  drone.on("tool:input", toolInputHandler);
  drone.on("status", statusHandler);
  drone.on("complete", completeHandler);
  drone.on("error", errorHandler);

  const cleanup = () => {
    drone.off("message:partial", partialHandler);
    drone.off("message", messageHandler);
    drone.off("tool:start", toolStartHandler);
    drone.off("tool:end", toolEndHandler);
    drone.off("tool:input", toolInputHandler);
    drone.off("status", statusHandler);
    drone.off("complete", completeHandler);
    drone.off("error", errorHandler);
  };

  return { cleanup, toolsInProgress, tools, pendingToolInputs };
}

/**
 * Drone polling routes plugin implementation.
 *
 * Provides async buzz with polling for WebSocket-free environments.
 *
 * Routes:
 * - POST /:id/buzz/start          - Start async buzz, returns operationId
 * - GET  /:id/buzz/status         - Poll for status + accumulated events
 * - GET  /:id/tools/pending       - List pending tool inputs
 * - POST /:id/tools/:toolCallId/respond - Submit tool input
 * - POST /:id/tools/:toolCallId/skip    - Skip tool input
 */
function dronePollingPluginImpl(fastify: FastifyInstance, options: PollingPluginOptions): void {
  const { prefix, hooks = {}, decoratorName, operationRetentionMs, maxTrackedOperations } = options;
  const normalizedPrefix = normalizePrefix(prefix);

  // Get or create polling state manager
  const stateManager = getPollingStateManager(fastify, {
    ...(operationRetentionMs !== undefined && { retentionMs: operationRetentionMs }),
    ...(maxTrackedOperations !== undefined && { maxOperations: maxTrackedOperations }),
  });

  // Store active operation contexts for cleanup
  const operationContexts = new Map<
    string,
    {
      cleanup: () => void;
      pendingToolInputs: Map<string, ToolInputEvent>;
    }
  >();

  // POST /:id/buzz/start - Start async buzz
  fastify.post<{
    Params: DroneIdParams;
    Body: StartBuzzBody;
    Reply: StartBuzzResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:id/buzz/start`,
    {
      schema: {
        body: {
          type: "object",
          required: ["prompt"],
          properties: {
            prompt: { type: "string", minLength: 1 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const drone = colony.getDrone(request.params.id);

      if (!drone) {
        return reply.code(404).send({
          error: "Drone not found",
          code: ErrorCodes.DRONE_NOT_FOUND,
        });
      }

      if (drone.status !== "idle") {
        return reply.code(409).send({
          error: `Drone is busy (status: ${drone.status})`,
          code: ErrorCodes.DRONE_BUSY,
        });
      }

      // Create async operation (atomic check + create)
      const operation = stateManager.createOperation(drone.id);
      if (!operation) {
        return reply.code(409).send({
          error: "An operation is already in progress for this drone",
          code: ErrorCodes.OPERATION_EXISTS,
        });
      }

      const context = createContext(request, reply);

      // Set up event listeners
      const { cleanup, pendingToolInputs } = setupPollingEventListeners(
        drone,
        operation.id,
        stateManager,
        hooks,
        context
      );

      // Store context for cleanup
      operationContexts.set(operation.id, { cleanup, pendingToolInputs });

      // Start buzz asynchronously
      void drone
        .buzz(request.body.prompt)
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Buzz failed";
          stateManager.failOperation(operation.id, message);
        })
        .finally(() => {
          // Cleanup listeners after operation completes
          const ctx = operationContexts.get(operation.id);
          if (ctx) {
            ctx.cleanup();
            operationContexts.delete(operation.id);
          }
        });

      return reply.code(202).send({
        operationId: operation.id,
        droneId: drone.id,
        status: operation.status,
      });
    }
  );

  // GET /:id/buzz/status - Poll for status
  fastify.get<{
    Params: DroneIdParams;
    Reply: BuzzStatusResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:id/buzz/status`, async (request, reply) => {
    const operation = stateManager.getActiveOperation(request.params.id);

    if (!operation) {
      return reply.code(404).send({
        error: "No active operation for this drone",
        code: ErrorCodes.NO_OPERATION,
      });
    }

    // Get and clear accumulated events (client consumes them)
    const events = stateManager.consumeEvents(operation.id);

    const response: BuzzStatusResponse = {
      operationId: operation.id,
      droneId: operation.droneId,
      status: operation.status,
      events,
    };

    if (operation.result !== undefined) {
      response.result = operation.result;
    }
    if (operation.error !== undefined) {
      response.error = operation.error;
    }

    return response;
  });

  // GET /:id/tools/pending - List pending tool inputs
  fastify.get<{
    Params: DroneIdParams;
    Reply: PendingInputsResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:id/tools/pending`, async (request, reply) => {
    const operation = stateManager.getActiveOperation(request.params.id);

    if (!operation) {
      return reply.code(404).send({
        error: "No active operation for this drone",
        code: ErrorCodes.NO_OPERATION,
      });
    }

    const pendingInputs = stateManager.getPendingInputs(operation.id);

    return {
      operationId: operation.id,
      droneId: operation.droneId,
      pendingInputs,
    };
  });

  // POST /:id/tools/:toolCallId/respond - Submit tool input
  fastify.post<{
    Params: ToolCallIdParams;
    Body: ToolRespondBody;
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:id/tools/:toolCallId/respond`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            id: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            toolCallId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["id", "toolCallId"],
        },
        body: {
          type: "object",
          required: ["result"],
          properties: {
            result: { type: "object", additionalProperties: true },
          },
        },
      },
    },
    async (request, reply) => {
      const operation = stateManager.getActiveOperation(request.params.id);

      if (!operation) {
        return reply.code(404).send({
          error: "No active operation for this drone",
          code: ErrorCodes.NO_OPERATION,
        });
      }

      const ctx = operationContexts.get(operation.id);
      if (!ctx) {
        return reply.code(404).send({
          error: "Operation context not found",
          code: ErrorCodes.CONTEXT_NOT_FOUND,
        });
      }

      const toolInput = ctx.pendingToolInputs.get(request.params.toolCallId);
      if (!toolInput) {
        return reply.code(404).send({
          error: `No pending tool input with id: ${request.params.toolCallId}`,
          code: ErrorCodes.NOT_FOUND,
        });
      }

      if (toolInput.responded) {
        return reply.code(409).send({
          error: "Tool input already responded to",
          code: ErrorCodes.ALREADY_RESPONDED,
        });
      }

      try {
        toolInput.respond(request.body.result);
        ctx.pendingToolInputs.delete(request.params.toolCallId);
        stateManager.removePendingInput(operation.id, request.params.toolCallId);
        return { success: true };
      } catch (error) {
        return handleError(reply, error, "Failed to respond to tool input");
      }
    }
  );

  // POST /:id/tools/:toolCallId/skip - Skip tool input
  fastify.post<{
    Params: ToolCallIdParams;
    Body: ToolSkipBody;
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:id/tools/:toolCallId/skip`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            id: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            toolCallId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["id", "toolCallId"],
        },
        body: {
          type: "object",
          properties: {
            reason: { type: "string" },
          },
        },
      },
    },
    async (request, reply) => {
      const operation = stateManager.getActiveOperation(request.params.id);

      if (!operation) {
        return reply.code(404).send({
          error: "No active operation for this drone",
          code: ErrorCodes.NO_OPERATION,
        });
      }

      const ctx = operationContexts.get(operation.id);
      if (!ctx) {
        return reply.code(404).send({
          error: "Operation context not found",
          code: ErrorCodes.CONTEXT_NOT_FOUND,
        });
      }

      const toolInput = ctx.pendingToolInputs.get(request.params.toolCallId);
      if (!toolInput) {
        return reply.code(404).send({
          error: `No pending tool input with id: ${request.params.toolCallId}`,
          code: ErrorCodes.NOT_FOUND,
        });
      }

      if (toolInput.responded) {
        return reply.code(409).send({
          error: "Tool input already responded to",
          code: ErrorCodes.ALREADY_RESPONDED,
        });
      }

      try {
        toolInput.skip(request.body.reason);
        ctx.pendingToolInputs.delete(request.params.toolCallId);
        stateManager.removePendingInput(operation.id, request.params.toolCallId);
        return { success: true };
      } catch (error) {
        return handleError(reply, error, "Failed to skip tool input");
      }
    }
  );
}

/**
 * Drone polling plugin - provides async buzz with polling for WebSocket-free environments.
 *
 * Must be registered after hyperhiveCorePlugin.
 */
export const dronePollingPlugin = fp(dronePollingPluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/routes/polling",
});
