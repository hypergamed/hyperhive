/**
 * Claude Agent SDK Adapter.
 *
 * This module provides an abstraction over the Claude Agent SDK, allowing:
 * - Easy testing with mock implementations
 * - Future SDK version migrations
 * - Different SDK backends if needed
 */

import type { SdkQueryOptions, SdkMessage, SdkQueryFunction, SdkErrorType } from "./types";

/**
 * Error shape from exec/spawn operations.
 * Used for type-safe error handling of child process errors.
 */
interface ExecError {
  code?: number;
  stderr?: string;
  stdout?: string;
  killed?: boolean;
  signal?: string;
  message?: string;
}

/**
 * Type guard to check if an error is an exec error.
 *
 * @param error - Unknown error value
 * @returns True if error matches ExecError shape
 */
function isExecError(error: unknown): error is ExecError {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const obj = error as Record<string, unknown>;
  return (
    ("code" in obj && (typeof obj["code"] === "number" || obj["code"] === undefined)) ||
    ("stderr" in obj && typeof obj["stderr"] === "string") ||
    ("stdout" in obj && typeof obj["stdout"] === "string") ||
    ("killed" in obj && typeof obj["killed"] === "boolean") ||
    ("signal" in obj && typeof obj["signal"] === "string")
  );
}

/**
 * Classifies SDK errors into common categories for better error handling.
 *
 * @param error - Unknown error value
 * @returns Error classification type
 */
function classifySdkError(error: unknown): SdkErrorType {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();

    // Authentication errors
    if (
      message.includes("authentication") ||
      message.includes("api key") ||
      message.includes("unauthorized") ||
      message.includes("invalid_api_key") ||
      message.includes("forbidden")
    ) {
      return "auth";
    }

    // Rate limit errors
    if (
      message.includes("rate limit") ||
      message.includes("too many requests") ||
      message.includes("429") ||
      message.includes("quota")
    ) {
      return "rate_limit";
    }

    // Network errors
    if (
      message.includes("network") ||
      message.includes("econnrefused") ||
      message.includes("enotfound") ||
      message.includes("etimedout") ||
      message.includes("connection") ||
      message.includes("fetch failed")
    ) {
      return "network";
    }

    // Invalid request errors
    if (
      message.includes("invalid request") ||
      message.includes("validation") ||
      message.includes("bad request") ||
      message.includes("400")
    ) {
      return "invalid_request";
    }

    // Server errors
    if (
      message.includes("server error") ||
      message.includes("internal error") ||
      message.includes("500") ||
      message.includes("502") ||
      message.includes("503") ||
      message.includes("504")
    ) {
      return "server";
    }
  }

  return "unknown";
}

/**
 * Dangerous environment variables that should never be overridden by user input.
 * These can be used for code injection, privilege escalation, or system compromise.
 */
const DANGEROUS_ENV_VARS = [
  "PATH",
  "LD_PRELOAD",
  "NODE_OPTIONS",
  "LD_LIBRARY_PATH",
  "NODE_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "DYLD_FRAMEWORK_PATH",
  "PYTHONPATH",
  "RUBYLIB",
  "PERL5LIB",
] as const;

/**
 * Shell metacharacters that can be used for command injection.
 */
const SHELL_METACHARACTERS = [
  ";",
  "|",
  "&",
  "$",
  "`",
  "\n",
  "(",
  ")",
  "<",
  ">",
  "\\",
  "'",
  '"',
  "*",
  "?",
  "[",
  "]",
  "{",
  "}",
  "!",
  "#",
  "%",
  "^",
];

/**
 * Maximum allowed size for a single environment variable value (10KB).
 */
const MAX_ENV_VALUE_SIZE = 10 * 1024;

/**
 * Maximum allowed number of environment variables.
 */
const MAX_ENV_VAR_COUNT = 100;

/**
 * Sanitizes user-provided environment variables by removing dangerous ones.
 *
 * @param env - User-provided environment variables
 * @returns Sanitized environment variables with dangerous vars removed
 * @throws Error if env values contain shell metacharacters, exceed size limits, or count limits
 */
