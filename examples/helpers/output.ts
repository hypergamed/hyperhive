import type { Drone } from "@hyperhive/colony";
import type {
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
  DroneStatus,
} from "@hyperhive/colony";

/**
 * Output mode for the playground.
 * - "streaming": Clean console output, partial messages streamed inline
 * - "verbose": Structured logging with timestamps for debugging
 */
export type OutputMode = "streaming" | "verbose";

/**
 * Get the current output mode from environment.
 * Set VERBOSE=1 for verbose mode.
 */
export function getOutputMode(): OutputMode {
  return process.env["VERBOSE"] === "1" ? "verbose" : "streaming";
}

/**
 * Format a timestamp for verbose logging.
 */
function formatTimestamp(date: Date): string {
  return date.toISOString().split("T")[1]?.slice(0, 12) ?? "";
}

/**
 * Verbose logger that prefixes messages with timestamp and type.
 */
function logVerbose(type: string, data: unknown): void {
  const timestamp = formatTimestamp(new Date());
  const prefix = `[${timestamp}] [${type.padEnd(12)}]`;
  console.log(prefix, typeof data === "string" ? data : JSON.stringify(data, null, 2));
}

/**
 * Attach event listeners to a drone based on the output mode.
 * Returns a cleanup function to remove listeners.
 */
export function attachOutputListeners(drone: Drone, mode?: OutputMode): () => void {
  const outputMode = mode ?? getOutputMode();

  if (outputMode === "verbose") {
    return attachVerboseListeners(drone);
  }
  return attachStreamingListeners(drone);
}

/**
 * Attach streaming output listeners (clean console output).
 */
function attachStreamingListeners(drone: Drone): () => void {
  const onPartial = (chunk: string): void => {
    process.stdout.write(chunk);
  };

  const onMessage = (): void => {
    // Ensure newline after streaming completes
    console.log();
  };

  const onToolStart = (data: ToolStartEvent): void => {
    console.log(`\n> Running tool: ${data.tool}`);
  };

  const onToolEnd = (data: ToolEndEvent): void => {
    const status = data.isError ? "failed" : "done";
    console.log(`> Tool ${data.tool} ${status} (${data.durationMs.toString()}ms)\n`);
  };

  const onComplete = (data: CompleteEvent): void => {
    console.log("\n---");
    console.log(
      `Completed: ${data.success ? "success" : "failed"} | ` +
        `Tokens: ${data.usage.inputTokens.toString()}/${data.usage.outputTokens.toString()} | ` +
        `Cost: $${data.usage.costUsd.toFixed(4)} | ` +
        `Duration: ${data.durationMs.toString()}ms`
    );
  };

  const onError = (error: Error): void => {
    console.error("\nError:", error.message);
  };

  drone.on("message:partial", onPartial);
  drone.on("message", onMessage);
  drone.on("tool:start", onToolStart);
  drone.on("tool:end", onToolEnd);
  drone.on("complete", onComplete);
  drone.on("error", onError);

  return () => {
    drone.off("message:partial", onPartial);
    drone.off("message", onMessage);
    drone.off("tool:start", onToolStart);
    drone.off("tool:end", onToolEnd);
    drone.off("complete", onComplete);
    drone.off("error", onError);
  };
}

/**
 * Attach verbose output listeners (structured logging).
 */
function attachVerboseListeners(drone: Drone): () => void {
  const onPartial = (chunk: string): void => {
    logVerbose("partial", { chunk });
  };

  const onMessage = (msg: AssistantMessage): void => {
    logVerbose("message", {
      id: msg.id,
      contentLength: msg.content.length,
      timestamp: msg.timestamp.toISOString(),
    });
  };

  const onToolStart = (data: ToolStartEvent): void => {
    logVerbose("tool:start", {
      id: data.id,
      tool: data.tool,
      input: data.input,
    });
  };

  const onToolEnd = (data: ToolEndEvent): void => {
    logVerbose("tool:end", {
      id: data.id,
      tool: data.tool,
      isError: data.isError,
      durationMs: data.durationMs,
      resultPreview:
        typeof data.result === "string"
          ? data.result.slice(0, 200)
          : JSON.stringify(data.result).slice(0, 200),
    });
  };

  const onStatus = (status: DroneStatus): void => {
    logVerbose("status", { status });
  };

  const onComplete = (data: CompleteEvent): void => {
    logVerbose("complete", data);
  };

  const onError = (error: Error): void => {
    logVerbose("error", { message: error.message, stack: error.stack });
  };

  drone.on("message:partial", onPartial);
  drone.on("message", onMessage);
  drone.on("tool:start", onToolStart);
  drone.on("tool:end", onToolEnd);
  drone.on("status", onStatus);
  drone.on("complete", onComplete);
  drone.on("error", onError);

  return () => {
    drone.off("message:partial", onPartial);
    drone.off("message", onMessage);
    drone.off("tool:start", onToolStart);
    drone.off("tool:end", onToolEnd);
    drone.off("status", onStatus);
    drone.off("complete", onComplete);
    drone.off("error", onError);
  };
}
