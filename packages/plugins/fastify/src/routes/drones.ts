import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import path from "node:path";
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
import { ErrorCodes, handleError } from "../errors.js";

/**
 * Validates a path to prevent path traversal attacks.
 *
 * @param pathToValidate - The path string to validate
 * @param allowedBasePaths - Optional array of allowed base directories
 * @returns The validated absolute path
 * @throws Error if path is invalid, contains traversal attempts, or escapes allowed directories
 */
function validateCwdPath(pathToValidate: string, allowedBasePaths?: string[]): string {
  // Check for null bytes
  if (pathToValidate.includes("\0")) {
    throw new Error("Path contains invalid null byte");
  }

  // Normalize and resolve to absolute path
  const normalizedPath = path.normalize(pathToValidate);
  const resolvedPath = path.resolve(normalizedPath);

  // Check that the path is absolute
  if (!path.isAbsolute(resolvedPath)) {
    throw new Error("Path must be absolute");
  }

  // If allowed base paths are provided, validate against them
  if (allowedBasePaths && allowedBasePaths.length > 0) {
    const normalizedBasePaths = allowedBasePaths.map((basePath) =>
      path.resolve(path.normalize(basePath))
    );

    const isWithinAllowedPaths = normalizedBasePaths.some(
      (basePath) => resolvedPath.startsWith(basePath + path.sep) || resolvedPath === basePath
    );

    if (!isWithinAllowedPaths) {
      throw new Error(
        `Path "${resolvedPath}" is outside allowed directories: ${normalizedBasePaths.join(", ")}`
      );
    }
  }

  return resolvedPath;
}

/**
 * Result of parsing an integer from a string.
 */
type ParseIntResult = { success: true; value: number } | { success: false; error: string };

/**
 * Safely parse an integer from a string with validation.
 * Returns a result object indicating success or failure with error message.
 */
function parseIntSafe(
  value: string | undefined,
  options?: {
    min?: number;
    max?: number;
    fieldName?: string;
  }
): ParseIntResult {
  if (value === undefined) {
    return { success: true, value: 0 };
  }

  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    return {
      success: false,
      error: `Invalid ${options?.fieldName ?? "number"}: must be a valid integer`,
    };
  }

  if (options?.min !== undefined && parsed < options.min) {
    return {
      success: false,
      error: `${options.fieldName ?? "Value"} must be at least ${String(options.min)}`,
    };
  }

  if (options?.max !== undefined && parsed > options.max) {
    return {
      success: false,
      error: `${options.fieldName ?? "Value"} must be at most ${String(options.max)}`,
    };
  }

  return { success: true, value: parsed };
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
 * Pattern validation constants for input sanitization.
 */
