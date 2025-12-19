// Classes
export { AIColony } from "./colony";
export { Drone } from "./drone";

// SDK Adapter (for testing and custom implementations)
export {
  setGlobalSdkQuery,
  getSdkQuery,
  createMockSdkQuery,
  createDefaultSdkQuery,
} from "./sdk-adapters/claude-agent-sdk-adapter";

export type { SdkQueryFunction, SdkQueryOptions, SdkMessage } from "./sdk-adapters/types";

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
