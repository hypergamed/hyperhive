import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type {
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
} from "@hyperhive/colony";
import type {
  DroneRoutesPluginOptions,
  CreateDroneBody,
  BuzzDroneBody,
  DroneIdParams,
  DroneInfoResponse,
  BuzzResponse,
  ErrorResponse,
  ToolExecutionInfo,
  GetHistoryQuery,
  HistoryResponse,
  GetAllHistoryQuery,
  AllHistoryResponse,
} from "../types.js";
import { getColony, createContext, executeHook, normalizePrefix } from "../helpers/index.js";

/**
 * Safely parse an integer from a string.
 * Returns undefined if the value is undefined or results in NaN.
 */
function parseIntSafe(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) return undefined;
  return parsed;
}

/**
 * Valid history item types based on HistoryItem union type.
 */
const validHistoryTypes = ["user", "assistant", "tool", "tool_input"] as const;
type ValidHistoryType = (typeof validHistoryTypes)[number];

/**
 * Type guard to check if a string is a valid HistoryItemType.
 */
function isValidHistoryType(type: string): type is ValidHistoryType {
  return validHistoryTypes.includes(type as ValidHistoryType);
}

/**
 * Drone routes plugin implementation.
 *
 * Provides REST endpoints for drone CRUD operations and synchronous buzz.
 *
 * Routes:
 * - POST /         - Create a new drone
 * - GET /          - List all drones
 * - GET /history   - Colony-wide history
 * - GET /:id       - Get drone info
 * - GET /:id/history - Drone history
 * - DELETE /:id    - Retire drone
 * - POST /:id/buzz - Send prompt (sync, waits for completion)
 * - POST /:id/interrupt - Interrupt current operation
 */
