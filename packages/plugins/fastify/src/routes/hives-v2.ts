import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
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
            name: { type: "string", minLength: 1 },
            repositories: {
              type: "array",
              minItems: 1,
              maxItems: 50,
              items: {
                type: "object",
                required: ["name"],
                properties: {
                  name: { type: "string", minLength: 1 },
                  path: { type: "string" },
                  url: { type: "string" },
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

      try {
        const hive = colony.createHive({
          name: request.body.name,
          repositories: request.body.repositories,
          ...(request.body.worktreeBaseDir !== undefined && {
            worktreeBaseDir: request.body.worktreeBaseDir,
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
        const message = error instanceof Error ? error.message : "Failed to create hive";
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

  // GET /v2/hives - List all v2 hives
  fastify.get<{ Reply: HiveV2InfoResponse[] }>(normalizedPrefix, () => {
    const colony = getColony(fastify, decoratorName);
    return colony.listHivesV2().map((hive) => hive.getInfo());
  });

  // GET /v2/hives/:hiveId - Get hive info
  fastify.get<{
    Params: HiveV2IdParams;
    Reply: HiveV2InfoResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const hive = colony.getHiveV2(request.params.hiveId);

    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    return hive.getInfo();
  });

  // DELETE /v2/hives/:hiveId - Remove a hive
  fastify.delete<{
    Params: HiveV2IdParams;
    Reply: { success: boolean } | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const context = createContext(request, reply);
    const { hiveId } = request.params;

    const hive = colony.getHiveV2(hiveId);
    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    try {
      await colony.removeHiveV2(hiveId);
      await executeHook(hooks.onHiveRemoved, hiveId, context);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to remove hive";
      return reply.code(500).send({ error: message });
    }
  });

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
        return reply.code(404).send({ error: "Hive not found" });
      }

      try {
        const cell = createCellFromConfig(request.body);
        await hive.addCell(cell);

        return await reply.code(201).send(cell.getInfo());
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to add cell";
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

  // GET /v2/hives/:hiveId/cells - List cells in a hive
  fastify.get<{
    Params: HiveV2IdParams;
    Reply: CellInfoResponse[] | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/cells`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const hive = colony.getHiveV2(request.params.hiveId);

    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    return hive.listCells();
  });

  // GET /v2/hives/:hiveId/cells/:cellId - Get cell info
  fastify.get<{
    Params: CellIdParams;
    Reply: CellInfoResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/cells/:cellId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const { hiveId, cellId } = request.params;

    const hive = colony.getHiveV2(hiveId);
    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    const cell = hive.getCell(cellId);
    if (!cell) {
      return reply.code(404).send({ error: "Cell not found" });
    }

    return cell.getInfo();
  });

  // DELETE /v2/hives/:hiveId/cells/:cellId - Remove a cell
  fastify.delete<{
    Params: CellIdParams;
    Reply: { success: boolean } | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/cells/:cellId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const { hiveId, cellId } = request.params;

    const hive = colony.getHiveV2(hiveId);
    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    const cell = hive.getCell(cellId);
    if (!cell) {
      return reply.code(404).send({ error: "Cell not found" });
    }

    try {
      await hive.removeCell(cellId);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to remove cell";
      return reply.code(500).send({ error: message });
    }
  });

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
        body: {
          type: "object",
          required: ["cellId"],
          properties: {
            cellId: { type: "string", minLength: 1 },
            model: { type: "string", enum: ["sonnet", "opus", "haiku"] },
            systemPrompt: { type: "string" },
            tools: { type: "array", items: { type: "string" } },
            permissionMode: {
              type: "string",
              enum: ["default", "acceptEdits", "bypassPermissions", "plan"],
            },
            metadata: { type: "object", additionalProperties: true },
            maxThinkingTokens: { type: "number" },
            interactiveTools: { type: "array", items: { type: "string" } },
            inputTimeoutMs: { type: "number" },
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
        return reply.code(404).send({ error: "Hive not found" });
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
        const message = error instanceof Error ? error.message : "Failed to spawn drone";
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

  // GET /v2/hives/:hiveId/drones - List drones in a hive
  fastify.get<{
    Params: HiveV2IdParams;
    Reply: DroneInfoResponse[] | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/drones`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);
    const hive = colony.getHiveV2(request.params.hiveId);

    if (!hive) {
      return reply.code(404).send({ error: "Hive not found" });
    }

    return hive.listDrones();
  });

  // POST /v2/hives/:hiveId/drones/:droneId/retire - Retire a drone
  fastify.post<{
    Params: DroneV2IdParams;
    Body: { success?: boolean };
    Reply: { success: boolean } | ErrorResponse;
  }>(
    `${normalizedPrefix}/:hiveId/drones/:droneId/retire`,
    {
      schema: {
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
        return reply.code(404).send({ error: "Hive not found" });
      }

      const drone = hive.getDrone(droneId);
      if (!drone) {
        return reply.code(404).send({ error: "Drone not found" });
      }

      try {
        const success = request.body.success ?? true;
        await hive.retireDrone(droneId, success);
        await executeHook(hooks.onDroneRetired, droneId, context);
        return { success: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to retire drone";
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
