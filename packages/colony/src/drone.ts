import type {
  DroneConfig,
  DroneStatus,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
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
import type { HistoryStore, ToolInputItem } from "./history/types";
import { InterruptError } from "./errors";

/**
 * Built-in interactive tools that are always included by default.
 * These tools require user input before continuing execution.
 */
export const BUILTIN_INTERACTIVE_TOOLS: readonly string[] = ["AskUserQuestion"] as const;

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
  readonly hiveId: string | undefined;
  /** @deprecated Use cellId instead */
  readonly worktreeId: string | undefined;
  readonly cellId: string | undefined;
  readonly prompt: string | undefined;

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

  // Interactive tool input handling
  private _inputResolver: ((result: Record<string, unknown>) => void) | undefined;
  private _inputRejecter: ((error: Error) => void) | undefined;
  private _inputTimeoutId: ReturnType<typeof setTimeout> | undefined;
  private _currentInputEventId: string | undefined;

  // Lifecycle cleanup callback
  private _onRetireCallback?: (droneId: string) => void;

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
    this.hiveId = config.hiveId;
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- v1 backwards compatibility
    this.worktreeId = config.worktreeId;
    this.cellId = config.cellId;
    this.prompt = config.prompt;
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
      // Interactive tool config - merge built-in tools with user-provided ones
      interactiveTools: [
        ...BUILTIN_INTERACTIVE_TOOLS,
        ...(config.interactiveTools ?? defaults?.interactiveTools ?? []),
      ],
      onToolInput: config.onToolInput,
      inputTimeoutMs: config.inputTimeoutMs ?? defaults?.inputTimeoutMs,
      hiveId: config.hiveId,
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- v1 backwards compatibility
      worktreeId: config.worktreeId,
      cellId: config.cellId,
      prompt: config.prompt,
      maxMessages: config.maxMessages ?? defaults?.maxMessages ?? 1000,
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
   * Sets the onRetire callback that will be called when the drone is retired.
   * This is used internally by AIColony to clean up drone references.
   *
   * @internal
   */
  setOnRetireCallback(callback: (droneId: string) => void): void {
    this._onRetireCallback = callback;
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
   * Handles interactive tool input.
   * Called by the SDK adapter when canUseTool is invoked for an interactive tool.
   *
   * @param toolName - Name of the tool (e.g., 'AskUserQuestion')
   * @param input - Tool input data
   * @returns User's response to merge into updatedInput
   * @internal
   */
  private async handleInteractiveToolInput(
    toolName: string,
    input: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const eventId = generateId("input");
    const toolId = generateId("tool"); // Generate a tool ID for this input request
    const startTime = Date.now();
    const timestamp = new Date();

    // Track current input event
    this._currentInputEventId = eventId;

    // Create promise to wait for response
    const responsePromise = new Promise<Record<string, unknown>>((resolve, reject) => {
      this._inputResolver = resolve;
      this._inputRejecter = reject;
    });

    // Set up timeout if configured
    const timeoutMs = this._config.inputTimeoutMs;
    if (timeoutMs !== undefined) {
      this._inputTimeoutId = setTimeout(() => {
        if (this._inputRejecter && this._currentInputEventId === eventId) {
          const error = new Error(`Interactive tool input timed out after ${String(timeoutMs)}ms`);
          this._inputRejecter(error);
          this.cleanupInputHandling();

          // Update history with timeout status
          if (this._historyStore) {
            try {
              void this._historyStore.update(this.id, eventId, {
                status: "timeout",
                durationMs: Date.now() - startTime,
              });
            } catch (historyError) {
              this.emit(
                "error",
                historyError instanceof Error ? historyError : new Error(String(historyError))
              );
            }
          }
        }
      }, timeoutMs);
    }

    // Track response state
    let responded = false;

    // Create the event object
    const event: ToolInputEvent = {
      id: eventId,
      toolId,
      tool: toolName,
      input,
      timestamp,
      timeoutMs: this._config.inputTimeoutMs,
      get responded() {
        return responded;
      },
      respond: (result: Record<string, unknown>) => {
        if (responded) {
          throw new Error("Cannot respond to tool input event more than once");
        }
        responded = true;

        if (this._inputResolver && this._currentInputEventId === eventId) {
          this._inputResolver(result);
          this.cleanupInputHandling();

          // Update history with response
          if (this._historyStore) {
            try {
              void this._historyStore.update(this.id, eventId, {
                status: "responded",
                result,
                durationMs: Date.now() - startTime,
              });
            } catch (historyError) {
              this.emit(
                "error",
                historyError instanceof Error ? historyError : new Error(String(historyError))
              );
            }
          }
        }
      },
      skip: (reason?: string) => {
        if (responded) {
          throw new Error("Cannot skip tool input event after responding");
        }
        responded = true;

        if (this._inputRejecter && this._currentInputEventId === eventId) {
          const error = new Error(reason ?? "Tool input was skipped");
          this._inputRejecter(error);
          this.cleanupInputHandling();

          // Update history with skipped status
          if (this._historyStore) {
            try {
              void this._historyStore.update(this.id, eventId, {
                status: "skipped",
                durationMs: Date.now() - startTime,
              });
            } catch (historyError) {
              this.emit(
                "error",
                historyError instanceof Error ? historyError : new Error(String(historyError))
              );
            }
          }
        }
      },
    };

    // Change status
    this.setStatus("awaiting_input");

    // Record to history
    if (this._historyStore) {
      try {
        const historyItem: ToolInputItem = {
          type: "tool_input",
          id: eventId,
          droneId: this.id,
          toolId,
          tool: toolName,
          input,
          status: "pending",
          timestamp,
        };
        void this._historyStore.append(historyItem);
      } catch (error) {
        this.emit("error", error instanceof Error ? error : new Error(String(error)));
      }
    }

    // Emit event
    this.emit("tool:input", event);

    // If onToolInput callback is configured, call it
    if (this._config.onToolInput) {
      try {
        const callbackResult = await Promise.resolve(this._config.onToolInput(event));
        // If callback returned a result and event hasn't been responded to yet, use it
        if (callbackResult !== undefined && !event.responded) {
          event.respond(callbackResult);
        }
      } catch (error) {
        // If callback threw and event hasn't been responded to, skip with error
        if (!event.responded) {
          const message = error instanceof Error ? error.message : String(error);
          event.skip(`onToolInput callback error: ${message}`);
        }
      }
    }

    // Wait for response
    try {
      const result = await responsePromise;
      // Restore status to thinking after getting response
      this.setStatus("thinking");
      return result;
    } catch (error) {
      // Only restore status to thinking if not already idle (from interrupt)
      if (this._status !== "idle") {
        this.setStatus("thinking");
      }
      throw error;
    }
  }

  /**
   * Cleans up input handling state.
   */
  private cleanupInputHandling(): void {
    if (this._inputTimeoutId !== undefined) {
      clearTimeout(this._inputTimeoutId);
      this._inputTimeoutId = undefined;
    }
    this._inputResolver = undefined;
    this._inputRejecter = undefined;
    this._currentInputEventId = undefined;
  }

  /**
   * Gets the current status.
   * This method exists to break TypeScript's control flow narrowing,
   * allowing us to check the status value that may have been changed
   * asynchronously from another call context (e.g., via retire()).
   */
  private getCurrentStatus(): DroneStatus {
    return this._status;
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
   * @throws {Error} If the drone is not idle or is retired
   */
  async buzz(prompt: string): Promise<void> {
    if (this._status === "retired") {
      throw new Error("Cannot buzz a retired Drone");
    }

    if (this._status !== "idle") {
      throw new Error(`Cannot buzz while Drone is ${this._status}`);
    }

    // Validate prompt
    if (!prompt || prompt.trim().length === 0) {
      throw new Error("Prompt cannot be empty");
    }

    if (prompt.length > 1000000) {
      throw new Error("Prompt cannot exceed 1,000,000 characters");
    }

    // Store AbortController reference locally to prevent race with interrupt()
    const abortController = new AbortController();
    this._abortController = abortController;
    this._buzzStartTime = Date.now();
    this._totalInputTokens = 0;
    this._totalOutputTokens = 0;

    // Record user prompt to history
    if (this._historyStore) {
      try {
        void this._historyStore.append({
          type: "user",
          id: generateId("msg"),
          droneId: this.id,
          content: prompt,
          timestamp: new Date(),
        });
      } catch (error) {
        this.emit("error", error instanceof Error ? error : new Error(String(error)));
      }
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
        // Interactive tool handling
        interactiveTools:
          this._config.interactiveTools.length > 0 ? this._config.interactiveTools : undefined,
        onToolInput:
          this._config.interactiveTools.length > 0
            ? (toolName: string, input: Record<string, unknown>) =>
                this.handleInteractiveToolInput(toolName, input)
            : undefined,
      });

      for await (const message of response) {
        // Check for abort using local reference (prevents race with interrupt())
        if (abortController.signal.aborted) {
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

        // Enforce message history bounds
        if (this._messages.length > this._config.maxMessages) {
          const excess = this._messages.length - this._config.maxMessages;
          this._messages.splice(0, excess);
        }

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
      const err = error instanceof Error ? error : new Error(String(error));

      // Check if this is an interrupt error (status already set to idle by interrupt())
      const isInterrupt = err instanceof InterruptError;

      if (!isInterrupt) {
        this.setStatus("error");
        this.emit("error", err);
      }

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
        // Don't change status if drone was retired during buzz
        // Use getCurrentStatus() method to break TypeScript control flow narrowing
        // (retire() can change _status asynchronously from another call context)
        if (this.getCurrentStatus() !== "retired") {
          this.setStatus("idle");
        }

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

        // Enforce message history bounds
        if (this._messages.length > this._config.maxMessages) {
          const excess = this._messages.length - this._config.maxMessages;
          this._messages.splice(0, excess);
        }

        this.emit("message", previousMessage);

        // Record assistant message to history
        if (this._historyStore) {
          try {
            void this._historyStore.append({
              type: "assistant",
              id: currentId,
              droneId: this.id,
              content: previousContent,
              timestamp: previousMessage.timestamp,
            });
          } catch (error) {
            this.emit("error", error instanceof Error ? error : new Error(String(error)));
          }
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
    // Defensive check - even though type guard validates, be explicit about requirements

    if (!msg.message) {
      this.emit("error", new Error("Malformed SDK message: missing message field"));
      return;
    }

    // After type narrowing, message.content is guaranteed to exist as an array
    const contentBlocks = msg.message.content;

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
          try {
            void this._historyStore.append({
              type: "tool",
              id: toolId,
              droneId: this.id,
              tool: toolName,
              input,
              status: "running",
              timestamp,
            });
          } catch (error) {
            this.emit("error", error instanceof Error ? error : new Error(String(error)));
          }
        }
      }
    }
  }

  /**
   * Handles streaming events (partial content).
   */
  private handleStreamEvent(msg: SdkMessage, ctx: MessageContext): void {
    if (!msg.event) {
      this.emit("error", new Error("Malformed SDK stream event: missing event field"));
      return;
    }

    const delta = msg.event.delta;
    if (!delta) {
      return;
    }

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
    if (!contentBlocks) {
      return;
    }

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
      try {
        void this._historyStore.update(this.id, toolId, {
          status: isError ? "error" : "success",
          result,
          durationMs,
        });
      } catch (error) {
        this.emit("error", error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  /**
   * Interrupts the current operation.
   * Throws an InterruptError to abort any ongoing buzz() operation.
   *
   * Note: This implementation uses a custom error type rather than AbortController.signal
   * because the SDK adapter's async generator pattern does not support cancellation via
   * AbortSignal at the message level. The SDK will continue yielding messages even if we
   * check signal.aborted, as the generator has no way to stop mid-iteration.
   */
  interrupt(): void {
    if (this._status === "idle") {
      return;
    }

    // Reject pending input if waiting
    if (this._inputRejecter) {
      this._inputRejecter(new InterruptError());
      this.cleanupInputHandling();
    }

    if (this._abortController) {
      this._abortController.abort();
    }

    this.setStatus("idle");
  }

  /**
   * Retires this Drone and cleans up resources.
   * Once retired, the drone cannot accept new buzz() calls.
   * This operation is idempotent - calling multiple times is safe.
   */
  retire(): void {
    // If already retired, this is a no-op (idempotent)
    if (this._status === "retired") {
      return;
    }

    // Notify colony first (before cleanup) so it can remove this drone from tracking
    this._onRetireCallback?.(this.id);

    // Interrupt any ongoing operations
    this.interrupt();

    // Clean up interactive input handling
    this.cleanupInputHandling();

    // Set status to retired
    this.setStatus("retired");

    // Emit retired event - use try/finally to ensure cleanup happens even if emit throws
    try {
      this.emit("retired");
    } finally {
      // Call dispose to clean up all remaining resources
      this.dispose();
    }
  }

  /**
   * Disposes of this Drone and cleans up all resources.
   *
   * This method performs cleanup of internal state and event listeners.
   * It should be called when the drone is no longer needed to prevent memory leaks.
   *
   * Cleanup operations:
   * - Removes all event listeners
   * - Clears abort controller
   * - Clears internal maps (tool tracking, input handling)
   * - Sets status to "retired" if not already
   *
   * This operation is idempotent - calling multiple times is safe.
   * After disposal, the drone should not be used.
   *
   * Note: This method is automatically called by retire(). You typically don't
   * need to call it directly unless you're manually managing drone lifecycle.
   *
   * @example
   * ```typescript
   * const drone = await colony.hatch({ cwd: '/project' });
   * await drone.buzz('Task');
   *
   * // Manual cleanup
   * drone.dispose();
   * ```
   */
  dispose(): void {
    // Remove all event listeners to prevent memory leaks
    this.removeAllListeners();

    // Clear abort controller reference
    this._abortController = undefined;

    // Clear all internal tracking maps
    this._currentToolStartTime.clear();
    this._currentToolInputs.clear();
    this._currentToolNames.clear();

    // Clean up input handling state
    this.cleanupInputHandling();

    // Ensure status is retired
    if (this._status !== "retired") {
      this._status = "retired";
    }
  }

  /**
   * Gets the count of listeners for each event type.
   * Useful for debugging listener leaks.
   *
   * @returns Object mapping event names to listener counts
   *
   * @example
   * ```typescript
   * const counts = drone.getListenerCounts();
   * console.log(counts);
   * // { message: 2, 'message:partial': 1, complete: 1, error: 1 }
   * ```
   */
  getListenerCounts(): Record<string, number> {
    const events = [
      "message",
      "message:partial",
      "tool:start",
      "tool:end",
      "tool:input",
      "status",
      "complete",
      "error",
      "retired",
    ] as const;

    const counts: Record<string, number> = {};
    for (const event of events) {
      counts[event] = this.listenerCount(event);
    }

    return counts;
  }

  /**
   * Checks if this Drone is retired.
   *
   * @returns true if the drone is retired, false otherwise
   */
  isRetired(): boolean {
    return this._status === "retired";
  }

  /**
   * Gets message history.
   *
   * @param options - Pagination options
   * @returns Readonly array of assistant messages to prevent external modification
   */
  getMessages(options?: { limit?: number; offset?: number }): readonly AssistantMessage[] {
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
