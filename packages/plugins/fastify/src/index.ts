// ==================== Plugin Exports ====================

// Core plugin - decorates Fastify with AIColony
export { hyperhiveCorePlugin } from "./core/index.js";

// Route plugins
export {
  droneRoutesPlugin,
  dronePollingPlugin,
  hiveRoutesPlugin,
  queueRoutesPlugin,
} from "./routes/index.js";

// WebSocket plugin
export { droneWebSocketPlugin } from "./websocket/index.js";

// State management
export { PollingStateManager, getPollingStateManager } from "./state/index.js";

// Error handling
export { ErrorCodes, handleError } from "./errors.js";
export type { ErrorCode } from "./errors.js";

// ==================== Type Exports ====================

// Plugin option types
export type {
  HyperhiveCorePluginOptions,
  CorePluginWithColonyOptions,
  CorePluginWithConfigOptions,
  RoutePluginOptions,
  DroneRoutesPluginOptions,
  PollingPluginOptions,
  WebSocketPluginOptions,
  HiveRoutesPluginOptions,
  QueueRoutesPluginOptions,
} from "./types.js";

// Hook types
export type { HookContext, PluginHooks } from "./types.js";

// Drone REST API types
export type {
  CreateDroneBody,
  BuzzDroneBody,
  DroneInfoResponse,
  BuzzResponse,
  ToolExecutionInfo,
  ErrorResponse,
  DroneIdParams,
  GetHistoryQuery,
  HistoryResponse,
  GetAllHistoryQuery,
  AllHistoryResponse,
} from "./types.js";

// Polling API types
export type {
  AsyncOperationStatus,
  AsyncOperation,
  StartBuzzBody,
  StartBuzzResponse,
  BuzzStatusResponse,
  PendingInputsResponse,
  ToolRespondBody,
  ToolSkipBody,
  ToolCallIdParams,
} from "./types.js";

// Hive API types
export type {
  HiveInfoResponse,
  HiveIdParams,
  CreateHiveBody,
  CellIdParams,
  AddCellBody,
  CellInfoResponse,
  SpawnDroneBody,
} from "./types.js";

// Queue API types
export type {
  EnqueueTaskBody,
  QueuedTaskResponse,
  QueueInfoResponse,
  TaskIdParams,
  ListTasksQuery,
} from "./types.js";

// WebSocket protocol types
export type { ClientMessage, ServerMessage, ToolInputData } from "./types.js";

// State types
export type { PollingStateConfig } from "./state/index.js";

// ==================== Colony Re-exports ====================

// Re-export colony classes for convenience
export { AIColony, Drone, Hive } from "@hyperhive/colony";

// Re-export colony types for convenience
export type {
  // Core types
  Model,
  PermissionMode,
  DroneStatus,

  // Configuration types
  ColonyConfig,
  ColonyDefaults,
  DroneConfig,

  // Event types
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
  CompleteEvent,

  // Info types
  DroneInfo,

  // Hive types
  HiveConfig,
  HiveInfo,
  HiveRepository,
  CellCleanupPolicy,
  DroneSpawnConfig,

  // Cell types
  Cell,
  CellInfo,
  CellConfig,
  CellType,
  CellStatus,

  // Queue types
  QueuedTask,
  QueuedTaskConfig,
  TaskQueueInfo,
  TaskPriority,
  QueuedTaskStatus,

  // History types
  HistoryItem,
  HistoryItemType,
} from "@hyperhive/colony";
