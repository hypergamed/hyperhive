import crypto from "crypto";
import * as path from "path";
import { createTypedEmitter } from "../types";
import type { HiveConfigV2, CellCleanupPolicy, DroneSpawnConfig, DroneInfo } from "../types";
import type { Cell, CellInfo, HiveContext, RepositoryConfig } from "../cell/types";
import type { TaskQueue, QueuedTask, TaskQueueInfo } from "../queue/types";
import { HiveError } from "./errors";
import { Drone } from "../drone";
import type { ColonyDefaults } from "../types";
import type { HistoryStore } from "../history/types";

/**
 * Repository information for a hive.
 */
export interface HiveRepository {
  /**
   * Unique name for this repository within the hive.
   */
  name: string;

  /**
   * Absolute path to the repository (for local repos).
   */
  path: string | undefined;

  /**
   * Remote URL for the repository (for cloning).
   */
  url: string | undefined;

  /**
   * Default branch name.
   */
  defaultBranch: string | undefined;
}

/**
 * Events emitted by a Hive.
 */
export interface HiveEvents {
  /**
   * Emitted when a cell is added to the hive.
   */
  "cell:added": [cell: CellInfo];

  /**
   * Emitted when a cell is removed from the hive.
   */
  "cell:removed": [cellId: string];

  /**
   * Emitted when a drone is spawned in the hive.
   */
  "drone:spawned": [drone: DroneInfo];

  /**
   * Emitted when a drone is retired from the hive.
   */
  "drone:retired": [droneId: string];

  /**
   * Emitted when a task is added to the queue.
   */
  "task:queued": [task: QueuedTask];

  /**
   * Emitted when a task is dequeued.
   */
  "task:dequeued": [taskId: string];

  /**
   * Emitted when an error occurs.
   */
  error: [error: Error];

  /**
   * Index signature for EventMap compatibility.
   */
  [key: string]: unknown[];
}

/**
 * Information about a hive.
 */
export interface HiveInfo {
  /**
   * Unique hive ID.
   */
  id: string;

  /**
   * Human-readable name.
   */
  name: string;

  /**
   * Repositories in this hive.
   */
  repositories: readonly HiveRepository[];

  /**
   * Cleanup policy for cells.
   */
  cleanupPolicy: CellCleanupPolicy;

  /**
   * When this hive was created.
   */
  createdAt: Date;

  /**
   * Number of cells in this hive.
   */
  cellCount: number;

  /**
   * Number of active drones.
   */
  droneCount: number;

  /**
   * Custom metadata.
   */
  metadata: Record<string, unknown>;
}

/**
 * Configuration for enqueueing a task in a hive.
 */
export interface HiveTaskConfig {
  /**
   * Cell to execute the task in.
   */
  cellId: string;

  /**
   * Drone configuration for the task.
   */
  droneConfig?: Partial<DroneSpawnConfig>;

  /**
   * The prompt to send to the drone.
   */
  prompt: string;

  /**
   * Task priority (higher = more important).
   * @default 0
   */
  priority?: number;

  /**
   * Custom metadata.
   */
  metadata?: Record<string, unknown>;
}

/**
 * Hive class for Hyperhive v2 architecture.
 *
 * A Hive is a "project" container that:
 * - Manages cells (execution environments)
 * - Spawns and manages drones
 * - Provides a task queue for pending work
 * - Enforces cleanup policies
 *
 * Architecture: Colony → Hive → Cell → Drone
 *
 * Thread-safety & Concurrency:
 * This class is designed for JavaScript's single-threaded event loop. Key operations
 * use atomic patterns to prevent race conditions:
 * - spawnDrone(): Uses cell.tryOccupy() for atomic cell occupation
 * - retireDrone(): Verifies cell ownership before releasing
 * - Cell operations are atomic at the cell level via BaseCell.tryOccupy()
 *
 * Concurrency expectations:
 * - Multiple async operations can safely spawn/retire drones concurrently
 * - Cell occupation is atomic (check-and-set in single tick)
 * - Failed operations include race condition detection and better error messages
 * - All state updates complete synchronously before yielding to event loop
 *
 * @example
 * ```typescript
 * const hive = new Hive({
 *   name: 'my-project',
 *   repositories: [{ name: 'main', path: '/path/to/repo' }],
 *   cleanupPolicy: 'auto'
 * });
 *
 * // Add a cell
 * const cell = new GitWorktreeCell({ repository: 'main', branch: 'main' });
 * await hive.addCell(cell);
 *
 * // Spawn a drone in the cell
 * const drone = await hive.spawnDrone({ cellId: cell.id });
 * await drone.buzz('Implement feature X');
 *
 * // Retire the drone (applies cleanup policy)
 * await hive.retireDrone(drone.id);
 * ```
 */