const SAFE_ID_PATTERN = "^[a-zA-Z0-9_-]+$";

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
            cwd: { type: "string", pattern: "^/[^\0]+$", maxLength: 1000 },
            model: { type: "string", enum: ["sonnet", "opus", "haiku"] },
            systemPrompt: { type: "string", maxLength: 50000 },
            tools: { type: "array", items: { type: "string" }, maxItems: 100 },
            permissionMode: {
              type: "string",
              enum: ["default", "acceptEdits", "bypassPermissions", "plan"],
            },
            metadata: { type: "object", additionalProperties: true, maxProperties: 50 },
            hiveId: { type: "string", pattern: SAFE_ID_PATTERN, maxLength: 100 },
            worktreeId: { type: "string", pattern: SAFE_ID_PATTERN, maxLength: 100 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { cwd, model, systemPrompt, tools, permissionMode, metadata, hiveId, worktreeId } =
        request.body;

      try {
        // Validate cwd path to prevent path traversal attacks
        const validatedCwd = validateCwdPath(cwd);

        // Validate worktree exists if provided
        if (worktreeId) {
          const worktree = colony.getWorktree(worktreeId);
          if (!worktree) {
            return await reply.code(404).send({
              error: "Worktree not found",
              code: ErrorCodes.WORKTREE_NOT_FOUND,
            });
          }
          if (worktree.droneId) {
            return await reply.code(409).send({
              error: "Worktree already has a drone assigned",
              code: ErrorCodes.WORKTREE_IN_USE,
            });
          }
        }

        const drone = await colony.hatch({
          cwd: validatedCwd,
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
        return await handleError(reply, error, "Failed to create drone");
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
    Reply: AllHistoryResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/history`,
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            types: { type: "string", maxLength: 200 },
            droneIds: { type: "string", maxLength: 2000 },
            limit: { type: "string", maxLength: 10 },
            offset: { type: "string", maxLength: 10 },
            sortOrder: { type: "string", enum: ["asc", "desc"] },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { types, droneIds, limit, offset, sortOrder } = request.query;

      // Parse and validate comma-separated types
      const typesArray = types ? types.split(",").filter(isValidHistoryType) : undefined;

      // Validate that at least one valid type was provided if types were specified
      if (types && typesArray?.length === 0) {
        return reply.code(400).send({
          error: `Invalid history types. Valid types are: ${validHistoryTypes.join(", ")}`,
          code: ErrorCodes.VALIDATION_ERROR,
        });
      }

      const droneIdsArray = droneIds ? droneIds.split(",").filter(Boolean) : undefined;

      // Parse and validate pagination parameters
      const limitResult = parseIntSafe(limit, { min: 1, max: 1000, fieldName: "limit" });
      if (!limitResult.success) {
        return reply.code(400).send({
          error: limitResult.error,
          code: ErrorCodes.VALIDATION_ERROR,
        });
      }

      const offsetResult = parseIntSafe(offset, { min: 0, max: 1000000, fieldName: "offset" });
      if (!offsetResult.success) {
        return reply.code(400).send({
          error: offsetResult.error,
          code: ErrorCodes.VALIDATION_ERROR,
        });
      }

      const result = await colony.historyStore.getAllHistory({
        ...(typesArray !== undefined && { types: typesArray }),
        ...(droneIdsArray !== undefined && { droneIds: droneIdsArray }),
        ...(limitResult.value > 0 && { limit: limitResult.value }),
        ...(offsetResult.value > 0 && { offset: offsetResult.value }),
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
    {
      schema: {
        params: {
          type: "object",
          properties: {
            id: { type: "string", pattern: SAFE_ID_PATTERN, maxLength: 100 },
          },
          required: ["id"],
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
            types: { type: "string", maxLength: 200 },
            limit: { type: "string", maxLength: 10 },
            offset: { type: "string", maxLength: 10 },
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

      const { types, limit, offset } = request.query;

      // Parse and validate comma-separated types
      const typesArray = types ? types.split(",").filter(isValidHistoryType) : undefined;

      // Parse and validate pagination parameters
      const limitResult = parseIntSafe(limit, { min: 1, max: 1000, fieldName: "limit" });
      if (!limitResult.success) {
        return reply.code(400).send({
          error: limitResult.error,
          code: ErrorCodes.VALIDATION_ERROR,
        });
      }

      const offsetResult = parseIntSafe(offset, { min: 0, max: 1000000, fieldName: "offset" });
      if (!offsetResult.success) {
        return reply.code(400).send({
          error: offsetResult.error,
          code: ErrorCodes.VALIDATION_ERROR,
        });
      }

      const result = await colony.historyStore.getHistory(request.params.id, {
        ...(typesArray !== undefined && { types: typesArray }),
        ...(limitResult.value > 0 && { limit: limitResult.value }),
        ...(offsetResult.value > 0 && { offset: offsetResult.value }),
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
        return reply.code(404).send({
          error: "Drone not found",
          code: ErrorCodes.DRONE_NOT_FOUND,
        });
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
            prompt: { type: "string", minLength: 1, maxLength: 100000 },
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
        return await handleError(reply, error, "Buzz failed");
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
  }>(
    `${normalizedPrefix}/:id/interrupt`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            id: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["id"],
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

      drone.interrupt();
      return { success: true, status: drone.status };
    }
  );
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
