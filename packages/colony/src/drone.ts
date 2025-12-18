import { EventEmitter } from "events";
import type {
  DroneConfig,
  DroneStatus,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
  ResolvedDroneConfig,
  Model,
  ColonyDefaults,
} from "./types";
import type { SdkMessage } from "./sdk-adapters/types";
import { getSdkQuery } from "./sdk-adapters/claude-agent-sdk-adapter";

/**
 * Maps Hyperhive model tier to Claude model identifier.
 */
function mapModelToSdk(model: Model): string {
  switch (model) {
    case "sonnet":
      return "claude-sonnet-4-5";
    case "opus":
      return "claude-opus-4";
    case "haiku":
      return "claude-haiku-3-5";
    default:
      return "claude-sonnet-4-5";
  }
}

/**
 * Generates a unique ID for messages and tool calls.
 */
function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Drone represents an active LLM session.
 *
 * The Drone is an autonomous agent - an active connection to Claude
 * that can process prompts, execute tools, and maintain conversation history.
 *
 * @example
 * ```typescript
 * const drone = await colony.hatch({ cwd: '/project' });
 *
 * drone.on('message', (msg) => console.log('Claude:', msg.content));
 * drone.on('message:partial', (chunk) => process.stdout.write(chunk));
 * drone.on('tool:start', ({ tool }) => console.log(`Running ${tool}...`));
 *
 * await drone.buzz('Fix the authentication bug');
 * ```
 */
export class Drone extends EventEmitter {
  readonly id: string;
  readonly cwd: string;
  readonly metadata: Record<string, unknown>;

  private _sessionId: string | undefined;
  private _status: DroneStatus = "idle";
  private readonly _messages: AssistantMessage[] = [];
  private readonly _config: ResolvedDroneConfig;
  private readonly _createdAt: Date;
  private _abortController: AbortController | undefined;
  private _currentToolStartTime = new Map<string, number>();
  private _currentToolInputs = new Map<string, Record<string, unknown>>();
  private _currentToolNames = new Map<string, string>();
  private _buzzStartTime: number | undefined;
  private _totalInputTokens = 0;
  private _totalOutputTokens = 0;

  constructor(id: string, config: DroneConfig, defaults?: ColonyDefaults) {
    super();
    this.id = id;
    this.cwd = config.cwd;
    this.metadata = config.metadata ?? {};
    this._createdAt = new Date();

    // Merge defaults with drone-specific config
    this._config = {
      cwd: config.cwd,
      model: config.model ?? defaults?.model ?? "sonnet",
      tools: config.tools ?? defaults?.tools ?? [],
      permissionMode: config.permissionMode ?? defaults?.permissionMode ?? "default",
      maxThinkingTokens: config.maxThinkingTokens ?? defaults?.maxThinkingTokens,
      systemPrompt: config.systemPrompt,
      agents: config.agents,
      mcpServers: config.mcpServers,
      metadata: config.metadata ?? {},
    };
  }

  /**
   * Gets the SDK session ID (available after first buzz).
   */
  get sessionId(): string | undefined {
    return this._sessionId;
  }

  /**
   * Gets the current status of the Drone.
   */
  get status(): DroneStatus {
    return this._status;
  }

  /**
   * Gets when this Drone was created.
   */
  get createdAt(): Date {
    return this._createdAt;
  }

  /**
   * Gets the configured model tier.
   */
  get model(): Model {
    return this._config.model;
  }

  /**
   * Sets a new status and emits the status event.
   */
  private setStatus(status: DroneStatus): void {
    if (this._status !== status) {
      this._status = status;
      this.emit("status", status);
    }
  }

  /**
   * Sends a prompt to Claude for processing (buzz).
   *
   * @param prompt - The prompt to send
   * @throws {Error} If the drone is not idle
   */
  async buzz(prompt: string): Promise<void> {
    if (this._status !== "idle") {
      throw new Error(`Cannot buzz while Drone is ${this._status}`);
    }

    this._abortController = new AbortController();
    this._buzzStartTime = Date.now();
    this._totalInputTokens = 0;
    this._totalOutputTokens = 0;

    this.setStatus("thinking");

    let currentMessageContent = "";
    let currentMessageId: string | undefined;
    let success = true;

    try {
      // Get the SDK query function (may be a mock for testing)
      const sdkQuery = await getSdkQuery();

      const response = sdkQuery(prompt, {
        model: mapModelToSdk(this._config.model),
        cwd: this.cwd,
        systemPrompt: this._config.systemPrompt,
        permissionMode: this._config.permissionMode,
        allowedTools: this._config.tools.length > 0 ? this._config.tools : undefined,
        mcpServers: this._config.mcpServers,
        resume: this._sessionId,
      });

      for await (const message of response) {
        // Check for abort
        if (this._abortController.signal.aborted) {
          break;
        }

        this.handleSdkMessage(message, {
          getCurrentMessageContent: () => currentMessageContent,
          setCurrentMessageContent: (content: string) => {
            currentMessageContent = content;
          },
          getCurrentMessageId: () => currentMessageId,
          setCurrentMessageId: (id: string) => {
            currentMessageId = id;
          },
        });
      }

      // Emit final message if there's accumulated content
      if (currentMessageContent && currentMessageId) {
        const finalMessage: AssistantMessage = {
          id: currentMessageId,
          role: "assistant",
          content: currentMessageContent,
          timestamp: new Date(),
        };
        this._messages.push(finalMessage);
        this.emit("message", finalMessage);
      }
    } catch (error) {
      success = false;
      this.setStatus("error");

      const err = error instanceof Error ? error : new Error(String(error));
      this.emit("error", err);

      // Re-throw for fatal errors
      throw err;
    } finally {
      this._abortController = undefined;

      // Reset to idle if not in error state
      // Use type assertion to work around TypeScript narrowing
      if ((this._status as DroneStatus) !== "error") {
        this.setStatus("idle");
      }

      // Emit complete event
      const completeEvent: CompleteEvent = {
        success,
        usage: {
          inputTokens: this._totalInputTokens,
          outputTokens: this._totalOutputTokens,
          costUsd: this.calculateCost(this._totalInputTokens, this._totalOutputTokens),
        },
        durationMs: Date.now() - this._buzzStartTime,
        timestamp: new Date(),
      };
      this.emit("complete", completeEvent);
    }
  }