function sanitizeEnv(env: Record<string, string> | undefined): Record<string, string> {
  if (!env) {
    return {};
  }

  // Check count limit
  const envCount = Object.keys(env).length;
  if (envCount > MAX_ENV_VAR_COUNT) {
    throw new Error(
      `Environment variable count exceeds maximum allowed (${envCount.toString()} > ${MAX_ENV_VAR_COUNT.toString()}). ` +
        "This limit prevents resource exhaustion attacks."
    );
  }

  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    // Skip dangerous environment variables
    if (DANGEROUS_ENV_VARS.includes(key as (typeof DANGEROUS_ENV_VARS)[number])) {
      continue;
    }

    // Check value size
    if (value.length > MAX_ENV_VALUE_SIZE) {
      throw new Error(
        `Environment variable '${key}' value exceeds maximum size ` +
          `(${value.length.toString()} bytes > ${MAX_ENV_VALUE_SIZE.toString()} bytes). ` +
          "This limit prevents resource exhaustion attacks."
      );
    }

    // Check for shell metacharacters in value
    for (const char of SHELL_METACHARACTERS) {
      if (value.includes(char)) {
        throw new Error(
          `Environment variable '${key}' contains dangerous shell metacharacter '${char}'. ` +
            "This prevents potential command injection attacks."
        );
      }
    }

    sanitized[key] = value;
  }

  return sanitized;
}

/**
 * Validates an MCP server command for shell metacharacters.
 * Throws an error if dangerous characters are detected.
 *
 * @param command - The command to validate
 * @throws Error if command contains shell metacharacters
 */
function validateMcpCommand(command: string): void {
  for (const char of SHELL_METACHARACTERS) {
    if (command.includes(char)) {
      throw new Error(
        `MCP server command contains dangerous shell metacharacter '${char}': ${command}`
      );
    }
  }
}

/**
 * Validates MCP server arguments for shell metacharacters.
 * Throws an error if dangerous characters are detected.
 *
 * @param args - The arguments to validate
 * @throws Error if any argument contains shell metacharacters
 */
function validateMcpArgs(args: string[]): void {
  for (const arg of args) {
    for (const char of SHELL_METACHARACTERS) {
      if (arg.includes(char)) {
        throw new Error(
          `MCP server argument contains dangerous shell metacharacter '${char}': ${arg}`
        );
      }
    }
  }
}

/**
 * Allowed shell executables.
 * Only these shells are permitted to prevent execution of arbitrary binaries.
 */
const ALLOWED_SHELLS = [
  "/bin/bash",
  "/bin/sh",
  "/bin/zsh",
  "/usr/bin/bash",
  "/usr/bin/zsh",
  "/usr/bin/sh",
] as const;

/**
 * Default safe shell to use when user-provided shell is not allowed.
 */
const DEFAULT_SAFE_SHELL = "/bin/sh";

/**
 * Validates and sanitizes the SHELL environment variable.
 * Only allows whitelisted shell paths to prevent arbitrary code execution.
 *
 * @param shell - The shell path to validate
 * @returns A validated shell path from the whitelist
 * @throws Error if shell is provided but not in the whitelist
 */
function validateShell(shell: string | undefined): string {
  // If no shell provided, use default
  if (!shell) {
    return DEFAULT_SAFE_SHELL;
  }

  // Check if shell is in whitelist
  if (ALLOWED_SHELLS.includes(shell as (typeof ALLOWED_SHELLS)[number])) {
    return shell;
  }

  // Shell not in whitelist - reject
  throw new Error(
    `Shell '${shell}' is not in the allowed list. ` +
      `Allowed shells: ${ALLOWED_SHELLS.join(", ")}. ` +
      "This restriction prevents execution of arbitrary binaries."
  );
}

/**
 * Type guard to validate SDK message structure.
 * This function performs comprehensive validation of all message fields.
 *
 * @param value - Value to check
 * @returns True if value is a valid SdkMessage
 */