export class Hive extends createTypedEmitter<HiveEvents>() {
  /**
   * Unique hive identifier.
   */
  readonly id: string;

  /**
   * Human-readable name for the hive.
   */
  readonly name: string;

  /**
   * Repositories included in this hive.
   */
  readonly repositories: readonly HiveRepository[];

  /**
   * Cleanup policy for cells.
   */
  readonly cleanupPolicy: CellCleanupPolicy;

  /**
   * When this hive was created.
   */
  readonly createdAt: Date;

  /**
   * Custom metadata.
   */
  readonly metadata: Record<string, unknown>;

  /**
   * Base directory for git worktree cells.
   * Defaults to "{first-repo}/../.hyperhive-worktrees/{hiveId}"
   */
  readonly worktreeBaseDir: string;

  /**
   * Colony defaults for drone configuration.
   * @internal
   */
  private readonly _colonyDefaults: ColonyDefaults | undefined;

  /**
   * History store for persisting conversation history.
   * @internal
   */
  private readonly _historyStore: HistoryStore | undefined;

  /**
   * Task queue for managing pending tasks.
   * @internal
   */
  private readonly _taskQueue: TaskQueue | undefined;

  /**
   * Map of cell ID to cell instance.
   * @internal
   */
  private readonly _cells = new Map<string, Cell>();

  /**
   * Map of drone ID to drone instance.
   * @internal
   */
  private readonly _drones = new Map<string, Drone>();

  /**
   * Map of drone ID to cell ID.
   * Tracks which cell each drone is using.
   * @internal
   */
  private readonly _droneToCell = new Map<string, string>();

  /**
   * Creates a new Hive instance.
   *
   * @param config - Hive configuration
   * @param options - Additional options for colony integration
   */
  constructor(
    config: HiveConfigV2,
    options?: {
      colonyDefaults?: ColonyDefaults;
      historyStore?: HistoryStore;
      taskQueue?: TaskQueue;
    }
  ) {
    super();

    if (config.repositories.length === 0) {
      throw new Error("Hive must have at least one repository");
    }

    // Validate hive name
    if (!config.name || config.name.trim().length === 0) {
      throw new Error("Hive name cannot be empty");
    }

    if (config.name.length > 200) {
      throw new Error("Hive name cannot exceed 200 characters");
    }

    if (!/^[a-zA-Z0-9_\s-]+$/.test(config.name)) {
      throw new Error(
        "Hive name must contain only alphanumeric characters, spaces, underscores, and hyphens"
      );
    }

    // Validate repositories
    for (const repo of config.repositories) {
      if (!repo.name || repo.name.trim().length === 0) {
        throw new Error("Repository name cannot be empty");
      }

      if (!/^[a-zA-Z0-9_-]+$/.test(repo.name)) {
        throw new Error(
          `Repository name "${repo.name}" must contain only alphanumeric characters, underscores, and hyphens`
        );
      }

      // Each repository must have either path or url
      if (!repo.path && !repo.url) {
        throw new Error(`Repository "${repo.name}" must have either a path or url configured`);
      }

      // Validate path is absolute if provided
      if (repo.path && !path.isAbsolute(repo.path)) {
        throw new Error(`Repository "${repo.name}" path must be absolute (got: ${repo.path})`);
      }

      // Validate url looks like a URL if provided
      if (repo.url) {
        const isValidUrl =
          repo.url.startsWith("http://") ||
          repo.url.startsWith("https://") ||
          repo.url.startsWith("git@");
        if (!isValidUrl) {
          throw new Error(
            `Repository "${repo.name}" url must start with http://, https://, or git@ (got: ${repo.url})`
          );
        }
      }
    }

    this.id = `hive_${crypto.randomUUID()}`;
    this.name = config.name;
    this.repositories = Object.freeze(
      config.repositories.map((repo) => ({
        name: repo.name,
        path: repo.path,
        url: repo.url,
        defaultBranch: repo.defaultBranch,
      }))
    );
    this.cleanupPolicy = config.cleanupPolicy ?? "auto";
    this.createdAt = new Date();
    this.metadata = config.metadata ?? {};

    // Determine worktree base directory with proper type safety
    const [firstRepo] = config.repositories;
    if (!firstRepo) {
      throw new Error("Hive must have at least one repository");
    }

    this.worktreeBaseDir =
      config.worktreeBaseDir ??
      (firstRepo.path
        ? path.join(path.dirname(firstRepo.path), ".hyperhive-worktrees", this.id)
        : path.join(process.cwd(), ".hyperhive-worktrees", this.id));

    this._colonyDefaults = options?.colonyDefaults;
    this._historyStore = options?.historyStore;
    this._taskQueue = options?.taskQueue;
  }

