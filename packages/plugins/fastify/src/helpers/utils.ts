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
  const colony = (fastify as unknown as Record<string, AIColony | undefined>)[decoratorName];
  if (!colony) {
    throw new Error(
      `Colony not found on Fastify instance. Make sure hyperhiveCorePlugin is registered before route plugins.`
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
 * @param hookFn - Optional hook function to execute
 * @param args - Arguments to pass to the hook
 */
export async function executeHook<T extends unknown[]>(
  hookFn: ((...args: T) => void | Promise<void>) | undefined,
  ...args: T
): Promise<void> {
  if (hookFn) {
    await hookFn(...args);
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
