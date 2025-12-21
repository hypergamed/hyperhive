/**
 * API types mirroring @hyperhive/plugin-fastify for client-side use.
 */

// ==================== Core Types ====================

export type Model = "sonnet" | "opus" | "haiku";

export type PermissionMode = "default" | "acceptEdits" | "bypassPermissions" | "plan";

export type DroneStatus = "idle" | "thinking" | "tool_running" | "awaiting_input" | "error";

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

export interface ToolInputEvent {
  id: string;
  toolId: string;
  tool: string;
  input: Record<string, unknown>;
  timeoutMs?: number;
}

// ==================== History Types ====================

export type HistoryItemType = "user" | "assistant" | "tool" | "tool_input";

export type ToolExecutionStatus = "running" | "success" | "error";

export type ToolInputStatus = "pending" | "responded" | "skipped" | "timeout";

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

export interface ToolInputHistoryItem extends BaseHistoryItem {
  type: "tool_input";
  toolId: string;
  tool: string;
  input: Record<string, unknown>;
  status: ToolInputStatus;
  result?: Record<string, unknown>;
  durationMs?: number;
}

export type HistoryItem =
  | UserMessageItem
  | AssistantMessageItem
  | ToolExecutionItem
  | ToolInputHistoryItem;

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
  /** Hive ID if drone was hatched in a hive */
  hiveId: string | undefined;
  /** Worktree ID if drone is using a worktree */
  worktreeId: string | undefined;
  /** Initial prompt/task for this drone */
  prompt: string | undefined;
}

export interface CreateDroneBody {
  cwd: string;
  model?: Model;
  systemPrompt?: string;
  tools?: string[];
  permissionMode?: PermissionMode;
  metadata?: Record<string, unknown>;
  /** Optional hive ID to associate the drone with */
  hiveId?: string;
  /** Optional worktree ID to assign the drone to */
  worktreeId?: string;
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
  | { type: "ping" }
  | { type: "tool:respond"; id: string; result: Record<string, unknown> }
  | { type: "tool:skip"; id: string; reason?: string };

export type ServerMessage =
  | { type: "connected"; droneId: string; sessionId: string | undefined }
  | { type: "message"; data: AssistantMessage }
  | { type: "message:partial"; chunk: string }
  | { type: "tool:start"; data: ToolStartEvent }
  | { type: "tool:end"; data: ToolEndEvent }
  | { type: "tool:input"; data: ToolInputEvent }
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

export interface ToolInputExecution {
  id: string;
  toolId: string;
  tool: string;
  input: Record<string, unknown>;
  status: ToolInputStatus;
  result?: Record<string, unknown>;
  timestamp: Date;
  timeoutMs?: number;
}

/** A chat item is either a message, a tool execution, or a tool input request */
export type ChatItem =
  | { kind: "message"; data: ChatMessage }
  | { kind: "tool"; data: ToolExecution }
  | { kind: "tool_input"; data: ToolInputExecution };

export interface ConnectionState {
  status: "disconnected" | "connecting" | "connected" | "error";
  error?: string;
}

// ==================== AskUserQuestion Types ====================

export interface AskUserQuestionOption {
  label: string;
  description: string;
}

export interface AskUserQuestionQuestion {
  question: string;
  header: string;
  options: AskUserQuestionOption[];
  multiSelect: boolean;
}

export interface AskUserQuestionInput {
  questions: AskUserQuestionQuestion[];
}

export interface AskUserQuestionResponse {
  answers: Record<string, string>; // question text -> selected label(s), comma-separated for multi
}

// ==================== Hive Types ====================

export type WorktreeStatus = "creating" | "ready" | "in-use" | "removing" | "error";

export type WorktreeCleanupPolicy = "manual" | "on-complete" | "on-error";

export interface HiveRepository {
  name: string;
  path: string;
  defaultBranch?: string;
}

export interface HiveInfo {
  id: string;
  name?: string;
  repositories: HiveRepository[];
  worktreeBaseDir?: string;
  cleanupPolicy: WorktreeCleanupPolicy;
  activeWorktreeCount: number;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface WorktreeInfo {
  id: string;
  hiveId: string;
  repositoryName: string;
  path: string;
  branch: string;
  status: WorktreeStatus;
  droneId?: string;
  createdAt: string;
  lastActivityAt?: string;
  metadata?: Record<string, unknown>;
}

export interface WorktreeConfig {
  repositoryName: string;
  branch?: string;
  newBranch?: string;
  suffix?: string;
}

/**
 * Request body for creating a worktree without a drone.
 */
export interface CreateWorktreeBody {
  repositoryName: string;
  branch?: string;
  newBranch?: string;
  suffix?: string;
}

export interface RegisterHiveBody {
  id: string;
  name?: string;
  repositories: {
    name: string;
    path: string;
    defaultBranch?: string;
  }[];
  worktreeBaseDir?: string;
  cleanupPolicy?: WorktreeCleanupPolicy;
  metadata?: Record<string, unknown>;
}

// ==================== Queue Types ====================

export type QueuedTaskStatus = "pending" | "processing" | "completed" | "cancelled" | "failed";

export type TaskPriority = 1 | 2 | 3 | 4 | 5;

export interface QueuedTask {
  id: string;
  hiveId: string;
  repositoryName: string;
  worktreeConfig: WorktreeConfig;
  droneConfig?: Omit<CreateDroneBody, "cwd">;
  prompt: string;
  priority: TaskPriority;
  status: QueuedTaskStatus;
  droneId?: string;
  worktreeId?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface TaskQueueInfo {
  pendingCount: number;
  processingCount: number;
  completedCount: number;
  failedCount: number;
  totalCount: number;
}

export interface EnqueueTaskBody {
  hiveId: string;
  repositoryName: string;
  worktreeConfig: WorktreeConfig;
  droneConfig?: Omit<CreateDroneBody, "cwd">;
  prompt: string;
  priority?: TaskPriority;
  metadata?: Record<string, unknown>;
}

export interface ListTasksQuery {
  hiveId?: string;
  status?: QueuedTaskStatus;
  limit?: number;
  offset?: number;
}
