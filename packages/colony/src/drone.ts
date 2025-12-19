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
  DroneEvents,
  MessageContext,
} from "./types";
import { createTypedEmitter } from "./types";
import type { SdkMessage } from "./sdk-adapters/types";
import { getSdkQuery } from "./sdk-adapters/claude-agent-sdk-adapter";
import type { HistoryStore } from "./history/types";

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
export class Drone extends createTypedEmitter<DroneEvents>() {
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
  private readonly _historyStore: HistoryStore | undefined;

  constructor(
    id: string,
    config: DroneConfig,
    defaults?: ColonyDefaults,
    historyStore?: HistoryStore
  ) {
    super();
    this.id = id;
    this.cwd = config.cwd;
    this.metadata = config.metadata ?? {};
    this._createdAt = new Date();
    this._historyStore = historyStore;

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
      // Shell defaults to /bin/bash to avoid issues with shell aliases (e.g., ls -> eza)
      shell: config.shell ?? defaults?.shell ?? "/bin/bash",
      // Merge env: process.env < colony defaults < drone config
      env: {
        ...defaults?.env,
        ...config.env,
      },
      metadata: config.metadata ?? {},
    };
  }

  /**
   * Sets the session ID for resuming a previous session.
   * This is used internally by AIColony.recall().
   *
   * @internal
   */
  _setSessionIdForResume(sessionId: string): void {
    this._sessionId = sessionId;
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

    // Record user prompt to history
    if (this._historyStore) {
      void this._historyStore.append({
        type: "user",
        id: generateId("msg"),
        droneId: this.id,
        content: prompt,
        timestamp: new Date(),
      });
    }

    this.setStatus("thinking");

    let currentMessageContent = "";
    let currentMessageId: string | undefined;
    let success = true;

    try {
      // Get the SDK query function (may be a mock for testing)
      const sdkQuery = await getSdkQuery();

      const response = sdkQuery(prompt, {
        model: this._config.model,
        cwd: this.cwd,
        systemPrompt: this._config.systemPrompt,
        permissionMode: this._config.permissionMode,
        allowedTools: this._config.tools.length > 0 ? this._config.tools : undefined,
        mcpServers: this._config.mcpServers,
        resume: this._sessionId,
        shell: this._config.shell,
        env: this._config.env,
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

        // Record assistant message to history
        if (this._historyStore) {
          void this._historyStore.append({
            type: "assistant",
            id: currentMessageId,
            droneId: this.id,
            content: currentMessageContent,
            timestamp: finalMessage.timestamp,
          });
        }
      }
    } catch (error) {
      success = false;
      this.setStatus("error");

      const err = error instanceof Error ? error : new Error(String(error));
      this.emit("error", err);

      // Emit complete event before throwing (with success: false)
      const completeEvent: CompleteEvent = {
        success: false,
        usage: {
          inputTokens: this._totalInputTokens,
          outputTokens: this._totalOutputTokens,
        },
        durationMs: Date.now() - this._buzzStartTime,
        timestamp: new Date(),
      };
      this.emit("complete", completeEvent);

      // Re-throw for fatal errors
      throw err;
    } finally {
      // Cleanup resources
      this._abortController = undefined;
      this._currentToolStartTime.clear();
      this._currentToolInputs.clear();
      this._currentToolNames.clear();

      // Only handle success case here - error case already handled in catch
      if (success) {
        this.setStatus("idle");

        // Emit complete event for successful case
        const completeEvent: CompleteEvent = {
          success: true,
          usage: {
            inputTokens: this._totalInputTokens,
            outputTokens: this._totalOutputTokens,
          },
          durationMs: Date.now() - this._buzzStartTime,
          timestamp: new Date(),
        };
        this.emit("complete", completeEvent);
      }
    }
  }

  /**
   * Handles message transitions when a new UUID is detected.
   * Emits the previous message if there was accumulated content.
   */
  private handleMessageTransition(uuid: string | undefined, ctx: MessageContext): void {
    const currentId = ctx.getCurrentMessageId();
    const isNewMessage = uuid && currentId && uuid !== currentId;

    if (isNewMessage) {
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

        // Record assistant message to history
        if (this._historyStore) {
          void this._historyStore.append({
            type: "assistant",
            id: currentId,
            droneId: this.id,
            content: previousContent,
            timestamp: previousMessage.timestamp,
          });
        }
      }
      // Reset for new message
      ctx.setCurrentMessageContent("");
      ctx.setCurrentMessageId(uuid);
    } else if (uuid && !currentId) {
      // First message - set ID
      ctx.setCurrentMessageId(uuid);
    }
  }

  /**
   * Handles an SDK message and emits appropriate events.
   */
  private handleSdkMessage(message: SdkMessage, ctx: MessageContext): void {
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
  private handleAssistantMessage(msg: SdkMessage, ctx: MessageContext): void {
    const contentBlocks = msg.message?.content;
    if (!contentBlocks) return;

    // Handle message transition (emit previous message if new UUID)
    this.handleMessageTransition(msg.uuid, ctx);

    // Handle case where no UUID is available - generate one
    if (!ctx.getCurrentMessageId()) {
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
        const timestamp = new Date();

        this._currentToolStartTime.set(toolId, Date.now());
        this._currentToolInputs.set(toolId, input);
        this._currentToolNames.set(toolId, toolName);

        const event: ToolStartEvent = {
          id: toolId,
          tool: toolName,
          input,
          timestamp,
        };

        this.emit("tool:start", event);

        // Record tool start to history
        if (this._historyStore) {
          void this._historyStore.append({
            type: "tool",
            id: toolId,
            droneId: this.id,
            tool: toolName,
            input,
            status: "running",
            timestamp,
          });
        }
      }
    }
  }

  /**
   * Handles streaming events (partial content).
   */
  private handleStreamEvent(msg: SdkMessage, ctx: MessageContext): void {
    const delta = msg.event?.delta;
    if (!delta) return;

    // Handle message transition (emit previous message if new UUID)
    this.handleMessageTransition(msg.uuid, ctx);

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
      if (block.type === "tool_result" && block.tool_use_id) {
        // Tool completed - extract result content
        const result =
          typeof block.content === "string" ? block.content : JSON.stringify(block.content);
        this.emitToolEnd(block.tool_use_id, result, false);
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

    // Update tool in history with result
    if (this._historyStore) {
      void this._historyStore.update(this.id, toolId, {
        status: isError ? "error" : "success",
        result,
        durationMs,
      });
    }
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
