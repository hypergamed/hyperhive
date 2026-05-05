import { createTypedEmitter } from "../types";
import type { CellConfig } from "../cell/types";
import type {
  TaskQueue,
  TaskQueueConfig,
  TaskQueueInfo,
  QueuedTask,
  QueuedTaskConfig,
  QueuedTaskStatus,
  TaskQueueEvents,
  BackpressureStrategy,
  QueueHealth,
} from "./types";

/**
 * Generates a unique task ID.
 */
function generateTaskId(): string {
  return `task_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Extracts the repository name from a CellConfig.
 * For git-worktree cells, returns the repository name.
 * For other cell types, throws an error as queuing is only supported for git-worktree cells.
 *
 * @param cellConfig - The cell configuration
 * @returns The repository name
 * @throws {Error} If cell type doesn't support queuing
 */
function getRepositoryNameFromCellConfig(cellConfig: CellConfig): string {
  if (cellConfig.type === "git-worktree") {
    return cellConfig.repository;
  }
  throw new Error(`Queuing is only supported for git-worktree cells, got: ${cellConfig.type}`);
}

/**
 * Creates a queue key from hiveId and repositoryName.
 * Validates that neither component contains colons to prevent key collisions.
 *
 * @param hiveId - The hive ID
 * @param repositoryName - The repository name
 * @returns A unique queue key
 * @throws {Error} If hiveId or repositoryName contains colons
 */
function createQueueKey(hiveId: string, repositoryName: string): string {
  if (hiveId.includes(":")) {
    throw new Error(`Hive ID cannot contain colons (got: "${hiveId}")`);
  }
  if (repositoryName.includes(":")) {
    throw new Error(`Repository name cannot contain colons (got: "${repositoryName}")`);
  }
  return `${hiveId}:${repositoryName}`;
}

/**
 * Options for InMemoryTaskQueue.
 * Currently same as TaskQueueConfig, but can be extended.
 */
export type InMemoryTaskQueueOptions = TaskQueueConfig;

/**
 * In-memory implementation of TaskQueue.
 * Uses priority-based ordering (higher priority first, then FIFO).
 */
export class InMemoryTaskQueue extends createTypedEmitter<TaskQueueEvents>() implements TaskQueue {
  private readonly _queues = new Map<string, QueuedTask[]>();
  private readonly _tasksById = new Map<string, QueuedTask>();
  private readonly _maxSize: number | undefined;
  private readonly _defaultPriority: number;
  private readonly _backpressureStrategy: BackpressureStrategy;

  constructor(options?: InMemoryTaskQueueOptions) {
    super();
    this._maxSize = options?.maxSize;
    this._defaultPriority = options?.defaultPriority ?? 0;
    this._backpressureStrategy = options?.backpressureStrategy ?? "reject";
  }

  enqueue(config: QueuedTaskConfig): Promise<string> {
    // Validate config
    if (!config.prompt || config.prompt.trim().length === 0) {
      return Promise.reject(new Error("Task prompt cannot be empty"));
    }

    if (!config.hiveId || config.hiveId.trim().length === 0) {
      return Promise.reject(new Error("Hive ID cannot be empty"));
    }

    // Extract repository name from cell config
    let repositoryName: string;
    try {
      repositoryName = getRepositoryNameFromCellConfig(config.cellConfig);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }

    if (!repositoryName || repositoryName.trim().length === 0) {
      return Promise.reject(new Error("Repository name cannot be empty"));
    }

    // Validate priority range
    const priority = config.priority ?? this._defaultPriority;
    if (priority < -1000 || priority > 1000) {
      return Promise.reject(
        new Error(`Priority must be between -1000 and 1000 (got: ${String(priority)})`)
      );
    }

    // Handle backpressure if queue is full
    if (this._maxSize !== undefined && this._tasksById.size >= this._maxSize) {
      if (this._backpressureStrategy === "reject") {
        return Promise.reject(new Error(`Queue is full (max size: ${String(this._maxSize)})`));
      } else {
        // Backpressure strategy is "evict-lowest" - find and evict the lowest priority pending task
        let lowestPriorityTask: QueuedTask | undefined;
        let lowestPriority = Number.MAX_SAFE_INTEGER;

        for (const task of this._tasksById.values()) {
          if (task.status === "pending" && task.priority < lowestPriority) {
            lowestPriority = task.priority;
            lowestPriorityTask = task;
          }
        }

        // If we found a lower priority task, evict it
        if (lowestPriorityTask && lowestPriorityTask.priority < priority) {
          const evictedRepoName = getRepositoryNameFromCellConfig(lowestPriorityTask.cellConfig);
          const queueKey = createQueueKey(lowestPriorityTask.hiveId, evictedRepoName);
          const queue = this._queues.get(queueKey);

          if (queue) {
            const index = queue.findIndex((t) => t.id === lowestPriorityTask.id);
            if (index !== -1) {
              queue.splice(index, 1);
              if (queue.length === 0) {
                this._queues.delete(queueKey);
              }
            }
          }

          this._tasksById.delete(lowestPriorityTask.id);
          this.emit("task:evicted", lowestPriorityTask);
        } else {
          // No lower priority task to evict, reject the new task
          return Promise.reject(
            new Error(
              `Queue is full and no lower priority tasks to evict (max size: ${String(this._maxSize)})`
            )
          );
        }
      }
    }

    const taskId = generateTaskId();
    const task: QueuedTask = {
      id: taskId,
      hiveId: config.hiveId,
      cellConfig: config.cellConfig,
      droneConfig: config.droneConfig ?? {},
      prompt: config.prompt,
      priority,
      status: "pending",
      createdAt: new Date(),
      ...(config.metadata !== undefined ? { metadata: config.metadata } : {}),
    };

    // Validate queue key components (validates hiveId and repositoryName don't contain colons)
    let queueKey: string;
    try {
      queueKey = createQueueKey(config.hiveId, repositoryName);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    let queue = this._queues.get(queueKey);

    if (!queue) {
      queue = [];
      this._queues.set(queueKey, queue);
    }

    // Insert in priority order (higher priority first, then FIFO)
    const insertIndex = this.findInsertIndex(queue, task.priority);
    queue.splice(insertIndex, 0, task);

    this._tasksById.set(taskId, task);
    this.emit("task:queued", task);

    return Promise.resolve(taskId);
  }

  dequeue(hiveId: string, repositoryName: string): Promise<QueuedTask | undefined> {
    const queueKey = createQueueKey(hiveId, repositoryName);
    const queue = this._queues.get(queueKey);

    if (!queue || queue.length === 0) {
      return Promise.resolve(undefined);
    }

    // Find first pending task
    const pendingIndex = queue.findIndex((t) => t.status === "pending");
    if (pendingIndex === -1) {
      return Promise.resolve(undefined);
    }

    const task = queue[pendingIndex];
    if (!task) {
      return Promise.resolve(undefined);
    }

    // Remove from queue
    queue.splice(pendingIndex, 1);

    // Clean up empty queues
    if (queue.length === 0) {
      this._queues.delete(queueKey);
    }

    this._tasksById.delete(task.id);
    this.emit("task:dequeued", task.id, hiveId);

    return Promise.resolve(task);
  }

  peek(hiveId: string, repositoryName: string): Promise<QueuedTask | undefined> {
    const queueKey = createQueueKey(hiveId, repositoryName);
    const queue = this._queues.get(queueKey);

    if (!queue || queue.length === 0) {
      return Promise.resolve(undefined);
    }

    // Find first pending task
    return Promise.resolve(queue.find((t) => t.status === "pending"));
  }

  /**
   * Atomically claims the next pending task by combining peek and markProcessing.
   * This prevents race conditions where multiple processors try to claim the same task.
   *
   * Note: This method returns null (not undefined) when no task is available to distinguish
   * it from methods that return undefined for "not found" cases. The null return explicitly
   * indicates "no pending task available to claim" which is semantically different from
   * "task not found by ID".
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns The claimed task if one was available, null if no pending tasks exist
   */
  claimNextTask(hiveId: string, repositoryName: string): Promise<QueuedTask | null> {
    const queueKey = createQueueKey(hiveId, repositoryName);
    const queue = this._queues.get(queueKey);
    if (!queue || queue.length === 0) {
      return Promise.resolve(null);
    }

    // Find first pending task and atomically mark it as processing
    for (let i = 0; i < queue.length; i++) {
      const task = queue[i];
      if (task?.status === "pending") {
        // Create updated task with processing status
        const updatedTask: QueuedTask = {
          ...task,
          status: "processing",
        };

        // Update in the queue and tasks map
        queue[i] = updatedTask;
        this._tasksById.set(task.id, updatedTask);

        // Emit processing event
        this.emit("task:processing", task.id);

        return Promise.resolve(updatedTask);
      }
    }
    return Promise.resolve(null);
  }

  remove(taskId: string): Promise<boolean> {
    const task = this._tasksById.get(taskId);
    if (!task) {
      return Promise.resolve(false);
    }

    const repositoryName = getRepositoryNameFromCellConfig(task.cellConfig);
    const queueKey = createQueueKey(task.hiveId, repositoryName);
    const queue = this._queues.get(queueKey);

    if (queue) {
      const index = queue.findIndex((t) => t.id === taskId);
      if (index !== -1) {
        queue.splice(index, 1);

        if (queue.length === 0) {
          this._queues.delete(queueKey);
        }
      }
    }

    this._tasksById.delete(taskId);
    this.emit("task:cancelled", taskId);

    return Promise.resolve(true);
  }

  getQueuedTasks(hiveId?: string): Promise<QueuedTask[]> {
    const tasks: QueuedTask[] = [];

    for (const [queueKey, queue] of this._queues) {
      if (hiveId === undefined || queueKey.startsWith(`${hiveId}:`)) {
        tasks.push(...queue);
      }
    }

    // Sort by priority (descending) then by createdAt (ascending)
    tasks.sort((a, b) => {
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    return Promise.resolve(tasks);
  }

  getQueueInfo(): Promise<TaskQueueInfo> {
    let pendingCount = 0;
    let processingCount = 0;

    for (const task of this._tasksById.values()) {
      if (task.status === "pending") {
        pendingCount++;
      } else if (task.status === "processing") {
        processingCount++;
      }
    }

    return Promise.resolve({
      pendingCount,
      processingCount,
      totalCount: this._tasksById.size,
    });
  }

  getHealth(hiveId: string, repositoryName: string): Promise<QueueHealth> {
    const queueKey = createQueueKey(hiveId, repositoryName);
    const queue = this._queues.get(queueKey);

    if (!queue) {
      return Promise.resolve({
        totalSize: 0,
        pendingCount: 0,
        processingCount: 0,
        completedCount: 0,
        failedCount: 0,
      });
    }

    let pendingCount = 0;
    let processingCount = 0;

    for (const task of queue) {
      if (task.status === "pending") {
        pendingCount++;
      } else if (task.status === "processing") {
        processingCount++;
      }
    }

    return Promise.resolve({
      totalSize: queue.length,
      pendingCount,
      processingCount,
      completedCount: 0,
      failedCount: 0,
    });
  }

  clear(hiveId?: string): Promise<void> {
    if (hiveId === undefined) {
      // Clear all
      this._queues.clear();
      this._tasksById.clear();
    } else {
      // Clear only for specific hive
      const keysToDelete: string[] = [];
      const taskIdsToDelete: string[] = [];

      for (const [queueKey, queue] of this._queues) {
        if (queueKey.startsWith(`${hiveId}:`)) {
          keysToDelete.push(queueKey);
          for (const task of queue) {
            taskIdsToDelete.push(task.id);
          }
        }
      }

      for (const key of keysToDelete) {
        this._queues.delete(key);
      }

      for (const taskId of taskIdsToDelete) {
        this._tasksById.delete(taskId);
      }
    }

    return Promise.resolve();
  }

  markProcessing(taskId: string): Promise<boolean> {
    const task = this._tasksById.get(taskId);
    if (task?.status !== "pending") {
      return Promise.resolve(false);
    }

    const updatedTask = this.updateTaskStatus(task, "processing");
    if (updatedTask) {
      this.emit("task:processing", taskId);
    }

    return Promise.resolve(updatedTask !== undefined);
  }

  markCompleted(taskId: string): Promise<boolean> {
    const task = this._tasksById.get(taskId);
    if (!task) {
      return Promise.resolve(false);
    }

    const updatedTask = this.updateTaskStatus(task, "completed");
    if (updatedTask) {
      // Remove from queue and index
      this.removeTaskFromQueue(task);
      this._tasksById.delete(taskId);
      this.emit("task:completed", taskId);
    }

    return Promise.resolve(updatedTask !== undefined);
  }

  markFailed(taskId: string, error: Error): Promise<boolean> {
    const task = this._tasksById.get(taskId);
    if (!task) {
      return Promise.resolve(false);
    }

    const updatedTask = this.updateTaskStatus(task, "failed");
    if (updatedTask) {
      // Remove from queue and index
      this.removeTaskFromQueue(task);
      this._tasksById.delete(taskId);
      this.emit("task:failed", taskId, error);
    }

    return Promise.resolve(updatedTask !== undefined);
  }

  /**
   * Finds the insertion index for a task based on priority.
   * Higher priority tasks come first, then FIFO for same priority.
   */
  private findInsertIndex(queue: QueuedTask[], priority: number): number {
    // Binary search for insertion point
    let low = 0;
    let high = queue.length;

    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const midTask = queue[mid];
      if (midTask && midTask.priority >= priority) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    return low;
  }

  /**
   * Updates a task's status in place.
   */
  private updateTaskStatus(task: QueuedTask, status: QueuedTaskStatus): QueuedTask | undefined {
    const repositoryName = getRepositoryNameFromCellConfig(task.cellConfig);
    const queueKey = createQueueKey(task.hiveId, repositoryName);
    const queue = this._queues.get(queueKey);

    if (!queue) {
      return undefined;
    }

    const index = queue.findIndex((t) => t.id === task.id);
    if (index === -1) {
      return undefined;
    }

    const updatedTask: QueuedTask = {
      ...task,
      status,
    };

    queue[index] = updatedTask;
    this._tasksById.set(task.id, updatedTask);

    return updatedTask;
  }

  /**
   * Removes a task from its queue.
   */
  private removeTaskFromQueue(task: QueuedTask): void {
    const repositoryName = getRepositoryNameFromCellConfig(task.cellConfig);
    const queueKey = createQueueKey(task.hiveId, repositoryName);
    const queue = this._queues.get(queueKey);

    if (queue) {
      const index = queue.findIndex((t) => t.id === task.id);
      if (index !== -1) {
        queue.splice(index, 1);

        if (queue.length === 0) {
          this._queues.delete(queueKey);
        }
      }
    }
  }

  // Debug/testing methods

  /**
   * Gets the number of queues (hive:repo combinations).
   */
  getQueueCount(): number {
    return this._queues.size;
  }

  /**
   * Gets all queue keys.
   */
  getQueueKeys(): string[] {
    return Array.from(this._queues.keys());
  }
}