function droneRoutesPluginImpl(fastify: FastifyInstance, options: DroneRoutesPluginOptions): void {
  const { prefix, hooks = {}, decoratorName } = options;
  const normalizedPrefix = normalizePrefix(prefix);

  // POST / - Create a new drone
  fastify.post<{ Body: CreateDroneBody; Reply: DroneInfoResponse | ErrorResponse }>(
    normalizedPrefix,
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
            hiveId: { type: "string" },
            worktreeId: { type: "string" },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { cwd, model, systemPrompt, tools, permissionMode, metadata, hiveId, worktreeId } =
        request.body;

      try {
        // Validate worktree exists if provided
        if (worktreeId) {
          const worktree = colony.getWorktree(worktreeId);
          if (!worktree) {
            return await reply.code(404).send({ error: "Worktree not found" });
          }
          if (worktree.droneId) {
            return await reply.code(409).send({
              error: "Worktree already has a drone assigned",
              code: "WORKTREE_IN_USE",
            });
          }
        }

        const drone = await colony.hatch({
          cwd,
          model,
          systemPrompt,
          tools,
          permissionMode,
          metadata,
          hiveId,
          worktreeId,
        });

        // Assign drone to worktree if provided
        if (worktreeId) {
          colony.hiveManager.assignDroneToWorktree(drone.id, worktreeId);
        }

        await executeHook(hooks.onDroneHatched, drone, createContext(request, reply));

        const response: DroneInfoResponse = {
          id: drone.id,
          sessionId: drone.sessionId,
          cwd: drone.cwd,
          status: drone.status,
          createdAt: drone.createdAt,
          metadata: drone.metadata,
          hiveId: drone.hiveId,
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          worktreeId: drone.worktreeId,
          cellId: drone.cellId,
          prompt: drone.prompt,
        };

        return await reply.code(201).send(response);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to create drone";
        // Check for specific error types to determine status code
        if (message.includes("not found")) {
          return await reply.code(404).send({ error: message });
        }
        if (
          message.includes("validation") ||
          message.includes("invalid") ||
          message.includes("required")
        ) {
          return await reply.code(400).send({ error: message });
        }
        return await reply.code(500).send({ error: message });
      }
    }
  );

  // GET / - List all drones
  fastify.get<{ Reply: DroneInfoResponse[] }>(normalizedPrefix, () => {
    const colony = getColony(fastify, decoratorName);
    return colony.listDrones();
  });

  // GET /history - Get colony-wide history with pagination
  // NOTE: This route MUST be registered before /:id routes to avoid conflicts
  fastify.get<{
    Querystring: GetAllHistoryQuery;
    Reply: AllHistoryResponse;
  }>(
    `${normalizedPrefix}/history`,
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
      const colony = getColony(fastify, decoratorName);
      const { types, droneIds, limit, offset, sortOrder } = request.query;

      // Parse and validate comma-separated types
      const typesArray = types ? types.split(",").filter(isValidHistoryType) : undefined;

      const droneIdsArray = droneIds ? droneIds.split(",").filter(Boolean) : undefined;

      // Parse pagination parameters safely
      const parsedLimit = parseIntSafe(limit);
      const parsedOffset = parseIntSafe(offset);

      const result = await colony.historyStore.getAllHistory({
        ...(typesArray !== undefined && { types: typesArray }),
        ...(droneIdsArray !== undefined && { droneIds: droneIdsArray }),
        ...(parsedLimit !== undefined && { limit: parsedLimit }),
        ...(parsedOffset !== undefined && { offset: parsedOffset }),
        ...(sortOrder !== undefined && { sortOrder }),
      });

      return {
        items: result.items,
        total: result.total,
      };
    }
  );

  // GET /:id - Get drone info (without history)
  fastify.get<{ Params: DroneIdParams; Reply: DroneInfoResponse | ErrorResponse }>(
    `${normalizedPrefix}/:id`,
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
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
        hiveId: drone.hiveId,
        // eslint-disable-next-line @typescript-eslint/no-deprecated
        worktreeId: drone.worktreeId,
        cellId: drone.cellId,
        prompt: drone.prompt,
      };

      return response;
    }
  );

  // GET /:id/history - Get drone history with pagination
  fastify.get<{
    Params: DroneIdParams;
    Querystring: GetHistoryQuery;
    Reply: HistoryResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:id/history`,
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
      const colony = getColony(fastify, decoratorName);
      const drone = colony.getDrone(request.params.id);

      if (!drone) {
        return reply.code(404).send({ error: "Drone not found" });
      }

      const { types, limit, offset } = request.query;

      // Parse and validate comma-separated types
      const typesArray = types ? types.split(",").filter(isValidHistoryType) : undefined;

      // Parse pagination parameters safely
      const parsedLimit = parseIntSafe(limit);
      const parsedOffset = parseIntSafe(offset);

      const result = await colony.historyStore.getHistory(request.params.id, {
        ...(typesArray !== undefined && { types: typesArray }),
        ...(parsedLimit !== undefined && { limit: parsedLimit }),
        ...(parsedOffset !== undefined && { offset: parsedOffset }),
      });

      return {
        items: result.items,
        total: result.total,
      };
    }
  );

  // DELETE /:id - Retire a drone
  fastify.delete<{ Params: DroneIdParams; Reply: { success: boolean } | ErrorResponse }>(
    `${normalizedPrefix}/:id`,
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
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

  // POST /:id/buzz - Send prompt (REST - waits for complete response)
  fastify.post<{ Params: DroneIdParams; Body: BuzzDroneBody; Reply: BuzzResponse | ErrorResponse }>(
    `${normalizedPrefix}/:id/buzz`,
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
        // Check for specific error types to determine status code
        if (message.includes("not found")) {
          return await reply.code(404).send({ error: message });
        }
        if (
          message.includes("validation") ||
          message.includes("invalid") ||
          message.includes("required")
        ) {
          return await reply.code(400).send({ error: message });
        }
        return await reply.code(500).send({ error: message });
      } finally {
        drone.off("message", messageHandler);
        drone.off("tool:start", toolStartHandler);
        drone.off("tool:end", toolEndHandler);
        drone.off("complete", completeHandler);
      }
    }
  );

  // POST /:id/interrupt - Interrupt current operation
  fastify.post<{
    Params: DroneIdParams;
    Reply: { success: boolean; status: string } | ErrorResponse;
  }>(`${normalizedPrefix}/:id/interrupt`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const drone = colony.getDrone(request.params.id);

    if (!drone) {
      return reply.code(404).send({ error: "Drone not found" });
    }

    drone.interrupt();
    return { success: true, status: drone.status };
  });
}

/**
 * Drone routes plugin - provides REST endpoints for drone operations.
 *
 * Must be registered after hyperhiveCorePlugin.
 */
export const droneRoutesPlugin = fp(droneRoutesPluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/routes/drones",
});
