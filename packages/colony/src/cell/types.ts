/**
 * Cell types for Hyperhive v2 architecture.
 * A Cell is an execution environment where a Drone operates.
 */

/**
 * Supported cell types.
 */
export type CellType = "git-worktree" | "ssh" | "container" | "local";

/**
 * Cell lifecycle status.
 * - pending: Cell created but not yet attached to a hive
 * - creating: Cell is being set up (e.g., git worktree add, SSH connect)
 * - idle: Cell is ready and available for a drone
 * - occupied: A drone is currently using this cell
 * - error: Cell encountered an error
 * - removing: Cell is being cleaned up
 */
export type CellStatus = "pending" | "creating" | "idle" | "occupied" | "error" | "removing";

/**
 * Result of a command execution in a cell.
 */
export interface CommandResult {
  /**
   * Exit code of the command.
   */
  exitCode: number;

  /**
   * Standard output.
   */
  stdout: string;

  /**
   * Standard error.
   */
  stderr: string;

  /**
   * Whether the command succeeded (exitCode === 0).
   */
  success: boolean;
}

/**
 * Options for command execution.
 */
export interface ExecOptions {
  /**
   * Working directory for the command.
   * If not specified, uses the cell's working directory.
   */
  cwd?: string;

  /**
   * Environment variables to set.
   */
  env?: Record<string, string>;

  /**
   * Timeout in milliseconds.
   */
  timeout?: number;
}

/**
 * Context provided by Hive when a cell is attached.
 */
export interface HiveContext {
  /**
   * ID of the hive this cell is being attached to.
   */
  hiveId: string;

  /**
   * Get repository configuration by name.
   */
  getRepository(name: string): RepositoryConfig | undefined;

  /**
   * Get absolute path to a repository.
   */
  getRepositoryPath(name: string): string | undefined;
}

/**
 * Repository configuration within a hive.
 */
export interface RepositoryConfig {
  /**
   * Unique name for this repository within the hive.
   */
  name: string;

  /**
   * Absolute path to the repository (for local repos).
   */
  path?: string;

  /**
   * Remote URL for the repository (for cloning).
   */
  url?: string;

  /**
   * Default branch name.
   */
  defaultBranch?: string;
}

// =============================================================================
// Cell Configuration Types (per cell type)
// =============================================================================

/**
 * Configuration for GitWorktreeCell.
 */
export interface GitWorktreeCellConfig {
  /**
   * Name of the repository (from hive's repositories).
   */
  repository: string;

  /**
   * Existing branch to checkout.
   * Mutually exclusive with newBranch.
   */
  branch?: string;

  /**
   * Create a new branch with this name.
   * Mutually exclusive with branch.
   */
  newBranch?: string;

  /**
   * Base branch for the new branch.
   * Only used when newBranch is specified.
   * Defaults to repository's defaultBranch or HEAD.
   */
  baseBranch?: string;

  /**
   * Custom suffix for the worktree directory.
   * Defaults to auto-generated ID.
   */
  suffix?: string;
}

/**
 * Configuration for SshCell.
 */
export interface SshCellConfig {
  /**
   * SSH host to connect to.
   */
  host: string;

  /**
   * SSH user.
   */
  user: string;

  /**
   * SSH port.
   * @default 22
   */
  port?: number;

  /**
   * Path to SSH private key.
   */
  keyPath?: string;

  /**
   * SSH password (not recommended, use keyPath instead).
   */
  password?: string;

  /**
   * Working directory on the remote host.
   */
  workingDirectory: string;
}

/**
 * Volume mount configuration for ContainerCell.
 */
export interface VolumeMount {
  /**
   * Host path to mount.
   */
  host: string;

  /**
   * Container path to mount to.
   */
  container: string;

  /**
   * Mount as read-only.
   * @default false
   */
  readonly?: boolean;
}

/**
 * Configuration for ContainerCell.
 */
export interface ContainerCellConfig {
  /**
   * Container image to use.
   */
  image: string;

  /**
   * Working directory inside the container.
   * @default "/workspace"
   */
  workingDirectory?: string;

  /**
   * Volume mounts.
   */
  volumes?: VolumeMount[];

  /**
   * Environment variables for the container.
   */
  env?: Record<string, string>;

  /**
   * Additional docker run arguments.
   */
  dockerArgs?: string[];
}

/**
 * Configuration for LocalCell.
 */
export interface LocalCellConfig {
  /**
   * Absolute path to the local directory.
   */
  path: string;
}

/**
 * Union type for all cell configurations with type discriminator.
 */
export type CellConfig =
  | ({ type: "git-worktree" } & GitWorktreeCellConfig)
  | ({ type: "ssh" } & SshCellConfig)
  | ({ type: "container" } & ContainerCellConfig)
  | ({ type: "local" } & LocalCellConfig);

// =============================================================================
// Cell Interface
// =============================================================================

/**
 * Cell information for listing/serialization.
 */
export interface CellInfo {
  /**
   * Unique cell ID.
   */
  id: string;

