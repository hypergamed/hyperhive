import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Drone } from "../src/drone";
import { InterruptError } from "../src/errors";
import type { ToolInputEvent, CompleteEvent } from "../src/types";
import type { SdkQueryOptions, SdkMessage } from "../src/sdk-adapters/types";
import {
  setGlobalSdkQuery,
  createMockSdkQuery,
} from "../src/sdk-adapters/claude-agent-sdk-adapter";

describe("Drone", () => {
  beforeEach(() => {
    // Set up a mock SDK query by default
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session-123" },
        {
          type: "assistant",
          uuid: "msg-1",
          message: { content: [{ type: "text", text: "Hello! I received your message." }] },
        },
      ])
    );
  });

  afterEach(() => {
    // Clean up the global SDK query
    setGlobalSdkQuery(undefined);
  });

  it("should create instance with config", () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    expect(drone.id).toBe("test-id");
    expect(drone.cwd).toBe("/test");
    expect(drone.status).toBe("idle");
  });

  it("should use default model when not provided", () => {
    const drone = new Drone("test-id", { cwd: "/test" });
    expect(drone.model).toBe("sonnet");
  });

  it("should use custom model when provided", () => {
    const drone = new Drone("test-id", { cwd: "/test", model: "opus" });
    expect(drone.model).toBe("opus");
  });

  it("should store metadata", () => {
    const drone = new Drone("test-id", {
      cwd: "/test",
      metadata: { userId: "user-123" },
    });

    expect(drone.metadata).toEqual({ userId: "user-123" });
  });

  it("should buzz and emit events", async () => {
    const drone = new Drone("test-id", { cwd: "/test" });
    const messageHandler = vi.fn();
    const statusHandler = vi.fn();
    const completeHandler = vi.fn();

    drone.on("message", messageHandler);
    drone.on("status", statusHandler);
    drone.on("complete", completeHandler);

    await drone.buzz("Hello");

    expect(messageHandler).toHaveBeenCalledOnce();
    expect(statusHandler).toHaveBeenCalledWith("thinking");
    expect(statusHandler).toHaveBeenCalledWith("idle");
    expect(completeHandler).toHaveBeenCalledOnce();
  });

  it("should capture session ID from SDK", async () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    await drone.buzz("Hello");

    expect(drone.sessionId).toBe("test-session-123");
  });

  it("should emit message:partial for streaming content", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "stream_event",
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hello" } },
        },
        {
          type: "stream_event",
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: " world" } },
        },
        {
          type: "stream_event",
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "!" } },
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });
    const partialHandler = vi.fn();

    drone.on("message:partial", partialHandler);

    await drone.buzz("Hello");

    // Should emit the incremental chunks
    expect(partialHandler).toHaveBeenCalledWith("Hello");
    expect(partialHandler).toHaveBeenCalledWith(" world");
    expect(partialHandler).toHaveBeenCalledWith("!");
  });

  it("should emit tool events", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "assistant",
          uuid: "msg-1",
          message: {
            content: [
              {
                type: "tool_use",
                id: "tool-1",
                name: "Read",
                input: { file_path: "/test/file.ts" },
              },
            ],
          },
        },
        {
          type: "user",
          message: {
            content: [{ type: "tool_result", tool_use_id: "tool-1", content: "file contents" }],
          },
        },
        {
          type: "assistant",
          uuid: "msg-2",
          message: { content: [{ type: "text", text: "I read the file." }] },
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });
    const toolStartHandler = vi.fn();
    const toolEndHandler = vi.fn();

    drone.on("tool:start", toolStartHandler);
    drone.on("tool:end", toolEndHandler);

    await drone.buzz("Read the file");

    expect(toolStartHandler).toHaveBeenCalledOnce();
    expect(toolStartHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "tool-1",
        tool: "Read",
        input: { file_path: "/test/file.ts" },
      })
    );

    expect(toolEndHandler).toHaveBeenCalledOnce();
    expect(toolEndHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "tool-1",
        tool: "Read",
        result: "file contents",
        isError: false,
      })
    );
  });

  it("should throw error when buzzing while not idle", async () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    // Manually set status to thinking to simulate a busy drone
    // @ts-expect-error - accessing private property for testing
    drone._status = "thinking";

    // Try to buzz while drone is busy
    await expect(drone.buzz("Second")).rejects.toThrow("Cannot buzz while Drone is thinking");
  });

  it("should emit error event on SDK error", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "result",
          is_error: true,
          errors: ["Rate limit exceeded"],
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });
    const errorHandler = vi.fn();

    drone.on("error", errorHandler);

    await drone.buzz("Hello");

    expect(errorHandler).toHaveBeenCalledOnce();
    expect(errorHandler).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Rate limit exceeded" })
    );
  });

  it("should get messages", async () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    await drone.buzz("Hello");

    const messages = drone.getMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]?.content).toBe("Hello! I received your message.");
  });

  it("should get last message", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery((prompt) => [
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "assistant",
          uuid: `msg-${String(Date.now())}`,
          message: { content: [{ type: "text", text: `Response to: ${prompt}` }] },
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });

    await drone.buzz("First");
    await drone.buzz("Second");

    const lastMessage = drone.getLastMessage();
    expect(lastMessage?.content).toBe("Response to: Second");
  });

  it("should clear messages", async () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    await drone.buzz("Hello");
    expect(drone.getMessages()).toHaveLength(1);

    drone.clearMessages();
    expect(drone.getMessages()).toHaveLength(0);
  });

  it("should support message pagination", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery((prompt) => [
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "assistant",
          uuid: `msg-${String(Date.now())}`,
          message: { content: [{ type: "text", text: prompt }] },
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });

    await drone.buzz("First");
    await drone.buzz("Second");
    await drone.buzz("Third");

    const limited = drone.getMessages({ limit: 2 });
    expect(limited).toHaveLength(2);

    const offset = drone.getMessages({ offset: 1 });
    expect(offset).toHaveLength(2);

    const both = drone.getMessages({ offset: 1, limit: 1 });
    expect(both).toHaveLength(1);
  });

  it("should retire and remove listeners", () => {
    const drone = new Drone("test-id", { cwd: "/test" });
    const handler = vi.fn();

    drone.on("message", handler);
    drone.retire();

    // After retire, listeners should be removed
    expect(drone.listenerCount("message")).toBe(0);
  });

  describe("retire()", () => {
    it("should set status to retired", () => {
      const drone = new Drone("test-id", { cwd: "/test" });

      expect(drone.status).toBe("idle");
      expect(drone.isRetired()).toBe(false);

      drone.retire();

      expect(drone.status).toBe("retired");
      expect(drone.isRetired()).toBe(true);
    });

    it("should emit status and retired events", () => {
      const drone = new Drone("test-id", { cwd: "/test" });
      const statusHandler = vi.fn();
      const retiredHandler = vi.fn();

      drone.on("status", statusHandler);
      drone.on("retired", retiredHandler);

      drone.retire();

      expect(statusHandler).toHaveBeenCalledWith("retired");
      expect(retiredHandler).toHaveBeenCalledOnce();
    });

    it("should throw when buzzing a retired drone", async () => {
      const drone = new Drone("test-id", { cwd: "/test" });

      drone.retire();

      await expect(drone.buzz("Hello")).rejects.toThrow("Cannot buzz a retired Drone");
    });

    it("should be idempotent (calling twice is safe)", () => {
      const drone = new Drone("test-id", { cwd: "/test" });
      const statusHandler = vi.fn();
      const retiredHandler = vi.fn();

      drone.on("status", statusHandler);
      drone.on("retired", retiredHandler);

      // First retire
      drone.retire();

      expect(drone.status).toBe("retired");
      expect(statusHandler).toHaveBeenCalledWith("retired");
      expect(retiredHandler).toHaveBeenCalledOnce();

      // Second retire should be a no-op
      drone.retire();

      // Status should still be retired
      expect(drone.status).toBe("retired");
      // Events should not have been emitted again (still only once)
      expect(statusHandler).toHaveBeenCalledTimes(1);
      expect(retiredHandler).toHaveBeenCalledOnce();
    });

    it("should interrupt ongoing operations before retiring", async () => {
      // Create a mock that yields messages with delays
      const messages = [
        { type: "system" as const, subtype: "init", session_id: "test-session" },
        {
          type: "stream_event" as const,
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hello" } },
        },
      ];

      setGlobalSdkQuery(async function* () {
        for (const msg of messages) {
          yield msg;
          // Delay to allow retire to happen
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      });

      const drone = new Drone("test-id", { cwd: "/test" });
      const statusHandler = vi.fn();
      const retiredHandler = vi.fn();

      drone.on("status", statusHandler);
      drone.on("retired", retiredHandler);

      // Start buzz
      const buzzPromise = drone.buzz("Hello");

      // Wait a bit then retire
      await new Promise((resolve) => setTimeout(resolve, 25));
      drone.retire();

      // Wait for buzz to complete
      await buzzPromise;

      // Should have transitioned: thinking -> idle (from interrupt) -> retired
      expect(statusHandler).toHaveBeenCalledWith("thinking");
      expect(statusHandler).toHaveBeenCalledWith("idle");
      expect(statusHandler).toHaveBeenCalledWith("retired");
      expect(retiredHandler).toHaveBeenCalledOnce();
      expect(drone.status).toBe("retired");
      expect(drone.isRetired()).toBe(true);
    });

    it("should clean up all resources", () => {
      const drone = new Drone("test-id", { cwd: "/test" });
      const messageHandler = vi.fn();
      const statusHandler = vi.fn();

      drone.on("message", messageHandler);
      drone.on("status", statusHandler);

      drone.retire();

      // All listeners should be removed
      expect(drone.listenerCount("message")).toBe(0);
      expect(drone.listenerCount("status")).toBe(0);
      expect(drone.listenerCount("retired")).toBe(0);
    });
  });

  it("should interrupt operation while idle (no-op)", () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    // Interrupt while idle should be no-op
    drone.interrupt();
    expect(drone.status).toBe("idle");
  });

  it("should use colony defaults", () => {
    const drone = new Drone(
      "test-id",
      { cwd: "/test" },
      { model: "haiku", permissionMode: "acceptEdits" }
    );

    expect(drone.model).toBe("haiku");
  });

  it("should override colony defaults with drone config", () => {
    const drone = new Drone("test-id", { cwd: "/test", model: "opus" }, { model: "haiku" });

    expect(drone.model).toBe("opus");
  });

  it("should report complete event with usage info", async () => {
    const drone = new Drone("test-id", { cwd: "/test" });
    const completeHandler = vi.fn();

    drone.on("complete", completeHandler);

    await drone.buzz("Hello");

    expect(completeHandler).toHaveBeenCalledOnce();
    const completeEvent = completeHandler.mock.calls[0]?.[0] as {
      success: boolean;
      usage: { inputTokens: number; outputTokens: number };
      durationMs: number;
      timestamp: Date;
    };
    expect(completeEvent.success).toBe(true);
    expect(typeof completeEvent.usage.inputTokens).toBe("number");
    expect(typeof completeEvent.usage.outputTokens).toBe("number");
    expect(typeof completeEvent.durationMs).toBe("number");
    expect(completeEvent.timestamp).toBeInstanceOf(Date);
  });

  it("should handle interrupt during active buzz", async () => {
    // Create a mock that yields messages with a controllable flow
    const messages = [
      { type: "system" as const, subtype: "init", session_id: "test-session" },
      {
        type: "stream_event" as const,
        uuid: "msg-1",
        event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hello" } },
      },
      {
        type: "stream_event" as const,
        uuid: "msg-1",
        event: { type: "content_block_delta", delta: { type: "text_delta", text: " world" } },
      },
    ];

    setGlobalSdkQuery(async function* () {
      for (const msg of messages) {
        yield msg;
        // Small delay to allow interrupt to happen
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    });

    const drone = new Drone("test-id", { cwd: "/test" });
    const partialHandler = vi.fn();

    drone.on("message:partial", partialHandler);

    // Start buzz and interrupt after first message
    const buzzPromise = drone.buzz("Hello");

    // Wait a bit then interrupt
    await new Promise((resolve) => setTimeout(resolve, 25));
    drone.interrupt();

    await buzzPromise;

    // Should have received at least one partial message before interrupt
    expect(partialHandler).toHaveBeenCalled();
    expect(drone.status).toBe("idle");
  });

  it("should emit separate messages for different UUIDs in sequence", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "assistant",
          uuid: "msg-1",
          message: { content: [{ type: "text", text: "First message" }] },
        },
        {
          type: "assistant",
          uuid: "msg-2",
          message: { content: [{ type: "text", text: "Second message" }] },
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });
    const messageHandler = vi.fn();

    drone.on("message", messageHandler);

    await drone.buzz("Hello");

    // Should have emitted two separate messages
    expect(messageHandler).toHaveBeenCalledTimes(2);
    const firstMessage = messageHandler.mock.calls[0]?.[0] as { content: string } | undefined;
    const secondMessage = messageHandler.mock.calls[1]?.[0] as { content: string } | undefined;
    expect(firstMessage?.content).toBe("First message");
    expect(secondMessage?.content).toBe("Second message");
  });

  it("should clear tool tracking state after buzz completes", async () => {
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "assistant",
          uuid: "msg-1",
          message: {
            content: [
              {
                type: "tool_use",
                id: "tool-orphan",
                name: "Read",
                input: { file_path: "/test/file.ts" },
              },
            ],
          },
        },
        // Note: No tool_result message - tool is "orphaned"
        {
          type: "assistant",
          uuid: "msg-2",
          message: { content: [{ type: "text", text: "Done" }] },
        },
      ])
    );

    const drone = new Drone("test-id", { cwd: "/test" });
    const toolStartHandler = vi.fn();
    const toolEndHandler = vi.fn();

    drone.on("tool:start", toolStartHandler);
    drone.on("tool:end", toolEndHandler);

    await drone.buzz("Read file");

    // Tool started but never ended (no tool_result)
    expect(toolStartHandler).toHaveBeenCalledOnce();
    expect(toolEndHandler).not.toHaveBeenCalled();

    // Internal state should still be cleaned up after buzz
    // We verify this by checking drone is in idle state and can buzz again
    expect(drone.status).toBe("idle");

    // Should be able to buzz again without issues
    await drone.buzz("Hello again");
    expect(drone.status).toBe("idle");
  });

  it("should emit complete with success:false before throwing on error", async () => {
    const errorMessage = "SDK Error";
    // eslint-disable-next-line @typescript-eslint/require-await
    setGlobalSdkQuery(async function* () {
      yield { type: "system" as const, subtype: "init", session_id: "test-session" };
      throw new Error(errorMessage);
    });

    const drone = new Drone("test-id", { cwd: "/test" });
    const errorHandler = vi.fn();
    const completeHandler = vi.fn();

    drone.on("error", errorHandler);
    drone.on("complete", completeHandler);

    // Buzz should throw
    await expect(drone.buzz("Hello")).rejects.toThrow(errorMessage);

    // Error event should have been emitted
    expect(errorHandler).toHaveBeenCalledOnce();
    expect(errorHandler).toHaveBeenCalledWith(expect.objectContaining({ message: errorMessage }));

    // Complete event should have been emitted with success: false
    expect(completeHandler).toHaveBeenCalledOnce();
    const completeEvent = completeHandler.mock.calls[0]?.[0] as {
      success: boolean;
      usage: { inputTokens: number; outputTokens: number };
      durationMs: number;
      timestamp: Date;
    };
    expect(completeEvent.success).toBe(false);
    expect(completeEvent.timestamp).toBeInstanceOf(Date);
  });

  it("should support _setSessionIdForResume method", () => {
    const drone = new Drone("test-id", { cwd: "/test" });

    expect(drone.sessionId).toBeUndefined();

    drone._setSessionIdForResume("resumed-session-123");

    expect(drone.sessionId).toBe("resumed-session-123");
  });

  describe("Concurrent Operations", () => {
    it("should reject concurrent buzz() calls", async () => {
      const drone = new Drone("test-id", { cwd: "/test" });

      // Start first buzz
      const firstBuzz = drone.buzz("First task");

      // Try to start second buzz while first is in progress
      await expect(drone.buzz("Second task")).rejects.toThrow(
        /Cannot buzz while Drone is thinking/
      );

      // Wait for first buzz to complete
      await firstBuzz;
      expect(drone.status).toBe("idle");

      // Now second buzz should work
      await drone.buzz("Second task");
      expect(drone.status).toBe("idle");
    });

    it("should handle interrupt during buzz", async () => {
      setGlobalSdkQuery(async function* () {
        yield { type: "system" as const, subtype: "init", session_id: "test-session" };
        yield {
          type: "stream_event" as const,
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "Starting" } },
        };
        // Delay to allow interrupt
        await new Promise((resolve) => setTimeout(resolve, 50));
        yield {
          type: "stream_event" as const,
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: " task" } },
        };
      });

      const drone = new Drone("test-id", { cwd: "/test" });
      const buzzPromise = drone.buzz("Task");

      // Wait a bit then interrupt
      await new Promise((resolve) => setTimeout(resolve, 25));
      drone.interrupt();

      await buzzPromise;

      expect(drone.status).toBe("idle");
    });
  });

  describe("Error Edge Cases", () => {
    it("should handle InterruptError during buzz", async () => {
      setGlobalSdkQuery(async function* () {
        yield { type: "system" as const, subtype: "init", session_id: "test-session" };
        yield {
          type: "stream_event" as const,
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "Start" } },
        };
        await new Promise((resolve) => setTimeout(resolve, 30));
      });

      const drone = new Drone("test-id", { cwd: "/test" });
      const buzzPromise = drone.buzz("Task");

      await new Promise((resolve) => setTimeout(resolve, 15));
      drone.interrupt();

      await buzzPromise;
      expect(drone.status).toBe("idle");
    });

    it("should recover from error on subsequent buzz", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "result",
            is_error: true,
            errors: ["First error"],
          },
        ])
      );

      const drone = new Drone("test-id", { cwd: "/test" });
      const errorHandler = vi.fn();
      drone.on("error", errorHandler);

      // First buzz should trigger error event
      await drone.buzz("First task");
      expect(errorHandler).toHaveBeenCalled();

      // Reset SDK to succeed
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "assistant",
            uuid: "msg-1",
            message: { content: [{ type: "text", text: "Success" }] },
          },
        ])
      );

      // Should recover on next buzz
      await drone.buzz("Recovery task");
      expect(drone.status).toBe("idle");
    });

    it("should handle multiple consecutive errors", async () => {
      const drone = new Drone("test-id", { cwd: "/test" });
      const errorHandler = vi.fn();
      drone.on("error", errorHandler);

      for (let i = 0; i < 3; i++) {
        setGlobalSdkQuery(
          createMockSdkQuery([
            { type: "system", subtype: "init", session_id: "test-session" },
            {
              type: "result",
              is_error: true,
              errors: [`Error ${String(i + 1)}`],
            },
          ])
        );

        await drone.buzz(`Task ${String(i + 1)}`);
        // Error is emitted each time
      }

      expect(errorHandler).toHaveBeenCalledTimes(3);
    });
  });

  describe("Message Management Edge Cases", () => {
    it("should handle clearing messages when empty", () => {
      const drone = new Drone("test-id", { cwd: "/test" });

      expect(drone.getMessages()).toHaveLength(0);
      drone.clearMessages();
      expect(drone.getMessages()).toHaveLength(0);
    });

    it("should handle pagination with edge case parameters", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery((prompt) => [
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "assistant",
            uuid: `msg-${String(Date.now())}`,
            message: { content: [{ type: "text", text: prompt }] },
          },
        ])
      );

      const drone = new Drone("test-id", { cwd: "/test" });
      await drone.buzz("First");
      await drone.buzz("Second");
      await drone.buzz("Third");

      // Offset larger than array
      expect(drone.getMessages({ offset: 10 })).toHaveLength(0);

      // Very large limit should return all messages
      expect(drone.getMessages({ limit: 1000 })).toHaveLength(3);

      // Offset with limit
      expect(drone.getMessages({ offset: 1, limit: 1 })).toHaveLength(1);
    });

    it("should return undefined for getLastMessage when no messages", () => {
      const drone = new Drone("test-id", { cwd: "/test" });
      expect(drone.getLastMessage()).toBeUndefined();
    });
  });

  describe("Retirement Edge Cases", () => {
    it("should handle retire while buzz is in progress", async () => {
      setGlobalSdkQuery(async function* () {
        yield { type: "system" as const, subtype: "init", session_id: "test-session" };
        yield {
          type: "stream_event" as const,
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "Start" } },
        };
        await new Promise((resolve) => setTimeout(resolve, 50));
        yield {
          type: "stream_event" as const,
          uuid: "msg-1",
          event: { type: "content_block_delta", delta: { type: "text_delta", text: " end" } },
        };
      });

      const drone = new Drone("test-id", { cwd: "/test" });
      const buzzPromise = drone.buzz("Task");

      // Retire while buzz is in progress
      await new Promise((resolve) => setTimeout(resolve, 25));
      drone.retire();

      await buzzPromise;

      expect(drone.status).toBe("retired");
      expect(drone.isRetired()).toBe(true);
    });

    it("should prevent buzz operations after retire", async () => {
      const drone = new Drone("test-id", { cwd: "/test" });
      drone.retire();

      await expect(drone.buzz("Task")).rejects.toThrow(/retired/);
      expect(drone.status).toBe("retired");
    });
  });

  describe("Interactive Tool Handling", () => {
    /**
     * Helper to create a mock SDK that triggers canUseTool for interactive tools.
     */
    function createInteractiveMock(
      toolName: string,
      toolInput: Record<string, unknown>,
      finalMessages: SdkMessage[] = []
    ) {
      return async function* (_prompt: string, options: SdkQueryOptions) {
        // Yield init message
        yield { type: "system" as const, subtype: "init", session_id: "test-session" };

        // If canUseTool is provided and this is an interactive tool, call it
        if (options.onToolInput && options.interactiveTools?.includes(toolName)) {
          // Call the onToolInput callback (simulating SDK's canUseTool)
          const response = await options.onToolInput(toolName, toolInput);

          // Yield the tool result with merged response
          yield {
            type: "assistant" as const,
            uuid: "msg-1",
            message: {
              content: [
                {
                  type: "text",
                  text: `Tool ${toolName} completed with answers: ${JSON.stringify(response)}`,
                },
              ],
            },
          };
        }

        // Yield any additional messages
        for (const msg of finalMessages) {
          yield msg;
        }
      };
    }

    it("should emit tool:input event for interactive tools", async () => {
      const toolInput = {
        questions: [
          {
            question: "Which database should we use?",
            header: "Database",
            options: [
              { label: "PostgreSQL", description: "Relational" },
              { label: "MongoDB", description: "Document" },
            ],
            multiSelect: false,
          },
        ],
      };

      setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", toolInput));

      const drone = new Drone("test-id", { cwd: "/test", interactiveTools: ["AskUserQuestion"] });

      const toolInputHandler = vi.fn();
      const statusHandler = vi.fn();

      drone.on("tool:input", toolInputHandler);
      drone.on("status", statusHandler);

      // Start buzz - it will wait for tool input
      const buzzPromise = drone.buzz("Ask me something");

      // Wait for the event to be emitted
      await vi.waitFor(() => {
        expect(toolInputHandler).toHaveBeenCalled();
      });

      // Verify the event
      const event = toolInputHandler.mock.calls[0]?.[0] as ToolInputEvent;
      expect(event.tool).toBe("AskUserQuestion");
      expect(event.input).toEqual(toolInput);
      expect(event.responded).toBe(false);

      // Verify status changed to awaiting_input
      expect(statusHandler).toHaveBeenCalledWith("awaiting_input");

      // Respond to the event
      event.respond({ answers: { "Which database should we use?": "PostgreSQL" } });

      // Wait for buzz to complete
      await buzzPromise;

      expect(event.responded).toBe(true);
      expect(drone.status).toBe("idle");
    });

    it("should throw when responding to tool:input more than once", async () => {
      setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

      const drone = new Drone("test-id", { cwd: "/test", interactiveTools: ["AskUserQuestion"] });

      const toolInputHandler = vi.fn();
      drone.on("tool:input", toolInputHandler);

      const buzzPromise = drone.buzz("Ask");

      await vi.waitFor(() => {
        expect(toolInputHandler).toHaveBeenCalled();
      });

      const event = toolInputHandler.mock.calls[0]?.[0] as ToolInputEvent;

      // First respond should work
      event.respond({ answers: {} });

      // Second respond should throw
      expect(() => {
        event.respond({ answers: {} });
      }).toThrow("Cannot respond to tool input event more than once");

      await buzzPromise;
    });

    it("should reject buzz when tool:input is skipped", async () => {
      setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

      const drone = new Drone("test-id", { cwd: "/test", interactiveTools: ["AskUserQuestion"] });

      const toolInputHandler = vi.fn();
      drone.on("tool:input", toolInputHandler);

      const buzzPromise = drone.buzz("Ask");

      await vi.waitFor(() => {
        expect(toolInputHandler).toHaveBeenCalled();
      });

      const event = toolInputHandler.mock.calls[0]?.[0] as ToolInputEvent;

      // Skip the event
      event.skip("User cancelled");

      // Buzz should reject
      await expect(buzzPromise).rejects.toThrow("User cancelled");
    });

    it("should auto-respond when onToolInput callback is provided", async () => {
      setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

      const onToolInputCallback = vi.fn().mockReturnValue({ answers: { q: "Auto answer" } });

      const drone = new Drone("test-id", {
        cwd: "/test",
        interactiveTools: ["AskUserQuestion"],
        onToolInput: onToolInputCallback,
      });

      await drone.buzz("Ask");

      // The callback should have been called
      expect(onToolInputCallback).toHaveBeenCalledOnce();
      expect(drone.status).toBe("idle");
    });

    it("should timeout when inputTimeoutMs is configured", async () => {
      setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

      const drone = new Drone("test-id", {
        cwd: "/test",
        interactiveTools: ["AskUserQuestion"],
        inputTimeoutMs: 50, // 50ms timeout
      });

      const toolInputHandler = vi.fn();
      drone.on("tool:input", toolInputHandler);

      const buzzPromise = drone.buzz("Ask");

      await vi.waitFor(() => {
        expect(toolInputHandler).toHaveBeenCalled();
      });

      // Don't respond - let it timeout
      await expect(buzzPromise).rejects.toThrow("Interactive tool input timed out after 50ms");
    });

    it("should reject pending input with InterruptError on interrupt", async () => {
      setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

      const drone = new Drone("test-id", { cwd: "/test", interactiveTools: ["AskUserQuestion"] });

      const toolInputHandler = vi.fn();
      drone.on("tool:input", toolInputHandler);

      const buzzPromise = drone.buzz("Ask");

      await vi.waitFor(() => {
        expect(toolInputHandler).toHaveBeenCalled();
      });

      // Interrupt while waiting for input
      drone.interrupt();

      // Should throw InterruptError
      await expect(buzzPromise).rejects.toThrow(InterruptError);
      await expect(buzzPromise).rejects.toThrow("Operation interrupted");
      expect(drone.status).toBe("idle");
    });

    it("should include built-in interactive tools by default", () => {
      const drone = new Drone("test-id", { cwd: "/test" });

      // Access private config to verify
      // @ts-expect-error - accessing private property for testing
      const config = drone._config;
      // Built-in tools (AskUserQuestion) should always be included
      expect(config.interactiveTools).toContain("AskUserQuestion");
    });

    it("should merge colony defaults with built-in interactive tools", () => {
      const drone = new Drone("test-id", { cwd: "/test" }, { interactiveTools: ["ExitPlanMode"] });

      // Access private config to verify
      // @ts-expect-error - accessing private property for testing
      const config = drone._config;
      // Should have both built-in and colony defaults
      expect(config.interactiveTools).toContain("AskUserQuestion");
      expect(config.interactiveTools).toContain("ExitPlanMode");
    });

    it("should merge drone config with built-in interactive tools", () => {
      const drone = new Drone(
        "test-id",
        { cwd: "/test", interactiveTools: ["CustomTool"] },
        { interactiveTools: ["ExitPlanMode"] } // drone config overrides colony defaults
      );

      // Access private config to verify
      // @ts-expect-error - accessing private property for testing
      const config = drone._config;
      // Should have built-in + drone config (not colony defaults since drone config overrides)
      expect(config.interactiveTools).toContain("AskUserQuestion");
      expect(config.interactiveTools).toContain("CustomTool");
      expect(config.interactiveTools).not.toContain("ExitPlanMode");
    });
  });

  describe("Additional Lifecycle Tests", () => {
    /**
     * Helper to create a mock SDK that triggers canUseTool for interactive tools.
     */
    function createInteractiveMock(
      toolName: string,
      toolInput: Record<string, unknown>,
      finalMessages: SdkMessage[] = []
    ) {
      return async function* (
        _prompt: string,
        options: import("../src/sdk-adapters/types").SdkQueryOptions
      ) {
        // Yield init message
        yield { type: "system" as const, subtype: "init", session_id: "test-session" };

        // If canUseTool is provided and this is an interactive tool, call it
        if (options.onToolInput && options.interactiveTools?.includes(toolName)) {
          // Call the onToolInput callback (simulating SDK's canUseTool)
          const response = await options.onToolInput(toolName, toolInput);

          // Yield the tool result with merged response
          yield {
            type: "assistant" as const,
            uuid: "msg-1",
            message: {
              content: [
                {
                  type: "text",
                  text: `Tool ${toolName} completed with answers: ${JSON.stringify(response)}`,
                },
              ],
            },
          };
        }

        // Yield any additional messages
        for (const msg of finalMessages) {
          yield msg;
        }
      };
    }

    describe("buzz() with invalid status transitions", () => {
      it("should throw when buzzing while awaiting_input", async () => {
        setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

        const drone = new Drone("test-id", {
          cwd: "/test",
          interactiveTools: ["AskUserQuestion"],
        });

        // Start buzz - it will wait for tool input
        const buzzPromise = drone.buzz("Ask me something");

        // Wait for status to change to awaiting_input
        await vi.waitFor(() => {
          expect(drone.status).toBe("awaiting_input");
        });

        // Try to buzz again while waiting for input
        await expect(drone.buzz("Second task")).rejects.toThrow(
          "Cannot buzz while Drone is awaiting_input"
        );

        // Clean up - respond to the input
        drone.interrupt();
        await buzzPromise.catch(() => {
          // Ignore interrupt error
        });
      });

      it("should throw when buzzing while in error status", async () => {
        // Create a mock that throws an error during buzz (not via SDK error result)
        setGlobalSdkQuery(function* () {
          yield { type: "system" as const, subtype: "init", session_id: "test-session" };
          throw new Error("Test error");
        });

        const drone = new Drone("test-id", { cwd: "/test" });

        // First buzz should trigger error
        await drone.buzz("First task").catch(() => {
          // Ignore error
        });

        // Verify drone is in error status
        expect(drone.status).toBe("error");

        // Try to buzz again while in error status
        await expect(drone.buzz("Second task")).rejects.toThrow("Cannot buzz while Drone is error");
      });

      it("should throw when buzzing while tool_running", async () => {
        // Create a mock that yields a tool_use but doesn't complete it
        setGlobalSdkQuery(async function* () {
          yield { type: "system" as const, subtype: "init", session_id: "test-session" };
          yield {
            type: "assistant" as const,
            uuid: "msg-1",
            message: {
              content: [
                {
                  type: "tool_use",
                  id: "tool-1",
                  name: "Read",
                  input: { file_path: "/test/file.ts" },
                },
              ],
            },
          };
          // Delay to keep tool running
          await new Promise((resolve) => setTimeout(resolve, 100));
        });

        const drone = new Drone("test-id", { cwd: "/test" });

        // Start buzz
        const buzzPromise = drone.buzz("Read file");

        // Wait for tool to start
        await vi.waitFor(() => {
          expect(drone.status).toBe("tool_running");
        });

        // Try to buzz again while tool is running
        await expect(drone.buzz("Second task")).rejects.toThrow(
          "Cannot buzz while Drone is tool_running"
        );

        // Clean up
        drone.interrupt();
        await buzzPromise.catch(() => {
          // Ignore interrupt error
        });
      });
    });

    describe("handleInteractiveToolInput timeout cleanup", () => {
      it("should clear timeout when respond() is called", async () => {
        const clearTimeoutSpy = vi.spyOn(global, "clearTimeout");

        setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

        const drone = new Drone("test-id", {
          cwd: "/test",
          interactiveTools: ["AskUserQuestion"],
          inputTimeoutMs: 5000, // Set a timeout
        });

        const toolInputHandler = vi.fn();
        drone.on("tool:input", toolInputHandler);

        const buzzPromise = drone.buzz("Ask me something");

        await vi.waitFor(() => {
          expect(toolInputHandler).toHaveBeenCalled();
        });

        const event = toolInputHandler.mock.calls[0]?.[0] as ToolInputEvent;

        // Respond to the event
        event.respond({ answers: {} });

        // Wait for buzz to complete
        await buzzPromise;

        // clearTimeout should have been called
        expect(clearTimeoutSpy).toHaveBeenCalled();

        clearTimeoutSpy.mockRestore();
      });

      it("should clear timeout when skip() is called", async () => {
        const clearTimeoutSpy = vi.spyOn(global, "clearTimeout");

        setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

        const drone = new Drone("test-id", {
          cwd: "/test",
          interactiveTools: ["AskUserQuestion"],
          inputTimeoutMs: 5000,
        });

        const toolInputHandler = vi.fn();
        drone.on("tool:input", toolInputHandler);

        const buzzPromise = drone.buzz("Ask me something");

        await vi.waitFor(() => {
          expect(toolInputHandler).toHaveBeenCalled();
        });

        const event = toolInputHandler.mock.calls[0]?.[0] as ToolInputEvent;

        // Skip the event
        event.skip("User cancelled");

        // Wait for buzz to reject
        await buzzPromise.catch(() => {
          // Ignore error
        });

        // clearTimeout should have been called
        expect(clearTimeoutSpy).toHaveBeenCalled();

        clearTimeoutSpy.mockRestore();
      });

      it("should clear timeout when interrupt() is called during input", async () => {
        const clearTimeoutSpy = vi.spyOn(global, "clearTimeout");

        setGlobalSdkQuery(createInteractiveMock("AskUserQuestion", { questions: [] }));

        const drone = new Drone("test-id", {
          cwd: "/test",
          interactiveTools: ["AskUserQuestion"],
          inputTimeoutMs: 5000,
        });

        const toolInputHandler = vi.fn();
        drone.on("tool:input", toolInputHandler);

        const buzzPromise = drone.buzz("Ask me something");

        await vi.waitFor(() => {
          expect(toolInputHandler).toHaveBeenCalled();
        });

        // Interrupt while waiting for input
        drone.interrupt();

        // Wait for buzz to reject
        await buzzPromise.catch(() => {
          // Ignore error
        });

        // clearTimeout should have been called
        expect(clearTimeoutSpy).toHaveBeenCalled();

        clearTimeoutSpy.mockRestore();
      });
    });

    describe("Concurrent dispose during active buzz", () => {
      it("should handle retire() called while buzz is in progress", async () => {
        setGlobalSdkQuery(async function* () {
          yield { type: "system" as const, subtype: "init", session_id: "test-session" };
          yield {
            type: "stream_event" as const,
            uuid: "msg-1",
            event: { type: "content_block_delta", delta: { type: "text_delta", text: "Starting" } },
          };
          // Delay to allow retire to happen
          await new Promise((resolve) => setTimeout(resolve, 50));
          yield {
            type: "stream_event" as const,
            uuid: "msg-1",
            event: { type: "content_block_delta", delta: { type: "text_delta", text: " task" } },
          };
        });

        const drone = new Drone("test-id", { cwd: "/test" });
        const buzzPromise = drone.buzz("Task");

        // Wait a bit then retire
        await new Promise((resolve) => setTimeout(resolve, 25));
        drone.retire();

        // Buzz should complete without errors (interrupted)
        await buzzPromise;

        expect(drone.status).toBe("retired");
        expect(drone.isRetired()).toBe(true);
      });

      it("should clean up properly when retired during buzz", async () => {
        setGlobalSdkQuery(async function* () {
          yield { type: "system" as const, subtype: "init", session_id: "test-session" };
          yield {
            type: "stream_event" as const,
            uuid: "msg-1",
            event: { type: "content_block_delta", delta: { type: "text_delta", text: "Working" } },
          };
          await new Promise((resolve) => setTimeout(resolve, 50));
        });

        const drone = new Drone("test-id", { cwd: "/test" });
        const messageHandler = vi.fn();
        drone.on("message:partial", messageHandler);

        const buzzPromise = drone.buzz("Task");

        await new Promise((resolve) => setTimeout(resolve, 25));
        drone.retire();

        await buzzPromise;

        // All listeners should be cleaned up
        expect(drone.listenerCount("message")).toBe(0);
        expect(drone.listenerCount("message:partial")).toBe(0);
        expect(drone.listenerCount("status")).toBe(0);
      });
    });

    describe("Token accumulation", () => {
      it("should track totalInputTokens across buzz calls", async () => {
        setGlobalSdkQuery(
          createMockSdkQuery([
            { type: "system", subtype: "init", session_id: "test-session" },
            {
              type: "assistant",
              uuid: "msg-1",
              message: { content: [{ type: "text", text: "Response" }] },
            },
            {
              type: "result",
              usage: {
                input_tokens: 100,
                output_tokens: 50,
              },
            },
          ])
        );

        const drone = new Drone("test-id", { cwd: "/test" });
        const completeEvents: CompleteEvent[] = [];
        drone.on("complete", (event: CompleteEvent) => {
          completeEvents.push(event);
        });

        await drone.buzz("First task");

        const firstEvent = completeEvents[0];
        expect(firstEvent).toBeDefined();
        expect(firstEvent?.usage.inputTokens).toBe(100);
        expect(firstEvent?.usage.outputTokens).toBe(50);

        // Reset mock for second call
        setGlobalSdkQuery(
          createMockSdkQuery([
            { type: "system", subtype: "init", session_id: "test-session" },
            {
              type: "assistant",
              uuid: "msg-2",
              message: { content: [{ type: "text", text: "Second response" }] },
            },
            {
              type: "result",
              usage: {
                input_tokens: 150,
                output_tokens: 75,
              },
            },
          ])
        );

        await drone.buzz("Second task");

        const secondEvent = completeEvents[1];
        expect(secondEvent).toBeDefined();
        expect(secondEvent?.usage.inputTokens).toBe(150);
        expect(secondEvent?.usage.outputTokens).toBe(75);
      });

      it("should report zero tokens when no usage info available", async () => {
        setGlobalSdkQuery(
          createMockSdkQuery([
            { type: "system", subtype: "init", session_id: "test-session" },
            {
              type: "assistant",
              uuid: "msg-1",
              message: { content: [{ type: "text", text: "Response" }] },
            },
            // No result message with usage
          ])
        );

        const drone = new Drone("test-id", { cwd: "/test" });
        const completeEvents: CompleteEvent[] = [];
        drone.on("complete", (event: CompleteEvent) => {
          completeEvents.push(event);
        });

        await drone.buzz("Task");

        const event = completeEvents[0];
        expect(event).toBeDefined();
        expect(event?.usage.inputTokens).toBe(0);
        expect(event?.usage.outputTokens).toBe(0);
      });

      it("should update token counts from result message", async () => {
        setGlobalSdkQuery(
          createMockSdkQuery([
            { type: "system", subtype: "init", session_id: "test-session" },
            {
              type: "assistant",
              uuid: "msg-1",
              message: { content: [{ type: "text", text: "Response" }] },
            },
            {
              type: "result",
              usage: {
                input_tokens: 250,
                output_tokens: 125,
              },
            },
          ])
        );

        const drone = new Drone("test-id", { cwd: "/test" });
        const completeEvents: CompleteEvent[] = [];
        drone.on("complete", (event: CompleteEvent) => {
          completeEvents.push(event);
        });

        await drone.buzz("Task");

        const event = completeEvents[0];
        expect(event).toBeDefined();
        expect(event?.usage.inputTokens).toBe(250);
        expect(event?.usage.outputTokens).toBe(125);
      });
    });
  });
});