  // ===========================================================================
  // Cell Management
  // ===========================================================================

  /**
   * Add a cell to this hive.
   *
   * The cell must be in "pending" status. This method will:
   * 1. Validate the cell is pending
   * 2. Call cell.attach(context) to set up the execution environment
   * 3. Store the cell in the hive
   * 4. Emit a "cell:added" event
   *
   * @param cell - The cell to add
   * @throws {HiveError} If cell is not pending or attach fails
   */
  async addCell(cell: Cell): Promise<void> {
    if (cell.status !== "pending") {
      throw new HiveError(
        `Cannot add cell ${cell.id}: cell must be in "pending" status (current: ${cell.status})`,
        this.id
      );
    }

    if (this._cells.has(cell.id)) {
      throw new HiveError(`Cell ${cell.id} is already in hive ${this.id}`, this.id);
    }

    const context: HiveContext = {
      hiveId: this.id,
      getRepository: (name: string) => this.getRepository(name),
      getRepositoryPath: (name: string) => this.getRepositoryPath(name),
    };

    try {
      await cell.attach(context);
      this._cells.set(cell.id, cell);
      this.emit("cell:added", cell.getInfo());
    } catch (error) {
      throw new HiveError(
        `Failed to attach cell ${cell.id} to hive ${this.id}: ${error instanceof Error ? error.message : String(error)}`,
        this.id
      );
    }
  }

  /**
   * Remove a cell from this hive.
   *
   * The cell must not be occupied by a drone. This method will:
   * 1. Validate the cell is not occupied
   * 2. Call cell.detach() to clean up the execution environment
   * 3. Remove the cell from the hive
   * 4. Emit a "cell:removed" event
   *
   * @param cellId - ID of the cell to remove
   * @throws {HiveError} If cell is occupied or not found
   */
  async removeCell(cellId: string): Promise<void> {
    const cell = this._cells.get(cellId);
    if (!cell) {
      throw new HiveError(`Cell ${cellId} not found in hive ${this.id}`, this.id);
    }

    if (cell.isOccupied()) {
      throw new HiveError(
        `Cannot remove cell ${cellId}: cell is occupied by drone ${cell.droneId ?? "unknown"}`,
        this.id
      );
    }

    try {
      await cell.detach();
      this._cells.delete(cellId);
      this.emit("cell:removed", cellId);
    } catch (error) {
      throw new HiveError(
        `Failed to detach cell ${cellId} from hive ${this.id}: ${error instanceof Error ? error.message : String(error)}`,
        this.id
      );
    }
  }

  /**
   * Get a cell by ID.
   *
   * @param cellId - The cell ID
   * @returns The cell if found, undefined otherwise
   */
  getCell(cellId: string): Cell | undefined {
    return this._cells.get(cellId);
  }

