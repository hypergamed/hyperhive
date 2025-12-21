import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import path from "node:path";
import type {
  HiveRoutesPluginOptions,
  RegisterHiveBody,
  HiveInfoResponse,
  WorktreeInfoResponse,
  HiveIdParams,
  WorktreeIdParams,
  CreateWorktreeBody,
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
 * Hive routes plugin implementation.
 *
 * Provides REST endpoints for hive and worktree management.
 *
 * Routes:
 * - POST /                              - Register a new hive
 * - GET /                               - List all hives
 * - GET /:hiveId                        - Get hive info
 * - DELETE /:hiveId                     - Remove a hive
 * - GET /:hiveId/worktrees              - List worktrees for a hive
 * - POST /:hiveId/worktrees             - Create a worktree
 * - GET /:hiveId/worktrees/:worktreeId  - Get a specific worktree
 * - DELETE /:hiveId/worktrees/:worktreeId - Remove a worktree
 */
function hiveRoutesPluginImpl(fastify: FastifyInstance, options: HiveRoutesPluginOptions): void {
  const { prefix, hooks = {}, decoratorName } = options;
  const normalizedPrefix = normalizePrefix(prefix);

  // POST / - Register a new hive
  fastify.post<{
    Body: RegisterHiveBody;
    Reply: HiveInfoResponse | ErrorResponse;
  }>(
    normalizedPrefix,
    {
      schema: {
        body: {
          type: "object",
          required: ["id", "repositories"],
          properties: {
            id: { type: "string", minLength: 1, maxLength: 100 },
            name: { type: "string", maxLength: 200 },
            repositories: {
              type: "array",
              minItems: 1,
              maxItems: 50,
              items: {
                type: "object",
                required: ["name", "path"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 200 },
                  path: { type: "string", minLength: 1, pattern: "^/[^\0]+$", maxLength: 1000 },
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
      const context = createContext(request, reply);

      try {
        // Validate repository paths to prevent path traversal attacks
        const validatedRepositories = request.body.repositories.map((repo) => ({
          ...repo,
          path: validatePath(repo.path),
        }));

        // Validate worktreeBaseDir if provided
        let validatedWorktreeBaseDir: string | undefined;
        if (request.body.worktreeBaseDir !== undefined) {
          validatedWorktreeBaseDir = validatePath(request.body.worktreeBaseDir);
        }

        const hive = colony.registerHive({
          id: request.body.id,
          repositories: validatedRepositories,
          ...(request.body.name !== undefined && { name: request.body.name }),
          ...(validatedWorktreeBaseDir !== undefined && {
            worktreeBaseDir: validatedWorktreeBaseDir,
          }),
          ...(request.body.cleanupPolicy !== undefined && {
            cleanupPolicy: request.body.cleanupPolicy,
          }),
          ...(request.body.metadata !== undefined && { metadata: request.body.metadata }),
        });

        await executeHook(hooks.onHiveRegistered, hive, context);

        // Convert to response format
        const hiveInfo = colony.listHives().find((h) => h.id === hive.id);
        if (!hiveInfo) {
          return await reply.code(500).send({
            error: "Hive created but not found in list",
            code: ErrorCodes.INTERNAL_ERROR,
          });
        }

        return await reply.code(201).send(hiveInfo);
      } catch (error) {
        return await handleError(reply, error, "Failed to register hive");
      }
    }
  );

  // GET / - List all hives
  fastify.get<{ Reply: HiveInfoResponse[] }>(normalizedPrefix, () => {
    const colony = getColony(fastify, decoratorName);
    return colony.listHives();
  });

  // GET /:hiveId - Get hive info
  fastify.get<{
    Params: HiveIdParams;
    Reply: HiveInfoResponse | ErrorResponse;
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
      const hive = colony.getHive(request.params.hiveId);

      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      const hiveInfo = colony.listHives().find((h) => h.id === hive.id);
      if (!hiveInfo) {
        return await reply.code(500).send({
          error: "Hive exists but not found in list",
          code: ErrorCodes.INTERNAL_ERROR,
        });
      }

      return hiveInfo;
    }
  );

  // DELETE /:hiveId - Remove a hive
  fastify.delete<{
    Params: HiveIdParams;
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

      const hive = colony.getHive(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      try {
        await colony.removeHive(hiveId, { forceRemoveWorktrees: true });
        await executeHook(hooks.onHiveRemoved, hiveId, context);
        return { success: true };
      } catch (error) {
        return await handleError(reply, error, "Failed to remove hive");
      }
    }
  );

  // GET /:hiveId/worktrees - List worktrees for a hive
  fastify.get<{
    Params: HiveIdParams;
    Reply: WorktreeInfoResponse[] | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/worktrees`,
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
      const hive = colony.getHive(request.params.hiveId);

      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      return colony.listWorktrees(request.params.hiveId);
    }
  );

  // POST /:hiveId/worktrees - Create a worktree (without drone)
  fastify.post<{
    Params: HiveIdParams;
    Body: CreateWorktreeBody;
    Reply: WorktreeInfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/worktrees`,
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
          required: ["repositoryName"],
          properties: {
            repositoryName: { type: "string", minLength: 1, maxLength: 200 },
            branch: { type: "string", maxLength: 200 },
            newBranch: { type: "string", maxLength: 200 },
            suffix: { type: "string", maxLength: 100 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);
      const { hiveId } = request.params;

      const hive = colony.getHive(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      try {
        const worktree = await colony.createWorktree(hiveId, request.body);

        const worktreeInfo: WorktreeInfoResponse = {
          id: worktree.id,
          hiveId: worktree.hiveId,
          repositoryName: worktree.repositoryName,
          path: worktree.path,
          branch: worktree.branch,
          status: worktree.status,
          droneId: worktree.droneId,
          createdAt: worktree.createdAt,
        };

        await executeHook(hooks.onWorktreeCreated, worktreeInfo, context);

        return await reply.code(201).send(worktreeInfo);
      } catch (error) {
        return await handleError(reply, error, "Failed to create worktree");
      }
    }
  );

  // GET /:hiveId/worktrees/:worktreeId - Get a specific worktree
  fastify.get<{
    Params: WorktreeIdParams;
    Reply: WorktreeInfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/worktrees/:worktreeId`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            worktreeId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId", "worktreeId"],
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const { hiveId, worktreeId } = request.params;

      const hive = colony.getHive(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      const worktree = colony.getWorktree(worktreeId);
      if (worktree?.hiveId !== hiveId) {
        return reply.code(404).send({
          error: "Worktree not found",
          code: ErrorCodes.WORKTREE_NOT_FOUND,
        });
      }

      return {
        id: worktree.id,
        hiveId: worktree.hiveId,
        repositoryName: worktree.repositoryName,
        path: worktree.path,
        branch: worktree.branch,
        status: worktree.status,
        droneId: worktree.droneId,
        createdAt: worktree.createdAt,
      };
    }
  );

  // DELETE /:hiveId/worktrees/:worktreeId - Remove a worktree
  fastify.delete<{
    Params: WorktreeIdParams;
    Querystring: { force?: string };
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/worktrees/:worktreeId`,
    {
      schema: {
        params: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
            worktreeId: { type: "string", maxLength: 100, pattern: "^[a-zA-Z0-9_-]+$" },
          },
          required: ["hiveId", "worktreeId"],
        },
        querystring: {
          type: "object",
          properties: {
            force: { type: "string", enum: ["true", "false"] },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);
      const { hiveId, worktreeId } = request.params;
      const force = request.query.force === "true";

      const hive = colony.getHive(hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: "Hive not found",
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      const worktree = colony.getWorktree(worktreeId);
      if (worktree?.hiveId !== hiveId) {
        return reply.code(404).send({
          error: "Worktree not found",
          code: ErrorCodes.WORKTREE_NOT_FOUND,
        });
      }

      try {
        await colony.removeWorktree(worktreeId, { force });
        await executeHook(hooks.onWorktreeRemoved, worktreeId, hiveId, context);
        return { success: true };
      } catch (error) {
        return await handleError(reply, error, "Failed to remove worktree");
      }
    }
  );
}

/**
 * Hive routes plugin - provides REST endpoints for hive and worktree management.
 *
 * Must be registered after hyperhiveCorePlugin.
 */
export const hiveRoutesPlugin = fp(hiveRoutesPluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/routes/hives",
});
