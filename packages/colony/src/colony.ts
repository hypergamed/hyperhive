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

    // Forward HiveManager events to Colony events
    this._hiveManager.on("hive:registered", (hive) => {
      this.emit("hive:registered", hive);
    });
    this._hiveManager.on("hive:removed", (hiveId) => {
      this.emit("hive:removed", hiveId);
    });
    this._hiveManager.on("worktree:created", (worktree) => {
      this.emit("worktree:created", worktree);
    });
    this._hiveManager.on("worktree:removed", (worktreeId, hiveId) => {
      this.emit("worktree:removed", worktreeId, hiveId);
    });

    // Forward TaskQueue events to Colony events
    if (this._taskQueue) {
      this._taskQueue.on("task:queued", (task) => {
        this.emit("task:queued", task);
      });
      this._taskQueue.on("task:dequeued", (taskId, hiveId) => {
        this.emit("task:dequeued", taskId, hiveId);
      });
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
   * @param config - Drone configuration
   * @returns The newly created Drone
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
   * Creates a new Drone that will resume the previous session
   * when buzz() is called.
   *
   * @param sessionId - The SDK session ID to resume
   * @param config - Drone configuration (cwd is required)
   * @returns A new Drone configured to resume the session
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
   * Also deletes the drone's history from the history store.
   * If the drone was in a hive, handles worktree cleanup and queue processing.
   *
   * @param droneId - Drone ID to retire
   * @param options - Retirement options
   */
  retire(droneId: string, options?: { success?: boolean }): void {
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

      drone.retire();
      this._drones.delete(droneId);

      // Delete history (fire and forget)
      void this._historyStore.delete(droneId);

      // Handle worktree cleanup if drone was in a hive
      if (hiveId) {
        void this._hiveManager.handleDroneRetirement(droneId, options?.success ?? true);
      }

      this.emit("drone:retired", droneId);

      // Process next queued task if applicable
      if (hiveId && repositoryName) {
        this.processNextQueuedTask(hiveId, repositoryName).catch((error: unknown) => {
          this.emit("error", error instanceof Error ? error : new Error(String(error)));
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
   * @param config - Hive configuration
   * @returns The registered hive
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
   * @param hiveId - The hive ID to remove
   * @param options - Removal options
   */
  async removeHive(hiveId: string, options?: { forceRemoveWorktrees?: boolean }): Promise<void> {
    await this._hiveManager.removeHive(hiveId, options);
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
   * @param hiveId - The hive ID
   * @param config - Worktree configuration
   * @returns The created worktree
   * @throws {HiveError} If hive not found
   * @throws {WorktreeError} If repository not found or creation fails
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
   * @param worktreeId - The worktree ID to remove
   * @param options - Removal options
   * @param options.force - Force removal even if worktree is in use by a drone
   * @throws {WorktreeError} If worktree is in use and force is false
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

    return drone;
  }

  // ============================================
  // Task Queue Methods
  // ============================================

  /**
   * Checks if there's an active drone working in a hive/repository combination.
   * Used to determine if a new task can be processed immediately.
   *
   * @param hiveId - The hive ID
   * @param repositoryName - The repository name
   * @returns true if there's already a drone working in this hive/repo
   */
  private hasActiveDroneForRepo(hiveId: string, repositoryName: string): boolean {
    for (const drone of this._drones.values()) {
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
   * the task will be processed immediately.
   *
   * @param config - Queued task configuration
   * @returns The task ID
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
    if (!this._taskQueue) {
      throw new Error("Task queue is not enabled");
    }

    const taskId = await this._taskQueue.enqueue(config);

    // Try to process immediately if there's no active drone for this hive/repo
    // Use setImmediate to defer processing until after the current call stack completes
    // This ensures the task is returned to the caller before being dequeued for processing
    if (!this.hasActiveDroneForRepo(config.hiveId, config.repositoryName)) {
      setImmediate(() => {
        this.processNextQueuedTask(config.hiveId, config.repositoryName).catch((error: unknown) => {
          // Errors during task processing should already be handled by processNextQueuedTask
          // This catch is a safety net for any unexpected errors
          this.emit("error", error instanceof Error ? error : new Error(String(error)));
        });
      });
    }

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

    // Use peek to get the next pending task without removing it
    const task = await this._taskQueue.peek(hiveId, repositoryName);
    if (!task) {
      return undefined;
    }

    try {
      // Mark task as processing - this claims the task and prevents other processors from taking it
      const marked = await this._taskQueue.markProcessing(task.id);
      if (!marked) {
        // Task was already claimed by another processor
        return undefined;
      }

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
   * @param config - Hive v2 configuration
   * @returns The created HiveV2 instance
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

    // Forward cell events from hive to colony
    hive.on("cell:added", (cellInfo) => {
      this.emit("cell:added", cellInfo, hive.id);
    });

    hive.on("cell:removed", (cellId) => {
      this.emit("cell:removed", cellId, hive.id);
    });

    // Forward drone events from hive to colony
    // Map hive events to colony events with consistent naming
    hive.on("drone:spawned", (droneInfo) => {
      this.emit("drone:hatched", {
        id: droneInfo.id,
        sessionId: droneInfo.sessionId,
        cwd: droneInfo.cwd,
        status: droneInfo.status,
        createdAt: droneInfo.createdAt,
        metadata: droneInfo.metadata,
      });
    });

    hive.on("drone:retired", (droneId) => {
      this.emit("drone:retired", droneId);
    });

    // Forward task queue events from hive to colony
    hive.on("task:queued", (task) => {
      this.emit("task:queued", task);
    });

    hive.on("task:dequeued", (taskId) => {
      this.emit("task:dequeued", taskId, hive.id);
    });

    // Forward error events from hive to colony
    hive.on("error", (error) => {
      this.emit("error", error);
    });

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
   * Note: This does NOT retire drones - they will continue to exist but be orphaned.
   * It's recommended to retire all drones before removing a hive.
   *
   * @param hiveId - The hive ID to remove
   * @throws {Error} If hive is not found or if cells cannot be detached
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

    // Remove event listeners
    hive.removeAllListeners();

    // Remove from tracking
    this._hivesV2.delete(hiveId);
  }
}
