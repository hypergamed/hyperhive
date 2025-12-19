import type { FastifyPluginAsync, FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { AIColony } from "@hyperhive/colony";
import { registerDroneRoutes } from "./routes/index.js";
import { registerWebSocket, registerWebSocketRoute } from "./websocket/index.js";
import type { HyperhiveFastifyOptions, PluginHooks } from "./types.js";

// Re-export for convenience
// eslint-disable-next-line @typescript-eslint/no-deprecated -- Intentionally re-exporting deprecated alias for backward compatibility
export type { HyperhiveFastifyOptions, ColonyFastifyOptions } from "./types.js";

/**
 * Default route prefix for drone API routes.
 */
const DEFAULT_ROUTE_PREFIX = "/api/drones";

/**
 * Hyperhive AIColony Fastify plugin implementation.
 *
 * Decorates Fastify instance with an AIColony controller and optionally
 * registers REST routes and WebSocket endpoints.
 *
 * @example
 * ```typescript
 * import Fastify from "fastify";
 * import { hyperhivePlugin } from "@hyperhive/plugin-fastify";
 *
 * const app = Fastify();
 *
 * // User adds their own auth hook
 * app.addHook("preValidation", async (request, reply) => {
 *   if (!isAuthenticated(request)) {
 *     return reply.code(401).send({ error: "Unauthorized" });
 *   }
 * });
 *
 * await app.register(hyperhivePlugin, {
 *   apiKey: process.env.ANTHROPIC_API_KEY,
 *   routePrefix: "/api/v1/drones",
 *   defaults: { model: "sonnet" },
 *   hooks: {
 *     onDroneHatched: (drone) => console.log(`Created: ${drone.id}`),
 *     onComplete: (drone, result) => trackUsage(result.usage),
 *   },
 * });
 *
 * await app.listen({ port: 3000 });
 * // REST routes available at /api/v1/drones/*
 * // WebSocket at ws://localhost:3000/api/v1/drones/:id/ws
 * ```
 */
const hyperhivePluginImpl: FastifyPluginAsync<HyperhiveFastifyOptions> = async (
  fastify: FastifyInstance,
  options: HyperhiveFastifyOptions
): Promise<void> => {
  const {
    decoratorName = "colony",
    apiKey,
    routePrefix = DEFAULT_ROUTE_PREFIX,
    registerRoutes = true,
    websocket = {},
    hooks = {},
    ...colonyConfig
  } = options;

  // Set API key in environment if provided
  if (apiKey) {
    process.env["ANTHROPIC_API_KEY"] = apiKey;
  }

  // Check for decorator collision
  if (fastify.hasDecorator(decoratorName)) {
    throw new Error(`Decorator "${decoratorName}" is already registered`);
  }

  // Create and decorate AIColony instance
  const colony = new AIColony(colonyConfig);
  fastify.decorate(decoratorName, colony);

  // Determine if WebSocket is enabled
  const websocketEnabled = websocket.enabled !== false;

  // Register routes if enabled
  if (registerRoutes) {
    // Normalize prefix to ensure it starts with / and doesn't end with /
    const normalizedPrefix = normalizePrefix(routePrefix);

    // Store hooks for route handlers (accessible via closure)
    const pluginHooks: PluginHooks = hooks;

    // Register REST routes
    registerDroneRoutes(fastify, {
      prefix: normalizedPrefix,
      hooks: pluginHooks,
      websocketEnabled,
    });

    // Register WebSocket if enabled
    if (websocketEnabled) {
      await registerWebSocket(fastify, websocket);
      registerWebSocketRoute(fastify, normalizedPrefix, pluginHooks);
    }
  }
};

/**
 * Normalize route prefix to ensure consistent format.
 * - Ensures prefix starts with /
 * - Removes trailing /
 */
function normalizePrefix(prefix: string): string {
  let normalized = prefix;

  // Ensure starts with /
  if (!normalized.startsWith("/")) {
    normalized = "/" + normalized;
  }

  // Remove trailing /
  if (normalized.endsWith("/") && normalized.length > 1) {
    normalized = normalized.slice(0, -1);
  }

  return normalized;
}

/**
 * Hyperhive AIColony Fastify plugin with encapsulation support.
 *
 * This is the primary export - provides full functionality including
 * REST routes, WebSocket streaming, and lifecycle hooks.
 */
export const hyperhivePlugin = fp(hyperhivePluginImpl, {
  fastify: "5.x",
  name: "@hyperhive/plugin-fastify",
});

/**
 * @deprecated Use `hyperhivePlugin` instead.
 * This alias is maintained for backward compatibility.
 */
export const colonyPlugin = hyperhivePlugin;
