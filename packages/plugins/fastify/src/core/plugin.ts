import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { AIColony } from "@hyperhive/colony";
import type { HyperhiveCorePluginOptions, CorePluginWithColonyOptions } from "../types.js";
import { DEFAULT_DECORATOR_NAME } from "../helpers/index.js";

/**
 * Type guard to check if options include a pre-built colony.
 */
function hasColony(options: HyperhiveCorePluginOptions): options is CorePluginWithColonyOptions {
  return "colony" in options && options.colony instanceof AIColony;
}

/**
 * Core Hyperhive plugin implementation.
 *
 * This plugin decorates the Fastify instance with an AIColony.
 * It does not register any routes - use separate route plugins for that.
 *
 * The plugin supports two configuration patterns:
 *
 * 1. **Bring your own colony** - Create and configure an AIColony instance
 *    yourself, then pass it to the plugin. This gives you full control over
 *    all colony features including custom history stores, worktree managers,
 *    task queues, and lifecycle hooks.
 *
 * 2. **Plugin-managed colony** - Pass configuration options and let the
 *    plugin create the colony internally. This is simpler for basic setups.
 *
 * @example Bring your own colony (advanced)
 * ```typescript
 * import { AIColony } from "@hyperhive/colony";
 * import { hyperhiveCorePlugin } from "@hyperhive/plugin-fastify";
 *
 * // Create colony with full configuration
 * const colony = new AIColony({
 *   defaults: { model: "sonnet" },
 *   historyStore: new PostgresHistoryStore(db),
 *   taskQueue: new RedisTaskQueue(redis),
 *   hooks: {
 *     onDroneHatched: (drone) => metrics.increment("drones.created"),
 *   },
 * });
 *
 * await app.register(hyperhiveCorePlugin, { colony });
 * ```
 *
 * @example Plugin-managed colony (simple)
 * ```typescript
 * await app.register(hyperhiveCorePlugin, {
 *   apiKey: process.env.ANTHROPIC_API_KEY,
 *   defaults: { model: "sonnet" },
 * });
 * ```
 */
async function hyperhiveCorePluginImpl(
  fastify: FastifyInstance,
  options: HyperhiveCorePluginOptions
): Promise<void> {
  const decoratorName = options.decoratorName ?? DEFAULT_DECORATOR_NAME;

  // Check for decorator collision
  if (fastify.hasDecorator(decoratorName)) {
    throw new Error(`Decorator "${decoratorName}" is already registered`);
  }

  let colony: AIColony;

  if (hasColony(options)) {
    // Use pre-built colony
    colony = options.colony;
  } else {
    // Build colony from configuration - extract colony-relevant options
    const { apiKey, defaults, agents, historyStore, worktreeManager, taskQueue } = options;

    // Set API key in environment if provided
    if (apiKey) {
      process.env["ANTHROPIC_API_KEY"] = apiKey;
    }

    colony = new AIColony({
      ...(defaults !== undefined && { defaults }),
      ...(agents !== undefined && { agents }),
      ...(historyStore !== undefined && { historyStore }),
      ...(worktreeManager !== undefined && { worktreeManager }),
      ...(taskQueue !== undefined && { taskQueue }),
    });
  }

  fastify.decorate(decoratorName, colony);

  // Satisfy require-await linting rule
  await Promise.resolve();
}

/**
 * Core Hyperhive plugin - decorates Fastify with AIColony instance.
 *
 * This is the foundation plugin that must be registered before any
 * route plugins. It only provides the colony decorator, no routes.
 */
export const hyperhiveCorePlugin = fp(hyperhiveCorePluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify/core",
});
