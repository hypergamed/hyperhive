import type { FastifyRequest, FastifyReply } from "fastify";
import type {
  AIColony,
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
  Hive,
  HiveInfo,
  WorktreeInfo,
  WorktreeCleanupPolicy,
  QueuedTask,
  HiveInfoV2,
  CellInfo,
  CellConfig,
  CellCleanupPolicy,
} from "@hyperhive/colony";

// ==================== Core Plugin Options ====================

/**
 * Base options shared by all core plugin configurations.
 */
interface CorePluginBaseOptions {
  /**
   * Name for the Fastify decorator.
   * @default "colony"
   */
  decoratorName?: string;
}

/**
 * Options when providing a pre-built AIColony instance.
 *
 * Use this when you need full control over colony configuration,
 * such as custom history stores, worktree managers, or task queues.
 */
export interface CorePluginWithColonyOptions extends CorePluginBaseOptions {
  /**
   * Pre-configured AIColony instance.
   * When provided, all other colony configuration options are ignored.
   */
  colony: AIColony;
}

/**
 * Options when letting the plugin create the AIColony.
 *
 * Use this for simpler setups where you just need to configure
 * defaults and optionally provide an API key.
 */
export interface CorePluginWithConfigOptions
  extends CorePluginBaseOptions, Omit<ColonyConfig, "hooks"> {
  /**
   * Anthropic API key. Sets process.env.ANTHROPIC_API_KEY.
   */
  apiKey?: string;
}

/**
 * Options for the core Hyperhive plugin.
 *
 * The plugin accepts two configuration patterns:
 *
 * 1. **Provide a pre-built colony** - Pass your own AIColony instance via the
 *    `colony` option. This gives you full control over all colony features
 *    including custom history stores, worktree managers, task queues, and hooks.
 *
 * 2. **Let the plugin create the colony** - Pass configuration options directly
 *    and the plugin will create an AIColony internally. This is simpler for
 *    basic setups.
 *
 * @example Pre-built colony (advanced)
 * ```typescript
 * const colony = new AIColony({
 *   defaults: { model: "sonnet" },
 *   historyStore: new PostgresHistoryStore(),
 *   taskQueue: new RedisTaskQueue(),
 * });
 *
 * await app.register(hyperhiveCorePlugin, { colony });
 * ```
 *
 * @example Plugin-managed colony (simple)
 * ```typescript
 * await app.register(hyperhiveCorePlugin, {
 *   apiKey: process.env.ANTHROPIC_API_KEY,
 *   defaults: { model: "sonnet" },
 * });
 * ```
 */
export type HyperhiveCorePluginOptions = CorePluginWithColonyOptions | CorePluginWithConfigOptions;

// ==================== Route Plugin Options ====================

/**
 * Base options for route plugins.
 */
export interface RoutePluginOptions {
  /**
   * Route prefix for the plugin's routes.
   */
  prefix: string;

  /**
   * Lifecycle hooks for plugin events.
   */
  hooks?: PluginHooks;

  /**
   * Name of the colony decorator on Fastify instance.
   * @default "colony"
   */
  decoratorName?: string;
}

/**
 * Options for the drone routes plugin.
 */
export type DroneRoutesPluginOptions = RoutePluginOptions;

/**
 * Options for the polling routes plugin.
 */
export interface PollingPluginOptions extends RoutePluginOptions {
  /**
   * How long to retain completed operation results in milliseconds.
   * @default 300000 (5 minutes)
   */
  operationRetentionMs?: number;

  /**
   * Maximum number of operations to track in memory.
   * @default 1000
   */
  maxTrackedOperations?: number;
}

/**
 * Options for the WebSocket plugin.
 */
export interface WebSocketPluginOptions extends RoutePluginOptions {
  /**
   * Maximum payload size for WebSocket messages in bytes.
   * @default 1048576 (1MB)
   */
  maxPayload?: number;
}

