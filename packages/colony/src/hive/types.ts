/**
 * Repository configuration within a hive.
 */
export interface HiveRepository {
  /**
   * Unique name for this repository within the hive.
   * Used to identify which repo a worktree belongs to.
   */
  name: string;

  /**
   * Absolute path to the main repository.
   */
  path: string;

  /**
   * Default branch for worktrees (defaults to current HEAD).
   */
  defaultBranch?: string;
}

/**
 * Worktree cleanup policy options.
 */
export type WorktreeCleanupPolicy =
  | "auto" // Cleanup when drone is retired
  | "manual" // Never auto-cleanup, user must call removeWorktree
  | "on-success" // Only cleanup if drone completed successfully
  | "on-error"; // Only cleanup if drone encountered an error

/**
 * Configuration for creating a hive.
 */
export interface HiveConfig {
  /**
   * Unique identifier for this hive.
   */
  id: string;

  /**
   * Human-readable name for the hive.
   */
  name?: string;

  /**
   * Repositories included in this hive.
   * At least one repository is required.
   */
  repositories: HiveRepository[];

  /**
   * Base directory for creating worktrees.
   * Defaults to "{repo.path}/../.hyperhive-worktrees/{hiveId}"
   */
  worktreeBaseDir?: string;

  /**
   * Cleanup policy for worktrees.
   * @default "auto"
   */
  cleanupPolicy?: WorktreeCleanupPolicy;

  /**
   * Custom metadata for the hive.
   */
  metadata?: Record<string, unknown>;
}

/**
 * Registered hive information.
 */
export interface Hive {
  /**
   * Unique identifier.
   */
  readonly id: string;

  /**
   * Human-readable name.
   */
  readonly name: string | undefined;

  /**
   * Repositories in this hive.
   */
  readonly repositories: readonly HiveRepository[];

  /**
   * Base directory for worktrees.
   */
  readonly worktreeBaseDir: string;

  /**
   * Cleanup policy.
   */
  readonly cleanupPolicy: WorktreeCleanupPolicy;

  /**
   * When this hive was registered.
   */
  readonly registeredAt: Date;

  /**
   * Custom metadata.
   */
  readonly metadata: Record<string, unknown>;
}

/**
 * Hive info returned by listHives().
 */
export interface HiveInfo {
  id: string;
  name: string | undefined;
  repositories: readonly HiveRepository[];
  worktreeBaseDir: string;
  cleanupPolicy: WorktreeCleanupPolicy;
  registeredAt: Date;
  activeWorktreeCount: number;
  metadata: Record<string, unknown>;
}

/**
 * Worktree status.
 */
export type WorktreeStatus =
  | "creating" // Git worktree add in progress
  | "ready" // Worktree created and available
  | "in-use" // Drone is attached to this worktree
  | "removing" // Git worktree remove in progress
  | "error"; // Error state

/**
 * Configuration for creating a worktree.
 */
export interface WorktreeConfig {
  /**
   * Name of the repository (from HiveRepository.name).
   */
  repositoryName: string;

  /**
   * Branch name to create worktree from.
   * Defaults to repository's defaultBranch or HEAD.
   */
  branch?: string;

  /**
   * Create a new branch with this name.
   * If set, creates worktree with -b flag.
   */
  newBranch?: string;

  /**
   * Custom suffix for worktree directory.
   * Full path: {worktreeBaseDir}/{repoName}-{suffix}
   * Defaults to auto-generated ID.
   */
  suffix?: string;
}

/**
 * Worktree instance.
 */
export interface Worktree {
  /**
   * Unique worktree ID.
   */
  readonly id: string;

  /**
   * ID of the hive this worktree belongs to.
   */
  readonly hiveId: string;

  /**
   * Name of the repository this worktree is from.
   */
  readonly repositoryName: string;

  /**
   * Absolute path to the worktree directory.
   */
  readonly path: string;

  /**
   * Branch name in this worktree.
   */
  readonly branch: string;

  /**
   * Current status.
   */
  readonly status: WorktreeStatus;

  /**
   * ID of the drone using this worktree (if any).
   */
  readonly droneId: string | undefined;

  /**
   * When this worktree was created.
   */
  readonly createdAt: Date;
}

/**
 * Worktree info for listing.
 */
export interface WorktreeInfo {
  id: string;
  hiveId: string;
  repositoryName: string;
  path: string;
  branch: string;
  status: WorktreeStatus;
  droneId: string | undefined;
  createdAt: Date;
}

/**
 * Result of a git worktree operation.
 */
export interface WorktreeOperationResult {
  success: boolean;
  worktree?: Worktree;
  error?: Error;
}

/**
 * Interface for worktree management operations.
 * Implementations handle git worktree commands.
 */
export interface WorktreeManager {
  /**
   * Creates a new git worktree.
   *
   * @param hiveId - ID of the hive
   * @param repositoryPath - Path to the main repository
   * @param worktreeBaseDir - Base directory for worktrees
   * @param config - Worktree configuration
   * @returns The created worktree
   */
  create(
    hiveId: string,
    repositoryPath: string,
    worktreeBaseDir: string,
    config: WorktreeConfig
  ): Promise<WorktreeOperationResult>;

  /**
   * Removes a git worktree.
   *
   * @param worktree - The worktree to remove
   * @param force - Force removal even if worktree has uncommitted changes
   */
  remove(worktree: Worktree, force?: boolean): Promise<WorktreeOperationResult>;

  /**
   * Lists all worktrees for a repository.
   *
   * @param repositoryPath - Path to the main repository
   */
  list(repositoryPath: string): Promise<WorktreeInfo[]>;

  /**
   * Checks if a worktree exists and is valid.
   *
   * @param worktreePath - Path to the worktree
   */
  exists(worktreePath: string): Promise<boolean>;
}

/**
 * Events emitted by HiveManager.
 */
export interface HiveManagerEvents {
  "hive:registered": [hive: Hive];
  "hive:removed": [hiveId: string];
  "worktree:created": [worktree: Worktree];
  "worktree:removed": [worktreeId: string, hiveId: string];
  "worktree:error": [error: Error, worktreeId: string];
  [key: string]: unknown[];
}
