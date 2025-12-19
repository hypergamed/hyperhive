import { describe, it, expect, beforeEach, vi } from "vitest";
import { InMemoryTaskQueue } from "../../src/queue";
import type { QueuedTaskConfig } from "../../src/queue/types";

describe("InMemoryTaskQueue", () => {
  let queue: InMemoryTaskQueue;

  beforeEach(() => {
    queue = new InMemoryTaskQueue();
  });

  const createTaskConfig = (overrides?: Partial<QueuedTaskConfig>): QueuedTaskConfig => ({
    hiveId: "test-hive",
    repositoryName: "main",
    worktreeConfig: { repositoryName: "main", newBranch: "feature-1" },
    droneConfig: { model: "sonnet" },
    prompt: "Do something",
    ...overrides,
  });

  describe("enqueue", () => {
    it("should add a task to the queue", async () => {
      const config = createTaskConfig();
      const taskId = await queue.enqueue(config);

      expect(taskId).toBeDefined();
      expect(taskId).toMatch(/^task_/);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.hiveId).toBe("test-hive");
      expect(tasks[0]?.status).toBe("pending");
    });

    it("should emit task:queued event", async () => {
      const listener = vi.fn();
      queue.on("task:queued", listener);

      const config = createTaskConfig();
      await queue.enqueue(config);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({
          hiveId: "test-hive",
          status: "pending",
        })
      );
    });

    it("should reject when queue is full", async () => {
      const limitedQueue = new InMemoryTaskQueue({ maxSize: 2 });

      await limitedQueue.enqueue(createTaskConfig());
      await limitedQueue.enqueue(createTaskConfig({ prompt: "Task 2" }));

      await expect(limitedQueue.enqueue(createTaskConfig({ prompt: "Task 3" }))).rejects.toThrow(
        "Queue is full"
      );
    });

    it("should use default priority of 0", async () => {
      await queue.enqueue(createTaskConfig());

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.priority).toBe(0);
    });

    it("should use custom priority", async () => {
      await queue.enqueue(createTaskConfig({ priority: 10 }));

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.priority).toBe(10);
    });

    it("should preserve metadata", async () => {
      await queue.enqueue(createTaskConfig({ metadata: { customField: "value" } }));

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.metadata).toEqual({ customField: "value" });
    });
  });

  describe("dequeue", () => {
    it("should return and remove the first pending task", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));

      const task = await queue.dequeue("test-hive", "main");

      expect(task?.prompt).toBe("Task 1");
      const remaining = await queue.getQueuedTasks();
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.prompt).toBe("Task 2");
    });

    it("should return undefined for empty queue", async () => {
      const task = await queue.dequeue("test-hive", "main");
      expect(task).toBeUndefined();
    });

    it("should emit task:dequeued event", async () => {
      const listener = vi.fn();
      queue.on("task:dequeued", listener);

      const taskId = await queue.enqueue(createTaskConfig());
      await queue.dequeue("test-hive", "main");

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(taskId, "test-hive");
    });

    it("should only dequeue from matching hive/repo", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b" }));

      const task = await queue.dequeue("hive-a", "main");
      expect(task?.hiveId).toBe("hive-a");

      const remaining = await queue.getQueuedTasks();
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.hiveId).toBe("hive-b");
    });
  });

  describe("peek", () => {
    it("should return the first pending task without removing it", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));

      const peeked = await queue.peek("test-hive", "main");
      const tasks = await queue.getQueuedTasks();

      expect(peeked?.prompt).toBe("Task 1");
      expect(tasks).toHaveLength(1);
    });

    it("should return undefined for empty queue", async () => {
      const task = await queue.peek("test-hive", "main");
      expect(task).toBeUndefined();
    });
  });

  describe("remove", () => {
    it("should remove a specific task", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));

      const removed = await queue.remove(taskId);

      expect(removed).toBe(true);
      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.prompt).toBe("Task 2");
    });

    it("should return false for non-existent task", async () => {
      const removed = await queue.remove("non-existent");
      expect(removed).toBe(false);
    });

    it("should emit task:cancelled event", async () => {
      const listener = vi.fn();
      queue.on("task:cancelled", listener);

      const taskId = await queue.enqueue(createTaskConfig());
      await queue.remove(taskId);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(taskId);
    });
  });

  describe("getQueuedTasks", () => {
    it("should return all tasks", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b" }));

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(2);
    });

    it("should filter by hiveId", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b" }));

      const tasks = await queue.getQueuedTasks("hive-a");
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.hiveId).toBe("hive-a");
    });

    it("should sort by priority (descending) then by createdAt", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Low", priority: 1 }));
      await queue.enqueue(createTaskConfig({ prompt: "High", priority: 10 }));
      await queue.enqueue(createTaskConfig({ prompt: "Medium", priority: 5 }));

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.prompt).toBe("High");
      expect(tasks[1]?.prompt).toBe("Medium");
      expect(tasks[2]?.prompt).toBe("Low");
    });
  });

  describe("getQueueInfo", () => {
    it("should return correct counts", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));

      const info = await queue.getQueueInfo();

      expect(info.pendingCount).toBe(2);
      expect(info.processingCount).toBe(0);
      expect(info.totalCount).toBe(2);
    });

    it("should count processing tasks correctly", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const info = await queue.getQueueInfo();

      expect(info.pendingCount).toBe(0);
      expect(info.processingCount).toBe(1);
      expect(info.totalCount).toBe(1);
    });
  });

  describe("clear", () => {
    it("should clear all tasks", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b" }));

      await queue.clear();

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should clear only tasks for specific hive", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b" }));

      await queue.clear("hive-a");

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.hiveId).toBe("hive-b");
    });
  });

  describe("markProcessing", () => {
    it("should mark a pending task as processing", async () => {
      const taskId = await queue.enqueue(createTaskConfig());

      const result = await queue.markProcessing(taskId);

      expect(result).toBe(true);
      const info = await queue.getQueueInfo();
      expect(info.processingCount).toBe(1);
    });

    it("should emit task:processing event", async () => {
      const listener = vi.fn();
      queue.on("task:processing", listener);

      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(taskId);
    });

    it("should return false for non-existent task", async () => {
      const result = await queue.markProcessing("non-existent");
      expect(result).toBe(false);
    });

    it("should return false if task is not pending", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      // Try to mark again
      const result = await queue.markProcessing(taskId);
      expect(result).toBe(false);
    });
  });

  describe("markCompleted", () => {
    it("should mark a task as completed and remove it", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const result = await queue.markCompleted(taskId);

      expect(result).toBe(true);
      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should emit task:completed event", async () => {
      const listener = vi.fn();
      queue.on("task:completed", listener);

      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);
      await queue.markCompleted(taskId);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(taskId);
    });
  });

  describe("markFailed", () => {
    it("should mark a task as failed and remove it", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const error = new Error("Test error");
      const result = await queue.markFailed(taskId, error);

      expect(result).toBe(true);
      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should emit task:failed event", async () => {
      const listener = vi.fn();
      queue.on("task:failed", listener);

      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);
      const error = new Error("Test error");
      await queue.markFailed(taskId, error);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(taskId, error);
    });
  });

  describe("priority ordering", () => {
    it("should dequeue higher priority tasks first", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Low", priority: 1 }));
      await queue.enqueue(createTaskConfig({ prompt: "High", priority: 10 }));

      const task = await queue.dequeue("test-hive", "main");
      expect(task?.prompt).toBe("High");
    });

    it("should maintain FIFO order for same priority", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "First", priority: 5 }));
      await queue.enqueue(createTaskConfig({ prompt: "Second", priority: 5 }));

      const first = await queue.dequeue("test-hive", "main");
      const second = await queue.dequeue("test-hive", "main");

      expect(first?.prompt).toBe("First");
      expect(second?.prompt).toBe("Second");
    });
  });

  describe("debug methods", () => {
    it("getQueueCount should return number of unique queues", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a", repositoryName: "repo-1" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a", repositoryName: "repo-2" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b", repositoryName: "repo-1" }));

      expect(queue.getQueueCount()).toBe(3);
    });

    it("getQueueKeys should return all queue keys", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a", repositoryName: "repo-1" }));
      await queue.enqueue(createTaskConfig({ hiveId: "hive-b", repositoryName: "repo-2" }));

      const keys = queue.getQueueKeys();
      expect(keys).toContain("hive-a:repo-1");
      expect(keys).toContain("hive-b:repo-2");
    });
  });
});
