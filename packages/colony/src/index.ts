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

// Hive
export { HiveManager, DefaultWorktreeManager } from "./hive";
export { HiveError, WorktreeError, GitWorktreeError } from "./hive/errors";
export type {
  // Repository and Hive types
  HiveRepository,
  HiveConfig,
  Hive,
  HiveInfo,
  WorktreeCleanupPolicy,

  // Worktree types
  WorktreeStatus,
  WorktreeConfig,
  Worktree,
  WorktreeInfo,
  WorktreeOperationResult,

  // Manager interfaces
  WorktreeManager,

  // Event types
  HiveManagerEvents,
} from "./hive/types";

// Task Queue
export { InMemoryTaskQueue } from "./queue";
export type {
  TaskPriority,
  QueuedTaskStatus,
  QueuedTask,
  QueuedTaskConfig,
  TaskQueueConfig,
  TaskQueueInfo,
  TaskQueue,
  TaskQueueEvents,
} from "./queue/types";
export type { InMemoryTaskQueueOptions } from "./queue/task-queue";

// SDK Adapter (for testing and custom implementations)
export {
  setGlobalSdkQuery,
  getSdkQuery,
  createMockSdkQuery,
  createDefaultSdkQuery,
} from "./sdk-adapters/claude-agent-sdk-adapter";

export type {
  SdkQueryFunction,
  SdkQueryOptions,
  SdkMessage,
  OnToolInputCallback,
} from "./sdk-adapters/types";

// Errors
export {
  HyperhiveError,
  DroneError,
  BuzzError,
  ToolError,
  ConfigError,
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
