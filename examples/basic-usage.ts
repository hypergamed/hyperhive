/**
 * Basic usage example for @hyperhive/colony.
 *
 * Run: pnpm playground examples/basic-usage.ts
 * Or:  pnpm tsx examples/basic-usage.ts
 *
 * Set VERBOSE=1 for structured logging output.
 */

import { AIColony } from "@hyperhive/colony";
import { attachOutputListeners } from "./helpers/output.js";

async function main(): Promise<void> {
  // Create a colony with default configuration
  const colony = new AIColony({
    defaults: {
      model: "sonnet",
      permissionMode: "acceptEdits",
    },
  });

  console.log("Hatching drone...\n");

  // Hatch a new drone (LLM session)
  const drone = await colony.hatch({
    cwd: process.cwd(),
  });

  console.log(`Drone ${drone.id} hatched\n`);

  // Attach output listeners based on VERBOSE env var
  const cleanup = attachOutputListeners(drone);

  try {
    // Send a prompt and wait for completion
    await drone.buzz("What files are in the current directory? List them briefly.");
  } finally {
    cleanup();
    colony.retire(drone.id);
  }
}

main().catch((error: unknown) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
