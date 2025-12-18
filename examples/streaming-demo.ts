/**
 * Streaming demo - shows all event types emitted by a Drone.
 *
 * Run: pnpm playground examples/streaming-demo.ts
 * Or:  pnpm tsx examples/streaming-demo.ts
 *
 * This example manually attaches listeners to demonstrate
 * each event type the Drone emits during a buzz.
 */

import { AIColony } from "@hyperhive/colony";
import type {
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
  DroneStatus,
} from "@hyperhive/colony";

// ANSI color codes for terminal output
const colors = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  magenta: "\x1b[35m",
};

function log(prefix: string, color: string, message: string): void {
  console.log(`${color}[${prefix}]${colors.reset} ${message}`);
}

async function main(): Promise<void> {
  const colony = new AIColony({
    defaults: {
      model: "sonnet",
      permissionMode: "acceptEdits",
    },
  });

  const drone = await colony.hatch({
    cwd: process.cwd(),
  });

  log("HATCH", colors.green, `Drone ${drone.id} created`);

  // message:partial - Streaming chunks as they arrive
  drone.on("message:partial", (chunk: string) => {
    process.stdout.write(chunk);
  });

  // message - Complete message received
  drone.on("message", (msg: AssistantMessage) => {
    console.log(); // newline after streaming
    log(
      "MESSAGE",
      colors.cyan,
      `Complete message received (${msg.content.length.toString()} chars)`
    );
  });

  // tool:start - Tool execution begins
  drone.on("tool:start", (data: ToolStartEvent) => {
    log("TOOL:START", colors.yellow, `${data.tool} (${data.id})`);
    console.log(`${colors.dim}  Input: ${JSON.stringify(data.input).slice(0, 100)}${colors.reset}`);
  });

  // tool:end - Tool execution completes
  drone.on("tool:end", (data: ToolEndEvent) => {
    const status = data.isError ? `${colors.red}ERROR` : `${colors.green}OK`;
    log(
      "TOOL:END",
      colors.yellow,
      `${data.tool} - ${status}${colors.reset} (${data.durationMs.toString()}ms)`
    );
  });

  // status - Drone status changes
  drone.on("status", (status: DroneStatus) => {
    log("STATUS", colors.magenta, status);
  });

  // complete - Buzz finishes
  drone.on("complete", (data: CompleteEvent) => {
    console.log();
    log("COMPLETE", data.success ? colors.green : colors.red, data.success ? "Success" : "Failed");
    console.log(`${colors.dim}  Input tokens:  ${data.usage.inputTokens.toString()}`);
    console.log(`  Output tokens: ${data.usage.outputTokens.toString()}`);
    console.log(`  Cost:          $${data.usage.costUsd.toFixed(4)}`);
    console.log(`  Duration:      ${data.durationMs.toString()}ms${colors.reset}`);
  });

  // error - Error occurred
  drone.on("error", (error: Error) => {
    log("ERROR", colors.red, error.message);
  });

  console.log("\n--- Starting buzz ---\n");

  try {
    // This prompt should trigger tool usage to demonstrate tool events
    await drone.buzz(
      "Read the package.json file in the current directory and tell me the project name."
    );
  } finally {
    colony.retire(drone.id);
    log("RETIRE", colors.dim, `Drone ${drone.id} retired`);
  }
}

main().catch((error: unknown) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