/**
 * Options for the hive routes plugin.
 */
export type HiveRoutesPluginOptions = RoutePluginOptions;

/**
 * Options for the queue routes plugin.
 */
export type QueueRoutesPluginOptions = RoutePluginOptions;

// ==================== Hook Types ====================

/**
 * Request context passed to lifecycle hooks.
 * Note: `reply` is optional for WebSocket contexts where no reply object exists.
 */
export interface HookContext {
  request: FastifyRequest;
  reply?: FastifyReply;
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

  // Hive lifecycle hooks

  /**
   * Called after a hive is registered.
   */
  onHiveRegistered?: (hive: Hive, context: HookContext) => void | Promise<void>;

  /**
   * Called when a hive is removed.
   */
  onHiveRemoved?: (hiveId: string, context: HookContext) => void | Promise<void>;

  /**
   * Called after a worktree is created.
   */
  onWorktreeCreated?: (worktree: WorktreeInfo, context: HookContext) => void | Promise<void>;

  /**
   * Called when a worktree is removed.
   */
  onWorktreeRemoved?: (
    worktreeId: string,
    hiveId: string,
    context: HookContext
  ) => void | Promise<void>;

  // Queue lifecycle hooks

  /**
   * Called when a task is queued.
   */
  onTaskQueued?: (task: QueuedTask, context: HookContext) => void | Promise<void>;

  /**
   * Called when a queued task completes.
   */
  onTaskCompleted?: (taskId: string, context: HookContext) => void | Promise<void>;

  /**
   * Called when a queued task fails.
   */
  onTaskFailed?: (taskId: string, error: Error, context: HookContext) => void | Promise<void>;
}

// ==================== Drone REST API Types ====================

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
  /**
   * Optional hive ID to associate the drone with.
   * When provided with worktreeId, the drone will be assigned to the worktree.
   */
  hiveId?: string;
  /**
   * Optional worktree ID to assign the drone to.
   * Requires hiveId to be set. The cwd should match the worktree path.
   */
  worktreeId?: string;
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

// ==================== Polling API Types ====================

/**
 * Status of an async polling operation.
 */
export type AsyncOperationStatus =
  | "pending"
  | "running"
  | "awaiting_input"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * Tracked async operation for polling.
 */
export interface AsyncOperation {
  id: string;
  droneId: string;
  status: AsyncOperationStatus;
  startedAt: Date;
  completedAt?: Date;
  events: ServerMessage[];
  result?: BuzzResponse;
  error?: string;
  pendingInputs: Map<string, ToolInputData>;
}

/**
 * Request body for starting async buzz.
 */
export interface StartBuzzBody {
  prompt: string;
}

/**
 * Response for starting async buzz.
 */
export interface StartBuzzResponse {
  operationId: string;
  droneId: string;
  status: AsyncOperationStatus;
}

/**
 * Response for polling buzz status.
 */
export interface BuzzStatusResponse {
  operationId: string;
  droneId: string;
  status: AsyncOperationStatus;
  events: ServerMessage[];
  result?: BuzzResponse;
  error?: string;
}

/**
 * Response for pending tool inputs.
 */
export interface PendingInputsResponse {
  operationId: string;
  droneId: string;
  pendingInputs: ToolInputData[];
}

/**
 * Request body for tool response.
 */
export interface ToolRespondBody {
  result: Record<string, unknown>;
}

/**
 * Request body for tool skip.
 */
export interface ToolSkipBody {
  reason?: string;
}

/**
 * Route params for tool call ID.
 */
export interface ToolCallIdParams {
  id: string;
  toolCallId: string;
}

// ==================== Hive API Types ====================

/**
 * Request body for registering a hive.
 */
export interface RegisterHiveBody {
  id: string;
  name?: string;
  repositories: {
    name: string;
    path: string;
    defaultBranch?: string;
  }[];
  worktreeBaseDir?: string;
  cleanupPolicy?: WorktreeCleanupPolicy;
  metadata?: Record<string, unknown>;
}

