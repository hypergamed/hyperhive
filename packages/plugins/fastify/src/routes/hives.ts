import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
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
            id: { type: "string", minLength: 1 },
            name: { type: "string" },
            repositories: {
              type: "array",
              minItems: 1,
              maxItems: 50,
              items: {
                type: "object",
                required: ["name", "path"],
                properties: {
                  name: { type: "string", minLength: 1 },
                  path: { type: "string", minLength: 1 },
                  defaultBranch: { type: "string" },
                },
              },
            },
            worktreeBaseDir: { type: "string" },
            cleanupPolicy: {
              type: "string",
              enum: ["auto", "manual", "on-success", "on-error"],
            },
            metadata: { type: "object", additionalProperties: true },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);

      try {
        const hive = colony.registerHive({
          id: request.body.id,
          repositories: request.body.repositories,
          ...(request.body.name !== undefined && { name: request.body.name }),
          ...(request.body.worktreeBaseDir !== undefined && {
            worktreeBaseDir: request.body.worktreeBaseDir,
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
          return await reply.code(500).send({ error: "Hive created but not found in list" });
        }

        return await reply.code(201).send(hiveInfo);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to register hive";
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

  // GET / - List all hives
  fastify.get<{ Reply: HiveInfoResponse[] }>(normalizedPrefix, () => {
    const colony = getColony(fastify, decoratorName);
    return colony.listHives();
  });

  // GET /:hiveId - Get hive info
  fastify.get<{
    Params: HiveIdParams;
    Reply: HiveInfoResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const hive = colony.getHive(request.params.hiveId);

    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    const hiveInfo = colony.listHives().find((h) => h.id === hive.id);
    if (!hiveInfo) {
      return reply.code(500).send({ error: "Hive exists but not found in list" });
    }

    return hiveInfo;
  });

  // DELETE /:hiveId - Remove a hive
  fastify.delete<{
    Params: HiveIdParams;
    Reply: { success: boolean } | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const context = createContext(request, reply);
    const { hiveId } = request.params;

    const hive = colony.getHive(hiveId);
    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    try {
      await colony.removeHive(hiveId, { forceRemoveWorktrees: true });
      await executeHook(hooks.onHiveRemoved, hiveId, context);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to remove hive";
      return reply.code(500).send({ error: message });
    }
  });

  // GET /:hiveId/worktrees - List worktrees for a hive
  fastify.get<{
    Params: HiveIdParams;
    Reply: WorktreeInfoResponse[] | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/worktrees`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const hive = colony.getHive(request.params.hiveId);

    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    return colony.listWorktrees(request.params.hiveId);
  });

  // POST /:hiveId/worktrees - Create a worktree (without drone)
  fastify.post<{
    Params: HiveIdParams;
    Body: CreateWorktreeBody;
    Reply: WorktreeInfoResponse | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/worktrees`,
    {
      schema: {
        body: {
          type: "object",
          required: ["repositoryName"],
          properties: {
            repositoryName: { type: "string", minLength: 1 },
            branch: { type: "string" },
            newBranch: { type: "string" },
            suffix: { type: "string" },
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
        return reply.code(404).send({ error: "Hive not found" });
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
        const message = error instanceof Error ? error.message : "Failed to create worktree";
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

  // GET /:hiveId/worktrees/:worktreeId - Get a specific worktree
  fastify.get<{
    Params: WorktreeIdParams;
    Reply: WorktreeInfoResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/worktrees/:worktreeId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const { hiveId, worktreeId } = request.params;

    const hive = colony.getHive(hiveId);
    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    const worktree = colony.getWorktree(worktreeId);
    if (worktree?.hiveId !== hiveId) {
      return reply.code(404).send({ error: "Worktree not found" });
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
  });

  // DELETE /:hiveId/worktrees/:worktreeId - Remove a worktree
  fastify.delete<{
    Params: WorktreeIdParams;
    Querystring: { force?: string };
    Reply: { success: boolean } | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/worktrees/:worktreeId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const context = createContext(request, reply);
    const { hiveId, worktreeId } = request.params;
    const force = request.query.force === "true";

    const hive = colony.getHive(hiveId);
    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    const worktree = colony.getWorktree(worktreeId);
    if (worktree?.hiveId !== hiveId) {
      return reply.code(404).send({ error: "Worktree not found" });
    }

    try {
      await colony.removeWorktree(worktreeId, { force });
      await executeHook(hooks.onWorktreeRemoved, worktreeId, hiveId, context);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to remove worktree";
      // Check for specific error types to determine status code
      if (message.includes("not found")) {
        return reply.code(404).send({ error: message });
      }
      if (
        message.includes("validation") ||
        message.includes("invalid") ||
        message.includes("required")
      ) {
        return reply.code(400).send({ error: message });
      }
      return reply.code(500).send({ error: message });
    }
  });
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