  /**
   * List all cells in this hive.
   *
   * @returns Array of cell info
   */
  listCells(): CellInfo[] {
    return Array.from(this._cells.values()).map((cell) => cell.getInfo());
  }

  // ===========================================================================
  // Drone Management
  // ===========================================================================

  /**
   * Spawns a new drone in the specified cell.
   *
   * This method performs the following steps:
   * 1. Validates the cell exists and is idle (not occupied)
   * 2. Atomically marks the cell as occupied by the new drone
   * 3. Creates a Drone instance with the cell's working directory
   * 4. Stores the drone and emits a "drone:spawned" event
   *
   * Async/Sync: This is a synchronous method. The drone is created immediately.
   *
   * Error handling:
   * - Throws HiveError if cell not found or already occupied
   * - On drone creation failure, automatically releases cell and cleans up
   * - All errors are thrown immediately (not emitted)
   *
   * Cleanup behavior:
   * - If drone creation fails after cell occupation, the cell is automatically released
   * - The drone is removed from internal maps on failure
   * - Original error is preserved and rethrown after cleanup
   *
   * @param config - Drone spawn configuration
   * @returns The spawned drone
   * @throws {HiveError} If cell is not found, already occupied, or spawn fails
   *
   * @example
   * ```typescript
   * const drone = hive.spawnDrone({ cellId: 'cell_123' });
   * drone.on('complete', () => hive.retireDrone(drone.id));
   * await drone.buzz('Implement feature X');
   * ```
   */
  spawnDrone(config: DroneSpawnConfig): Drone {
    const cell = this._cells.get(config.cellId);
    if (!cell) {
      throw new HiveError(`Cell ${config.cellId} not found in hive ${this.id}`, this.id);
    }

    const droneId = `drone_${crypto.randomUUID()}`;

    try {
      // Atomically mark cell as occupied BEFORE accessing cell properties
      // This ensures no other operation can access the cell between occupation check and state change
      if (!cell.tryOccupy(droneId)) {
        // Re-verify cell still exists for better error message (handles concurrent cell removal)
        if (!this._cells.has(config.cellId)) {
          throw new HiveError(
            `Cannot spawn drone: cell ${config.cellId} was removed during spawn attempt`,
            this.id
          );
        }
        throw new HiveError(
          `Cannot spawn drone: cell ${config.cellId} is not idle (status: ${cell.status})`,
          this.id
        );
      }

      // Get working directory AFTER successful occupation
      const workingDirectory = cell.getWorkingDirectory();

      // Create drone configuration
      const droneConfig = {
        cwd: workingDirectory,
        hiveId: this.id,
        cellId: config.cellId,
        model: config.model,
        systemPrompt: config.systemPrompt,
        tools: config.tools,
        permissionMode: config.permissionMode,
        maxThinkingTokens: config.maxThinkingTokens,
        agents: config.agents,
        mcpServers: config.mcpServers,
        metadata: config.metadata,
        interactiveTools: config.interactiveTools,
        onToolInput: config.onToolInput,
        inputTimeoutMs: config.inputTimeoutMs,
      };

      // Create drone
      const drone = new Drone(droneId, droneConfig, this._colonyDefaults, this._historyStore);

      // Store drone in maps
      this._drones.set(droneId, drone);
      this._droneToCell.set(droneId, config.cellId);

      // Emit event
      this.emit("drone:spawned", {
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
      });

      return drone;
    } catch (error) {
      // Clean up drone from maps if it was added
      this._drones.delete(droneId);
      this._droneToCell.delete(droneId);

      // If we occupied the cell, release it
      // Verify this drone actually occupied the cell before releasing
      if (cell.isOccupied() && cell.droneId === droneId) {
        try {
          cell.release();
        } catch (releaseError) {
          // Log but don't lose original error
          this.emit(
            "error",
            new HiveError(
              `Failed to release cell ${config.cellId} during error recovery: ${releaseError instanceof Error ? releaseError.message : String(releaseError)}`,
              this.id
            )
          );
        }
      }

      throw new HiveError(
        `Failed to spawn drone in cell ${config.cellId}: ${error instanceof Error ? error.message : String(error)}`,
        this.id
      );
    }
  }