function isSdkMessage(value: unknown): value is SdkMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const msg = value as Record<string, unknown>;

  // Check required 'type' field
  if (typeof msg["type"] !== "string") {
    return false;
  }

  const validTypes = ["system", "assistant", "user", "result", "stream_event"] as const;
  const messageType = msg["type"];
  if (!validTypes.includes(messageType as (typeof validTypes)[number])) {
    return false;
  }

  // Optional fields type checking
  if (msg["subtype"] !== undefined && typeof msg["subtype"] !== "string") {
    return false;
  }

  if (msg["uuid"] !== undefined && typeof msg["uuid"] !== "string") {
    return false;
  }

  if (msg["session_id"] !== undefined && typeof msg["session_id"] !== "string") {
    return false;
  }

  if (msg["is_error"] !== undefined && typeof msg["is_error"] !== "boolean") {
    return false;
  }

  if (msg["duration_ms"] !== undefined && typeof msg["duration_ms"] !== "number") {
    return false;
  }

  if (msg["num_turns"] !== undefined && typeof msg["num_turns"] !== "number") {
    return false;
  }

  if (msg["result"] !== undefined && typeof msg["result"] !== "string") {
    return false;
  }

  if (msg["total_cost_usd"] !== undefined && typeof msg["total_cost_usd"] !== "number") {
    return false;
  }

  if (msg["parent_tool_use_id"] !== undefined && msg["parent_tool_use_id"] !== null) {
    if (typeof msg["parent_tool_use_id"] !== "string") {
      return false;
    }
  }

  // Validate message structure if present
  if (msg["message"] !== undefined) {
    if (typeof msg["message"] !== "object" || msg["message"] === null) {
      return false;
    }

    const message = msg["message"] as Record<string, unknown>;
    if (!Array.isArray(message["content"])) {
      return false;
    }

    // Validate content blocks
    for (const block of message["content"] as unknown[]) {
      if (typeof block !== "object" || block === null) {
        return false;
      }

      const contentBlock = block as Record<string, unknown>;
      if (typeof contentBlock["type"] !== "string") {
        return false;
      }

      // Validate text field if present
      if (contentBlock["text"] !== undefined && typeof contentBlock["text"] !== "string") {
        return false;
      }

      // Validate tool_use fields if present
      if (contentBlock["id"] !== undefined && typeof contentBlock["id"] !== "string") {
        return false;
      }

      if (contentBlock["name"] !== undefined && typeof contentBlock["name"] !== "string") {
        return false;
      }

      if (contentBlock["input"] !== undefined) {
        if (typeof contentBlock["input"] !== "object" || contentBlock["input"] === null) {
          return false;
        }
      }

      // Validate tool_result fields if present
      if (
        contentBlock["tool_use_id"] !== undefined &&
        typeof contentBlock["tool_use_id"] !== "string"
      ) {
        return false;
      }

      if (contentBlock["content"] !== undefined) {
        const content = contentBlock["content"];
        if (typeof content !== "string" && !Array.isArray(content)) {
          return false;
        }
      }
    }
  }

  // Validate event structure if present
  if (msg["event"] !== undefined) {
    if (typeof msg["event"] !== "object" || msg["event"] === null) {
      return false;
    }

    const event = msg["event"] as Record<string, unknown>;
    if (typeof event["type"] !== "string") {
      return false;
    }

    // Validate delta structure if present
    if (event["delta"] !== undefined) {
      if (typeof event["delta"] !== "object" || event["delta"] === null) {
        return false;
      }

      const delta = event["delta"] as Record<string, unknown>;
      if (delta["type"] !== undefined && typeof delta["type"] !== "string") {
        return false;
      }

      if (delta["text"] !== undefined && typeof delta["text"] !== "string") {
        return false;
      }
    }
  }

  // Validate usage structure if present
  if (msg["usage"] !== undefined) {
    if (typeof msg["usage"] !== "object" || msg["usage"] === null) {
      return false;
    }

    const usage = msg["usage"] as Record<string, unknown>;
    if (typeof usage["input_tokens"] !== "number" || typeof usage["output_tokens"] !== "number") {
      return false;
    }

    // Validate optional usage fields
    if (
      usage["cache_creation_input_tokens"] !== undefined &&
      typeof usage["cache_creation_input_tokens"] !== "number"
    ) {
      return false;
    }

    if (
      usage["cache_read_input_tokens"] !== undefined &&
      typeof usage["cache_read_input_tokens"] !== "number"
    ) {
      return false;
    }
  }

  // Validate errors array if present
  if (msg["errors"] !== undefined) {
    if (!Array.isArray(msg["errors"])) {
      return false;
    }

    for (const error of msg["errors"] as unknown[]) {
      if (typeof error !== "string") {
        return false;
      }
    }
  }

  // Validate error object if present
  if (msg["error"] !== undefined) {
    if (typeof msg["error"] !== "object" || msg["error"] === null) {
      return false;
    }

    const error = msg["error"] as Record<string, unknown>;

    // Validate error message if present
    if (error["message"] !== undefined && typeof error["message"] !== "string") {
      return false;
    }

    // Validate error type if present
    if (error["type"] !== undefined && typeof error["type"] !== "string") {
      return false;
    }
  }

  return true;
}

