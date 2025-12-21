import { EventEmitter } from "events";
import type { HistoryStore } from "./history/types";
import type { WorktreeManager, Hive, WorktreeInfo } from "./hive/types";
import type { TaskQueue, QueuedTask } from "./queue/types";
import type { CellInfo, CellConfig } from "./cell/types";

/**
 * Event map type - maps event names to their argument tuples.
 */
export type EventMap = Record<string, unknown[]>;

/**
 * Typed EventEmitter interface for type-safe event handling.
 * Provides compile-time checking for event names and listener arguments.
 */
export interface TypedEventEmitter<Events extends EventMap> {
  on<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): this;
  off<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): this;
  once<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): this;
  emit<K extends keyof Events>(event: K, ...args: Events[K]): boolean;
  removeAllListeners(event?: keyof Events): this;
  listenerCount(event: keyof Events): number;
}

/**
 * Helper type to create a typed EventEmitter class.
 * Usage: class MyClass extends createTypedEmitter<MyEvents>() { }
 */
export const createTypedEmitter = <Events extends EventMap>() =>
  EventEmitter as unknown as new () => TypedEventEmitter<Events> & EventEmitter;

/**
 * Supported Claude model tiers.
 */
export type Model = "sonnet" | "opus" | "haiku";

/**
 * Permission modes for tool execution.
 * - "default": Standard permission checks with user prompts
 * - "acceptEdits": Auto-approve file edits without prompting
 * - "bypassPermissions": Skip all permission checks (use with caution)
 * - "plan": Planning mode - analysis only, no execution
 */
export type PermissionMode = "default" | "acceptEdits" | "bypassPermissions" | "plan";

/**
 * Drone status states.
 * - idle: Drone is ready and waiting for prompts
 * - thinking: Drone is processing/thinking
 * - tool_running: Drone is executing a tool
 * - awaiting_input: Drone is waiting for user input
 * - error: Drone encountered an error
 * - retired: Drone session has ended (v2)
 */
export type DroneStatus =
  | "idle"
  | "thinking"
  | "tool_running"
  | "awaiting_input"
  | "error"
  | "retired";

/**
 * MCP server configuration for custom tools.
 */
export interface McpServerConfig {
  /**
   * Command to start the MCP server.
   */
  command: string;

  /**
   * Arguments for the command.
   */
  args?: string[];

  /**
   * Environment variables for the server process.
   */
  env?: Record<string, string>;
}

/**
 * Custom agent definition for specialized tasks.
 */
export interface AgentDefinition {
  /**
   * Description of what this agent does.
   */
  description: string;

  /**
   * System prompt for the agent.
   */
  prompt?: string;

  /**
   * Tools available to this agent.
   */
  tools?: string[];

  /**
   * Model to use for this agent.
   */
  model?: Model;
}

/**
 * Colony hooks for lifecycle events.
 */
export interface ColonyHooks {
  /**
   * Called before a drone is hatched.
   */
  beforeHatch?: (options: DroneConfig) => DroneConfig | Promise<DroneConfig>;

  /**
   * Called after a drone is hatched.
   */
  afterHatch?: (drone: DroneInstance) => void | Promise<void>;

  /**
   * Called before a buzz is sent.
   */
  beforeBuzz?: (prompt: string, drone: DroneInstance) => string | Promise<string>;

  /**
   * Called after a buzz completes.
   */
  afterComplete?: (result: CompleteEvent, drone: DroneInstance) => void | Promise<void>;
}

/**
 * Default configuration applied to all drones.
 */
export interface ColonyDefaults {
  /**
   * Default model tier.
   * @default "sonnet"
   */
  model?: Model;

  /**
   * Default tools available to drones.
   */
  tools?: string[];

  /**
   * Default permission mode.
   * @default "default"
   */
  permissionMode?: PermissionMode;

  /**
   * Maximum thinking tokens for extended thinking.
   */
  maxThinkingTokens?: number;

