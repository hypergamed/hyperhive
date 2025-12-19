// Plugin exports
// eslint-disable-next-line @typescript-eslint/no-deprecated -- Intentionally re-exporting deprecated alias for backward compatibility
export { hyperhivePlugin, colonyPlugin } from "./plugin.js";

// Plugin types
export type {
  HyperhiveFastifyOptions,
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- Intentionally re-exporting deprecated alias for backward compatibility
  ColonyFastifyOptions,
} from "./plugin.js";

// Additional plugin types
export type {
  // Options
  WebSocketOptions,
  PluginHooks,
  HookContext,
  RouteRegistrationOptions,

  // REST API types
  CreateDroneBody,
  BuzzDroneBody,
  DroneInfoResponse,
  BuzzResponse,
  ToolExecutionInfo,
  ErrorResponse,
  DroneIdParams,

  // WebSocket protocol types
  ClientMessage,
  ServerMessage,
} from "./types.js";

// Re-export colony classes for convenience
export { AIColony, Drone } from "@hyperhive/colony";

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
  CompleteEvent,

  // Info types
  DroneInfo,
} from "@hyperhive/colony";