  /**
   * Handles an SDK message and emits appropriate events.
   */
  private handleSdkMessage(
    message: SdkMessage,
    ctx: {
      getCurrentMessageContent: () => string;
      setCurrentMessageContent: (content: string) => void;
      getCurrentMessageId: () => string | undefined;
      setCurrentMessageId: (id: string) => void;
    }
  ): void {
    switch (message.type) {
      case "system":
        this.handleSystemMessage(message);
        break;

      case "assistant":
        this.handleAssistantMessage(message, ctx);
        break;

      case "user":
        this.handleUserMessage(message);
        break;

      case "stream_event":
        this.handleStreamEvent(message, ctx);
        break;

      case "result":
        this.handleResultMessage(message);
        break;
    }
  }

  /**
   * Handles system messages (init).
   */
  private handleSystemMessage(msg: SdkMessage): void {
    if (msg.subtype === "init") {
      this._sessionId = msg.session_id;
    }
  }

  /**
   * Handles assistant messages (complete messages with content).
   */
  private handleAssistantMessage(
    msg: SdkMessage,
    ctx: {
      getCurrentMessageContent: () => string;
      setCurrentMessageContent: (content: string) => void;
      getCurrentMessageId: () => string | undefined;
      setCurrentMessageId: (id: string) => void;
    }
  ): void {
    const contentBlocks = msg.message?.content;
    if (!contentBlocks) return;

    // Check if this is a new message (different UUID from current)
    const currentId = ctx.getCurrentMessageId();
    const isNewMessage = msg.uuid && currentId && msg.uuid !== currentId;

    // If new message, emit the previous one and reset tracking
    if (isNewMessage && msg.uuid) {
      const previousContent = ctx.getCurrentMessageContent();
      if (previousContent && currentId) {
        const previousMessage: AssistantMessage = {
          id: currentId,
          role: "assistant",
          content: previousContent,
          timestamp: new Date(),
        };
        this._messages.push(previousMessage);
        this.emit("message", previousMessage);
      }
      // Reset for new message
      ctx.setCurrentMessageContent("");
      ctx.setCurrentMessageId(msg.uuid);
    } else if (msg.uuid && !currentId) {
      // First message - set ID
      ctx.setCurrentMessageId(msg.uuid);
    } else if (!currentId) {
      // No UUID available - generate one
      ctx.setCurrentMessageId(generateId("msg"));
    }

    // Process content blocks
    for (const block of contentBlocks) {
      if (block.type === "text" && typeof block.text === "string") {
        // Text content - calculate new content to emit
        const currentContent = ctx.getCurrentMessageContent();
        const newContent = block.text.slice(currentContent.length);
        if (newContent) {
          this.emit("message:partial", newContent);
          ctx.setCurrentMessageContent(block.text);
        }
      } else if (block.type === "tool_use" && block.id && block.name) {
        // Tool call - emit tool:start event
        this.setStatus("tool_running");

        const toolId = block.id;
        const toolName = block.name;
        const input = block.input ?? {};

        this._currentToolStartTime.set(toolId, Date.now());
        this._currentToolInputs.set(toolId, input);
        this._currentToolNames.set(toolId, toolName);

        const event: ToolStartEvent = {
          id: toolId,
          tool: toolName,
          input,
          timestamp: new Date(),
        };

        this.emit("tool:start", event);
      }
    }
  }