  /**
   * Shell to use for Bash commands.
   * @default "/bin/bash"
   */
  shell?: string;

  /**
   * Environment variables to pass to the SDK.
   * Merged with process.env (these values take precedence).
   */
  env?: Record<string, string>;

  /**
   * Tools that require user input (e.g., 'AskUserQuestion', 'ExitPlanMode').
   * When these tools are called, the drone emits a 'tool:input' event
   * and waits for a response before continuing.
   */
  interactiveTools?: string[];

  /**
   * Default timeout in milliseconds for interactive tool input.
   * If not provided, input requests will wait indefinitely.
   */
  inputTimeoutMs?: number;

  /**
   * Default maximum number of messages to keep in history.
   * @default 1000
   */
  maxMessages?: number;
}

/**
 * AIColony configuration options.
 */
export interface ColonyConfig {
  /**
   * Default configuration applied to all drones.
   */
  defaults?: ColonyDefaults;

  /**
   * Custom agents available to all drones.
   */
  agents?: Record<string, AgentDefinition>;

  /**
   * Global lifecycle hooks.
   */
  hooks?: ColonyHooks;

  /**
   * History store for persisting conversation history.
   * Defaults to InMemoryHistoryStore if not provided.
   */
  historyStore?: HistoryStore;

  /**
   * Worktree manager for git worktree operations.
   * Defaults to DefaultWorktreeManager if not provided.
   */
  worktreeManager?: WorktreeManager;

  /**
   * Task queue for managing pending tasks.
   * Defaults to InMemoryTaskQueue if not provided.
   * Set to undefined to disable queuing (fail immediately if repo busy).
   */
  taskQueue?: TaskQueue | null;
}

/**
 * Drone (LLM session) configuration options.
 */
export interface DroneConfig {
  /**
   * Working directory for the session.
   */
  cwd: string;

  /**
   * Model tier to use.
   */
  model?: Model | undefined;

  /**
   * Available tools for this session.
   */
  tools?: string[] | undefined;

  /**
   * Permission mode for tool execution.
   */
  permissionMode?: PermissionMode | undefined;

  /**
   * Maximum thinking tokens for extended thinking.
   */
  maxThinkingTokens?: number | undefined;

  /**
   * System prompt to use.
   */
  systemPrompt?: string | undefined;

  /**
   * Custom agents for this drone.
   */
  agents?: Record<string, AgentDefinition> | undefined;

  /**
   * MCP servers for custom tools.
   */
  mcpServers?: Record<string, McpServerConfig> | undefined;

  /**
   * Shell to use for Bash commands.
   * Overrides colony default.
   */
  shell?: string | undefined;

  /**
   * Environment variables to pass to the SDK.
   * Merged with process.env and colony defaults (drone values take precedence).
   */
  env?: Record<string, string> | undefined;

  /**
   * Custom metadata passed through.
   */
  metadata?: Record<string, unknown> | undefined;

  /**
   * Tools that require user input (e.g., 'AskUserQuestion', 'ExitPlanMode').
   * Overrides colony defaults.
   */
  interactiveTools?: string[] | undefined;

  /**
   * Handler callback for interactive tool input.
   * If provided, will be called when an interactive tool requires input.
   * Can be used to auto-respond to input requests.
   */
  onToolInput?: ToolInputHandler | undefined;

  /**
   * Timeout in milliseconds for interactive tool input.
   * Overrides colony default. If not set, uses colony default or waits indefinitely.
   */
  inputTimeoutMs?: number | undefined;

  /**
   * ID of the hive this drone is associated with.
   * REQUIRED in v2 architecture.
   */
  hiveId?: string | undefined;

  /**
   * ID of the worktree this drone is using.
   * @deprecated Use cellId instead in v2 architecture.
   */
  worktreeId?: string | undefined;

  /**
   * ID of the cell this drone is working in.
   * REQUIRED in v2 architecture - drones must operate within a cell.
   */
  cellId?: string | undefined;

