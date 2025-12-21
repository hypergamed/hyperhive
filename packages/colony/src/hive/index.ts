// Types (v1)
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

// Classes (v1)
export { HiveManager } from "./hive-manager";
export { DefaultWorktreeManager } from "./worktree-manager";

// Classes (v2)
export { Hive as HiveV2 } from "./hive";

// Types (v2)
export type { HiveEvents, HiveInfo as HiveInfoV2, HiveTaskConfig } from "./hive";

// Errors
export { HiveError, WorktreeError, GitWorktreeError } from "./errors";
