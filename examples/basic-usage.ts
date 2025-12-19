/**
 * Basic usage example for @hyperhive/colony.
 *
 * Run: pnpm playground examples/basic-usage.ts
 */

import { AIColony } from "@hyperhive/colony";
import type { ToolStartEvent, ToolEndEvent, CompleteEvent } from "@hyperhive/colony";

async function main(): Promise<void> {
  const colony = new AIColony({
    defaults: {
      model: "sonnet",
      permissionMode: "bypassPermissions",
    },
  });

  const drone = await colony.hatch({
    cwd: process.cwd(),
  });

  // Stream partial messages to stdout
  drone.on("message:partial", (chunk: string) => {
    process.stdout.write(chunk);
  });

  // Newline after message completes
  drone.on("message", () => {
    console.log();
  });

  // Log tool execution
  drone.on("tool:start", (data: ToolStartEvent) => {
    const inputStr = JSON.stringify(data.input);
    const inputPreview = inputStr.length > 200 ? inputStr.slice(0, 200) + "..." : inputStr;
    console.log(`\n> Running tool: ${data.tool}`);
    console.log(`> Input: ${inputPreview}`);
  });

  drone.on("tool:end", (data: ToolEndEvent) => {
    const status = data.isError ? "failed" : "done";
    console.log(`> Tool ${data.tool} ${status} (${data.durationMs.toString()}ms)\n`);
  });

  // Log completion stats
  drone.on("complete", (data: CompleteEvent) => {
    console.log("\n---");
    console.log(
      `Completed: ${data.success ? "success" : "failed"} | ` +
        `Tokens: ${data.usage.inputTokens.toString()}/${data.usage.outputTokens.toString()} | ` +
        `Duration: ${data.durationMs.toString()}ms`
    );
  });

  drone.on("error", (error: Error) => {
    console.error("\nError:", error.message);
  });

  try {
    await drone.buzz("What files are in the current directory?");
  } finally {
    colony.retire(drone.id);
  }
}

main().catch((error: unknown) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