  /**
   * Initial prompt/task for this drone.
   * When hatched from a task queue, this contains the task prompt.
   */
  prompt?: string | undefined;

  /**
   * Maximum number of messages to keep in history.
   * When exceeded, oldest messages will be removed.
   * @default 1000
   */
  maxMessages?: number | undefined;
}

/**
 * Internal drone configuration with all defaults applied.
 */
export interface ResolvedDroneConfig {
  cwd: string;
  model: Model;
  tools: string[];
  permissionMode: PermissionMode;
  maxThinkingTokens: number | undefined;
  systemPrompt: string | undefined;
  agents: Record<string, AgentDefinition> | undefined;
  mcpServers: Record<string, McpServerConfig> | undefined;
  shell: string;
  env: Record<string, string>;
  metadata: Record<string, unknown>;
  interactiveTools: string[];
  onToolInput: ToolInputHandler | undefined;
  inputTimeoutMs: number | undefined;
  hiveId: string | undefined;
  /** @deprecated Use cellId instead */
  worktreeId: string | undefined;
  cellId: string | undefined;
  prompt: string | undefined;
  maxMessages: number;
}

/**
 * Message from the LLM assistant.
 */
export interface AssistantMessage {
  /**
   * Unique message ID.
   */
  id: string;

  /**
   * Message role.
   */
  role: "assistant";

  /**
   * Message content.
   */
  content: string;

  /**
   * When this message was received.
   */
  timestamp: Date;
}

/**
 * Tool execution start event.
 */
export interface ToolStartEvent {
  /**
   * Unique tool call ID.
   */
  id: string;

  /**
   * Name of the tool being executed.
   */
  tool: string;

  /**
   * Input parameters for the tool.
   */
  input: Record<string, unknown>;

  /**
   * When the tool started.
   */
  timestamp: Date;
}

/**
 * Tool execution end event.
 */
export interface ToolEndEvent {
  /**
   * Unique tool call ID (matches ToolStartEvent.id).
   */
  id: string;

  /**
   * Name of the tool that was executed.
   */
  tool: string;

  /**
   * Input parameters that were used.
   */
  input: Record<string, unknown>;

  /**
   * Result from the tool execution.
   */
  result: unknown;

  /**
   * Whether the tool execution resulted in an error.
   */
  isError: boolean;

  /**
   * How long the tool took to execute in milliseconds.
   */
  durationMs: number;

  /**
   * When the tool finished.
   */
  timestamp: Date;
}

/**
 * Tool input event for interactive tools (e.g., AskUserQuestion, ExitPlanMode).
 * Emitted when a tool requires user input before it can complete.
 */
export interface ToolInputEvent {
  /**
   * Unique event ID for responding to this input request.
   */
  readonly id: string;

  /**
   * SDK tool call ID.
   */
  readonly toolId: string;

  /**
   * Name of the tool requesting input (e.g., 'AskUserQuestion').
   */
  readonly tool: string;

  /**
   * Tool input data. Structure depends on the tool:
   * - AskUserQuestion: { questions: Array<{ question, header, options, multiSelect }> }
   * - ExitPlanMode: { plan: string }
   */
  readonly input: Record<string, unknown>;

  /**
   * When this input request was created.
   */
  readonly timestamp: Date;

  /**
   * Timeout in milliseconds for this input request (if configured).
   */
  readonly timeoutMs: number | undefined;

  /**
   * Whether a response has already been provided.
   */
  readonly responded: boolean;

  /**
   * Provide a response to this input request.
   * For AskUserQuestion: { answers: Record<string, string> }
   * @throws Error if already responded
   */
  respond(result: Record<string, unknown>): void;

  /**
   * Skip this input request without providing a response.
   * @param reason - Optional reason for skipping
   * @throws Error if already responded
   */
  skip(reason?: string): void;
}

/**
 * Handler callback for interactive tool input.
 * Called when a tool requires user input.
 */
export type ToolInputHandler = (
  event: ToolInputEvent
) => Promise<Record<string, unknown>> | Record<string, unknown> | undefined;

