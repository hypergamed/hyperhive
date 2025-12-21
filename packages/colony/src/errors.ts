/**
 * Base error class for all Hyperhive errors.
 */
export class HyperhiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HyperhiveError";
    // Maintains proper stack trace for where our error was thrown (only available on V8)
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Error related to Drone operations.
 */
export class DroneError extends HyperhiveError {
  /**
   * The ID of the drone that encountered the error.
   */
  readonly droneId: string;

  /**
   * The SDK session ID, if available.
   */
  readonly sessionId: string | undefined;

  constructor(message: string, droneId: string, sessionId?: string) {
    super(message);
    this.name = "DroneError";
    this.droneId = droneId;
    this.sessionId = sessionId;
  }
}

/**
 * Error that occurs during buzz (prompt processing).
 */
export class BuzzError extends DroneError {
  /**
   * The error code from the SDK, if available.
   */
  readonly code: string | undefined;

  /**
   * Whether this error is recoverable (SDK continues processing).
   */
  readonly recoverable: boolean;

  constructor(
    message: string,
    droneId: string,
    options?: {
      sessionId?: string;
      code?: string;
      recoverable?: boolean;
    }
  ) {
    super(message, droneId, options?.sessionId);
    this.name = "BuzzError";
    this.code = options?.code;
    this.recoverable = options?.recoverable ?? false;
  }
}

/**
 * Error related to tool execution.
 */
export class ToolError extends DroneError {
  /**
   * The name of the tool that encountered the error.
   */
  readonly tool: string;

  /**
   * The input that was provided to the tool.
   */
  readonly input: Record<string, unknown> | undefined;

  constructor(
    message: string,
    droneId: string,
    tool: string,
    options?: {
      sessionId?: string;
      input?: Record<string, unknown>;
    }
  ) {
    super(message, droneId, options?.sessionId);
    this.name = "ToolError";
    this.tool = tool;
    this.input = options?.input;
  }
}

/**
 * Error related to configuration validation.
 */
export class ConfigError extends HyperhiveError {
  /**
   * The field that has the invalid configuration.
   */
  readonly field: string;

  /**
   * The invalid value that was provided.
   */
  readonly value: unknown;

  /**
   * A suggestion for how to fix the error.
   */
  readonly suggestion: string | undefined;

  constructor(
    message: string,
    field: string,
    options?: {
      value?: unknown;
      suggestion?: string;
    }
  ) {
    super(message);
    this.name = "ConfigError";
    this.field = field;
    this.value = options?.value;
    this.suggestion = options?.suggestion;
  }
}

/**
 * Error thrown when a drone operation is interrupted.
 * This can occur when interrupt() is called during an active buzz() operation.
 */
export class InterruptError extends HyperhiveError {
  constructor(message = "Operation interrupted") {
    super(message);
    this.name = "InterruptError";
  }
}

/**
 * Error codes for common SDK errors.
 */
export const ErrorCodes = {
  /** Authentication failed - check API key */
  AUTHENTICATION_FAILED: "AUTHENTICATION_FAILED",
  /** Rate limit exceeded - retry after delay */
  RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
  /** Context length exceeded - reduce input or use summarization */
  CONTEXT_LENGTH_EXCEEDED: "CONTEXT_LENGTH_EXCEEDED",
  /** Permission denied for tool operation */
  PERMISSION_DENIED: "PERMISSION_DENIED",
  /** Tool execution failed */
  TOOL_EXECUTION_FAILED: "TOOL_EXECUTION_FAILED",
  /** Session not found or expired */
  SESSION_NOT_FOUND: "SESSION_NOT_FOUND",
  /** Drone is busy and cannot accept new prompts */
  DRONE_BUSY: "DRONE_BUSY",
  /** Invalid configuration provided */
  INVALID_CONFIG: "INVALID_CONFIG",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

/**
 * Checks if an error is a fatal error that should reject the buzz promise.
 */
export function isFatalError(error: Error): boolean {
  if (error instanceof BuzzError) {
    return !error.recoverable;
  }

  // Check for known fatal error codes
  const fatalCodes: readonly string[] = [
    ErrorCodes.AUTHENTICATION_FAILED,
    ErrorCodes.RATE_LIMIT_EXCEEDED,
    ErrorCodes.CONTEXT_LENGTH_EXCEEDED,
  ];

  if ("code" in error && typeof error.code === "string") {
    return fatalCodes.includes(error.code);
  }

  // Check error message for known patterns
  const fatalPatterns = [
    /authentication/i,
    /unauthorized/i,
    /rate limit/i,
    /context.*exceeded/i,
    /token.*limit/i,
  ];

  return fatalPatterns.some((pattern) => pattern.test(error.message));
}

/**
 * SDK error response structure.
 */
interface SdkErrorResponse {
  message?: string;
  type?: string;
  tool?: string;
  input?: Record<string, unknown>;
}

/**
 * Creates a typed error from an SDK error response.
 */
export function createErrorFromSdk(
  sdkError: SdkErrorResponse,
  droneId: string,
  sessionId?: string
): BuzzError | ToolError {
  const message = sdkError.message ?? "Unknown SDK error";
  const errorType = sdkError.type;
  const tool = sdkError.tool;

  if (tool) {
    const toolOptions: { sessionId?: string; input?: Record<string, unknown> } = {};
    if (sessionId !== undefined) {
      toolOptions.sessionId = sessionId;
    }
    if (sdkError.input !== undefined) {
      toolOptions.input = sdkError.input;
    }
    return new ToolError(message, droneId, tool, toolOptions);
  }

  // Map SDK error types to our error codes
  let code: string | undefined;
  let recoverable = false;

  switch (errorType) {
    case "authentication_error":
      code = ErrorCodes.AUTHENTICATION_FAILED;
      break;
    case "rate_limit_error":
      code = ErrorCodes.RATE_LIMIT_EXCEEDED;
      break;
    case "context_length_exceeded":
      code = ErrorCodes.CONTEXT_LENGTH_EXCEEDED;
      break;
    case "permission_denied":
      code = ErrorCodes.PERMISSION_DENIED;
      recoverable = true;
      break;
    default:
      code = errorType;
      recoverable = true;
  }

  const buzzOptions: { sessionId?: string; code?: string; recoverable?: boolean } = {
    recoverable,
  };
  if (sessionId !== undefined) {
    buzzOptions.sessionId = sessionId;
  }
  if (code !== undefined) {
    buzzOptions.code = code;
  }
  return new BuzzError(message, droneId, buzzOptions);
}
