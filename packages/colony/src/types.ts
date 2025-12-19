import { EventEmitter } from "events";
import type { HistoryStore } from "./history/types";

/**
 * Event map type - maps event names to their argument tuples.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EventMap = Record<string, any[]>;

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
 */
export type DroneStatus = "idle" | "thinking" | "tool_running" | "error";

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
}

/**
 * AIColony event types for typed event handling.
 */
export interface ColonyEvents {
  "drone:hatched": [drone: DroneInstance];
  "drone:retired": [droneId: string];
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
