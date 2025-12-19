/**
 * SDK Adapter type definitions.
 *
 * These types define the interface for SDK adapters, allowing
 * different LLM SDK implementations to be used interchangeably.
 */

import type { PermissionMode, McpServerConfig } from "../types";

/**
 * Options for a query to an SDK.
 */
export interface SdkQueryOptions {
  model: string;
  cwd: string;
  systemPrompt?: string | undefined;
  permissionMode: PermissionMode;
  allowedTools?: string[] | undefined;
  mcpServers?: Record<string, McpServerConfig> | undefined;
  resume?: string | undefined;
  shell: string;
  env: Record<string, string>;
}

/**
 * Message received from the SDK.
 * This is a simplified version of SDKMessage for our internal use.
 */
export interface SdkMessage {
  type: "system" | "assistant" | "user" | "result" | "stream_event";
  subtype?: string;
  uuid?: string;
  session_id?: string;
  message?: {
    content: {
      type: string;
      // For text blocks
      text?: string;
      // For tool_use blocks (assistant messages)
      id?: string;
      name?: string;
      input?: Record<string, unknown>;
      // For tool_result blocks (user messages)
      tool_use_id?: string;
      content?: string | unknown[];
    }[];
  };
  event?: {
    type: string;
    delta?: {
      type: string;
      text?: string;
    };
  };
  parent_tool_use_id?: string | null;
  // Result message fields
  duration_ms?: number;
  is_error?: boolean;
  num_turns?: number;
  result?: string;
  total_cost_usd?: number;
  usage?: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
  errors?: string[];
  // Error fields
  error?: {
    message?: string;
    type?: string;
  };
}

/**
 * SDK query function signature.
 * All SDK adapters must implement this interface.
 */
export type SdkQueryFunction = (
  prompt: string,
  options: SdkQueryOptions
) => AsyncIterable<SdkMessage>;
