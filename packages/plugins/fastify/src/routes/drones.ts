import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type {
  AIColony,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
  HistoryItemType,
} from "@hyperhive/colony";
import type {
  CreateDroneBody,
  BuzzDroneBody,
  DroneIdParams,
  DroneInfoResponse,
  BuzzResponse,
  ErrorResponse,
  HookContext,
  RouteRegistrationOptions,
  ToolExecutionInfo,
  GetHistoryQuery,
  HistoryResponse,
  GetAllHistoryQuery,
  AllHistoryResponse,
} from "../types.js";

/**
 * Helper to get colony from decorated Fastify instance.
 */
function getColony(fastify: FastifyInstance): AIColony {
  return (fastify as unknown as { colony: AIColony }).colony;
}

/**
 * Helper to create hook context from request/reply.
 */
function createContext(request: FastifyRequest, reply: FastifyReply): HookContext {
  return { request, reply };
}

/**
 * Helper for async hook execution with error handling.
 */
async function executeHook<T extends unknown[]>(
  hookFn: ((...args: T) => void | Promise<void>) | undefined,
  ...args: T
): Promise<void> {
  if (hookFn) {
    await hookFn(...args);
  }
}

/**
 * Register all drone REST routes.
 */
export function registerDroneRoutes(
  fastify: FastifyInstance,
  options: RouteRegistrationOptions
): void {
  const { prefix, hooks } = options;

  // POST /drones - Create a new drone
  fastify.post<{ Body: CreateDroneBody; Reply: DroneInfoResponse | ErrorResponse }>(
    prefix,
    {
      schema: {
        body: {
          type: "object",
          required: ["cwd"],
          properties: {
            cwd: { type: "string" },
            model: { type: "string", enum: ["sonnet", "opus", "haiku"] },
            systemPrompt: { type: "string" },
            tools: { type: "array", items: { type: "string" } },
            permissionMode: {
              type: "string",
              enum: ["default", "acceptEdits", "bypassPermissions", "plan"],
            },
            metadata: { type: "object", additionalProperties: true },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify);
      const { cwd, model, systemPrompt, tools, permissionMode, metadata } = request.body;

      try {
        const drone = await colony.hatch({
          cwd,
          model,
          systemPrompt,
          tools,
          permissionMode,
          metadata,
        });

        await executeHook(hooks.onDroneHatched, drone, createContext(request, reply));

        const response: DroneInfoResponse = {
          id: drone.id,
          sessionId: drone.sessionId,
          cwd: drone.cwd,
          status: drone.status,
          createdAt: drone.createdAt,
          metadata: drone.metadata,
        };

        return await reply.code(201).send(response);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to create drone";
        return await reply.code(500).send({ error: message });
      }
    }
  );

  // GET /drones - List all drones
  fastify.get<{ Reply: DroneInfoResponse[] }>(prefix, () => {
    const colony = getColony(fastify);
    return colony.listDrones();
  });

  // GET /drones/history - Get colony-wide history with pagination
  // NOTE: This route MUST be registered before /:id routes to avoid conflicts
  fastify.get<{
    Querystring: GetAllHistoryQuery;
    Reply: AllHistoryResponse;
  }>(
    `${prefix}/history`,
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            types: { type: "string" },
            droneIds: { type: "string" },
            limit: { type: "string" },
            offset: { type: "string" },
            sortOrder: { type: "string", enum: ["asc", "desc"] },
          },
        },
      },
    },
    async (request) => {
      const colony = getColony(fastify);
      const { types, droneIds, limit, offset, sortOrder } = request.query;

      // Parse comma-separated strings
      const typesArray = types
        ? (types.split(",").filter(Boolean) as HistoryItemType[])
        : undefined;

      const droneIdsArray = droneIds ? droneIds.split(",").filter(Boolean) : undefined;

      const result = await colony.historyStore.getAllHistory({
        ...(typesArray !== undefined && { types: typesArray }),
        ...(droneIdsArray !== undefined && { droneIds: droneIdsArray }),
        ...(limit !== undefined && { limit: parseInt(limit, 10) }),
        ...(offset !== undefined && { offset: parseInt(offset, 10) }),
        ...(sortOrder !== undefined && { sortOrder }),
      });

      return {
        items: result.items,
        total: result.total,
      };
    }
  );

  // GET /drones/:id - Get drone info (without history)
  fastify.get<{ Params: DroneIdParams; Reply: DroneInfoResponse | ErrorResponse }>(
    `${prefix}/:id`,
    async (request, reply) => {
      const colony = getColony(fastify);
      const drone = colony.getDrone(request.params.id);

      if (!drone) {
        return reply.code(404).send({ error: "Drone not found" });
      }

      const response: DroneInfoResponse = {
        id: drone.id,
        sessionId: drone.sessionId,
        cwd: drone.cwd,
        status: drone.status,
        createdAt: drone.createdAt,
        metadata: drone.metadata,
      };

      return response;
    }
  );

  // GET /drones/:id/history - Get drone history with pagination
  fastify.get<{
    Params: DroneIdParams;
    Querystring: GetHistoryQuery;
    Reply: HistoryResponse | ErrorResponse;
  }>(
    `${prefix}/:id/history`,
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            types: { type: "string" },
            limit: { type: "string" },
            offset: { type: "string" },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify);
      const drone = colony.getDrone(request.params.id);

      if (!drone) {
        return reply.code(404).send({ error: "Drone not found" });
      }

      const { types, limit, offset } = request.query;

      // Parse types from comma-separated string
      const typesArray = types
        ? (types.split(",").filter(Boolean) as HistoryItemType[])
        : undefined;

      const result = await colony.historyStore.getHistory(request.params.id, {
        ...(typesArray !== undefined && { types: typesArray }),
        ...(limit !== undefined && { limit: parseInt(limit, 10) }),
        ...(offset !== undefined && { offset: parseInt(offset, 10) }),
      });

      return {
        items: result.items,
        total: result.total,
      };
    }
  );

  // DELETE /drones/:id - Retire a drone
  fastify.delete<{ Params: DroneIdParams; Reply: { success: boolean } | ErrorResponse }>(
    `${prefix}/:id`,
    async (request, reply) => {
      const colony = getColony(fastify);
      const { id } = request.params;

      const drone = colony.getDrone(id);
      if (!drone) {
        return reply.code(404).send({ error: "Drone not found" });
      }

      await executeHook(hooks.onDroneRetired, id, createContext(request, reply));

      colony.retire(id);
      return { success: true };
    }
  );

  // POST /drones/:id/buzz - Send prompt (REST - waits for complete response)
  fastify.post<{ Params: DroneIdParams; Body: BuzzDroneBody; Reply: BuzzResponse | ErrorResponse }>(
    `${prefix}/:id/buzz`,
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
      const colony = getColony(fastify);
      const drone = colony.getDrone(request.params.id);

      if (!drone) {
        return reply.code(404).send({ error: "Drone not found" });
      }

      if (drone.status !== "idle") {
        return reply.code(409).send({
          error: `Drone is busy (status: ${drone.status})`,
          code: "DRONE_BUSY",
        });
      }

      let responseMessage = "";
      let usage = { inputTokens: 0, outputTokens: 0 };
      let durationMs = 0;
      const tools: ToolExecutionInfo[] = [];
      const toolsInProgress = new Map<string, ToolExecutionInfo>();
      const context = createContext(request, reply);

      // Set up event listeners
      const messageHandler = (msg: AssistantMessage) => {
        responseMessage = msg.content;
      };

      const toolStartHandler = (event: ToolStartEvent) => {
        const toolExec: ToolExecutionInfo = {
          id: event.id,
          tool: event.tool,
          input: event.input,
        };
        toolsInProgress.set(event.id, toolExec);
        tools.push(toolExec);
      };

      const toolEndHandler = (event: ToolEndEvent) => {
        const toolExec = toolsInProgress.get(event.id);
        if (toolExec) {
          toolExec.result = event.result;
          toolExec.isError = event.isError;
          toolExec.durationMs = event.durationMs;
          toolsInProgress.delete(event.id);
        }
        // Fire and forget hook execution
        void executeHook(hooks.onToolEnd, drone, event, context);
      };

      const completeHandler = (data: CompleteEvent) => {
        usage = data.usage;
        durationMs = data.durationMs;
        // Fire and forget hook execution
        void executeHook(hooks.onComplete, drone, data, context);
      };

      drone.on("message", messageHandler);
      drone.on("tool:start", toolStartHandler);
      drone.on("tool:end", toolEndHandler);
      drone.on("complete", completeHandler);

      try {
        await drone.buzz(request.body.prompt);

        return {
          message: responseMessage,
          sessionId: drone.sessionId ?? drone.id,
          droneId: drone.id,
          tools,
          usage,
          durationMs,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Buzz failed";
        await executeHook(
          hooks.onError,
          drone,
          error instanceof Error ? error : new Error(message),
          context
        );
        return await reply.code(500).send({ error: message });
      } finally {
        drone.off("message", messageHandler);
        drone.off("tool:start", toolStartHandler);
        drone.off("tool:end", toolEndHandler);
        drone.off("complete", completeHandler);
      }
    }
  );

  // POST /drones/:id/interrupt - Interrupt current operation
  fastify.post<{
    Params: DroneIdParams;
    Reply: { success: boolean; status: string } | ErrorResponse;
  }>(`${prefix}/:id/interrupt`, async (request, reply) => {
    const colony = getColony(fastify);
    const drone = colony.getDrone(request.params.id);

    if (!drone) {
      return reply.code(404).send({ error: "Drone not found" });
    }

    drone.interrupt();
    return { success: true, status: drone.status };
  });
}
