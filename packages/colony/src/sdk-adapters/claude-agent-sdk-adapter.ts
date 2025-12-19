/**
 * Claude Agent SDK Adapter.
 *
 * This module provides an abstraction over the Claude Agent SDK, allowing:
 * - Easy testing with mock implementations
 * - Future SDK version migrations
 * - Different SDK backends if needed
 */

import type { SdkQueryOptions, SdkMessage, SdkQueryFunction } from "./types";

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
        // Build options object for SDK
        const sdkOptions: Record<string, unknown> = {
          cwd: options.cwd,
          model: options.model,
          permissionMode: options.permissionMode,
          // Merge environment: process.env < user-provided env < shell override
          env: {
            ...process.env,
            ...options.env,
            SHELL: options.shell,
          },
        };

        // Add optional fields
        if (options.systemPrompt) sdkOptions["systemPrompt"] = options.systemPrompt;

        // bypassPermissions requires this flag to be set
        if (options.permissionMode === "bypassPermissions") {
          sdkOptions["allowDangerouslySkipPermissions"] = true;
        }

        if (options.allowedTools?.length) sdkOptions["allowedTools"] = options.allowedTools;
        if (options.mcpServers && Object.keys(options.mcpServers).length > 0) {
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
          yield message as SdkMessage;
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
 * Gets the current SDK query function.
 * Returns the global override if set, otherwise creates the default.
 */
export async function getSdkQuery(): Promise<SdkQueryFunction> {
  if (globalSdkQuery) {
    return globalSdkQuery;
  }
  return createDefaultSdkQuery();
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