  /**
   * Handles streaming events (partial content).
   */
  private handleStreamEvent(
    msg: SdkMessage,
    ctx: {
      getCurrentMessageContent: () => string;
      setCurrentMessageContent: (content: string) => void;
      getCurrentMessageId: () => string | undefined;
      setCurrentMessageId: (id: string) => void;
    }
  ): void {
    const delta = msg.event?.delta;
    if (!delta) return;

    // Check if this is a new message (different UUID from current)
    const currentId = ctx.getCurrentMessageId();
    const isNewMessage = msg.uuid && currentId && msg.uuid !== currentId;

    // If new message, emit the previous one and reset tracking
    if (isNewMessage && msg.uuid) {
      const previousContent = ctx.getCurrentMessageContent();
      if (previousContent && currentId) {
        const previousMessage: AssistantMessage = {
          id: currentId,
          role: "assistant",
          content: previousContent,
          timestamp: new Date(),
        };
        this._messages.push(previousMessage);
        this.emit("message", previousMessage);
      }
      // Reset for new message
      ctx.setCurrentMessageContent("");
      ctx.setCurrentMessageId(msg.uuid);
    } else if (msg.uuid && !currentId) {
      // First message - set ID
      ctx.setCurrentMessageId(msg.uuid);
    }

    if (delta.type === "text_delta" && typeof delta.text === "string") {
      this.emit("message:partial", delta.text);
      ctx.setCurrentMessageContent(ctx.getCurrentMessageContent() + delta.text);
    }
  }

  /**
   * Handles result messages (completion with usage stats).
   */
  private handleResultMessage(msg: SdkMessage): void {
    // Update token usage from result
    if (msg.usage) {
      this._totalInputTokens = msg.usage.input_tokens;
      this._totalOutputTokens = msg.usage.output_tokens;
    }

    // Handle errors
    if (msg.is_error && msg.errors && msg.errors.length > 0) {
      const error = new Error(msg.errors.join("; "));
      this.emit("error", error);
    }
  }

  /**
   * Handles user messages (may contain tool_result blocks).
   */
  private handleUserMessage(msg: SdkMessage): void {
    const contentBlocks = msg.message?.content;
    if (!contentBlocks) return;

    for (const block of contentBlocks) {
      if (block.type === "tool_result" && block.id) {
        // Tool completed - emit tool:end event
        this.emitToolEnd(block.id, block.text, false);
      }
    }
  }

  /**
   * Emits a tool:end event for the given tool.
   */
  private emitToolEnd(toolId: string, result: unknown, isError: boolean): void {
    this.setStatus("thinking");

    // Calculate duration
    const startTime = this._currentToolStartTime.get(toolId);
    const durationMs = startTime ? Date.now() - startTime : 0;
    this._currentToolStartTime.delete(toolId);

    // Get stored input and tool name
    const input = this._currentToolInputs.get(toolId) ?? {};
    this._currentToolInputs.delete(toolId);

    const toolName = this._currentToolNames.get(toolId) ?? "unknown";
    this._currentToolNames.delete(toolId);

    const event: ToolEndEvent = {
      id: toolId,
      tool: toolName,
      input,
      result,
      isError,
      durationMs,
      timestamp: new Date(),
    };

    this.emit("tool:end", event);
  }

  /**
   * Calculates estimated cost based on token usage.
   */
  private calculateCost(inputTokens: number, outputTokens: number): number {
    // Pricing per million tokens (approximate, as of 2025)
    const pricing: Record<Model, { input: number; output: number }> = {
      sonnet: { input: 3, output: 15 },
      opus: { input: 15, output: 75 },
      haiku: { input: 0.25, output: 1.25 },
    };

    const modelPricing = pricing[this._config.model];
    const inputCost = (inputTokens / 1_000_000) * modelPricing.input;
    const outputCost = (outputTokens / 1_000_000) * modelPricing.output;

    return inputCost + outputCost;
  }

  /**
   * Interrupts the current operation.
   */
  interrupt(): void {
    if (this._status === "idle") {
      return;
    }

    if (this._abortController) {
      this._abortController.abort();
    }

    this.setStatus("idle");
  }

  /**
   * Retires this Drone and cleans up resources.
   */
  retire(): void {
    this.interrupt();
    this.removeAllListeners();
    this._currentToolStartTime.clear();
    this._currentToolInputs.clear();
    this._currentToolNames.clear();
  }

  /**
   * Gets message history.
   *
   * @param options - Pagination options
   */
  getMessages(options?: { limit?: number; offset?: number }): AssistantMessage[] {
    const { limit, offset = 0 } = options ?? {};
    const messages = this._messages.slice(offset);
    return limit ? messages.slice(0, limit) : messages;
  }

  /**
   * Gets the last message.
   */
  getLastMessage(): AssistantMessage | undefined {
    return this._messages[this._messages.length - 1];
  }

  /**
   * Clears message history.
   */
  clearMessages(): void {
    this._messages.length = 0;
  }
}

/**
 * Drone event types for typed event handling.
 */
export interface DroneEvents {
  message: [message: AssistantMessage];
  "message:partial": [chunk: string];
  "tool:start": [data: ToolStartEvent];
  "tool:end": [data: ToolEndEvent];
  status: [status: DroneStatus];
  complete: [data: CompleteEvent];
  error: [error: Error];
}
