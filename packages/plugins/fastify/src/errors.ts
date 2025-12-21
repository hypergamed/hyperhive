import type { FastifyReply } from "fastify";

/**
 * Standard error codes used across all routes.
 */
export const ErrorCodes = {
  DRONE_NOT_FOUND: "DRONE_NOT_FOUND",
  DRONE_BUSY: "DRONE_BUSY",
  HIVE_NOT_FOUND: "HIVE_NOT_FOUND",
  WORKTREE_NOT_FOUND: "WORKTREE_NOT_FOUND",
  WORKTREE_IN_USE: "WORKTREE_IN_USE",
  CELL_NOT_FOUND: "CELL_NOT_FOUND",
  TASK_NOT_FOUND: "TASK_NOT_FOUND",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  CONFLICT: "CONFLICT",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  NOT_FOUND: "NOT_FOUND",
  QUEUE_DISABLED: "QUEUE_DISABLED",
  NO_OPERATION: "NO_OPERATION",
  OPERATION_EXISTS: "OPERATION_EXISTS",
  CONTEXT_NOT_FOUND: "CONTEXT_NOT_FOUND",
  ALREADY_RESPONDED: "ALREADY_RESPONDED",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

/**
 * Common error handler for route errors.
 * Determines appropriate status code and error code based on error message.
 *
 * @param reply - Fastify reply object
 * @param error - Error object or message
 * @param context - Context string for logging (e.g., "Failed to create drone")
 * @returns FastifyReply for chaining
 */
export function handleError(reply: FastifyReply, error: unknown, context: string): FastifyReply {
  const message = error instanceof Error ? error.message : String(error);

  // Log detailed error internally
  reply.log.error({ error, context }, "Route error");

  // Determine status code and error code based on message patterns
  if (message.includes("not found")) {
    return reply.code(404).send({
      error: message,
      code: ErrorCodes.NOT_FOUND,
    });
  }

  if (
    message.includes("validation") ||
    message.includes("invalid") ||
    message.includes("required")
  ) {
    return reply.code(400).send({
      error: message,
      code: ErrorCodes.VALIDATION_ERROR,
    });
  }

  if (message.includes("conflict") || message.includes("already")) {
    return reply.code(409).send({
      error: message,
      code: ErrorCodes.CONFLICT,
    });
  }

  // Default to internal server error
  return reply.code(500).send({
    error: message,
    code: ErrorCodes.INTERNAL_ERROR,
  });
}
