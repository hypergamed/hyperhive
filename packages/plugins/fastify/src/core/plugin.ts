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

  // Validate decorator name is a valid JavaScript identifier
  if (!/^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(decoratorName)) {
    throw new Error(
      `Invalid decorator name: "${decoratorName}". Decorator name must be a valid JavaScript identifier (letters, numbers, underscore, dollar sign; cannot start with a number).`
    );
  }

  // Check for decorator collision
  if (fastify.hasDecorator(decoratorName)) {
    throw new Error(`Decorator "${decoratorName}" is already registered`);
  }

  let colony: AIColony;

  if (hasColony(options)) {
    // Use pre-built colony - validate it's a proper AIColony instance
    if (!(options.colony instanceof AIColony)) {
      throw new Error(
        "Invalid colony instance provided. Expected an instance of AIColony from @hyperhive/colony."
      );
    }
    colony = options.colony;
  } else {
    // Build colony from configuration - extract colony-relevant options
    const { apiKey, defaults, agents, historyStore, worktreeManager, taskQueue } = options;

    // SECURITY: We do NOT mutate process.env["ANTHROPIC_API_KEY"] here.
    // The Claude Agent SDK reads from process.env automatically.
    // If the user wants to set the API key, they should do so before starting
    // the application (e.g., via .env file or environment variable).
    // Mutating process.env at runtime can lead to:
    // - Race conditions in multi-threaded environments
    // - Difficulty in debugging environment state
    // - Security concerns with API key exposure in error messages/logs
    // - Unpredictable behavior if multiple colonies need different keys
    if (apiKey) {
      // Log a warning if apiKey is provided but won't be used
      fastify.log.warn(
        "apiKey option is deprecated and will be ignored. " +
          "Set ANTHROPIC_API_KEY environment variable before starting the application instead."
      );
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

  // Register cleanup hook to dispose colony on server close
  fastify.addHook("onClose", () => {
    // Only dispose if the colony was created by the plugin
    // (users who provide their own colony should manage its lifecycle)
    if (!hasColony(options)) {
      colony.dispose();
    }
  });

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