/**
 * Expected shape of the Claude Agent SDK module.
 */
interface ClaudeAgentSdk {
  query?: (input: { prompt: string; options?: Record<string, unknown> }) => AsyncIterable<unknown>;
}

/**
 * Default SDK query implementation.
 * Uses dynamic import to load the Claude Agent SDK.
 */
export async function createDefaultSdkQuery(): Promise<SdkQueryFunction> {
  // Try to import the SDK dynamically
  // We use a variable to prevent bundlers from analyzing the import
  const sdkName = "@anthropic-ai/claude-agent-sdk";
  try {
    // Dynamic import with variable prevents static analysis
    const sdk = (await import(/* @vite-ignore */ sdkName)) as ClaudeAgentSdk;
    if (typeof sdk.query === "function") {
      const queryFn = sdk.query;
      return async function* (prompt: string, options: SdkQueryOptions) {
        // Sanitize user-provided environment variables
        const sanitizedEnv = sanitizeEnv(options.env);

        // Validate and sanitize shell path
        const validatedShell = validateShell(options.shell);

        // Build options object for SDK
        const sdkOptions: Record<string, unknown> = {
          cwd: options.cwd,
          model: options.model,
          permissionMode: options.permissionMode,
          // Merge environment: process.env < sanitized user env < shell override
          env: {
            ...process.env,
            ...sanitizedEnv,
            SHELL: validatedShell,
          },
        };

        // Add optional fields
        if (options.systemPrompt) sdkOptions["systemPrompt"] = options.systemPrompt;

        // bypassPermissions requires this flag to be set
        if (options.permissionMode === "bypassPermissions") {
          sdkOptions["allowDangerouslySkipPermissions"] = true;
        }

        if (options.allowedTools?.length) sdkOptions["allowedTools"] = options.allowedTools;

        // Sanitize and add MCP servers
        if (options.mcpServers && Object.keys(options.mcpServers).length > 0) {
          // Sanitize MCP server environment variables
          for (const [serverName, config] of Object.entries(options.mcpServers)) {
            if (config.env) {
              const sanitizedMcpEnv = sanitizeEnv(config.env);
              // Create a new config object with sanitized env
              options.mcpServers[serverName] = {
                ...config,
                env: sanitizedMcpEnv,
              };
            }
          }
          sdkOptions["mcpServers"] = options.mcpServers;
        }

        if (options.resume) sdkOptions["resume"] = options.resume;

        // Add canUseTool callback for interactive tools
        if (options.interactiveTools?.length && options.onToolInput) {
          const interactiveTools = options.interactiveTools;
          const onToolInput = options.onToolInput;

          sdkOptions["canUseTool"] = async (
            toolName: string,
            input: Record<string, unknown>
          ): Promise<{ behavior: "allow"; updatedInput: Record<string, unknown> }> => {
            if (interactiveTools.includes(toolName)) {
              // Get user response via callback (blocks until user responds)
              const userResponse = await onToolInput(toolName, input);
              // Merge user response into input
              return { behavior: "allow", updatedInput: { ...input, ...userResponse } };
            }
            // Allow non-interactive tools to proceed normally
            return { behavior: "allow", updatedInput: input };
          };
        }

        const response = queryFn({
          prompt,
          options: sdkOptions,
        });

        for await (const message of response) {
          // Validate message structure using type guard
          if (!isSdkMessage(message)) {
            throw new Error(
              "Invalid SDK message structure received from SDK. " +
                "The message does not conform to the expected SdkMessage type."
            );
          }
          yield message;
        }
      };
    }
  } catch {
    // SDK not available or doesn't export query
  }

  // Return a stub that throws an error
  // eslint-disable-next-line @typescript-eslint/require-await
  return async function* (): AsyncGenerator<SdkMessage, void, unknown> {
    const error = new Error(
      "Claude Agent SDK not available. " +
        "The @anthropic-ai/claude-agent-sdk package is not installed or does not export a query function. " +
        "Install it with: npm install @anthropic-ai/claude-agent-sdk " +
        "For development/testing, use setGlobalSdkQuery() to provide a mock implementation."
    );
    // Yield error message then throw
    yield {
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      errors: [error.message],
    };
    throw error;
  };
}

