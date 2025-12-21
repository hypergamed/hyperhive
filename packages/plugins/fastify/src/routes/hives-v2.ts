import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import path from "node:path";
import { createCellFromConfig } from "@hyperhive/colony";
import type {
  HiveV2RoutesPluginOptions,
  CreateHiveV2Body,
  HiveV2InfoResponse,
  HiveV2IdParams,
  CellIdParams,
  AddCellBody,
  CellInfoResponse,
  SpawnDroneBody,
  DroneV2IdParams,
  DroneInfoResponse,
  ErrorResponse,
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
function validatePath(pathToValidate: string, allowedBasePaths?: string[]): string {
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
 * Hive V2 routes plugin implementation.
 *
 * Provides REST endpoints for HiveV2, Cell, and Drone management in the v2 architecture.
 *
 * Routes:
 * - POST /v2/hives                                - Create a new hive
 * - GET /v2/hives                                 - List all v2 hives
 * - GET /v2/hives/:hiveId                         - Get hive info
 * - DELETE /v2/hives/:hiveId                      - Remove a hive
 * - POST /v2/hives/:hiveId/cells                  - Add a cell to a hive
 * - GET /v2/hives/:hiveId/cells                   - List cells in a hive
 * - GET /v2/hives/:hiveId/cells/:cellId           - Get cell info
 * - DELETE /v2/hives/:hiveId/cells/:cellId        - Remove a cell
 * - POST /v2/hives/:hiveId/drones                 - Spawn a drone in a cell
 * - GET /v2/hives/:hiveId/drones                  - List drones in a hive
 * - POST /v2/hives/:hiveId/drones/:droneId/retire - Retire a drone
 */
function hiveV2RoutesPluginImpl(
  fastify: FastifyInstance,
  options: HiveV2RoutesPluginOptions
): void {
  const { prefix, hooks = {}, decoratorName } = options;
  const normalizedPrefix = normalizePrefix(prefix);

  // ===========================================================================
  // Hive V2 Routes
  // ===========================================================================

  // POST /v2/hives - Create a new hive
  fastify.post<{
    Body: CreateHiveV2Body;
    Reply: HiveV2InfoResponse | ErrorResponse;
  }>(
    normalizedPrefix,
    {
      schema: {
        body: {
          type: "object",
          required: ["name", "repositories"],
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            repositories: {
              type: "array",
              minItems: 1,
              maxItems: 50,
              items: {
                type: "object",
                required: ["name"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 200 },
                  path: { type: "string", pattern: "^/[^\0]+$", maxLength: 1000 },
                  url: { type: "string", maxLength: 2000 },
                  defaultBranch: { type: "string", maxLength: 200 },
                },
              },
            },
            worktreeBaseDir: { type: "string", pattern: "^/[^\0]+$", maxLength: 1000 },
            cleanupPolicy: {
              type: "string",
              enum: ["auto", "manual", "on-success", "on-error"],
            },
            metadata: { type: "object", additionalProperties: true, maxProperties: 50 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);

      try {
        // Validate repository paths if provided
        const validatedRepositories = request.body.repositories.map((repo) => {
          if (repo.path !== undefined) {
            return {
              ...repo,
              path: validatePath(repo.path),
            };
          }
          return repo;
        });

        // Validate worktreeBaseDir if provided
        let validatedWorktreeBaseDir: string | undefined;
        if (request.body.worktreeBaseDir !== undefined) {
          validatedWorktreeBaseDir = validatePath(request.body.worktreeBaseDir);
        }

        const hive = colony.createHive({
          name: request.body.name,
          repositories: validatedRepositories,
          ...(validatedWorktreeBaseDir !== undefined && {
            worktreeBaseDir: validatedWorktreeBaseDir,
          }),
          ...(request.body.cleanupPolicy !== undefined && {
            cleanupPolicy: request.body.cleanupPolicy,
          }),
          ...(request.body.metadata !== undefined && { metadata: request.body.metadata }),
        });

        // Note: onHiveRegistered hook expects v1 Hive type, so we skip it for v2
        // await executeHook(hooks.onHiveRegistered, hive, context);

        return await reply.code(201).send(hive.getInfo());
      } catch (error) {
        return await handleError(reply, error, "Failed to create hive");
      }
    }
  );

  // GET /v2/hives - List all v2 hives
  fastify.get<{ Reply: HiveV2InfoResponse[] }>(normalizedPrefix, () => {
    const colony = getColony(fastify, decoratorName);
    return colony.listHivesV2().map((hive) => hive.getInfo());
  });

  // GET /v2/hives/:hiveId - Get hive info
  fastify.get<{
    Params: HiveV2IdParams;
    Reply: HiveV2InfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const hive = colony.getHiveV2(request.params.hiveId);

      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      return hive.getInfo();
    }
  );

  // DELETE /v2/hives/:hiveId - Remove a hive
  fastify.delete<{
    Params: HiveV2IdParams;
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);
      const { hiveId } = request.params;

      const hive = colony.getHiveV2(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      try {
        await colony.removeHiveV2(hiveId);
        await executeHook(hooks.onHiveRemoved, hiveId, context);
        return { success: true };
      } catch (error) {
        return await handleError(reply, error, "Failed to remove hive");
      }
    }
  );

  // ===========================================================================
  // Cell Routes
  // ===========================================================================

  // POST /v2/hives/:hiveId/cells - Add a cell to a hive
  fastify.post<{
    Params: HiveV2IdParams;
    Body: AddCellBody;
    Reply: CellInfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/cells`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId"],
        },
        body: {
          type: "object",
          required: ["type"],
          properties: {
            type: {
              type: "string",
              enum: ["git-worktree", "ssh", "container", "local"],
            },
          },
          additionalProperties: true,
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { hiveId } = request.params;

      const hive = colony.getHiveV2(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      try {
        const cell = createCellFromConfig(request.body);
        await hive.addCell(cell);

        return await reply.code(201).send(cell.getInfo());
      } catch (error) {
        return await handleError(reply, error, "Failed to add cell");
      }
    }
  );

  // GET /v2/hives/:hiveId/cells - List cells in a hive
  fastify.get<{
    Params: HiveV2IdParams;
    Reply: CellInfoResponse[] | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/cells`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const hive = colony.getHiveV2(request.params.hiveId);

      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      return hive.listCells();
    }
  );

  // GET /v2/hives/:hiveId/cells/:cellId - Get cell info
  fastify.get<{
    Params: CellIdParams;
    Reply: CellInfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/cells/:cellId`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            cellId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId", "cellId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { hiveId, cellId } = request.params;

      const hive = colony.getHiveV2(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      const cell = hive.getCell(cellId);
      if (!cell) {
        return reply.code(404).send({
          error: "Cell not found",
          code: ErrorCodes.CELL_NOT_FOUND,
        });
      }

      return cell.getInfo();
    }
  );

  // DELETE /v2/hives/:hiveId/cells/:cellId - Remove a cell
  fastify.delete<{
    Params: CellIdParams;
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/cells/:cellId`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            cellId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId", "cellId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { hiveId, cellId } = request.params;

      const hive = colony.getHiveV2(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      const cell = hive.getCell(cellId);
      if (!cell) {
        return reply.code(404).send({
          error: "Cell not found",
          code: ErrorCodes.CELL_NOT_FOUND,
        });
      }

      try {
        await hive.removeCell(cellId);
        return { success: true };
      } catch (error) {
        return await handleError(reply, error, "Failed to remove cell");
      }
    }
  );

  // ===========================================================================
  // Drone V2 Routes
  // ===========================================================================

  // POST /v2/hives/:hiveId/drones - Spawn a drone in a cell
  fastify.post<{
    Params: HiveV2IdParams;
    Body: SpawnDroneBody;
    Reply: DroneInfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/drones`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId"],
        },
        body: {
          type: "object",
          required: ["cellId"],
          properties: {
            cellId: { type: "string", minLength: 1, maxLength: 100 },
            model: { type: "string", enum: ["sonnet", "opus", "haiku"] },
            systemPrompt: { type: "string", maxLength: 50000 },
            tools: { type: "array", items: { type: "string" }, maxItems: 100 },
            permissionMode: {
              type: "string",
              enum: ["default", "acceptEdits", "bypassPermissions", "plan"],
            },
            metadata: { type: "object", additionalProperties: true, maxProperties: 50 },
            maxThinkingTokens: { type: "number", minimum: 0, maximum: 1000000 },
            interactiveTools: { type: "array", items: { type: "string" }, maxItems: 50 },
            inputTimeoutMs: { type: "number", minimum: 1000, maximum: 3600000 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);
      const { hiveId } = request.params;

      const hive = colony.getHiveV2(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      try {
        const drone = hive.spawnDrone(request.body);

        await executeHook(hooks.onDroneHatched, drone, context);

        const response: DroneInfoResponse = {
          id: drone.id,
          sessionId: drone.sessionId,
          cwd: drone.cwd,
          status: drone.status,
          createdAt: drone.createdAt,
          metadata: drone.metadata,
          hiveId: drone.hiveId,
          worktreeId: undefined,
          cellId: drone.cellId,
          prompt: drone.prompt,
        };

        return await reply.code(201).send(response);
      } catch (error) {
        return await handleError(reply, error, "Failed to spawn drone");
      }
    }
  );

  // GET /v2/hives/:hiveId/drones - List drones in a hive
  fastify.get<{
    Params: HiveV2IdParams;
    Reply: DroneInfoResponse[] | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/drones`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const hive = colony.getHiveV2(request.params.hiveId);

      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      return hive.listDrones();
    }
  );

  // POST /v2/hives/:hiveId/drones/:droneId/retire - Retire a drone
  fastify.post<{
    Params: DroneV2IdParams;
    Body: { success?: boolean };
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/drones/:droneId/retire`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            droneId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId", "droneId"],
        },
        body: {
          type: "object",
          properties: {
            success: { type: "boolean" },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);
      const { hiveId, droneId } = request.params;

      const hive = colony.getHiveV2(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      const drone = hive.getDrone(droneId);
      if (!drone) {
        return reply.code(404).send({
          error: "Drone not found",
          code: ErrorCodes.DRONE_NOT_FOUND,
        });
      }

      try {
        const success = request.body.success ?? true;
        await hive.retireDrone(droneId, success);
        await executeHook(hooks.onDroneRetired, droneId, context);
        return { success: true };
      } catch (error) {
        return await handleError(reply, error, "Failed to retire drone");
      }
    }
  );
}

/**
 * Hive V2 routes plugin - provides REST endpoints for v2 hive, cell, and drone management.
 *
 * Must be registered after hyperhiveCorePlugin.
 */
export const hiveV2RoutesPlugin = fp(hiveV2RoutesPluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/routes/hives-v2",
});