/**
 * Session completion event.
 */
export interface CompleteEvent {
  /**
   * Whether the session completed successfully.
   */
  success: boolean;

  /**
   * Token usage information.
   */
  usage: {
    /**
     * Number of input tokens used.
     */
    inputTokens: number;

    /**
     * Number of output tokens generated.
     */
    outputTokens: number;
  };

  /**
   * Total duration of the buzz in milliseconds.
   */
  durationMs: number;

  /**
   * When the session completed.
   */
  timestamp: Date;
}

/**
 * Drone info returned by listDrones.
 */
export interface DroneInfo {
  /**
   * Unique drone ID.
   */
  id: string;

  /**
   * SDK session ID (available after first buzz).
   */
  sessionId: string | undefined;

  /**
   * Working directory.
   */
  cwd: string;

  /**
   * Current status.
   */
  status: DroneStatus;

  /**
   * When this drone was created.
   */
  createdAt: Date;

  /**
   * Custom metadata.
   */
  metadata: Record<string, unknown>;

  /**
   * Hive ID if drone was hatched in a hive.
   */
  hiveId: string | undefined;

  /**
   * Worktree ID if drone is using a worktree.
   * @deprecated Use cellId instead.
   */
  worktreeId: string | undefined;

  /**
   * Cell ID if drone is working in a cell.
   */
  cellId: string | undefined;

  /**
   * Initial prompt/task for this drone.
   * When hatched from a task queue, this contains the task prompt.
   */
  prompt: string | undefined;
}

/**
 * Drone instance interface for hooks (avoids circular imports).
 */
export interface DroneInstance {
  readonly id: string;
  readonly sessionId: string | undefined;
  readonly cwd: string;
  readonly status: DroneStatus;
  readonly createdAt: Date;
  readonly metadata: Record<string, unknown>;
  readonly hiveId: string | undefined;
  /** @deprecated Use cellId instead */
  readonly worktreeId: string | undefined;
  readonly cellId: string | undefined;
  readonly prompt: string | undefined;
}

/**
 * AIColony event types for typed event handling.
 */
export interface ColonyEvents {
  "drone:hatched": [drone: DroneInstance];
  "drone:retired": [droneId: string];
  "hive:registered": [hive: Hive];
  "hive:removed": [hiveId: string];
  /** @deprecated Use cell:added instead */
  "worktree:created": [worktree: WorktreeInfo];
  /** @deprecated Use cell:removed instead */
  "worktree:removed": [worktreeId: string, hiveId: string];
  /** Cell added to a hive (v2) */
  "cell:added": [cell: CellInfo, hiveId: string];
  /** Cell removed from a hive (v2) */
  "cell:removed": [cellId: string, hiveId: string];
  "task:queued": [task: QueuedTask];
  "task:dequeued": [taskId: string, hiveId: string];
  error: [error: Error, drone?: DroneInstance];
  [key: string]: unknown[];
}

/**
 * Drone event types for typed event handling.
 */
export interface DroneEvents {
  /**
   * Emitted when a complete message is received.
   */
  message: [message: AssistantMessage];

  /**
   * Emitted for partial/streaming message content.
   */
  "message:partial": [chunk: string];

  /**
   * Emitted when a tool starts executing.
   */
  "tool:start": [data: ToolStartEvent];

  /**
   * Emitted when a tool finishes executing.
   */
  "tool:end": [data: ToolEndEvent];

  /**
   * Emitted when an interactive tool requires user input.
   * The event contains methods to respond or skip the input request.
   */
  "tool:input": [event: ToolInputEvent];

  /**
   * Emitted when the drone status changes.
   */
  status: [status: DroneStatus];

  /**
   * Emitted when a buzz completes.
   */
  complete: [data: CompleteEvent];

  /**
   * Emitted when an error occurs.
   */
  error: [error: Error];

  /**
   * Emitted when the drone is retired (v2 architecture).
   */
  retired: [];

