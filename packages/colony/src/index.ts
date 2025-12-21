// Classes
export { AIColony } from "./colony";
export { Drone, BUILTIN_INTERACTIVE_TOOLS } from "./drone";

// History
export { InMemoryHistoryStore } from "./history/in-memory-store";
export type {
  HistoryStore,
  HistoryItem,
  HistoryItemType,
  HistoryItemUpdate,
  UserMessageItem,
  AssistantMessageItem,
  ToolExecutionItem,
  ToolExecutionStatus,
  ToolInputItem,
  ToolInputStatus,
  GetHistoryOptions,
  GetHistoryResult,
  GetAllHistoryOptions,
  GetAllHistoryResult,
} from "./history/types";
export type { InMemoryHistoryStoreOptions } from "./history/in-memory-store";

// Hive (v1 - legacy)
/**
 * @deprecated HiveManager is part of the v1 architecture. Use HiveV2 (exported as Hive) from v2 instead.
 * @see {@link HiveV2}
 */
export { HiveManager, DefaultWorktreeManager } from "./hive";
export { HiveError, WorktreeError, GitWorktreeError } from "./hive/errors";
export type {
  // Repository and Hive types (v1)
  /**
   * @deprecated Part of v1 architecture. Use HiveConfigV2 instead.
   */
  HiveRepository,
  /**
   * @deprecated Part of v1 architecture. Use HiveConfigV2 instead.
   */
  HiveConfig,
  /**
   * @deprecated Part of v1 architecture. Use HiveV2 instead.
   */
  Hive,
  /**
   * @deprecated Part of v1 architecture. Use HiveInfoV2 instead.
   */
  HiveInfo,
  /**
   * @deprecated Part of v1 architecture. Use CellCleanupPolicy instead.
   */
  WorktreeCleanupPolicy,

  // Worktree types
  /**
   * @deprecated Part of v1 architecture. Use CellStatus instead.
   */
  WorktreeStatus,
  /**
   * @deprecated Part of v1 architecture. Use CellConfig instead.
   */
  WorktreeConfig,
  /**
   * @deprecated Part of v1 architecture. Use Cell instead.
   */
  Worktree,
  /**
   * @deprecated Part of v1 architecture. Use CellInfo instead.
   */
  WorktreeInfo,
  /**
   * @deprecated Part of v1 architecture. Cell operations now return Promise<void> or specific result types.
   */
  WorktreeOperationResult,

  // Manager interfaces
  /**
   * @deprecated Part of v1 architecture. Worktree management is now handled internally by HiveV2.
   */
  WorktreeManager,

  // Event types
  /**
   * @deprecated Part of v1 architecture. Use HiveEvents instead.
   */
  HiveManagerEvents,
} from "./hive/types";

// Hive (v2 - new architecture)
export { HiveV2 } from "./hive";
export type { HiveEvents, HiveInfoV2, HiveTaskConfig } from "./hive";
export type {
  HiveConfigV2,
  CellCleanupPolicy,
  DroneSpawnConfig,
  BuzzResult,
  TaskConfigV2,
} from "./types";

// Cell (v2)
export type {
  Cell,
  CellInfo,
  CellConfig,
  CellType,
  CellStatus,
  CellEvents,
  HiveContext,
  RepositoryConfig,
  CommandResult,
  ExecOptions,
  GitWorktreeCellConfig,
  SshCellConfig,
  ContainerCellConfig,
  LocalCellConfig,
  VolumeMount,
} from "./cell/types";
export { BaseCell, GitWorktreeCell, LocalCell, createCellFromConfig } from "./cell";

// Task Queue
export { InMemoryTaskQueue } from "./queue";
export type {
  // v1 types
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  TaskPriority,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  QueuedTaskStatus,
  /**
   * @deprecated Part of v1 architecture. Use QueuedTaskV2 instead.
   */
  QueuedTask,
  /**
   * @deprecated Part of v1 architecture. Use QueuedTaskConfigV2 instead.
   */
  QueuedTaskConfig,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  TaskQueueConfig,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  TaskQueueInfo,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  TaskQueue,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  TaskQueueEvents,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  BackpressureStrategy,
  /**
   * @deprecated Part of v1 architecture. Queue types are being restructured for v2.
   */
  QueueHealth,
  // v2 types
  QueuedTaskV2,
  QueuedTaskConfigV2,
} from "./queue/types";
export type { InMemoryTaskQueueOptions } from "./queue/task-queue";

// SDK Adapter (for testing and custom implementations)
export {
  setGlobalSdkQuery,
  getSdkQuery,
  createMockSdkQuery,
  createDefaultSdkQuery,
  isExecError,
  classifySdkError,
} from "./sdk-adapters/claude-agent-sdk-adapter";

export type {
  SdkQueryFunction,
  SdkQueryOptions,
  SdkMessage,
  OnToolInputCallback,
  SdkErrorType,
} from "./sdk-adapters/types";

// Errors
export {
  HyperhiveError,
  DroneError,
  BuzzError,
  ToolError,
  ConfigError,
  InterruptError,
  ErrorCodes,
  isFatalError,
  createErrorFromSdk,
} from "./errors";

// Types
export type {
  // Core types
  Model,
  PermissionMode,
  DroneStatus,

  // Configuration types
  ColonyConfig,
  ColonyDefaults,
  ColonyHooks,
  DroneConfig,
  ResolvedDroneConfig,

  // Agent and MCP types
  AgentDefinition,
  McpServerConfig,

  // Event types
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
  ToolInputHandler,
  CompleteEvent,

  // Info types
  DroneInfo,
  DroneInstance,

  // Event map types
  ColonyEvents,
  DroneEvents,

  // Utility types
  TypedEventEmitter,
} from "./types";

// Utility exports
export { createTypedEmitter } from "./types";

// Re-export error code type
export type { ErrorCode } from "./errors";
