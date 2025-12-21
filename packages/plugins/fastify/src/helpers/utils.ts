import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { AIColony } from "@hyperhive/colony";
import type { HookContext } from "../types.js";

/**
 * Default decorator name for AIColony instance.
 */
export const DEFAULT_DECORATOR_NAME = "colony";

/**
 * Helper to get colony from decorated Fastify instance.
 *
 * @param fastify - Fastify instance with colony decorator
 * @param decoratorName - Name of the decorator (defaults to "colony")
 * @returns The AIColony instance
 * @throws Error if colony is not found on the Fastify instance
 */
export function getColony(
  fastify: FastifyInstance,
  decoratorName: string = DEFAULT_DECORATOR_NAME
): AIColony {
  // Check if the decorator exists
  if (!fastify.hasDecorator(decoratorName)) {
    throw new Error(
      `Colony decorator "${decoratorName}" not found on Fastify instance. ` +
        `Make sure hyperhiveCorePlugin is registered before route plugins with the same decorator name.`
    );
  }

  const colony = (fastify as unknown as Record<string, AIColony | undefined>)[decoratorName];

  // Validate the decorator value is actually an AIColony instance
  if (!colony) {
    throw new Error(
      `Colony decorator "${decoratorName}" exists but has no value. ` +
        `This may indicate a plugin initialization issue.`
    );
  }

  // Check if it's a valid AIColony-like object by checking for key methods
  if (
    typeof colony !== "object" ||
    typeof (colony as { hatch?: unknown }).hatch !== "function" ||
    typeof (colony as { listDrones?: unknown }).listDrones !== "function"
  ) {
    throw new Error(
      `Decorator "${decoratorName}" is not a valid AIColony instance. ` +
        `Expected an object with hatch() and listDrones() methods.`
    );
  }

  return colony;
}

/**
 * Helper to create hook context from request/reply.
 *
 * @param request - Fastify request object
 * @param reply - Fastify reply object (can be undefined for WebSocket)
 * @returns HookContext for use in lifecycle hooks
 */
export function createContext(request: FastifyRequest, reply?: FastifyReply): HookContext {
  return {
    request,
    ...(reply !== undefined && { reply }),
  };
}

/**
 * Helper for async hook execution with error handling.
 * Safely executes a hook function if it exists.
 *
 * Hook errors are logged but do not crash the request handler.
 * This ensures that hook failures don't break the core functionality.
 *
 * @param hookFn - Optional hook function to execute
 * @param args - Arguments to pass to the hook
 */
export async function executeHook<T extends unknown[]>(
  hookFn: ((...args: T) => void | Promise<void>) | undefined,
  ...args: T
): Promise<void> {
  if (!hookFn) {
    return;
  }

  try {
    await hookFn(...args);
  } catch (error) {
    // Try to get a logger from the arguments (request object usually has one)
    let logger: { error: (msg: string) => void } | undefined;
    for (const arg of args) {
      if (arg && typeof arg === "object" && "log" in arg) {
        const potentialLogger = (arg as { log?: unknown }).log;
        if (
          potentialLogger &&
          typeof potentialLogger === "object" &&
          "error" in potentialLogger &&
          typeof (potentialLogger as { error?: unknown }).error === "function"
        ) {
          logger = potentialLogger as { error: (msg: string) => void };
          break;
        }
      }
    }

    const errorMessage =
      error instanceof Error
        ? `Hook execution failed: ${error.message}`
        : `Hook execution failed: ${String(error)}`;

    // Log the error using the request logger if available, otherwise console.error
    if (logger) {
      logger.error(errorMessage);
    } else {
      console.error(errorMessage);
    }

    // Do not re-throw - hooks should not crash request handlers
  }
}

/**
 * Normalize route prefix to ensure consistent format.
 * - Ensures prefix starts with /
 * - Removes trailing /
 *
 * @param prefix - Route prefix to normalize
 * @returns Normalized prefix string
 */
export function normalizePrefix(prefix: string): string {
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
