/**
 * API types mirroring @hyperhive/plugin-fastify for client-side use.
 */

// ==================== Core Types ====================

export type Model = "sonnet" | "opus" | "haiku";

export type PermissionMode = "default" | "acceptEdits" | "bypassPermissions" | "plan";

export type DroneStatus = "idle" | "thinking" | "tool_running" | "error";

// ==================== Message Types ====================

export interface AssistantMessage {
  id: string;
  role: "assistant";
  content: string;
  timestamp: string;
}

export interface ToolStartEvent {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  timestamp: string;
}

export interface ToolEndEvent {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
  timestamp: string;
}

export interface CompleteEvent {
  success: boolean;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  durationMs: number;
  timestamp: string;
}

// ==================== History Types ====================

export type HistoryItemType = "user" | "assistant" | "tool";

export type ToolExecutionStatus = "running" | "success" | "error";

interface BaseHistoryItem {
  id: string;
  droneId: string;
  timestamp: string;
}

export interface UserMessageItem extends BaseHistoryItem {
  type: "user";
  content: string;
}

export interface AssistantMessageItem extends BaseHistoryItem {
  type: "assistant";
  content: string;
}

export interface ToolExecutionItem extends BaseHistoryItem {
  type: "tool";
  tool: string;
  input: Record<string, unknown>;
  status: ToolExecutionStatus;
  result?: unknown;
  durationMs?: number;
}

export type HistoryItem = UserMessageItem | AssistantMessageItem | ToolExecutionItem;

export interface GetHistoryOptions {
  types?: HistoryItemType[];
  limit?: number;
  offset?: number;
}

export interface HistoryResponse {
  items: HistoryItem[];
  total: number;
}

export interface GetAllHistoryOptions {
  types?: HistoryItemType[];
  droneIds?: string[];
  limit?: number;
  offset?: number;
  sortOrder?: "asc" | "desc";
}

export interface AllHistoryResponse {
  items: HistoryItem[];
  total: number;
}

// ==================== REST API Types ====================

export interface DroneInfo {
  id: string;
  sessionId: string | undefined;
  cwd: string;
  status: DroneStatus;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface CreateDroneBody {
  cwd: string;
  model?: Model;
  systemPrompt?: string;
  tools?: string[];
  permissionMode?: PermissionMode;
  metadata?: Record<string, unknown>;
}

export interface BuzzDroneBody {
  prompt: string;
}

export interface BuzzResponse {
  message: string;
  sessionId: string;
  droneId: string;
  tools: ToolExecutionInfo[];
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  durationMs: number;
}

export interface ToolExecutionInfo {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
}

export interface ErrorResponse {
  error: string;
  code?: string;
  details?: Record<string, unknown>;
}

// ==================== WebSocket Protocol Types ====================

export type ClientMessage =
  | { type: "buzz"; content: string }
  | { type: "interrupt" }
  | { type: "ping" };

export type ServerMessage =
  | { type: "connected"; droneId: string; sessionId: string | undefined }
  | { type: "message"; data: AssistantMessage }
  | { type: "message:partial"; chunk: string }
  | { type: "tool:start"; data: ToolStartEvent }
  | { type: "tool:end"; data: ToolEndEvent }
  | { type: "status"; status: DroneStatus }
  | { type: "complete"; data: CompleteEvent }
  | { type: "error"; error: string; code?: string }
  | { type: "interrupted" }
  | { type: "pong" };

// ==================== UI State Types ====================

export interface ChatMessage {
  id: string;
  type: "user" | "assistant" | "system";
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
}

export interface ToolExecution {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  status: "running" | "success" | "error";
  result?: unknown;
  durationMs?: number;
  timestamp: Date;
}

/** A chat item is either a message or a tool execution */
export type ChatItem =
  | { kind: "message"; data: ChatMessage }
  | { kind: "tool"; data: ToolExecution };

export interface ConnectionState {
  status: "disconnected" | "connecting" | "connected" | "error";
  error?: string;
}