  /**
   * Index signature to satisfy EventMap constraint.
   */
  [key: string]: unknown[];
}

/**
 * Context for tracking message state during SDK message processing.
 * Used internally by Drone for message accumulation.
 */
export interface MessageContext {
  getCurrentMessageContent: () => string;
  setCurrentMessageContent: (content: string) => void;
  getCurrentMessageId: () => string | undefined;
  setCurrentMessageId: (id: string) => void;
}

// =============================================================================
// V2 Architecture Types
// =============================================================================

/**
 * Configuration for spawning a drone in v2 architecture.
 * Drones must be spawned within a hive and attached to a cell.
 */
export interface DroneSpawnConfig {
  /**
   * ID of the cell to spawn the drone in.
   * REQUIRED - drones must operate within a cell.
   */
  cellId: string;

  /**
   * Model tier to use.
   */
  model?: Model;

  /**
   * System prompt for the drone.
   */
  systemPrompt?: string;

  /**
   * Available tools for this drone.
   */
  tools?: string[];

  /**
   * Permission mode for tool execution.
   */
  permissionMode?: PermissionMode;

  /**
   * Maximum thinking tokens for extended thinking.
   */
  maxThinkingTokens?: number;

  /**
   * Custom agents for this drone.
   */
  agents?: Record<string, AgentDefinition>;

  /**
   * MCP servers for custom tools.
   */
  mcpServers?: Record<string, McpServerConfig>;

  /**
   * Custom metadata.
   */
  metadata?: Record<string, unknown>;

  /**
   * Tools that require user input.
   */
  interactiveTools?: string[];

  /**
   * Handler for interactive tool input.
   */
  onToolInput?: ToolInputHandler;

  /**
   * Timeout for interactive tool input.
   */
  inputTimeoutMs?: number;
}

/**
 * Result of a buzz() call.
 */
export interface BuzzResult {
  /**
   * Whether the buzz completed successfully.
   */
  success: boolean;

  /**
   * Messages from the conversation.
   */
  messages: AssistantMessage[];

  /**
   * Token usage information.
   */
  usage: {
    inputTokens: number;
    outputTokens: number;
  };

  /**
   * Duration in milliseconds.
   */
  durationMs: number;

  /**
   * Timestamp when buzz completed.
   */
  timestamp: Date;
}

/**
 * Cleanup policy for cells.
 */
export type CellCleanupPolicy =
  | "auto" // Cleanup when drone retires
  | "manual" // Never auto-cleanup
  | "on-success" // Only cleanup if drone succeeded
  | "on-error"; // Only cleanup if drone failed

/**
 * Configuration for creating a hive in v2 architecture.
 */
export interface HiveConfigV2 {
  /**
   * Human-readable name for the hive.
   */
  name: string;

  /**
   * Repositories included in this hive.
   */
  repositories: {
    name: string;
    path?: string;
    url?: string;
    defaultBranch?: string;
  }[];

  /**
   * Cleanup policy for cells.
   * @default "auto"
   */
  cleanupPolicy?: CellCleanupPolicy;

  /**
   * Base directory for git worktree cells.
   */
  worktreeBaseDir?: string;

  /**
   * Custom metadata.
   */
  metadata?: Record<string, unknown>;
}

/**
 * Configuration for enqueueing a task in v2 architecture.
 */
export interface TaskConfigV2 {
  /**
   * Cell configuration for creating the execution environment.
   */
  cellConfig: CellConfig;

  /**
   * Drone configuration.
   */
  droneConfig?: Partial<DroneSpawnConfig>;

  /**
   * The prompt to send to the drone.
   */
  prompt: string;

  /**
   * Task priority (higher = more important).
   * @default 0
   */
  priority?: number;

  /**
   * Custom metadata.
   */
  metadata?: Record<string, unknown>;
}

// Re-export cell types for convenience
export type { Cell, CellInfo, CellConfig, CellType, CellStatus } from "./cell/types";
