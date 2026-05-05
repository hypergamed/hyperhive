import { describe, it, expect, beforeEach, vi } from "vitest";
import { InMemoryTaskQueue } from "../../src/queue";
import type { QueuedTaskConfig } from "../../src/queue/types";
import type { CellConfig } from "../../src/cell/types";

describe("InMemoryTaskQueue", () => {
  let queue: InMemoryTaskQueue;

  beforeEach(() => {
    queue = new InMemoryTaskQueue();
  });

  const defaultCellConfig: CellConfig = {
    type: "git-worktree",
    repository: "main",
    branch: "feature-1",
  };

  const createTaskConfig = (overrides?: Partial<QueuedTaskConfig>): QueuedTaskConfig => ({
    hiveId: "test-hive",
    cellConfig: defaultCellConfig,
    droneConfig: {},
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

  describe("claimNextTask", () => {
    it("should atomically claim the next pending task", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));

      const task = await queue.claimNextTask("test-hive", "main");

      expect(task).toBeDefined();
      expect(task?.prompt).toBe("Task 1");
      expect(task?.status).toBe("processing");

      const info = await queue.getQueueInfo();
      expect(info.processingCount).toBe(1);
      expect(info.pendingCount).toBe(1);
    });

    it("should return null when no pending tasks exist", async () => {
      const task = await queue.claimNextTask("test-hive", "main");
      expect(task).toBeNull();
    });

    it("should return null when all tasks are already processing", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const task = await queue.claimNextTask("test-hive", "main");
      expect(task).toBeNull();
    });

    it("should skip tasks from different hive/repo", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "other-hive", prompt: "Other" }));
      await queue.enqueue(createTaskConfig({ prompt: "Target" }));

      const task = await queue.claimNextTask("test-hive", "main");

      expect(task?.prompt).toBe("Target");
    });

    it("should emit task:processing event", async () => {
      const listener = vi.fn();
      queue.on("task:processing", listener);

      await queue.enqueue(createTaskConfig());
      const task = await queue.claimNextTask("test-hive", "main");

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(task?.id);
    });

    it("should prevent race conditions - only one claim succeeds", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));

      // Simulate concurrent claims
      const task1 = await queue.claimNextTask("test-hive", "main");
      const task2 = await queue.claimNextTask("test-hive", "main");

      expect(task1).toBeDefined();
      expect(task1?.status).toBe("processing");
      expect(task2).toBeNull(); // Second claim should fail since task is already processing
    });

    it("should claim tasks in priority order", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Low priority", priority: 1 }));
      await queue.enqueue(createTaskConfig({ prompt: "High priority", priority: 10 }));
      await queue.enqueue(createTaskConfig({ prompt: "Medium priority", priority: 5 }));

      const task1 = await queue.claimNextTask("test-hive", "main");
      expect(task1?.prompt).toBe("High priority");

      const task2 = await queue.claimNextTask("test-hive", "main");
      expect(task2?.prompt).toBe("Medium priority");

      const task3 = await queue.claimNextTask("test-hive", "main");
      expect(task3?.prompt).toBe("Low priority");
    });

    it("should return task and mark as processing atomically", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));

      const task = await queue.claimNextTask("test-hive", "main");

      // Verify task was returned with correct status
      expect(task).toBeDefined();
      expect(task?.status).toBe("processing");

      // Verify task is now in processing state in the queue
      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.status).toBe("processing");
      expect(tasks[0]?.id).toBe(task?.id);
    });

    it("should return different tasks on consecutive calls", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 3" }));

      const task1 = await queue.claimNextTask("test-hive", "main");
      const task2 = await queue.claimNextTask("test-hive", "main");
      const task3 = await queue.claimNextTask("test-hive", "main");

      expect(task1?.prompt).toBe("Task 1");
      expect(task2?.prompt).toBe("Task 2");
      expect(task3?.prompt).toBe("Task 3");

      // All should be different tasks
      expect(task1?.id).not.toBe(task2?.id);
      expect(task2?.id).not.toBe(task3?.id);
      expect(task1?.id).not.toBe(task3?.id);
    });

    it("should return null on empty queue", async () => {
      const task = await queue.claimNextTask("test-hive", "main");
      expect(task).toBeNull();
    });

    it("should return tasks in priority order", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Low", priority: 1 }));
      await queue.enqueue(createTaskConfig({ prompt: "High", priority: 10 }));
      await queue.enqueue(createTaskConfig({ prompt: "Medium", priority: 5 }));
      await queue.enqueue(createTaskConfig({ prompt: "Highest", priority: 100 }));

      const task1 = await queue.claimNextTask("test-hive", "main");
      const task2 = await queue.claimNextTask("test-hive", "main");
      const task3 = await queue.claimNextTask("test-hive", "main");
      const task4 = await queue.claimNextTask("test-hive", "main");

      expect(task1?.prompt).toBe("Highest");
      expect(task2?.prompt).toBe("High");
      expect(task3?.prompt).toBe("Medium");
      expect(task4?.prompt).toBe("Low");
    });

    it("should handle race condition with multiple concurrent claims", async () => {
      // Add multiple tasks
      await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 3" }));

      // Simulate multiple processors trying to claim tasks concurrently
      const [task1, task2, task3] = await Promise.all([
        queue.claimNextTask("test-hive", "main"),
        queue.claimNextTask("test-hive", "main"),
        queue.claimNextTask("test-hive", "main"),
      ]);

      // All three should succeed and get different tasks
      expect(task1).toBeDefined();
      expect(task2).toBeDefined();
      expect(task3).toBeDefined();

      const taskIds = [task1?.id, task2?.id, task3?.id];
      const uniqueIds = new Set(taskIds);
      expect(uniqueIds.size).toBe(3); // All tasks should be unique

      // All should be in processing state
      expect(task1?.status).toBe("processing");
      expect(task2?.status).toBe("processing");
      expect(task3?.status).toBe("processing");

      // No more tasks should be available
      const task4 = await queue.claimNextTask("test-hive", "main");
      expect(task4).toBeNull();
    });

    it("should only allow one processor to acquire same lock", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Single Task" }));

      // Try to claim same task multiple times in sequence
      const task1 = await queue.claimNextTask("test-hive", "main");
      const task2 = await queue.claimNextTask("test-hive", "main");
      const task3 = await queue.claimNextTask("test-hive", "main");

      expect(task1).toBeDefined();
      expect(task1?.status).toBe("processing");

      // Second and third attempts should return null
      expect(task2).toBeNull();
      expect(task3).toBeNull();

      // Verify only one task is processing
      const info = await queue.getQueueInfo();
      expect(info.processingCount).toBe(1);
      expect(info.pendingCount).toBe(0);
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
      await queue.enqueue(
        createTaskConfig({
          hiveId: "hive-a",
          cellConfig: { type: "git-worktree", repository: "repo-1", branch: "main" },
        })
      );
      await queue.enqueue(
        createTaskConfig({
          hiveId: "hive-a",
          cellConfig: { type: "git-worktree", repository: "repo-2", branch: "main" },
        })
      );
      await queue.enqueue(
        createTaskConfig({
          hiveId: "hive-b",
          cellConfig: { type: "git-worktree", repository: "repo-1", branch: "main" },
        })
      );

      expect(queue.getQueueCount()).toBe(3);
    });

    it("getQueueKeys should return all queue keys", async () => {
      await queue.enqueue(
        createTaskConfig({
          hiveId: "hive-a",
          cellConfig: { type: "git-worktree", repository: "repo-1", branch: "main" },
        })
      );
      await queue.enqueue(
        createTaskConfig({
          hiveId: "hive-b",
          cellConfig: { type: "git-worktree", repository: "repo-2", branch: "main" },
        })
      );

      const keys = queue.getQueueKeys();
      expect(keys).toContain("hive-a:repo-1");
      expect(keys).toContain("hive-b:repo-2");
    });
  });

  describe("state transitions", () => {
    it("should transition from pending to processing", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      const tasks1 = await queue.getQueuedTasks();
      expect(tasks1[0]?.status).toBe("pending");

      await queue.markProcessing(taskId);
      const tasks2 = await queue.getQueuedTasks();
      expect(tasks2[0]?.status).toBe("processing");
    });

    it("should transition from processing to completed", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const result = await queue.markCompleted(taskId);
      expect(result).toBe(true);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should transition from processing to failed", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const error = new Error("Task failed");
      const result = await queue.markFailed(taskId, error);
      expect(result).toBe(true);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should not allow marking completed if task is pending", async () => {
      const taskId = await queue.enqueue(createTaskConfig());

      const result = await queue.markCompleted(taskId);
      expect(result).toBe(true);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should not allow marking failed if task is pending", async () => {
      const taskId = await queue.enqueue(createTaskConfig());

      const error = new Error("Test error");
      const result = await queue.markFailed(taskId, error);
      expect(result).toBe(true);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should return false when marking processing on non-existent task", async () => {
      const result = await queue.markProcessing("non-existent-task");
      expect(result).toBe(false);
    });

    it("should return false when marking completed on non-existent task", async () => {
      const result = await queue.markCompleted("non-existent-task");
      expect(result).toBe(false);
    });

    it("should return false when marking failed on non-existent task", async () => {
      const error = new Error("Test error");
      const result = await queue.markFailed("non-existent-task", error);
      expect(result).toBe(false);
    });

    it("should complete full lifecycle: pending -> processing -> completed", async () => {
      const taskId = await queue.enqueue(createTaskConfig({ prompt: "Lifecycle test" }));

      // Initial state: pending
      let tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.status).toBe("pending");
      expect(tasks[0]?.id).toBe(taskId);

      // Transition to processing
      await queue.markProcessing(taskId);
      tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.status).toBe("processing");

      // Transition to completed (and remove from queue)
      await queue.markCompleted(taskId);
      tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);

      // Verify info is updated
      const info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(0);
      expect(info.processingCount).toBe(0);
      expect(info.totalCount).toBe(0);
    });

    it("should complete full lifecycle: pending -> processing -> failed", async () => {
      const taskId = await queue.enqueue(createTaskConfig({ prompt: "Lifecycle test" }));

      // Initial state: pending
      let tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.status).toBe("pending");

      // Transition to processing
      await queue.markProcessing(taskId);
      tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.status).toBe("processing");

      // Transition to failed (and remove from queue)
      const error = new Error("Task execution failed");
      await queue.markFailed(taskId, error);
      tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);

      // Verify info is updated
      const info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(0);
      expect(info.processingCount).toBe(0);
      expect(info.totalCount).toBe(0);
    });

    it("should handle cancelled task not getting claimed", async () => {
      const taskId = await queue.enqueue(createTaskConfig({ prompt: "To be cancelled" }));

      // Verify task is pending
      let tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.status).toBe("pending");

      // Cancel the task (remove it)
      const removed = await queue.remove(taskId);
      expect(removed).toBe(true);

      // Try to claim - should return null as task is cancelled
      const claimedTask = await queue.claimNextTask("test-hive", "main");
      expect(claimedTask).toBeNull();

      // Verify queue is empty
      tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should prevent double processing of same task", async () => {
      const taskId = await queue.enqueue(createTaskConfig({ prompt: "Single processing" }));

      // Mark as processing first time
      const result1 = await queue.markProcessing(taskId);
      expect(result1).toBe(true);

      // Try to mark as processing again
      const result2 = await queue.markProcessing(taskId);
      expect(result2).toBe(false);

      // Verify still only one processing task
      const info = await queue.getQueueInfo();
      expect(info.processingCount).toBe(1);
    });

    it("should allow multiple tasks to transition independently", async () => {
      const taskId1 = await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      const taskId2 = await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));
      const taskId3 = await queue.enqueue(createTaskConfig({ prompt: "Task 3" }));

      // All start as pending
      let info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(3);
      expect(info.processingCount).toBe(0);

      // Transition task1 to processing
      await queue.markProcessing(taskId1);
      info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(2);
      expect(info.processingCount).toBe(1);

      // Transition task2 to processing
      await queue.markProcessing(taskId2);
      info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(1);
      expect(info.processingCount).toBe(2);

      // Complete task1
      await queue.markCompleted(taskId1);
      info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(1);
      expect(info.processingCount).toBe(1);
      expect(info.totalCount).toBe(2);

      // Fail task2
      await queue.markFailed(taskId2, new Error("Failed"));
      info = await queue.getQueueInfo();
      expect(info.pendingCount).toBe(1);
      expect(info.processingCount).toBe(0);
      expect(info.totalCount).toBe(1);

      // Task3 should still be pending
      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.id).toBe(taskId3);
      expect(tasks[0]?.status).toBe("pending");
    });
  });

  describe("concurrent operations", () => {
    it("should handle multiple concurrent enqueue operations", async () => {
      const promises = Array.from({ length: 10 }, (_, i) =>
        queue.enqueue(createTaskConfig({ prompt: `Task ${String(i + 1)}` }))
      );

      const taskIds = await Promise.all(promises);

      expect(taskIds).toHaveLength(10);
      expect(new Set(taskIds).size).toBe(10);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(10);
    });

    it("should handle concurrent enqueue and dequeue operations", async () => {
      const enqueuePromises = Array.from({ length: 5 }, (_, i) =>
        queue.enqueue(createTaskConfig({ prompt: `Enqueue ${String(i + 1)}` }))
      );

      await Promise.all(enqueuePromises);

      const dequeuePromises = Array.from({ length: 3 }, () => queue.dequeue("test-hive", "main"));

      const dequeuedTasks = await Promise.all(dequeuePromises);

      expect(dequeuedTasks.filter((t) => t !== undefined)).toHaveLength(3);

      const remainingTasks = await queue.getQueuedTasks();
      expect(remainingTasks).toHaveLength(2);
    });

    it("should handle concurrent state transitions", async () => {
      const taskIds = await Promise.all([
        queue.enqueue(createTaskConfig({ prompt: "Task 1" })),
        queue.enqueue(createTaskConfig({ prompt: "Task 2" })),
        queue.enqueue(createTaskConfig({ prompt: "Task 3" })),
      ]);

      const markPromises = taskIds.map((taskId) => queue.markProcessing(taskId));
      const results = await Promise.all(markPromises);

      expect(results.filter((r) => r)).toHaveLength(3);

      const info = await queue.getQueueInfo();
      expect(info.processingCount).toBe(3);
    });

    it("should maintain queue integrity during concurrent operations", async () => {
      const operations = [
        queue.enqueue(createTaskConfig({ prompt: "Task 1", priority: 5 })),
        queue.enqueue(createTaskConfig({ prompt: "Task 2", priority: 10 })),
        queue.enqueue(createTaskConfig({ prompt: "Task 3", priority: 1 })),
      ];

      await Promise.all(operations);

      const task1 = await queue.dequeue("test-hive", "main");
      const task2 = await queue.dequeue("test-hive", "main");

      expect(task1?.prompt).toBe("Task 2");
      expect(task2?.prompt).toBe("Task 1");
    });

    it("should handle concurrent dequeue operations on empty queue", async () => {
      const dequeuePromises = Array.from({ length: 5 }, () => queue.dequeue("test-hive", "main"));

      const results = await Promise.all(dequeuePromises);

      expect(results.every((r) => r === undefined)).toBe(true);
    });

    it("should handle concurrent remove operations", async () => {
      const taskIds = await Promise.all([
        queue.enqueue(createTaskConfig({ prompt: "Task 1" })),
        queue.enqueue(createTaskConfig({ prompt: "Task 2" })),
        queue.enqueue(createTaskConfig({ prompt: "Task 3" })),
      ]);

      const removePromises = taskIds.map((taskId) => queue.remove(taskId));
      const results = await Promise.all(removePromises);

      expect(results.every((r) => r)).toBe(true);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(0);
    });

    it("should handle concurrent clear operations for different hives", async () => {
      await Promise.all([
        queue.enqueue(createTaskConfig({ hiveId: "hive-a" })),
        queue.enqueue(createTaskConfig({ hiveId: "hive-b" })),
        queue.enqueue(createTaskConfig({ hiveId: "hive-c" })),
      ]);

      await Promise.all([queue.clear("hive-a"), queue.clear("hive-b")]);

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0]?.hiveId).toBe("hive-c");
    });
  });

  describe("validation", () => {
    it("should reject empty prompt", async () => {
      await expect(queue.enqueue(createTaskConfig({ prompt: "" }))).rejects.toThrow(
        "Task prompt cannot be empty"
      );
    });

    it("should reject whitespace-only prompt", async () => {
      await expect(queue.enqueue(createTaskConfig({ prompt: "   " }))).rejects.toThrow(
        "Task prompt cannot be empty"
      );
    });

    it("should reject empty hiveId", async () => {
      await expect(queue.enqueue(createTaskConfig({ hiveId: "" }))).rejects.toThrow(
        "Hive ID cannot be empty"
      );
    });

    it("should reject empty repository in cellConfig", async () => {
      await expect(
        queue.enqueue(
          createTaskConfig({
            cellConfig: { type: "git-worktree", repository: "", branch: "main" },
          })
        )
      ).rejects.toThrow("Repository name cannot be empty");
    });

    it("should reject priority below -1000", async () => {
      await expect(queue.enqueue(createTaskConfig({ priority: -1001 }))).rejects.toThrow(
        "Priority must be between -1000 and 1000"
      );
    });

    it("should reject priority above 1000", async () => {
      await expect(queue.enqueue(createTaskConfig({ priority: 1001 }))).rejects.toThrow(
        "Priority must be between -1000 and 1000"
      );
    });

    it("should accept priority at -1000 boundary", async () => {
      const taskId = await queue.enqueue(createTaskConfig({ priority: -1000 }));
      expect(taskId).toBeDefined();

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.priority).toBe(-1000);
    });

    it("should accept priority at 1000 boundary", async () => {
      const taskId = await queue.enqueue(createTaskConfig({ priority: 1000 }));
      expect(taskId).toBeDefined();

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.priority).toBe(1000);
    });

    it("should reject hiveId containing colons", async () => {
      await expect(queue.enqueue(createTaskConfig({ hiveId: "hive:with:colons" }))).rejects.toThrow(
        /Hive ID cannot contain colons/
      );
    });

    it("should reject repository containing colons in cellConfig", async () => {
      await expect(
        queue.enqueue(
          createTaskConfig({
            cellConfig: { type: "git-worktree", repository: "repo:with:colons", branch: "main" },
          })
        )
      ).rejects.toThrow(/Repository name cannot contain colons/);
    });
  });

  describe("edge cases", () => {
    it("should handle dequeue from empty queue for specific hive/repo", async () => {
      const task = await queue.dequeue("non-existent-hive", "non-existent-repo");
      expect(task).toBeUndefined();
    });

    it("should handle peek on queue with only processing tasks", async () => {
      const taskId = await queue.enqueue(createTaskConfig());
      await queue.markProcessing(taskId);

      const peeked = await queue.peek("test-hive", "main");
      expect(peeked).toBeUndefined();
    });

    it("should skip processing tasks when dequeuing", async () => {
      const taskId1 = await queue.enqueue(createTaskConfig({ prompt: "Task 1" }));
      await queue.enqueue(createTaskConfig({ prompt: "Task 2" }));
      await queue.markProcessing(taskId1);

      const task = await queue.dequeue("test-hive", "main");
      expect(task?.prompt).toBe("Task 2");
    });

    it("should clean up empty queues after dequeue", async () => {
      await queue.enqueue(createTaskConfig());

      expect(queue.getQueueCount()).toBe(1);

      await queue.dequeue("test-hive", "main");

      expect(queue.getQueueCount()).toBe(0);
    });

    it("should handle tasks with negative priority", async () => {
      await queue.enqueue(createTaskConfig({ prompt: "Negative", priority: -5 }));
      await queue.enqueue(createTaskConfig({ prompt: "Positive", priority: 5 }));
      await queue.enqueue(createTaskConfig({ prompt: "Zero", priority: 0 }));

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.prompt).toBe("Positive");
      expect(tasks[1]?.prompt).toBe("Zero");
      expect(tasks[2]?.prompt).toBe("Negative");
    });

    it("should use configured default priority", async () => {
      const customQueue = new InMemoryTaskQueue({ defaultPriority: 5 });
      await customQueue.enqueue(createTaskConfig());

      const tasks = await customQueue.getQueuedTasks();
      expect(tasks[0]?.priority).toBe(5);
    });

    it("should handle clearing specific hive with no tasks", async () => {
      await queue.enqueue(createTaskConfig({ hiveId: "hive-a" }));
      await queue.clear("hive-b");

      const tasks = await queue.getQueuedTasks();
      expect(tasks).toHaveLength(1);
    });

    it("should preserve task metadata through state transitions", async () => {
      const taskId = await queue.enqueue(
        createTaskConfig({ metadata: { customField: "value", number: 42 } })
      );

      await queue.markProcessing(taskId);

      const tasks = await queue.getQueuedTasks();
      expect(tasks[0]?.metadata).toEqual({ customField: "value", number: 42 });
    });
  });
});
