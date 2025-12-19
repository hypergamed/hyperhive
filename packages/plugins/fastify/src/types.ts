import type { FastifyRequest, FastifyReply } from "fastify";
import type {
  ColonyConfig,
  Drone,
  DroneInfo,
  DroneStatus,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
  CompleteEvent,
  Model,
  PermissionMode,
  HistoryItem,
  HistoryItemType,
} from "@hyperhive/colony";

// ==================== Plugin Options ====================

/**
 * WebSocket configuration options.
 */
export interface WebSocketOptions {
  /**
   * Whether to enable WebSocket support.
   * @default true
   */
  enabled?: boolean;

  /**
   * Maximum payload size for WebSocket messages in bytes.
   * @default 1048576 (1MB)
   */
  maxPayload?: number;
}

/**
 * Request context passed to lifecycle hooks.
 */
export interface HookContext {
  request: FastifyRequest;
  reply: FastifyReply;
}

/**
 * Lifecycle hooks for drone operations.
 */
export interface PluginHooks {
  /**
   * Called after a drone is hatched via the API.
   */
  onDroneHatched?: (drone: Drone, context: HookContext) => void | Promise<void>;

  /**
   * Called when a drone is retired via the API.
   */
  onDroneRetired?: (droneId: string, context: HookContext) => void | Promise<void>;

  /**
   * Called when a complete message is received from a drone.
   */
  onMessage?: (
    drone: Drone,
    message: AssistantMessage,
    context: HookContext
  ) => void | Promise<void>;

  /**
   * Called when a buzz operation completes.
   */
  onComplete?: (drone: Drone, result: CompleteEvent, context: HookContext) => void | Promise<void>;

  /**
   * Called when a tool starts execution.
   */
  onToolStart?: (drone: Drone, event: ToolStartEvent, context: HookContext) => void | Promise<void>;

  /**
   * Called when a tool finishes execution.
   */
  onToolEnd?: (drone: Drone, event: ToolEndEvent, context: HookContext) => void | Promise<void>;

  /**
   * Called when an interactive tool requires user input.
   */
  onToolInput?: (drone: Drone, event: ToolInputEvent, context: HookContext) => void | Promise<void>;

  /**
   * Called on any drone error.
   */
  onError?: (drone: Drone, error: Error, context: HookContext) => void | Promise<void>;
}

/**
 * Plugin options extending ColonyConfig.
 * Note: ColonyConfig's 'hooks' property is excluded as the plugin uses
 * its own hook system with HTTP context.
 */
export interface HyperhiveFastifyOptions extends Omit<ColonyConfig, "hooks"> {
  /**
   * Anthropic API key. Sets process.env.ANTHROPIC_API_KEY.
   */
  apiKey?: string;

  /**
   * Name for the Fastify decorator.
   * @default "colony"
   */
  decoratorName?: string;

  /**
   * Route prefix for all hyperhive routes.
   * @default "/api/drones"
   */
  routePrefix?: string;

  /**
   * Whether to auto-register routes.
   * @default true
   */
  registerRoutes?: boolean;

  /**
   * WebSocket configuration.
   */
  websocket?: WebSocketOptions;

  /**
   * Lifecycle hooks for plugin events.
   */
  hooks?: PluginHooks;
}

/**
 * Backward compatibility alias.
 * @deprecated Use HyperhiveFastifyOptions instead.
 */
export type ColonyFastifyOptions = HyperhiveFastifyOptions;

// ==================== REST API Types ====================

/**
 * Request body for creating a drone.
 */
export interface CreateDroneBody {
  cwd: string;
  model?: Model;
  systemPrompt?: string;
  tools?: string[];
  permissionMode?: PermissionMode;
  metadata?: Record<string, unknown>;
}

/**
 * Request body for buzzing a drone.
 */
export interface BuzzDroneBody {
  prompt: string;
}

/**
 * Response for drone info.
 */
export interface DroneInfoResponse extends DroneInfo {
  messages?: AssistantMessage[];
}

/**
 * Response for buzz operation (REST).
 */
export interface BuzzResponse {
  message: string;
  sessionId: string;
  droneId: string;
  tools: ToolExecutionInfo[];
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  durationMs: number;
}

/**
 * Tool execution info included in buzz response.
 */
export interface ToolExecutionInfo {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
}

/**
 * Error response format.
 */
export interface ErrorResponse {
  error: string;
  code?: string;
  details?: Record<string, unknown>;
}

/**
 * Route params for drone ID.
 */
export interface DroneIdParams {
  id: string;
}

/**
 * Query params for history endpoint.
 */
export interface GetHistoryQuery {
  types?: string;
  limit?: string;
  offset?: string;
}

/**
 * Response for history endpoint.
 */
export interface HistoryResponse {
  items: HistoryItem[];
  total: number;
}

/**
 * Query params for colony-wide history endpoint.
 */
export interface GetAllHistoryQuery {
  types?: string;
  droneIds?: string;
  limit?: string;
  offset?: string;
  sortOrder?: "asc" | "desc";
}

/**
 * Response for colony-wide history endpoint.
 */
export interface AllHistoryResponse {
  items: HistoryItem[];
  total: number;
}

// Re-export history types for convenience
export type { HistoryItem, HistoryItemType };

// ==================== WebSocket Protocol Types ====================

/**
 * Client-to-server WebSocket messages.
 */
export type ClientMessage =
  | { type: "buzz"; content: string }
  | { type: "interrupt" }
  | { type: "ping" }
  | { type: "tool:respond"; id: string; result: Record<string, unknown> }
  | { type: "tool:skip"; id: string; reason?: string };

/**
 * Tool input event data sent to client.
 */
export interface ToolInputData {
  id: string;
  toolId: string;
  tool: string;
  input: Record<string, unknown>;
  timeoutMs: number | undefined;
}

/**
 * Server-to-client WebSocket messages.
 */
export type ServerMessage =
  | { type: "connected"; droneId: string; sessionId: string | undefined }
  | { type: "message"; data: AssistantMessage }
  | { type: "message:partial"; chunk: string }
  | { type: "tool:start"; data: ToolStartEvent }
  | { type: "tool:end"; data: ToolEndEvent }
  | { type: "tool:input"; data: ToolInputData }
  | { type: "status"; status: DroneStatus }
  | { type: "complete"; data: CompleteEvent }
  | { type: "error"; error: string; code?: string }
  | { type: "interrupted" }
  | { type: "pong" };

// ==================== Internal Types ====================

/**
 * Internal route registration options.
 */
export interface RouteRegistrationOptions {
  prefix: string;
  hooks: PluginHooks;
  websocketEnabled: boolean;
}