  /**
   * Get a drone by ID.
   *
   * @param droneId - The drone ID
   * @returns The drone if found, undefined otherwise
   */
  getDrone(droneId: string): Drone | undefined {
    return this._drones.get(droneId);
  }

  /**
   * List all drones in this hive.
   *
   * @returns Array of drone info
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
      worktreeId: undefined,
      cellId: drone.cellId,
      prompt: drone.prompt,
    }));
  }

  /**
   * Retire a drone.
   *
   * This method will:
   * 1. Get the drone by ID
   * 2. Get the cell the drone is using
   * 3. Call drone.retire() to clean up drone resources (calls dispose() internally)
   * 4. Call cell.release() to release the cell
   * 5. Apply the cleanup policy (potentially remove the cell)
   * 6. Remove the drone from hive tracking and emit a "drone:retired" event
   *
   * Cleanup operations:
   * - drone.retire() calls drone.dispose() which removes all event listeners
   * - Cell is released and optionally removed based on cleanup policy
   * - Drone is removed from hive's internal maps
   *
   * @param droneId - ID of the drone to retire
   * @param success - Whether the drone completed successfully (used for cleanup policy)
   * @throws {HiveError} If drone is not found
   */
  async retireDrone(droneId: string, success = true): Promise<void> {
    const drone = this._drones.get(droneId);
    if (!drone) {
      throw new HiveError(`Drone ${droneId} not found in hive ${this.id}`, this.id);
    }

    const cellId = this._droneToCell.get(droneId);
    if (!cellId) {
      // Drone has no associated cell, retire drone and remove it
      drone.retire();
      this._drones.delete(droneId);
      this.emit("drone:retired", droneId);
      return;
    }

    const cell = this._cells.get(cellId);
    if (!cell) {
      // Cell was already removed, retire drone and clean up
      drone.retire();
      this._drones.delete(droneId);
      this._droneToCell.delete(droneId);
      this.emit("drone:retired", droneId);
      return;
    }

    // Retire the drone (cleans up listeners and internal state)
    drone.retire();

    // Release the cell
    if (cell.isOccupied() && cell.droneId === droneId) {
      cell.release();
    }

    // Apply cleanup policy
    const shouldCleanup = this.shouldCleanupCell(success);
    if (shouldCleanup) {
      try {
        await this.removeCell(cellId);
      } catch (error) {
        // Log error but continue with drone retirement
        this.emit(
          "error",
          new HiveError(
            `Failed to cleanup cell ${cellId} after retiring drone ${droneId}: ${error instanceof Error ? error.message : String(error)}`,
            this.id
          )
        );
      }
    }

    // Remove drone from tracking
    this._drones.delete(droneId);
    this._droneToCell.delete(droneId);
    this.emit("drone:retired", droneId);
  }

  // ===========================================================================
  // Queue Management
  // ===========================================================================

  /**
   * Enqueue a task in the hive's task queue.
   *
   * @param config - Task configuration
   * @returns The ID of the queued task
   * @throws {HiveError} If no task queue is configured
   */
  enqueue(config: HiveTaskConfig): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const _config = config; // Keep for future implementation

    if (!this._taskQueue) {
      throw new HiveError("No task queue configured for this hive", this.id);
    }