/**
 * Response for hive info.
 */
export type HiveInfoResponse = HiveInfo;

/**
 * Response for worktree info.
 */
export type WorktreeInfoResponse = WorktreeInfo;

/**
 * Request body for hatching drone in hive.
 */
export interface HatchInHiveBody {
  worktreeConfig: {
    repositoryName: string;
    branch?: string;
    newBranch?: string;
    suffix?: string;
  };
  droneConfig?: Omit<CreateDroneBody, "cwd">;
}

/**
 * Route params for hive ID.
 */
export interface HiveIdParams {
  hiveId: string;
}

/**
 * Route params for worktree ID.
 */
export interface WorktreeIdParams extends HiveIdParams {
  worktreeId: string;
}

/**
 * Request body for creating a worktree.
 */
export interface CreateWorktreeBody {
  repositoryName: string;
  branch?: string;
  newBranch?: string;
  suffix?: string;
}

// ==================== Queue API Types ====================

/**
 * Request body for enqueueing a task.
 */
export interface EnqueueTaskBody {
  hiveId: string;
  repositoryName: string;
  worktreeConfig: {
    repositoryName: string;
    branch?: string;
    newBranch?: string;
    suffix?: string;
  };
  droneConfig?: Omit<CreateDroneBody, "cwd">;
  prompt: string;
  priority?: number;
  metadata?: Record<string, unknown>;
}

/**
 * Response for queued task.
 */
export interface QueuedTaskResponse {
  id: string;
  hiveId: string;
  repositoryName: string;
  worktreeConfig: {
    repositoryName: string;
    branch?: string;
    newBranch?: string;
    suffix?: string;
  };
  droneConfig: Omit<CreateDroneBody, "cwd">;
  prompt: string;
  priority: number;
  status: string;
  createdAt: Date;
  metadata?: Record<string, unknown>;
}

/**
 * Response for queue info.
 */
export interface QueueInfoResponse {
  pendingCount: number;
  processingCount: number;
  totalCount: number;
}

/**
 * Route params for task ID.
 */
export interface TaskIdParams {
  taskId: string;
}

/**
 * Query params for listing tasks.
 */
export interface ListTasksQuery {
  hiveId?: string;
}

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

// ==================== Hive V2 API Types ====================

/**
 * Options for the hive V2 routes plugin.
 */
export type HiveV2RoutesPluginOptions = RoutePluginOptions;

/**
 * Request body for creating a Hive V2.
 */
export interface CreateHiveV2Body {
  name: string;
  repositories: {
    name: string;
    path?: string;
    url?: string;
    defaultBranch?: string;
  }[];
  worktreeBaseDir?: string;
  cleanupPolicy?: CellCleanupPolicy;
  metadata?: Record<string, unknown>;
}

/**
 * Response for Hive V2 info.
 */
export type HiveV2InfoResponse = HiveInfoV2;

/**
 * Route params for hive V2 ID.
 */
export interface HiveV2IdParams {
  hiveId: string;
}

/**
 * Route params for cell ID.
 */
export interface CellIdParams extends HiveV2IdParams {
  cellId: string;
}

/**
 * Request body for adding a cell to a hive.
 */
export type AddCellBody = CellConfig;

/**
 * Response for cell info.
 */
export type CellInfoResponse = CellInfo;

/**
 * Request body for spawning a drone in a cell.
 */
export interface SpawnDroneBody {
  cellId: string;
  model?: Model;
  systemPrompt?: string;
  tools?: string[];
  permissionMode?: PermissionMode;
  metadata?: Record<string, unknown>;
  maxThinkingTokens?: number;
  interactiveTools?: string[];
  inputTimeoutMs?: number;
}

/**
 * Route params for drone ID in V2 context.
 */
export interface DroneV2IdParams extends HiveV2IdParams {
  droneId: string;
}
