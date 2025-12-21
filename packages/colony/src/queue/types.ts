import type { DroneConfig, DroneSpawnConfig } from "../types";
import type { WorktreeConfig } from "../hive/types";
import type { CellConfig } from "../cell/types";

/**
 * Priority level for queued tasks.
 * Higher values = higher priority.
 */
export type TaskPriority = number;

/**
 * Strategy for handling backpressure when queue is full.
 * - 'reject': Reject new tasks when queue is at max size (default)
 * - 'evict-lowest': Evict the lowest priority pending task to make room
 */
export type BackpressureStrategy = "reject" | "evict-lowest";

/**
 * Status of a queued task.
 */
export type QueuedTaskStatus = "pending" | "processing" | "completed" | "cancelled" | "failed";

/**
 * A task waiting in the queue.
 */
export interface QueuedTask {
  /**
   * Unique task ID.
   */
  readonly id: string;

  /**
   * ID of the hive this task is for.
   */
  readonly hiveId: string;

  /**
   * Name of the repository within the hive.
   */
  readonly repositoryName: string;

  /**
   * Worktree configuration for creating the worktree.
   */
  readonly worktreeConfig: WorktreeConfig;

  /**
   * Drone configuration (without cwd, hiveId, worktreeId - those are set automatically).
   */
  readonly droneConfig: Omit<DroneConfig, "cwd" | "hiveId" | "worktreeId">;

  /**
   * The prompt to send to the drone.
   */
  readonly prompt: string;

  /**
   * Task priority (higher = more important).
   * @default 0
   */
  readonly priority: TaskPriority;

  /**
   * Current status of the task.
   */
  readonly status: QueuedTaskStatus;

  /**
   * When this task was queued.
   */
  readonly createdAt: Date;

  /**
   * Custom metadata for the task.
   */
  readonly metadata?: Record<string, unknown>;
}

/**
 * Configuration for creating a queued task.
 */
export interface QueuedTaskConfig {
  /**
   * ID of the hive this task is for.
   */
  hiveId: string;

  /**
   * Name of the repository within the hive.
   */
  repositoryName: string;

  /**
   * Worktree configuration.
   */
  worktreeConfig: WorktreeConfig;

  /**
   * Drone configuration.
   */
  droneConfig: Omit<DroneConfig, "cwd" | "hiveId" | "worktreeId">;

  /**
   * The prompt to send to the drone.
   */
  prompt: string;

  /**
   * Task priority.
   * @default 0
   */
  priority?: TaskPriority;

  /**
   * Custom metadata.
   */
  metadata?: Record<string, unknown>;
}

/**
 * Configuration for the task queue.
 */
export interface TaskQueueConfig {
  /**
   * Maximum number of tasks allowed in the queue.
   * If undefined, no limit is enforced.
   */
  maxSize?: number;

  /**
   * Default priority for new tasks.
   * @default 0
   */
  defaultPriority?: TaskPriority;

  /**
   * Strategy for handling backpressure when queue reaches maxSize.
   * - 'reject': Reject new tasks (default)
   * - 'evict-lowest': Evict the lowest priority pending task
   * @default 'reject'
   */
  backpressureStrategy?: BackpressureStrategy;
}

/**
 * Information about the queue state.
 */
export interface TaskQueueInfo {
  /**
   * Number of tasks waiting to be processed.
   */
  pendingCount: number;

  /**
   * Number of tasks currently being processed.
   */
  processingCount: number;

  /**
   * Total number of tasks in the queue.
   */
  totalCount: number;
}

/**
 * Health metrics for a specific hive/repository queue.
 */
export interface QueueHealth {
  /**
   * Total number of tasks in the queue for this hive/repository.
   */
  totalSize: number;

  /**
   * Number of tasks waiting to be processed.
   */
  pendingCount: number;

  /**
   * Number of tasks currently being processed.
   */
  processingCount: number;

  /**
   * Number of completed tasks (if tracked).
   */
  completedCount: number;

  /**
   * Number of failed tasks (if tracked).
   */
  failedCount: number;
}

/**
 * Interface for task queue implementations.
 */
export interface TaskQueue {
  /**
   * Adds a task to the queue.
   *
   * @param config - Task configuration
   * @returns The ID of the queued task
   * @throws Error if queue is full
   */
  enqueue(config: QueuedTaskConfig): Promise<string>;

  /**
   * Gets and removes the next task from the queue for a specific hive/repo.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns The next task, or undefined if queue is empty
   */
  dequeue(hiveId: string, repositoryName: string): Promise<QueuedTask | undefined>;

  /**
   * Peeks at the next task without removing it.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns The next task, or undefined if queue is empty
   */
  peek(hiveId: string, repositoryName: string): Promise<QueuedTask | undefined>;

