// Types
export type {
  HiveRepository,
  HiveConfig,
  Hive,
  HiveInfo,
  WorktreeCleanupPolicy,
  WorktreeStatus,
  WorktreeConfig,
  Worktree,
  WorktreeInfo,
  WorktreeOperationResult,
  WorktreeManager,
  HiveManagerEvents,
} from "./types";

// Classes
export { HiveManager } from "./hive-manager";
export { DefaultWorktreeManager } from "./worktree-manager";

// Errors
export { HiveError, WorktreeError, GitWorktreeError } from "./errors";
