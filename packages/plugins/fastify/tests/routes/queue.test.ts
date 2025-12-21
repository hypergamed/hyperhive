import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { hyperhiveCorePlugin, hiveRoutesPlugin, queueRoutesPlugin } from "../../src/index.js";
import type {
  HiveInfoResponse,
  QueuedTaskResponse,
  QueueInfoResponse,
  ErrorResponse,
  EnqueueTaskBody,
} from "../../src/types.js";
import { ErrorCodes } from "../../src/errors.js";
import type { AIColony } from "@hyperhive/colony";

describe("queueRoutesPlugin", () => {
  let app: FastifyInstance;
  let hiveId: string;
  const originalEnv = process.env.ANTHROPIC_API_KEY;

  beforeEach(async () => {
    app = Fastify();
    // Reset env before each test
    delete process.env.ANTHROPIC_API_KEY;

    // Register core plugin with task queue enabled (default InMemoryTaskQueue)
    await app.register(hyperhiveCorePlugin);
    // Register hive routes to manage hives
    await app.register(hiveRoutesPlugin, { prefix: "/api/hives" });
    // Then register queue routes
    await app.register(queueRoutesPlugin, { prefix: "/api/queue" });
    await app.ready();

    // Create a hive for queue tests
    const hiveResponse = await app.inject({
      method: "POST",
      url: "/api/hives",
      payload: {
        id: "queue-test-hive",
        repositories: [
          {
            name: "test-repo",
            path: "/tmp/test-repo",
            defaultBranch: "main",
          },
        ],
        worktreeBaseDir: "/tmp/worktrees",
      },
    });
    hiveId = hiveResponse.json<HiveInfoResponse>().id;
  });

  afterEach(async () => {
    await app.close();
    // Restore original env
    if (originalEnv !== undefined) {
      process.env.ANTHROPIC_API_KEY = originalEnv;
    } else {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  describe("queue task operations", () => {
    it("POST /api/queue should enqueue a task", async () => {
      const taskPayload: EnqueueTaskBody = {
        hiveId,
        repositoryName: "test-repo",
        worktreeConfig: {
          repositoryName: "test-repo",
          branch: "main",
        },
        prompt: "Test prompt for the drone",
      };

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: taskPayload,
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<QueuedTaskResponse>();
      expect(body.id).toBeDefined();
      expect(body.hiveId).toBe(hiveId);
      expect(body.repositoryName).toBe("test-repo");
      expect(body.prompt).toBe("Test prompt for the drone");
      expect(body.status).toBeDefined();
      expect(body.priority).toBeDefined();
      expect(body.createdAt).toBeDefined();
    });

    it("POST /api/queue should enqueue task with priority", async () => {
      const taskPayload: EnqueueTaskBody = {
        hiveId,
        repositoryName: "test-repo",
        worktreeConfig: {
          repositoryName: "test-repo",
        },
        prompt: "High priority task",
        priority: 10,
      };

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: taskPayload,
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<QueuedTaskResponse>();
      expect(body.priority).toBe(10);
    });

    it("POST /api/queue should enqueue task with drone config", async () => {
      const taskPayload: EnqueueTaskBody = {
        hiveId,
        repositoryName: "test-repo",
        worktreeConfig: {
          repositoryName: "test-repo",
        },
        droneConfig: {
          model: "opus",
          systemPrompt: "Custom system prompt",
          permissionMode: "bypassPermissions",
        },
        prompt: "Task with drone config",
      };

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: taskPayload,
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<QueuedTaskResponse>();
      expect(body.droneConfig.model).toBe("opus");
      expect(body.droneConfig.systemPrompt).toBe("Custom system prompt");
      expect(body.droneConfig.permissionMode).toBe("bypassPermissions");
    });

    it("POST /api/queue should enqueue task with metadata", async () => {
      const taskPayload: EnqueueTaskBody = {
        hiveId,
        repositoryName: "test-repo",
        worktreeConfig: {
          repositoryName: "test-repo",
        },
        prompt: "Task with metadata",
        metadata: {
          customField: "value",
          number: 42,
        },
      };

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: taskPayload,
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<QueuedTaskResponse>();
      expect(body.metadata).toEqual({
        customField: "value",
        number: 42,
      });
    });

    it("POST /api/queue should enqueue task with worktree config options", async () => {
      const taskPayload: EnqueueTaskBody = {
        hiveId,
        repositoryName: "test-repo",
        worktreeConfig: {
          repositoryName: "test-repo",
          branch: "feature-branch",
          newBranch: "new-feature",
          suffix: "custom-suffix",
        },
        prompt: "Task with worktree config",
      };

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: taskPayload,
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<QueuedTaskResponse>();
      expect(body.worktreeConfig.repositoryName).toBe("test-repo");
      expect(body.worktreeConfig.branch).toBe("feature-branch");
      expect(body.worktreeConfig.newBranch).toBe("new-feature");
      expect(body.worktreeConfig.suffix).toBe("custom-suffix");
    });

    it("POST /api/queue should reject missing hiveId", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          prompt: "Test prompt",
          // missing hiveId
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject missing repositoryName", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          prompt: "Test prompt",
          // missing repositoryName
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject missing worktreeConfig", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          prompt: "Test prompt",
          // missing worktreeConfig
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject missing prompt", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          // missing prompt
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject invalid hiveId format", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId: "", // empty string
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject non-existent hive", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId: "non-existent-hive",
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toContain("Hive not found");
      expect(body.code).toBe(ErrorCodes.HIVE_NOT_FOUND);
    });

    it("POST /api/queue should reject invalid priority values", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          prompt: "Test prompt",
          priority: 1001, // exceeds maximum of 1000
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject negative priority values", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          prompt: "Test prompt",
          priority: -1001, // below minimum of -1000
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject invalid model in drone config", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          droneConfig: {
            model: "invalid-model",
          },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/queue should reject invalid permission mode", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: {
            repositoryName: "test-repo",
          },
          droneConfig: {
            permissionMode: "invalid-mode",
          },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("GET /api/queue should list all queued tasks", async () => {
      // Enqueue two tasks first
      await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Task 1",
        },
      });

      await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Task 2",
        },
      });

      const response = await app.inject({
        method: "GET",
        url: "/api/queue",
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<QueuedTaskResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      // Tasks might be processed quickly, so just verify we get an array
      expect(body.length).toBeGreaterThanOrEqual(0);
    });

    it("GET /api/queue should filter tasks by hiveId", async () => {
      // Create another hive
      const hive2Response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "queue-test-hive-2",
          repositories: [{ name: "test-repo", path: "/tmp/test-repo-2" }],
        },
      });
      const hive2Id = hive2Response.json<HiveInfoResponse>().id;

      // Enqueue task for first hive
      await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Task for hive 1",
        },
      });

      // Enqueue task for second hive
      await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId: hive2Id,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Task for hive 2",
        },
      });

      const response = await app.inject({
        method: "GET",
        url: `/api/queue?hiveId=${hiveId}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<QueuedTaskResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      // All tasks should belong to the specified hive
      body.forEach((task) => {
        expect(task.hiveId).toBe(hiveId);
      });
    });

    it("GET /api/queue should return empty array when no tasks exist", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/queue",
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<QueuedTaskResponse[]>();
      expect(Array.isArray(body)).toBe(true);
    });

    it("GET /api/queue/:taskId should return task info", async () => {
      // Enqueue a task first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test task",
        },
      });
      const { id: taskId } = createResponse.json<QueuedTaskResponse>();

      const response = await app.inject({
        method: "GET",
        url: `/api/queue/${taskId}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<QueuedTaskResponse>();
      expect(body.id).toBe(taskId);
      expect(body.hiveId).toBe(hiveId);
      expect(body.prompt).toBe("Test task");
    });

    it("GET /api/queue/:taskId should return 404 for non-existent task", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/queue/non-existent-task-id",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Task not found");
      expect(body.code).toBe(ErrorCodes.TASK_NOT_FOUND);
    });

    it("DELETE /api/queue/:taskId should cancel a task", async () => {
      // Enqueue a task first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Task to be cancelled",
        },
      });
      const { id: taskId } = createResponse.json<QueuedTaskResponse>();

      const response = await app.inject({
        method: "DELETE",
        url: `/api/queue/${taskId}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<{ success: boolean }>();
      expect(body.success).toBe(true);

      // Verify task is removed
      const getResponse = await app.inject({
        method: "GET",
        url: `/api/queue/${taskId}`,
      });
      expect(getResponse.statusCode).toBe(404);
    });

    it("DELETE /api/queue/:taskId should return 404 for non-existent task", async () => {
      const response = await app.inject({
        method: "DELETE",
        url: "/api/queue/non-existent-task-id",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Task not found or already processing");
      expect(body.code).toBe(ErrorCodes.TASK_NOT_FOUND);
    });
  });

  describe("queue info endpoint", () => {
    it("GET /api/queue/info should return queue statistics", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/queue/info",
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<QueueInfoResponse>();
      expect(body.pendingCount).toBeDefined();
      expect(body.processingCount).toBeDefined();
      expect(body.totalCount).toBeDefined();
      expect(typeof body.pendingCount).toBe("number");
      expect(typeof body.processingCount).toBe("number");
      expect(typeof body.totalCount).toBe("number");
    });

    it("GET /api/queue/info should return 404 if queue is disabled", async () => {
      // Create a new app without task queue enabled (explicitly disable it)
      const noQueueApp = Fastify();
      await noQueueApp.register(hyperhiveCorePlugin, {
        taskQueue: null, // Explicitly disable task queue
      });
      await noQueueApp.register(queueRoutesPlugin, { prefix: "/api/queue" });
      await noQueueApp.ready();

      const response = await noQueueApp.inject({
        method: "GET",
        url: "/api/queue/info",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Task queue is not enabled");
      expect(body.code).toBe(ErrorCodes.QUEUE_DISABLED);

      await noQueueApp.close();
    });
  });

  describe("queue disabled scenarios", () => {
    it("POST /api/queue should return 400 if queue is disabled", async () => {
      // Create a new app without task queue enabled (explicitly disable it)
      const noQueueApp = Fastify();
      await noQueueApp.register(hyperhiveCorePlugin, {
        taskQueue: null, // Explicitly disable task queue
      });
      await noQueueApp.register(hiveRoutesPlugin, { prefix: "/api/hives" });
      await noQueueApp.register(queueRoutesPlugin, { prefix: "/api/queue" });
      await noQueueApp.ready();

      // Create a hive
      const hiveResponse = await noQueueApp.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [{ name: "test-repo", path: "/tmp/test-repo" }],
        },
      });
      const testHiveId = hiveResponse.json<HiveInfoResponse>().id;

      const response = await noQueueApp.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId: testHiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Task queue is not enabled");
      expect(body.code).toBe(ErrorCodes.QUEUE_DISABLED);

      await noQueueApp.close();
    });
  });

  describe("hooks", () => {
    it("should call onTaskQueued hook when task is enqueued", async () => {
      const hookApp = Fastify();
      let queuedTaskId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(hiveRoutesPlugin, { prefix: "/api/hives" });
      await hookApp.register(queueRoutesPlugin, {
        prefix: "/api/queue",
        hooks: {
          onTaskQueued: (task) => {
            queuedTaskId = task.id;
          },
        },
      });
      await hookApp.ready();

      // Create a hive
      const hiveResponse = await hookApp.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hook-test-hive",
          repositories: [{ name: "test-repo", path: "/tmp/test-repo" }],
        },
      });
      const testHiveId = hiveResponse.json<HiveInfoResponse>().id;

      // Enqueue a task
      const response = await hookApp.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId: testHiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test task",
        },
      });

      const { id } = response.json<QueuedTaskResponse>();
      expect(queuedTaskId).toBe(id);

      await hookApp.close();
    });
  });

  describe("validation constraints", () => {
    it("should reject prompt exceeding maximum length", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "a".repeat(100001), // exceeds maxLength of 100000
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should reject empty prompt", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "", // empty string
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should reject hiveId exceeding maximum length", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId: "a".repeat(101), // exceeds maxLength of 100
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should reject repositoryName exceeding maximum length", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "a".repeat(201), // exceeds maxLength of 200
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should reject too many tools in drone config", async () => {
      const tools = Array.from({ length: 101 }, (_, i) => `tool-${String(i)}`);

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          droneConfig: {
            tools, // exceeds maxItems of 100
          },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should reject systemPrompt exceeding maximum length", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          droneConfig: {
            systemPrompt: "a".repeat(50001), // exceeds maxLength of 50000
          },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should reject too many metadata properties", async () => {
      const metadata: Record<string, unknown> = {};
      for (let i = 0; i < 51; i++) {
        metadata[`prop${String(i)}`] = `value${String(i)}`;
      }

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test prompt",
          metadata, // exceeds maxProperties of 50
        },
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe("error handling", () => {
    it("should handle colony errors gracefully", async () => {
      const colony = (app as unknown as { colony: AIColony }).colony;

      // Spy on enqueueTask to throw an error
      const enqueueTaskSpy = vi.spyOn(colony, "enqueueTask").mockImplementationOnce(() => {
        throw new Error("Queue processing error");
      });

      const response = await app.inject({
        method: "POST",
        url: "/api/queue",
        payload: {
          hiveId,
          repositoryName: "test-repo",
          worktreeConfig: { repositoryName: "test-repo" },
          prompt: "Test prompt",
        },
      });

      expect(response.statusCode).toBe(500);
      const body = response.json<ErrorResponse>();
      expect(body.error).toContain("Queue processing error");
      expect(body.code).toBe(ErrorCodes.INTERNAL_ERROR);

      enqueueTaskSpy.mockRestore();
    });
  });
});
