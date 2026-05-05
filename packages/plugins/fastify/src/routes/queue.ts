import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type {
  QueueRoutesPluginOptions,
  EnqueueTaskBody,
  QueuedTaskResponse,
  QueueInfoResponse,
  TaskIdParams,
  ListTasksQuery,
  ErrorResponse,
} from "../types.js";
import type { QueuedTask, QueueHealth } from "@hyperhive/colony";
import { getColony, createContext, executeHook, normalizePrefix } from "../helpers/index.js";
import { ErrorCodes, handleError } from "../errors.js";

/**
 * Convert a QueuedTask to response format.
 */
function mapTaskToResponse(task: QueuedTask): QueuedTaskResponse {
  const response: QueuedTaskResponse = {
    id: task.id,
    hiveId: task.hiveId,
    cellConfig: task.cellConfig,
    droneConfig: {},
    prompt: task.prompt,
    priority: task.priority,
    status: task.status,
    createdAt: task.createdAt,
  };

  // Copy droneConfig properties that are defined
  const dc = task.droneConfig;
  if (dc.model !== undefined) {
    response.droneConfig.model = dc.model;
  }
  if (dc.systemPrompt !== undefined) {
    response.droneConfig.systemPrompt = dc.systemPrompt;
  }
  if (dc.tools !== undefined) {
    response.droneConfig.tools = dc.tools;
  }
  if (dc.permissionMode !== undefined) {
    response.droneConfig.permissionMode = dc.permissionMode;
  }
  if (dc.metadata !== undefined) {
    response.droneConfig.metadata = dc.metadata;
  }

  if (task.metadata !== undefined) {
    response.metadata = task.metadata;
  }

  return response;
}

/**
 * Queue routes plugin implementation.
 *
 * Provides REST endpoints for task queue operations.
 *
 * Routes:
 * - GET /           - List queued tasks
 * - GET /info       - Get queue statistics
 * - POST /          - Enqueue a task
 * - GET /:taskId    - Get task info
 * - DELETE /:taskId - Cancel a task
 */
