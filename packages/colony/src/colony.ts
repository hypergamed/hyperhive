import { Drone } from "./drone";
import type {
  ColonyConfig,
  DroneConfig,
  DroneInfo,
  ColonyDefaults,
  ColonyHooks,
  AgentDefinition,
  ColonyEvents,
  HiveConfigV2,
} from "./types";
import { createTypedEmitter } from "./types";
import type { HistoryStore } from "./history/types";
import { InMemoryHistoryStore } from "./history/in-memory-store";
import type {
  HiveConfig,
  Hive,
  HiveInfo,
  Worktree,
  WorktreeInfo,
  WorktreeConfig,
} from "./hive/types";
import { HiveManager, DefaultWorktreeManager } from "./hive";
import type { TaskQueue, QueuedTask, QueuedTaskConfig } from "./queue/types";
import { InMemoryTaskQueue } from "./queue";
import { Hive as HiveV2 } from "./hive/hive";

/**
 * Generates a unique drone ID.
 */
function generateDroneId(): string {
  return `drone_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * AIColony is the central controller for Hyperhive.
 *
 * The AIColony manages all Drones (LLM sessions), handles configuration,
 * and provides the main entry point for the library.
 *
 * @example
 * ```typescript
 * import { AIColony } from '@hyperhive/colony';
 *
 * const colony = new AIColony({
 *   defaults: {
 *     model: 'sonnet',
 *     tools: ['Read', 'Edit', 'Bash'],
 *     permissionMode: 'acceptEdits',
 *   },
 * });
 *
 * const drone = await colony.hatch({
 *   cwd: '/path/to/project',
 * });
 *
 * drone.on('message', (msg) => console.log(msg.content));
 * drone.on('message:partial', (chunk) => process.stdout.write(chunk));
 * await drone.buzz('Fix the bug in auth.ts');
 * ```
 */
export class AIColony extends createTypedEmitter<ColonyEvents>() {
  private _defaults: ColonyDefaults;
  private readonly _agents: Record<string, AgentDefinition>;
  private readonly _hooks: ColonyHooks;
  private readonly _drones = new Map<string, Drone>();
  private readonly _historyStore: HistoryStore;
  private readonly _hiveManager: HiveManager;
  private readonly _taskQueue: TaskQueue | null;
  private readonly _hivesV2 = new Map<string, HiveV2>();
  private readonly _hiveV2Cleanups = new Map<string, (() => void)[]>();
  private readonly _processingLocks = new Map<string, boolean>();
  private _disposed = false;
  private _eventCleanupFns: (() => void)[] = [];

  constructor(config?: ColonyConfig) {
    super();

    this._defaults = config?.defaults ?? {};
    this._agents = config?.agents ?? {};
    this._hooks = config?.hooks ?? {};
    this._historyStore = config?.historyStore ?? new InMemoryHistoryStore();

    // Initialize HiveManager with optional custom WorktreeManager
    const worktreeManager = config?.worktreeManager ?? new DefaultWorktreeManager();
    this._hiveManager = new HiveManager(worktreeManager);

    // Initialize TaskQueue (null = disabled, undefined = use default)
    if (config?.taskQueue === null) {
      this._taskQueue = null;
    } else {
      this._taskQueue = config?.taskQueue ?? new InMemoryTaskQueue();
    }

    // Set up event forwarding with cleanup tracking
    this.setupEventForwarding();
  }

  /**
   * Sets up event forwarding from HiveManager and TaskQueue to Colony.
   * Tracks cleanup functions for proper disposal.
   */
  private setupEventForwarding(): void {
    // Forward HiveManager events to Colony events
    const hiveRegisteredHandler = (hive: Hive) => {
      this.emit("hive:registered", hive);
    };
    this._hiveManager.on("hive:registered", hiveRegisteredHandler);
    this._eventCleanupFns.push(() => {
      this._hiveManager.off("hive:registered", hiveRegisteredHandler);
    });

    const hiveRemovedHandler = (hiveId: string) => {
      this.emit("hive:removed", hiveId);
    };
    this._hiveManager.on("hive:removed", hiveRemovedHandler);
    this._eventCleanupFns.push(() => {
      this._hiveManager.off("hive:removed", hiveRemovedHandler);
    });

    const worktreeCreatedHandler = (worktree: WorktreeInfo) => {
      this.emit("worktree:created", worktree);
    };
    this._hiveManager.on("worktree:created", worktreeCreatedHandler);
    this._eventCleanupFns.push(() => {
      this._hiveManager.off("worktree:created", worktreeCreatedHandler);
    });

    const worktreeRemovedHandler = (worktreeId: string, hiveId: string) => {
      this.emit("worktree:removed", worktreeId, hiveId);
    };
    this._hiveManager.on("worktree:removed", worktreeRemovedHandler);
    this._eventCleanupFns.push(() => {
      this._hiveManager.off("worktree:removed", worktreeRemovedHandler);
    });

    // Forward TaskQueue events to Colony events
    if (this._taskQueue) {
      const taskQueuedHandler = (task: QueuedTask) => {
        this.emit("task:queued", task);
      };
      this._taskQueue.on("task:queued", taskQueuedHandler);
      this._eventCleanupFns.push(() => {
        this._taskQueue?.off("task:queued", taskQueuedHandler);
      });

      const taskDequeuedHandler = (taskId: string, hiveId: string) => {
        this.emit("task:dequeued", taskId, hiveId);
      };
      this._taskQueue.on("task:dequeued", taskDequeuedHandler);
      this._eventCleanupFns.push(() => {
        this._taskQueue?.off("task:dequeued", taskDequeuedHandler);
      });
    }
  }

  /**
   * Checks if the colony has been disposed and throws an error if so.
   * @throws {Error} If the colony has been disposed
   */
  private checkDisposed(): void {
    if (this._disposed) {
      throw new Error("Cannot use colony after disposal");
    }
  }

  /**
   * Gets the history store used by this colony.
   * Can be used by plugins (e.g., Fastify) to query history directly.
   */
  get historyStore(): HistoryStore {
    return this._historyStore;
  }

  /**
   * Hatches a new Drone (creates a new LLM session).
   *
   * Async/Sync: Asynchronous method that returns a Promise.
   *
   * Error handling:
   * - Throws Error (not emits) if colony has been disposed
   * - Applies beforeHatch hook which may throw
   * - Drone creation errors are propagated to caller
   *
   * Cleanup behavior:
   * - Sets up automatic cleanup via onRetire callback
   * - On retire, drone is removed from colony tracking
   * - On retire, drone's history is deleted from history store
   *
   * @param config - Drone configuration
   * @returns The newly created Drone
   * @throws {Error} If the colony has been disposed or beforeHatch hook fails
   *
   * @example
   * ```typescript
   * const drone = await colony.hatch({
   *   cwd: '/project',
   *   model: 'opus',
   *   systemPrompt: 'You are a security expert.',
   * });
   * ```
   */
  async hatch(config: DroneConfig): Promise<Drone> {
    this.checkDisposed();

    // Apply beforeHatch hook if defined
    let finalConfig = config;
    if (this._hooks.beforeHatch) {
      finalConfig = await this._hooks.beforeHatch(config);
    }

    // Merge colony agents with drone agents
    const mergedAgents = {
      ...this._agents,
      ...finalConfig.agents,
    };

    const hasAgents = Object.keys(mergedAgents).length > 0;

    const id = generateDroneId();
    const drone = new Drone(
      id,
      {
        ...finalConfig,
        agents: hasAgents ? mergedAgents : undefined,
      },
      this._defaults,
      this._historyStore
    );

    // Register onRetire callback for automatic cleanup
    drone.setOnRetireCallback((droneId) => {
      this._drones.delete(droneId);
      // Delete history for this drone
      void this._historyStore.delete(droneId);
    });

    this._drones.set(id, drone);
    this.emit("drone:hatched", drone);

    // Apply afterHatch hook if defined
    if (this._hooks.afterHatch) {
      await this._hooks.afterHatch(drone);
    }

    return drone;
  }

  /**
   * Recalls (resumes) an existing session by SDK session ID.
   *
   * Creates a new Drone that will resume the previous session when buzz() is called.
   *
   * Async/Sync: Asynchronous method that returns a Promise.
   *
   * Error handling:
   * - Throws Error (not emits) if colony has been disposed
   * - Applies beforeHatch hook which may throw
   * - Drone creation errors are propagated to caller
   *
   * Cleanup behavior:
   * - Same as hatch(): sets up automatic cleanup via onRetire callback
   * - On retire, drone is removed from colony tracking
   * - On retire, drone's history is deleted from history store
   *
   * @param sessionId - The SDK session ID to resume
   * @param config - Drone configuration (cwd is required)
   * @returns A new Drone configured to resume the session
   * @throws {Error} If the colony has been disposed or beforeHatch hook fails
   *
   * @example
   * ```typescript
   * // Save the session ID somewhere
   * const sessionId = drone.sessionId;
   *
   * // Later, resume the session
   * const resumed = await colony.recall(sessionId, { cwd: '/project' });
   * await resumed.buzz('Continue from where we left off');
   * ```
   */
  async recall(sessionId: string, config: DroneConfig): Promise<Drone> {
    this.checkDisposed();

    // Validate sessionId
    if (!sessionId || sessionId.trim().length === 0) {
      throw new Error("Session ID cannot be empty");
    }

    if (sessionId.length > 200) {
      throw new Error("Session ID cannot exceed 200 characters");
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(sessionId)) {
      throw new Error(
        "Session ID must contain only alphanumeric characters, underscores, and hyphens"
      );
    }

    // Apply beforeHatch hook if defined
    let finalConfig = config;
    if (this._hooks.beforeHatch) {
      finalConfig = await this._hooks.beforeHatch(config);
    }

    // Merge colony agents with drone agents
    const mergedAgents = {
      ...this._agents,
      ...finalConfig.agents,
    };

    const hasAgents = Object.keys(mergedAgents).length > 0;

    const id = generateDroneId();
    const drone = new Drone(
      id,
      {
        ...finalConfig,
        agents: hasAgents ? mergedAgents : undefined,
      },
      this._defaults,
      this._historyStore
    );

    // Set the session ID so the drone resumes on first buzz
    drone._setSessionIdForResume(sessionId);

    // Register onRetire callback for automatic cleanup
    drone.setOnRetireCallback((droneId) => {
      this._drones.delete(droneId);
      // Delete history for this drone
      void this._historyStore.delete(droneId);
    });

    this._drones.set(id, drone);
    this.emit("drone:hatched", drone);

    // Apply afterHatch hook if defined
    if (this._hooks.afterHatch) {
      await this._hooks.afterHatch(drone);
    }

    return drone;
  }

  /**
   * Gets a Drone by its internal ID.
   *
   * @param droneId - The internal drone ID (not session ID)
   * @returns The Drone if found, undefined otherwise
   */
  getDrone(droneId: string): Drone | undefined {
    return this._drones.get(droneId);
  }

  /**
   * Retires a Drone and removes it from tracking.
   *
   * Async/Sync: Synchronous method (returns void, not Promise).
   * However, triggers asynchronous cleanup operations internally.
   *
   * Error handling:
   * - Silently returns if drone not found (no throw, no emit)
   * - Throws Error if droneId format is invalid
   * - Worktree cleanup errors are emitted via 'error' event
   * - Queue processing errors are emitted via 'error' event
   *
   * Cleanup behavior:
   * - Calls drone.retire() which calls drone.dispose() internally
   * - drone.dispose() cleans up all event listeners and internal state
   * - Triggers onRetire callback to remove drone from tracking
   * - Removes drone from colony tracking (_drones map)
   * - Deletes drone's history from history store
   * - If drone was in a hive, releases worktree and applies cleanup policy
   * - Attempts to process next queued task for the hive/repository
   *
   * @param droneId - Drone ID to retire
   * @param options - Retirement options
   * @param options.success - Whether drone completed successfully (affects cleanup policy)
   * @throws {Error} If droneId format is invalid
   *
   * @example
   * ```typescript
   * const drone = await colony.hatch({ cwd: '/project' });
   * await drone.buzz('Fix bug');
   * colony.retire(drone.id, { success: true });
   * ```
   */
  retire(droneId: string, options?: { success?: boolean }): void {
    // Validate droneId format
    if (!droneId || droneId.trim().length === 0) {
      throw new Error("Drone ID cannot be empty");
    }

    if (droneId.length > 200) {
      throw new Error("Drone ID cannot exceed 200 characters");
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(droneId)) {
      throw new Error(
        "Drone ID must contain only alphanumeric characters, underscores, and hyphens"
      );
    }
    const drone = this._drones.get(droneId);
    if (drone) {
      const hiveId = drone.hiveId;
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- v1 backwards compatibility
      const worktreeId = drone.worktreeId;

      // Get worktree info before cleanup for queue processing
      let repositoryName: string | undefined;
      if (hiveId && worktreeId) {
        const worktree = this._hiveManager.getWorktree(worktreeId);
        repositoryName = worktree?.repositoryName;
      }

      // Call drone.retire() - this will:
      // 1. Call drone.dispose() to clean up listeners and internal state
      // 2. Trigger the onRetire callback which:
      //    - Removes drone from _drones map
      //    - Deletes history from history store
      drone.retire();

      // Handle worktree cleanup if drone was in a hive
      if (hiveId) {
        void this._hiveManager.handleDroneRetirement(droneId, options?.success ?? true);
      }

      this.emit("drone:retired", droneId);

      // Process next queued task if applicable
      if (hiveId && repositoryName) {
        // Use setImmediate to defer processing until after the current call stack completes
        setImmediate(() => {
          // Check if there's already an active drone to avoid race condition
          if (this.hasActiveDroneForRepo(hiveId, repositoryName)) {
            return;
          }

          // Atomically try to acquire the processing lock
          if (!this.tryAcquireProcessingLock(hiveId, repositoryName)) {
            return;
          }

          this.processNextQueuedTask(hiveId, repositoryName)
            .catch((error: unknown) => {
              this.emit("error", error instanceof Error ? error : new Error(String(error)));
            })
            .finally(() => {
              // Always release the lock
              this.setProcessing(hiveId, repositoryName, false);
            });
        });
      }
    }
  }

  /**
   * Lists all active Drones.
   *
   * @returns Array of drone information
   */
  listDrones(): DroneInfo[] {
    return Array.from(this._drones.values()).map((drone) => ({
      id: drone.id,
      sessionId: drone.sessionId,
      cwd: drone.cwd,
      status: drone.status,
      createdAt: drone.createdAt,
      metadata: drone.metadata,
      hiveId: drone.hiveId,
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- v1 backwards compatibility
      worktreeId: drone.worktreeId,
      cellId: drone.cellId,
      prompt: drone.prompt,
    }));
  }

  /**
   * Gets the current default configuration.
   *
   * @returns The default configuration applied to all drones
   */
  getDefaults(): ColonyDefaults {
    return { ...this._defaults };
  }

  /**
   * Sets the default configuration.
   *
   * Note: This only affects newly hatched drones, not existing ones.
   *
   * @param defaults - New default configuration
   */
  setDefaults(defaults: ColonyDefaults): void {
    this._defaults = { ...defaults };
  }

  /**
   * Gets all registered custom agents.
   *
   * @returns Record of agent definitions
   */
  getAgents(): Record<string, AgentDefinition> {
    return { ...this._agents };
  }

  // ============================================
  // Hive Management Methods
  // ============================================

  /**
   * Gets the HiveManager instance.
   * Can be used for advanced worktree operations.
   */
  get hiveManager(): HiveManager {
    return this._hiveManager;
  }

  /**
   * Gets the TaskQueue instance (if enabled).
   */
  get taskQueue(): TaskQueue | null {
    return this._taskQueue;
  }

  /**
   * Registers a new hive (code scope).
   *
   * Async/Sync: Synchronous method (returns immediately).
   *
   * Error handling:
   * - Throws Error if colony has been disposed
   * - Throws HiveError if hive ID already exists
   * - Throws HiveError if no repositories provided
   *
   * @param config - Hive configuration
   * @returns The registered hive
   * @throws {Error} If the colony has been disposed
   * @throws {HiveError} If hive validation fails
   *
   * @example
   * ```typescript
   * const hive = colony.registerHive({
   *   id: 'my-project',
   *   name: 'My Project',
   *   repositories: [{ name: 'main', path: '/code/my-project' }],
   *   cleanupPolicy: 'auto',
   * });
   * ```
   */
  registerHive(config: HiveConfig): Hive {
    this.checkDisposed();
    return this._hiveManager.registerHive(config);
  }

  /**
   * Gets a hive by ID.
   *
   * @param hiveId - The hive ID
   * @returns The hive if found, undefined otherwise
   */
  getHive(hiveId: string): Hive | undefined {
    return this._hiveManager.getHive(hiveId);
  }

  /**
   * Lists all registered hives.
   *
   * @returns Array of hive information
   */
  listHives(): HiveInfo[] {
    return this._hiveManager.listHives();
  }

  /**
   * Removes a hive and optionally all its worktrees.
   *
   * Async/Sync: Asynchronous method (returns Promise).
   *
   * Error handling:
   * - Throws HiveError if hive not found
   * - Throws HiveError if hive has active worktrees and forceRemoveWorktrees is false
   * - Throws AggregateError if any worktree removals fail
   *
   * Cleanup behavior:
   * - If forceRemoveWorktrees is true, removes all worktrees in the hive
   * - Removes hive from colony tracking
   * - Emits 'hive:removed' event on successful removal
   *
   * @param hiveId - The hive ID to remove
   * @param options - Removal options
   * @param options.forceRemoveWorktrees - If true, removes all worktrees
   * @returns true if hive was removed
   * @throws {HiveError} If hive not found or has active worktrees without force
   * @throws {AggregateError} If worktree removals fail
   */
  async removeHive(hiveId: string, options?: { forceRemoveWorktrees?: boolean }): Promise<boolean> {
    return this._hiveManager.removeHive(hiveId, options);
  }

  /**
   * Lists all worktrees for a hive.
   *
   * @param hiveId - The hive ID
   * @returns Array of worktree information
   */
  listWorktrees(hiveId: string): WorktreeInfo[] {
    return this._hiveManager.listWorktrees(hiveId);
  }

  /**
   * Gets the worktree assigned to a drone.
   *
   * @param droneId - The drone ID
   * @returns The worktree if found, undefined otherwise
   */
  getWorktreeForDrone(droneId: string): Worktree | undefined {
    return this._hiveManager.getWorktreeForDrone(droneId);
  }

  /**
   * Gets a worktree by ID.
   *
   * @param worktreeId - The worktree ID
   * @returns The worktree if found, undefined otherwise
   */
  getWorktree(worktreeId: string): Worktree | undefined {
    return this._hiveManager.getWorktree(worktreeId);
  }

  /**
   * Creates a worktree in a hive without spawning a drone.
   *
   * Use this when you want to create an isolated workspace for manual work,
   * inspection, or to later assign a drone to it.
   *
   * Async/Sync: Asynchronous method (returns Promise).
   *
   * Error handling:
   * - Throws HiveError if hive not found
   * - Throws HiveError if repository not found in hive
   * - Throws WorktreeError if git worktree creation fails
   *
   * @param hiveId - The hive ID
   * @param config - Worktree configuration
   * @returns The created worktree
   * @throws {HiveError} If hive or repository not found
   * @throws {WorktreeError} If worktree creation fails
   *
   * @example
   * ```typescript
   * const worktree = await colony.createWorktree('my-project', {
   *   repositoryName: 'main',
   *   newBranch: 'feat/experiment',
   * });
   *
   * console.log(worktree.path); // /path/to/.hyperhive-worktrees/main-wt_xxx
   * ```
   */
  async createWorktree(hiveId: string, config: WorktreeConfig): Promise<Worktree> {
    return this._hiveManager.createWorktree(hiveId, config);
  }

  /**
   * Removes a worktree from a hive.
   *
   * Async/Sync: Asynchronous method (returns Promise).
   *
   * Error handling:
   * - Silently returns if worktree not found (no throw)
   * - Throws WorktreeError if worktree is in use and force is false
   * - Throws Error if git worktree removal fails
   * - Emits 'worktree:error' event on removal failure
   *
   * Cleanup behavior:
   * - Removes git worktree from filesystem
   * - Removes worktree from hive tracking
   * - If force is true, releases drone assignment first
   * - Emits 'worktree:removed' event on success
   *
   * @param worktreeId - The worktree ID to remove
   * @param options - Removal options
   * @param options.force - Force removal even if worktree is in use by a drone
   * @throws {WorktreeError} If worktree is in use and force is false
   * @throws {Error} If git worktree removal fails
   *
   * @example
   * ```typescript
   * // Remove an unused worktree
   * await colony.removeWorktree('wt_xxx');
   *
   * // Force remove even if a drone is using it
   * await colony.removeWorktree('wt_xxx', { force: true });
   * ```
   */
  async removeWorktree(worktreeId: string, options?: { force?: boolean }): Promise<void> {
    return this._hiveManager.removeWorktree(worktreeId, options);
  }

  /**
   * Internal: Hatches a new drone in a hive with automatic worktree creation.
   * Used by the task queue for processing queued tasks.
   *
   * @internal
   */
  private async _hatchInHive(
    hiveId: string,
    worktreeConfig: WorktreeConfig,
    droneConfig?: Omit<DroneConfig, "cwd" | "hiveId" | "worktreeId">
  ): Promise<Drone> {
    const hive = this._hiveManager.getHive(hiveId);
    if (!hive) {
      throw new Error(`Hive not found: ${hiveId}`);
    }

    // Find the repository
    const repository = hive.repositories.find((r) => r.name === worktreeConfig.repositoryName);
    if (!repository) {
      throw new Error(`Repository not found in hive ${hiveId}: ${worktreeConfig.repositoryName}`);
    }

    // Create worktree
    const worktree = await this._hiveManager.createWorktree(hiveId, worktreeConfig);

    // Hatch drone with worktree path as cwd
    const drone = await this.hatch({
      ...droneConfig,
      cwd: worktree.path,
      hiveId,
      worktreeId: worktree.id,
    });

    // Assign drone to worktree (worktreeId first, then droneId)
    this._hiveManager.assignDroneToWorktree(worktree.id, drone.id);

    // Enhance onRetire callback to also handle worktree cleanup
    // eslint-disable-next-line @typescript-eslint/dot-notation -- accessing private property intentionally
    const baseCallback = drone["_onRetireCallback"];
    drone.setOnRetireCallback((droneId) => {
      // Call base cleanup first
      baseCallback?.(droneId);
      // Then handle hive-specific cleanup
      void this._hiveManager.handleDroneRetirement(droneId, true);
    });

    return drone;
  }

  // ============================================
  // Task Queue Methods
  // ============================================

  /**
   * Gets a unique key for tracking processing locks per hive/repository.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns A unique key for the hive/repository combination
   */
  private getProcessingKey(hiveId: string, repositoryName: string): string {
    return `${hiveId}:${repositoryName}`;
  }

  /**
   * Checks if task processing is currently in progress for a hive/repository.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns true if processing is in progress
   */
  private isProcessing(hiveId: string, repositoryName: string): boolean {
    return this._processingLocks.get(this.getProcessingKey(hiveId, repositoryName)) === true;
  }

  /**
   * Sets or clears the processing lock for a hive/repository.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @param value - true to set the lock, false to clear it
   */
  private setProcessing(hiveId: string, repositoryName: string, value: boolean): void {
    const key = this.getProcessingKey(hiveId, repositoryName);
    if (value) {
      this._processingLocks.set(key, true);
    } else {
      this._processingLocks.delete(key);
    }
  }

  /**
   * Atomically attempts to acquire the processing lock for a hive/repository.
   * This is a test-and-set operation that prevents race conditions.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns true if the lock was acquired, false if it was already locked
   */
  private tryAcquireProcessingLock(hiveId: string, repositoryName: string): boolean {
    const key = this.getProcessingKey(hiveId, repositoryName);
    if (this._processingLocks.get(key) === true) {
      return false;
    }
    this._processingLocks.set(key, true);
    return true;
  }

  /**
   * Checks if there's an active drone working in a hive/repository combination.
   * Used to determine if a new task can be processed immediately.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns true if there's already a drone working in this hive/repo
   */
  private hasActiveDroneForRepo(hiveId: string, repositoryName: string): boolean {
    // Create a snapshot of drone IDs to prevent modification during iteration
    const droneIds = Array.from(this._drones.keys());
    for (const droneId of droneIds) {
      const drone = this._drones.get(droneId);
      if (!drone) continue;

      // eslint-disable-next-line @typescript-eslint/no-deprecated -- v1 backwards compatibility
      if (drone.hiveId === hiveId && drone.worktreeId) {
        // eslint-disable-next-line @typescript-eslint/no-deprecated -- v1 backwards compatibility
        const worktree = this._hiveManager.getWorktree(drone.worktreeId);
        if (worktree?.repositoryName === repositoryName) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Enqueues a task for later execution.
   *
   * If no drone is currently working in the task's hive/repository,
   * the task will be processed immediately (deferred via setImmediate).
   *
   * Async/Sync: Asynchronous method (returns Promise).
   *
   * Error handling:
   * - Throws Error if colony has been disposed
   * - Throws Error if task queue is not enabled
   * - Task processing errors are emitted via 'error' event
   *
   * Cleanup behavior:
   * - Task is automatically dequeued when processing starts
   * - On successful completion, task is marked as completed
   * - On failure, task is marked as failed
   * - Processing locks are always released, even on error
   *
   * @param config - Queued task configuration
   * @returns The task ID
   * @throws {Error} If the colony has been disposed or task queue is not enabled
   *
   * @example
   * ```typescript
   * const taskId = await colony.enqueueTask({
   *   hiveId: 'my-project',
   *   repositoryName: 'main',
   *   worktreeConfig: { repositoryName: 'main', newBranch: 'feat/task-1' },
   *   droneConfig: { model: 'sonnet' },
   *   prompt: 'Fix the authentication bug',
   *   priority: 1,
   * });
   * ```
   */
  async enqueueTask(config: QueuedTaskConfig): Promise<string> {
    this.checkDisposed();

    if (!this._taskQueue) {
      throw new Error("Task queue is not enabled");
    }

    const taskId = await this._taskQueue.enqueue(config);

    // Try to process immediately if there's no active drone for this hive/repo
    // Use setImmediate to defer processing until after the current call stack completes
    // This ensures the task is returned to the caller before being dequeued for processing
    setImmediate(() => {
      // Check if there's already an active drone inside setImmediate to avoid race condition
      if (this.hasActiveDroneForRepo(config.hiveId, config.repositoryName)) {
        return;
      }

      // Atomically try to acquire the processing lock
      if (!this.tryAcquireProcessingLock(config.hiveId, config.repositoryName)) {
        return;
      }

      this.processNextQueuedTask(config.hiveId, config.repositoryName)
        .catch((error: unknown) => {
          // Errors during task processing should already be handled by processNextQueuedTask
          // This catch is a safety net for any unexpected errors
          this.emit("error", error instanceof Error ? error : new Error(String(error)));
        })
        .finally(() => {
          // Always release the lock
          this.setProcessing(config.hiveId, config.repositoryName, false);
        });
    });

    return taskId;
  }

  /**
   * Gets all queued tasks, optionally filtered by hive.
   *
   * @param hiveId - Optional hive ID to filter by
   * @returns Array of queued tasks
   */
  async getQueuedTasks(hiveId?: string): Promise<QueuedTask[]> {
    if (!this._taskQueue) {
      return [];
    }
    return this._taskQueue.getQueuedTasks(hiveId);
  }

  /**
   * Cancels a queued task.
   *
   * @param taskId - The task ID to cancel
   * @returns true if the task was cancelled, false if not found
   */
  async cancelQueuedTask(taskId: string): Promise<boolean> {
    if (!this._taskQueue) {
      return false;
    }
    return this._taskQueue.remove(taskId);
  }

  /**
   * Processes the next queued task for a hive/repository.
   * Called automatically when a drone is retired.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns The hatched drone if a task was processed, undefined otherwise
   */
  private async processNextQueuedTask(
    hiveId: string,
    repositoryName: string
  ): Promise<Drone | undefined> {
    if (!this._taskQueue) {
      return undefined;
    }

    // Atomically claim the next task - this combines peek and markProcessing
    const task = await this._taskQueue.claimNextTask(hiveId, repositoryName);
    if (!task) {
      return undefined;
    }

    try {
      // Hatch drone for this task, including the prompt so it's stored on the drone
      const drone = await this._hatchInHive(task.hiveId, task.worktreeConfig, {
        ...task.droneConfig,
        prompt: task.prompt,
      });

      // Start the task
      void drone
        .buzz(task.prompt)
        .then(async () => {
          // Mark task as completed when buzz finishes
          await this._taskQueue?.markCompleted(task.id);
        })
        .catch(async (error: unknown) => {
          // Mark task as failed if buzz errors
          await this._taskQueue?.markFailed(
            task.id,
            error instanceof Error ? error : new Error(String(error))
          );
        });

      return drone;
    } catch (error) {
      // Mark task as failed if hatching fails
      await this._taskQueue.markFailed(
        task.id,
        error instanceof Error ? error : new Error(String(error))
      );
      return undefined;
    }
  }

  // ============================================
  // V2 Hive Management Methods
  // ============================================

  /**
   * Creates a new HiveV2 instance and registers it with the colony.
   *
   * The hive will manage cells and drones using the v2 architecture.
   * Events from the hive are forwarded to the colony.
   *
   * Async/Sync: Synchronous method (returns immediately).
   *
   * Error handling:
   * - Throws Error if colony has been disposed
   * - Throws Error if no repositories provided in config
   * - Hive creation validates repositories at construction time
   *
   * Cleanup behavior:
   * - Automatically sets up event forwarding from hive to colony
   * - Event listeners are tracked for proper cleanup on hive removal
   * - When hive is removed via removeHiveV2(), all listeners are cleaned up
   *
   * @param config - Hive v2 configuration
   * @returns The created HiveV2 instance
   * @throws {Error} If the colony has been disposed or hive validation fails
   *
   * @example
   * ```typescript
   * const hive = colony.createHive({
   *   name: 'my-project',
   *   repositories: [
   *     { name: 'main', path: '/path/to/repo' }
   *   ],
   *   cleanupPolicy: 'auto',
   * });
   *
   * // Add a cell and spawn a drone
   * const cell = new GitWorktreeCell({ repository: 'main', branch: 'main' });
   * await hive.addCell(cell);
   * const drone = hive.spawnDrone({ cellId: cell.id });
   * ```
   */
  createHive(config: HiveConfigV2): HiveV2 {
    this.checkDisposed();

    // Build options object conditionally to satisfy exactOptionalPropertyTypes
    const options: {
      colonyDefaults?: ColonyDefaults;
      historyStore?: HistoryStore;
      taskQueue?: TaskQueue;
    } = {
      colonyDefaults: this._defaults,
      historyStore: this._historyStore,
    };

    // Only add taskQueue if it's not null
    if (this._taskQueue !== null) {
      options.taskQueue = this._taskQueue;
    }

    const hive = new HiveV2(config, options);

    this._hivesV2.set(hive.id, hive);

    /**
     * Forward V2 hive events to Colony events.
     *
     * V2 events are mapped to V1-compatible events:
     * - cell:added → cell:added (forwarded as-is)
     * - cell:removed → cell:removed (forwarded as-is)
     * - drone:spawned → drone:hatched (with all fields including cellId)
     * - drone:retired → drone:retired (forwarded as-is)
     *
     * Note: V2 drones have cellId instead of worktreeId.
     */
    const cellAddedHandler = (cellInfo: import("./cell/types").CellInfo) => {
      this.emit("cell:added", cellInfo, hive.id);
    };
    hive.on("cell:added", cellAddedHandler);

    const cellRemovedHandler = (cellId: string) => {
      this.emit("cell:removed", cellId, hive.id);
    };
    hive.on("cell:removed", cellRemovedHandler);

    const droneSpawnedHandler = (droneInfo: DroneInfo) => {
      this.emit("drone:hatched", {
        id: droneInfo.id,
        sessionId: droneInfo.sessionId,
        hiveId: droneInfo.hiveId,
        cwd: droneInfo.cwd,
        status: droneInfo.status,
        createdAt: droneInfo.createdAt,
        metadata: droneInfo.metadata,
        // V2 specific - included for consumers that need it
        cellId: droneInfo.cellId,
        prompt: droneInfo.prompt,
        // V1 worktreeId is undefined for V2 drones
        worktreeId: undefined,
      });
    };
    hive.on("drone:spawned", droneSpawnedHandler);

    const droneRetiredHandler = (droneId: string) => {
      this.emit("drone:retired", droneId);
    };
    hive.on("drone:retired", droneRetiredHandler);

    // Forward task queue events from hive to colony
    const taskQueuedHandler = (task: QueuedTask) => {
      this.emit("task:queued", task);
    };
    hive.on("task:queued", taskQueuedHandler);

    const taskDequeuedHandler = (taskId: string) => {
      this.emit("task:dequeued", taskId, hive.id);
    };
    hive.on("task:dequeued", taskDequeuedHandler);

    // Forward error events from hive to colony
    const errorHandler = (error: Error) => {
      this.emit("error", error);
    };
    hive.on("error", errorHandler);

    // Store cleanup functions for this hive
    this._hiveV2Cleanups.set(hive.id, [
      () => hive.off("cell:added", cellAddedHandler),
      () => hive.off("cell:removed", cellRemovedHandler),
      () => hive.off("drone:spawned", droneSpawnedHandler),
      () => hive.off("drone:retired", droneRetiredHandler),
      () => hive.off("task:queued", taskQueuedHandler),
      () => hive.off("task:dequeued", taskDequeuedHandler),
      () => hive.off("error", errorHandler),
    ]);

    return hive;
  }

  /**
   * Gets a HiveV2 instance by ID.
   *
   * @param hiveId - The hive ID
   * @returns The hive if found, undefined otherwise
   *
   * @example
   * ```typescript
   * const hive = colony.getHiveV2('hive_123');
   * if (hive) {
   *   console.log(`Hive ${hive.name} has ${hive.listCells().length} cells`);
   * }
   * ```
   */
  getHiveV2(hiveId: string): HiveV2 | undefined {
    return this._hivesV2.get(hiveId);
  }

  /**
   * Lists all HiveV2 instances in this colony.
   *
   * @returns Array of HiveV2 instances
   *
   * @example
   * ```typescript
   * const hives = colony.listHivesV2();
   * for (const hive of hives) {
   *   console.log(`${hive.name}: ${hive.listDrones().length} drones`);
   * }
   * ```
   */
  listHivesV2(): HiveV2[] {
    return Array.from(this._hivesV2.values());
  }

  /**
   * Removes a HiveV2 instance from the colony.
   *
   * This will:
   * 1. Detach all cells in the hive (cleanup their execution environments)
   * 2. Remove the hive from the colony's tracking
   * 3. Unsubscribe from hive events
   *
   * Async/Sync: Asynchronous method (returns Promise).
   *
   * Error handling:
   * - Throws Error if hive not found
   * - Throws Error if any cell is occupied by a drone
   * - Cell detachment errors are propagated to caller
   *
   * Cleanup behavior:
   * - DOES NOT automatically retire drones (they will be orphaned)
   * - Detaches all cells, calling their cleanup methods
   * - Removes all event listeners for this hive
   * - Removes hive from colony tracking
   *
   * Note: It's recommended to retire all drones before removing a hive.
   *
   * @param hiveId - The hive ID to remove
   * @throws {Error} If hive is not found or if any cells are occupied
   *
   * @example
   * ```typescript
   * // Retire all drones first
   * const hive = colony.getHiveV2('hive_123');
   * if (hive) {
   *   for (const drone of hive.listDrones()) {
   *     await hive.retireDrone(drone.id);
   *   }
   *   await colony.removeHiveV2('hive_123');
   * }
   * ```
   */
  async removeHiveV2(hiveId: string): Promise<void> {
    const hive = this._hivesV2.get(hiveId);
    if (!hive) {
      throw new Error(`HiveV2 not found: ${hiveId}`);
    }

    // Detach all cells
    const cells = hive.listCells();
    for (const cellInfo of cells) {
      try {
        await hive.removeCell(cellInfo.id);
      } catch (error) {
        // If a cell is occupied, we can't remove it
        throw new Error(
          `Cannot remove hive ${hiveId}: cell ${cellInfo.id} is occupied. ` +
            `Retire all drones before removing the hive. ` +
            `Original error: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }

    // Call cleanup functions for this hive's event listeners
    const cleanupFns = this._hiveV2Cleanups.get(hiveId);
    if (cleanupFns) {
      for (const cleanup of cleanupFns) {
        cleanup();
      }
      this._hiveV2Cleanups.delete(hiveId);
    }

    // Remove all remaining listeners (safety net)
    hive.removeAllListeners();

    // Remove from tracking
    this._hivesV2.delete(hiveId);
  }

  // ============================================
  // Resource Cleanup Methods
  // ============================================

  /**
   * Dispose of the colony and clean up all resources.
   *
   * After disposal, the colony cannot be used. Any subsequent method calls
   * will throw an error.
   *
   * Async/Sync: Synchronous method (returns immediately).
   * This operation is idempotent - calling multiple times is safe.
   *
   * Error handling:
   * - Does not throw errors (safe to call anytime)
   * - Silently returns if already disposed
   *
   * Cleanup behavior:
   * - Sets disposed flag to prevent new operations
   * - Removes all event listeners from colony, hives, and drones
   * - Calls dispose() on all active drones to clean up their resources
   * - Retires all active drones
   * - Clears all V2 hives and their listeners
   * - Clears all processing locks
   * - Does NOT remove worktrees or hives from filesystem
   *
   * Listener lifecycle:
   * - All colony event listeners are removed
   * - All drone event listeners are removed via drone.dispose()
   * - All hive event listeners are removed
   * - Event forwarding cleanup functions are called
   *
   * @example
   * ```typescript
   * const colony = new AIColony();
   * // ... use colony ...
   * colony.dispose();
   * ```
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }

    // Set disposed flag FIRST to prevent any new operations from starting
    this._disposed = true;

    // Clean up event listeners
    for (const cleanup of this._eventCleanupFns) {
      cleanup();
    }
    this._eventCleanupFns = [];

    // Clean up all drones - retire() calls dispose() internally
    for (const drone of this._drones.values()) {
      drone.retire();
    }
    this._drones.clear();

    // Clean up all V2 hives
    for (const hiveId of this._hivesV2.keys()) {
      const cleanupFns = this._hiveV2Cleanups.get(hiveId);
      if (cleanupFns) {
        for (const cleanup of cleanupFns) {
          cleanup();
        }
      }
    }
    this._hiveV2Cleanups.clear();

    for (const hive of this._hivesV2.values()) {
      hive.removeAllListeners();
    }
    this._hivesV2.clear();

    // Clean up processing locks
    this._processingLocks.clear();

    // Remove all colony event listeners
    this.removeAllListeners();
  }
}