/**
 * Global SDK query function.
 * Can be overridden for testing or alternative implementations.
 */
let globalSdkQuery: SdkQueryFunction | undefined;

/**
 * Sets the global SDK query function.
 * Use this to inject a mock for testing or an alternative SDK.
 */
export function setGlobalSdkQuery(queryFn: SdkQueryFunction | undefined): void {
  globalSdkQuery = queryFn;
}

/**
 * Wraps an SDK query function with security validation.
 * Applies MCP command validation and SDK message validation.
 */
function wrapWithSecurityValidation(sdkQuery: SdkQueryFunction): SdkQueryFunction {
  return async function* (prompt: string, options: SdkQueryOptions): AsyncIterable<SdkMessage> {
    // Validate MCP server configurations
    if (options.mcpServers && Object.keys(options.mcpServers).length > 0) {
      for (const config of Object.values(options.mcpServers)) {
        validateMcpCommand(config.command);
        if (config.args) {
          validateMcpArgs(config.args);
        }
      }
    }

    // Call the underlying SDK query
    for await (const message of sdkQuery(prompt, options)) {
      // Validate SDK message structure
      if (!isSdkMessage(message)) {
        throw new Error(
          "Invalid SDK message structure received. " +
            "The message does not conform to the expected SdkMessage type."
        );
      }
      yield message;
    }
  };
}

/**
 * Gets the current SDK query function.
 * Returns the global override if set, otherwise creates the default.
 * Always wraps the result with security validation.
 */
export async function getSdkQuery(): Promise<SdkQueryFunction> {
  let baseQuery: SdkQueryFunction;

  if (globalSdkQuery) {
    baseQuery = globalSdkQuery;
  } else {
    baseQuery = await createDefaultSdkQuery();
  }

  return wrapWithSecurityValidation(baseQuery);
}

/**
 * Creates a mock SDK query function for testing.
 */
export function createMockSdkQuery(
  responses: SdkMessage[] | ((prompt: string, options: SdkQueryOptions) => SdkMessage[])
): SdkQueryFunction {
  // eslint-disable-next-line @typescript-eslint/require-await
  return async function* (prompt: string, options: SdkQueryOptions) {
    const messages = typeof responses === "function" ? responses(prompt, options) : responses;
    for (const message of messages) {
      yield message;
    }
  };
}

/**
 * Exported type guard for exec errors.
 * Useful for error handling in drone implementations.
 */
export { isExecError };

/**
 * Exported error classification function.
 * Useful for categorizing SDK errors in error handlers.
 */
export { classifySdkError };
