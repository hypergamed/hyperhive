import { Drone } from "./drone";
import type {
  ColonyConfig,
  DroneConfig,
  DroneInfo,
  ColonyDefaults,
  ColonyHooks,
  AgentDefinition,
  ColonyEvents,
  HiveConfig,
} from "./types";
import { createTypedEmitter } from "./types";
import type { HistoryStore } from "./history/types";
import { InMemoryHistoryStore } from "./history/in-memory-store";
import type { TaskQueue, QueuedTask } from "./queue/types";
import { InMemoryTaskQueue } from "./queue";
import { Hive } from "./hive/hive";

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
  private readonly _taskQueue: TaskQueue | null;
  private readonly _hives = new Map<string, Hive>();
  private readonly _hiveCleanups = new Map<string, (() => void)[]>();
  private _disposed = false;
  private _eventCleanupFns: (() => void)[] = [];

  constructor(config?: ColonyConfig) {
    super();

    this._defaults = config?.defaults ?? {};
    this._agents = config?.agents ?? {};
    this._hooks = config?.hooks ?? {};
    this._historyStore = config?.historyStore ?? new InMemoryHistoryStore();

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
   * Sets up event forwarding from TaskQueue to Colony.
   * Tracks cleanup functions for proper disposal.
   */
  private setupEventForwarding(): void {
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
   *
   * Cleanup behavior:
   * - Calls drone.retire() which calls drone.dispose() internally
   * - drone.dispose() cleans up all event listeners and internal state
   * - Triggers onRetire callback to remove drone from tracking
   * - Removes drone from colony tracking (_drones map)
   * - Deletes drone's history from history store
   *
   * @param droneId - Drone ID to retire
   * @throws {Error} If droneId format is invalid
   *
   * @example
   * ```typescript
   * const drone = await colony.hatch({ cwd: '/project' });
   * await drone.buzz('Fix bug');
   * colony.retire(drone.id);
   * ```
   */
  retire(droneId: string): void {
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
      // Call drone.retire() - this will:
      // 1. Call drone.dispose() to clean up listeners and internal state
      // 2. Trigger the onRetire callback which:
      //    - Removes drone from _drones map
      //    - Deletes history from history store
      drone.retire();

      this.emit("drone:retired", droneId);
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

  /**
   * Gets the TaskQueue instance (if enabled).
   */
  get taskQueue(): TaskQueue | null {
    return this._taskQueue;
  }

  // ============================================
  // Hive Management Methods
  // ============================================

  /**
   * Creates a new Hive instance and registers it with the colony.
   *
   * The hive will manage cells and drones.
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
   * - When hive is removed via removeHive(), all listeners are cleaned up
   *
   * @param config - Hive configuration
   * @returns The created Hive instance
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
  createHive(config: HiveConfig): Hive {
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

    const hive = new Hive(config, options);

    this._hives.set(hive.id, hive);

    // Emit hive:created event
    this.emit("hive:created", hive.id);

    /**
     * Forward hive events to Colony events.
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
        cwd: droneInfo.cwd,
        status: droneInfo.status,
        createdAt: droneInfo.createdAt,
        metadata: droneInfo.metadata,
        hiveId: hive.id,
        cellId: droneInfo.cellId,
        prompt: droneInfo.prompt,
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
    this._hiveCleanups.set(hive.id, [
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
   * Gets a Hive instance by ID.
   *
   * @param hiveId - The hive ID
   * @returns The hive if found, undefined otherwise
   *
   * @example
   * ```typescript
   * const hive = colony.getHive('hive_123');
   * if (hive) {
   *   console.log(`Hive ${hive.name} has ${hive.listCells().length} cells`);
   * }
   * ```
   */
  getHive(hiveId: string): Hive | undefined {
    return this._hives.get(hiveId);
  }

  /**
   * Lists all Hive instances in this colony.
   *
   * @returns Array of Hive instances
   *
   * @example
   * ```typescript
   * const hives = colony.listHives();
   * for (const hive of hives) {
   *   console.log(`${hive.name}: ${hive.listDrones().length} drones`);
   * }
   * ```
   */
  listHives(): Hive[] {
    return Array.from(this._hives.values());
  }

  /**
   * Removes a Hive instance from the colony.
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
   * const hive = colony.getHive('hive_123');
   * if (hive) {
   *   for (const drone of hive.listDrones()) {
   *     await hive.retireDrone(drone.id);
   *   }
   *   await colony.removeHive('hive_123');
   * }
   * ```
   */
  async removeHive(hiveId: string): Promise<void> {
    const hive = this._hives.get(hiveId);
    if (!hive) {
      throw new Error(`Hive not found: ${hiveId}`);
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
    const cleanupFns = this._hiveCleanups.get(hiveId);
    if (cleanupFns) {
      for (const cleanup of cleanupFns) {
        cleanup();
      }
      this._hiveCleanups.delete(hiveId);
    }

    // Remove all remaining listeners (safety net)
    hive.removeAllListeners();

    // Emit hive:removed event
    this.emit("hive:removed", hiveId);

    // Remove from tracking
    this._hives.delete(hiveId);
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
   * - Clears all hives and their listeners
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

    // Clean up all hives
    for (const hiveId of this._hives.keys()) {
      const cleanupFns = this._hiveCleanups.get(hiveId);
      if (cleanupFns) {
        for (const cleanup of cleanupFns) {
          cleanup();
        }
      }
    }
    this._hiveCleanups.clear();

    for (const hive of this._hives.values()) {
      hive.removeAllListeners();
    }
    this._hives.clear();

    // Remove all colony event listeners
    this.removeAllListeners();
  }
}