  /**
   * Atomically claims the next pending task by combining peek and markProcessing.
   * This prevents race conditions where multiple processors try to claim the same task.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns The claimed task if one was available, null otherwise
   */
  claimNextTask(hiveId: string, repositoryName: string): Promise<QueuedTask | null>;

  /**
   * Removes a specific task from the queue.
   *
   * @param taskId - The task ID
   * @returns true if task was removed, false if not found
   */
  remove(taskId: string): Promise<boolean>;

  /**
   * Gets all queued tasks, optionally filtered by hive.
   *
   * @param hiveId - Optional hive ID to filter by
   * @returns Array of queued tasks
   */
  getQueuedTasks(hiveId?: string): Promise<QueuedTask[]>;

  /**
   * Gets information about the queue state.
   *
   * @returns Queue info
   */
  getQueueInfo(): Promise<TaskQueueInfo>;

  /**
   * Gets health metrics for a specific hive/repository queue.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns Health metrics for the specified queue
   */
  getHealth(hiveId: string, repositoryName: string): Promise<QueueHealth>;

  /**
   * Clears all tasks, optionally filtered by hive.
   *
   * @param hiveId - Optional hive ID to filter by
   */
  clear(hiveId?: string): Promise<void>;

  /**
   * Marks a task as processing.
   *
   * @param taskId - The task ID
   * @returns true if task was marked, false if not found
   */
  markProcessing(taskId: string): Promise<boolean>;

  /**
   * Marks a task as completed.
   *
   * @param taskId - The task ID
   * @returns true if task was marked, false if not found
   */
  markCompleted(taskId: string): Promise<boolean>;

  /**
   * Marks a task as failed.
   *
   * @param taskId - The task ID
   * @param error - The error that caused the failure
   * @returns true if task was marked, false if not found
   */
  markFailed(taskId: string, error: Error): Promise<boolean>;

  // Event subscription methods

  /**
   * Subscribes to a queue event.
   */
  on<K extends keyof TaskQueueEvents>(
    event: K,
    listener: (...args: TaskQueueEvents[K]) => void
  ): this;

  /**
   * Unsubscribes from a queue event.
   */
  off<K extends keyof TaskQueueEvents>(
    event: K,
    listener: (...args: TaskQueueEvents[K]) => void
  ): this;

  /**
   * Subscribes to a queue event (once).
   */
  once<K extends keyof TaskQueueEvents>(
    event: K,
    listener: (...args: TaskQueueEvents[K]) => void
  ): this;
}

/**
 * Events emitted by TaskQueue.
 */
export interface TaskQueueEvents {
  "task:queued": [task: QueuedTask];
  "task:dequeued": [taskId: string, hiveId: string];
  "task:processing": [taskId: string];
  "task:completed": [taskId: string];
  "task:failed": [taskId: string, error: Error];
  "task:cancelled": [taskId: string];
  "task:evicted": [task: QueuedTask];
  [key: string]: unknown[];
}

// =============================================================================
// V2 Architecture Types
// =============================================================================

/**
 * A task waiting in the queue (v2 architecture).
 * Uses CellConfig instead of WorktreeConfig for cell-based execution.
 */
export interface QueuedTaskV2 {
  /**
   * Unique task ID.
   */
  readonly id: string;

  /**
   * ID of the hive this task is for.
   */
  readonly hiveId: string;

  /**
   * Cell configuration for creating the execution environment.
   */
  readonly cellConfig: CellConfig;

  /**
   * Drone configuration (without cwd, hiveId, cellId - those are set automatically).
   */
  readonly droneConfig: Omit<DroneSpawnConfig, "cellId">;

  /**
   * The prompt to send to the drone.
   */
  readonly prompt: string;

  /**
   * Task priority (higher = more important).
   * @default 0
   */
  readonly priority: TaskPriority;

  /**
   * Current status of the task.
   */
  readonly status: QueuedTaskStatus;

  /**
   * When this task was queued.
   */
  readonly createdAt: Date;

  /**
   * Custom metadata for the task.
   */
  readonly metadata?: Record<string, unknown>;
}

/**
 * Configuration for creating a queued task (v2 architecture).
 */
export interface QueuedTaskConfigV2 {
  /**
   * ID of the hive this task is for.
   */
  hiveId: string;

  /**
   * Cell configuration for creating the execution environment.
   */
  cellConfig: CellConfig;

  /**
   * Drone configuration.
   */
  droneConfig?: Partial<DroneSpawnConfig>;

  /**
   * The prompt to send to the drone.
   */
  prompt: string;

  /**
   * Task priority.
   * @default 0
   */
  priority?: TaskPriority;

  /**
   * Custom metadata.
   */
  metadata?: Record<string, unknown>;
}