    // Note: The task queue implementation needs to be updated for v2 architecture
    // For now, throw an error indicating this is not yet implemented
    throw new HiveError(
      "Task queue integration for v2 architecture is not yet implemented",
      this.id
    );
  }

  /**
   * Get information about the task queue.
   *
   * @returns Queue info
   * @throws {HiveError} If no task queue is configured
   */
  async getQueueInfo(): Promise<TaskQueueInfo> {
    if (!this._taskQueue) {
      throw new HiveError("No task queue configured for this hive", this.id);
    }

    return this._taskQueue.getQueueInfo();
  }

  // ===========================================================================
  // Info
  // ===========================================================================

  /**
   * Get hive information.
   *
   * @returns Hive info for listing/serialization
   */
  getInfo(): HiveInfo {
    return {
      id: this.id,
      name: this.name,
      repositories: this.repositories,
      cleanupPolicy: this.cleanupPolicy,
      createdAt: this.createdAt,
      cellCount: this._cells.size,
      droneCount: this._drones.size,
      metadata: this.metadata,
    };
  }

  // ===========================================================================
  // Private Helpers
  // ===========================================================================

  /**
   * Get repository configuration by name.
   *
   * @param name - Repository name
   * @returns Repository config if found, undefined otherwise
   * @private
   */
  private getRepository(name: string): RepositoryConfig | undefined {
    const repo = this.repositories.find((r) => r.name === name);
    if (!repo) {
      return undefined;
    }

    const config: RepositoryConfig = {
      name: repo.name,
    };

    if (repo.path !== undefined) {
      config.path = repo.path;
    }
    if (repo.url !== undefined) {
      config.url = repo.url;
    }
    if (repo.defaultBranch !== undefined) {
      config.defaultBranch = repo.defaultBranch;
    }

    return config;
  }

  /**
   * Get repository path by name.
   *
   * @param name - Repository name
   * @returns Repository path if found, undefined otherwise
   * @private
   */
  private getRepositoryPath(name: string): string | undefined {
    return this.repositories.find((r) => r.name === name)?.path;
  }

  /**
   * Determine if a cell should be cleaned up based on the cleanup policy.
   *
   * @param success - Whether the drone completed successfully
   * @returns true if cell should be cleaned up, false otherwise
   * @private
   */
  private shouldCleanupCell(success: boolean): boolean {
    switch (this.cleanupPolicy) {
      case "auto":
        return true;
      case "manual":
        return false;
      case "on-success":
        return success;
      case "on-error":
        return !success;
    }
  }

  // ===========================================================================
  // Cleanup Methods
  // ===========================================================================

  /**
   * Dispose of the hive and clean up all resources.
   *
   * This method performs cleanup of all hive resources:
   * - Retires all active drones (calls dispose() on each)
   * - Detaches all cells
   * - Removes all event listeners
   *
   * After disposal, the hive should not be used.
   * This operation is idempotent - calling multiple times is safe.
   *
   * Note: This method does NOT remove the hive from the colony.
   * If you want to remove the hive completely, use colony.removeHiveV2().
   *
   * Cleanup behavior:
   * - All drones are retired (which calls drone.dispose())
   * - All cells are detached (which cleans up their execution environments)
   * - All event listeners are removed
   * - Internal maps are cleared
   *
   * @throws {HiveError} If any cells are occupied by drones
   *
   * @example
   * ```typescript
   * const hive = colony.createHive({ name: 'my-hive', repositories: [...] });
   * // ... use hive ...
   *
   * // Clean up when done
   * await hive.dispose();
   * ```
   */
  async dispose(): Promise<void> {
    // Retire all drones first
    const droneIds = Array.from(this._drones.keys());
    for (const droneId of droneIds) {
      try {
        await this.retireDrone(droneId);
      } catch (error) {
        // Log error but continue with cleanup
        this.emit(
          "error",
          new HiveError(
            `Failed to retire drone ${droneId} during dispose: ${error instanceof Error ? error.message : String(error)}`,
            this.id
          )
        );
      }
    }

    // Detach all cells
    const cellIds = Array.from(this._cells.keys());
    for (const cellId of cellIds) {
      try {
        await this.removeCell(cellId);
      } catch (error) {
        // Log error but continue with cleanup
        this.emit(
          "error",
          new HiveError(
            `Failed to remove cell ${cellId} during dispose: ${error instanceof Error ? error.message : String(error)}`,
            this.id
          )
        );
      }
    }

    // Clear internal maps
    this._cells.clear();
    this._drones.clear();
    this._droneToCell.clear();

    // Remove all event listeners
    this.removeAllListeners();
  }
}