  /**
   * Cell type.
   */
  type: CellType;

  /**
   * Current status.
   */
  status: CellStatus;

  /**
   * ID of the hive this cell belongs to (if attached).
   */
  hiveId: string | undefined;

  /**
   * ID of the drone currently using this cell (if occupied).
   */
  droneId: string | undefined;

  /**
   * When this cell was created.
   */
  createdAt: Date;

  /**
   * Working directory path.
   */
  workingDirectory: string | undefined;
}

/**
 * Events emitted by a Cell.
 */
export interface CellEvents {
  /**
   * Emitted when cell status changes.
   */
  status: [status: CellStatus, previousStatus: CellStatus];

  /**
   * Emitted when a drone occupies the cell.
   */
  occupied: [droneId: string];

  /**
   * Emitted when a drone releases the cell.
   */
  released: [droneId: string];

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
 * Abstract Cell interface.
 * All cell types must implement this interface.
 */
export interface Cell {
  /**
   * Unique cell ID.
   */
  readonly id: string;

  /**
   * Cell type identifier.
   */
  readonly type: CellType;

  /**
   * Current status.
   */
  readonly status: CellStatus;

  /**
   * ID of the hive this cell belongs to (set after attach).
   */
  readonly hiveId: string | undefined;

  /**
   * ID of the drone currently using this cell.
   */
  readonly droneId: string | undefined;

  /**
   * When this cell was created.
   */
  readonly createdAt: Date;

  // =========================================================================
  // Lifecycle Methods
  // =========================================================================

  /**
   * Attach this cell to a hive.
   * Called by hive.addCell().
   * Performs any setup needed (e.g., create git worktree, connect SSH).
   *
   * @param context - Hive context providing repository info
   * @throws Error if cell is already attached or setup fails
   */
  attach(context: HiveContext): Promise<void>;

  /**
   * Detach this cell from its hive.
   * Performs cleanup (e.g., remove git worktree, disconnect SSH).
   *
   * @throws Error if cell is occupied by a drone
   */
  detach(): Promise<void>;

  // =========================================================================
  // Occupancy Methods
  // =========================================================================

  /**
   * Mark this cell as occupied by a drone.
   *
   * @param droneId - ID of the drone occupying this cell
   * @throws Error if cell is not idle or already occupied
   */
  occupy(droneId: string): void;

  /**
   * Atomically try to occupy the cell. Returns true if successful, false if cell was not idle.
   * This is thread-safe and prevents race conditions.
   *
   * @param droneId - ID of the drone trying to occupy this cell
   * @returns true if cell was successfully occupied, false if cell was not idle
   */
  tryOccupy(droneId: string): boolean;

  /**
   * Release this cell from drone occupation.
   *
   * @throws Error if cell is not occupied
   */
  release(): void;

  /**
   * Check if the cell is currently occupied.
   */
  isOccupied(): boolean;

  /**
   * Check if the cell is idle and available.
   */
  isIdle(): boolean;

  /**
   * Check if the cell is attached to a hive.
   */
  isAttached(): boolean;

  // =========================================================================
  // Operations
  // =========================================================================

  /**
   * Get the working directory for this cell.
   *
   * @throws Error if cell is not attached
   */
  getWorkingDirectory(): string;

  /**
   * Execute a command in this cell.
   *
   * @param cmd - Command to execute
   * @param options - Execution options
   * @throws Error if cell is not attached
   */
  executeCommand(cmd: string, options?: ExecOptions): Promise<CommandResult>;

  /**
   * Read a file from this cell.
   *
   * @param path - Relative path to the file
   * @throws Error if cell is not attached or file not found
   */
  readFile(path: string): Promise<string>;

  /**
   * Write a file to this cell.
   *
   * @param path - Relative path to the file
   * @param content - File content
   * @throws Error if cell is not attached
   */
  writeFile(path: string, content: string): Promise<void>;

  /**
   * List files matching a glob pattern.
   *
   * @param pattern - Glob pattern
   * @throws Error if cell is not attached
   */
  listFiles(pattern: string): Promise<string[]>;

  /**
   * Check if a file exists.
   *
   * @param path - Relative path to the file
   * @throws Error if cell is not attached
   */
  fileExists(path: string): Promise<boolean>;

  // =========================================================================
  // Info
  // =========================================================================

  /**
   * Get cell info for serialization/listing.
   */
  getInfo(): CellInfo;

  // =========================================================================
  // Events
  // =========================================================================

  /**
   * Subscribe to cell events.
   */
  on<K extends keyof CellEvents>(event: K, listener: (...args: CellEvents[K]) => void): this;

  /**
   * Unsubscribe from cell events.
   */
  off<K extends keyof CellEvents>(event: K, listener: (...args: CellEvents[K]) => void): this;

  /**
   * Subscribe to cell events (once).
   */
  once<K extends keyof CellEvents>(event: K, listener: (...args: CellEvents[K]) => void): this;
}