function queueRoutesPluginImpl(fastify: FastifyInstance, options: QueueRoutesPluginOptions): void {
  const { prefix, hooks = {}, decoratorName } = options;
  const normalizedPrefix = normalizePrefix(prefix);

  // GET / - List queued tasks
  fastify.get<{
    Querystring: ListTasksQuery;
    Reply: QueuedTaskResponse[] | ErrorResponse;
  }>(
    normalizedPrefix,
    {
      schema: {
        querystring: {
          type: "object",
          properties: {
            hiveId: { type: "string", maxLength: 100 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);

      if (!colony.taskQueue) {
        return reply.code(404).send({
          error: "Task queue is not enabled",
          code: ErrorCodes.QUEUE_DISABLED,
        });
      }

      const tasks = await colony.taskQueue.getQueuedTasks(request.query.hiveId);
      return tasks.map(mapTaskToResponse);
    }
  );

  // GET /info - Get queue statistics
  // NOTE: Must be registered before /:taskId to avoid conflicts
  fastify.get<{
    Reply: QueueInfoResponse | ErrorResponse;
  }>(`${normalizedPrefix}/info`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);

    if (!colony.taskQueue) {
      return reply.code(404).send({
        error: "Task queue is not enabled",
        code: ErrorCodes.QUEUE_DISABLED,
      });
    }

    return colony.taskQueue.getQueueInfo();
  });

  // GET /:hiveId/:repositoryName/health - Get health metrics for a specific queue
  // NOTE: Must be registered before /:taskId to avoid conflicts
  fastify.get<{
    Params: { hiveId: string; repositoryName: string };
    Reply: QueueHealth | ErrorResponse;
  }>(`${normalizedPrefix}/:hiveId/:repositoryName/health`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);

    if (!colony.taskQueue) {
      return reply.code(404).send({
        error: "Task queue is not enabled",
        code: ErrorCodes.QUEUE_DISABLED,
      });
    }

    const { hiveId, repositoryName } = request.params;
    return colony.taskQueue.getHealth(hiveId, repositoryName);
  });

  // POST / - Enqueue a task
  fastify.post<{
    Body: EnqueueTaskBody;
    Reply: QueuedTaskResponse | ErrorResponse;
  }>(
    normalizedPrefix,
    {
      schema: {
        body: {
          type: "object",
          required: ["hiveId", "cellConfig", "prompt"],
          properties: {
            hiveId: { type: "string", minLength: 1, maxLength: 100 },
            cellConfig: {
              type: "object",
              required: ["type"],
              properties: {
                type: {
                  type: "string",
                  enum: ["git-worktree", "local", "ssh", "container"],
                },
                repository: { type: "string", maxLength: 200 },
                branch: { type: "string", maxLength: 200 },
                newBranch: { type: "string", maxLength: 200 },
                suffix: { type: "string", maxLength: 100 },
                path: { type: "string", maxLength: 500 },
              },
            },
            droneConfig: {
              type: "object",
              properties: {
                model: { type: "string", enum: ["sonnet", "opus", "haiku"] },
                systemPrompt: { type: "string", maxLength: 50000 },
                tools: { type: "array", items: { type: "string" }, maxItems: 100 },
                permissionMode: {
                  type: "string",
                  enum: ["default", "acceptEdits", "bypassPermissions", "plan"],
                },
                metadata: { type: "object", additionalProperties: true, maxProperties: 50 },
              },
            },
            prompt: { type: "string", minLength: 1, maxLength: 100000 },
            priority: { type: "number", minimum: -1000, maximum: 1000 },
            metadata: { type: "object", additionalProperties: true, maxProperties: 50 },
          },
        },
      },
    },
    async (request, reply) => {
      const colony = getColony(fastify, decoratorName);
      const context = createContext(request, reply);

      if (!colony.taskQueue) {
        return reply.code(400).send({
          error: "Task queue is not enabled",
          code: ErrorCodes.QUEUE_DISABLED,
        });
      }

      // Verify hive exists
      const hive = colony.getHive(request.body.hiveId);
      if (!hive) {
        return reply.code(404).send({
          error: `Hive not found: ${request.body.hiveId}`,
          code: ErrorCodes.HIVE_NOT_FOUND,
        });
      }

      try {
        const taskId = await colony.taskQueue.enqueue({
          hiveId: request.body.hiveId,
          cellConfig: request.body.cellConfig,
          droneConfig: request.body.droneConfig ?? {},
          prompt: request.body.prompt,
          ...(request.body.priority !== undefined && { priority: request.body.priority }),
          ...(request.body.metadata !== undefined && { metadata: request.body.metadata }),
        });

        const tasks = await colony.taskQueue.getQueuedTasks();
        const task = tasks.find((t) => t.id === taskId);

        if (task) {
          await executeHook(hooks.onTaskQueued, task, context);
          return await reply.code(201).send(mapTaskToResponse(task));
        }

        return await reply.code(500).send({
          error: "Task created but not found",
          code: ErrorCodes.INTERNAL_ERROR,
        });
      } catch (error) {
        return await handleError(reply, error, "Failed to enqueue task");
      }
    }
  );

  // GET /:taskId - Get task info
  fastify.get<{
    Params: TaskIdParams;
    Reply: QueuedTaskResponse | ErrorResponse;
  }>(`${normalizedPrefix}/:taskId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);

    if (!colony.taskQueue) {
      return reply.code(404).send({
        error: "Task queue is not enabled",
        code: ErrorCodes.QUEUE_DISABLED,
      });
    }

    const tasks = await colony.taskQueue.getQueuedTasks();
    const task = tasks.find((t) => t.id === request.params.taskId);

    if (!task) {
      return reply.code(404).send({
        error: "Task not found",
        code: ErrorCodes.TASK_NOT_FOUND,
      });
    }

    return mapTaskToResponse(task);
  });

  // DELETE /:taskId - Cancel a task
  fastify.delete<{
    Params: TaskIdParams;
    Reply: { success: boolean } | ErrorResponse;
  }>(`${normalizedPrefix}/:taskId`, async (request, reply) => {
    const colony = getColony(fastify, decoratorName);

    if (!colony.taskQueue) {
      return reply.code(404).send({
        error: "Task queue is not enabled",
        code: ErrorCodes.QUEUE_DISABLED,
      });
    }

    const removed = await colony.taskQueue.remove(request.params.taskId);

    if (!removed) {
      return reply.code(404).send({
        error: "Task not found or already processing",
        code: ErrorCodes.TASK_NOT_FOUND,
      });
    }

    return { success: true };
  });
}

/**
 * Queue routes plugin - provides REST endpoints for task queue operations.
 *
 * Must be registered after hyperhiveCorePlugin.
 * Requires task queue to be enabled in colony configuration.
 */
export const queueRoutesPlugin = fp(queueRoutesPluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/routes/queue",
});
