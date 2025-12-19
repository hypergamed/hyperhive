/**
 * History module types.
 *
 * Provides types for storing and retrieving conversation history
 * including user messages, assistant messages, and tool executions.
 */

// ============ Base History Item ============

/**
 * Base properties shared by all history items.
 */
interface BaseHistoryItem {
  /**
   * Unique identifier for this history item.
   */
  id: string;

  /**
   * ID of the drone this item belongs to.
   */
  droneId: string;

  /**
   * When this item was created.
   */
  timestamp: Date;
}

// ============ History Item Types ============

/**
 * User message sent via buzz().
 */
export interface UserMessageItem extends BaseHistoryItem {
  type: "user";

  /**
   * The prompt content sent by the user.
   */
  content: string;
}

/**
 * Assistant message received from Claude.
 */
export interface AssistantMessageItem extends BaseHistoryItem {
  type: "assistant";

  /**
   * The message content from the assistant.
   */
  content: string;
}

/**
 * Tool execution status.
 */
export type ToolExecutionStatus = "running" | "success" | "error";

/**
 * Tool execution record.
 */
export interface ToolExecutionItem extends BaseHistoryItem {
  type: "tool";

  /**
   * Name of the tool being executed.
   */
  tool: string;

  /**
   * Input parameters for the tool.
   */
  input: Record<string, unknown>;

  /**
   * Current status of the tool execution.
   */
  status: ToolExecutionStatus;

  /**
   * Result from the tool execution (available when status is success or error).
   */
  result?: unknown;

  /**
   * Duration of the tool execution in milliseconds (available when completed).
   */
  durationMs?: number;
}

/**
 * Union type for all history items.
 */
export type HistoryItem = UserMessageItem | AssistantMessageItem | ToolExecutionItem;

/**
 * Type discriminator for history items.
 */
export type HistoryItemType = HistoryItem["type"];

// ============ Store Interface ============

/**
 * Options for querying history.
 */
export interface GetHistoryOptions {
  /**
   * Filter by item types.
   */
  types?: HistoryItemType[];

  /**
   * Maximum number of items to return.
   */
  limit?: number;

  /**
   * Number of items to skip (for pagination).
   */
  offset?: number;
}

/**
 * Options for querying history across all drones.
 */
export interface GetAllHistoryOptions {
  /**
   * Filter by item types.
   */
  types?: HistoryItemType[];

  /**
   * Filter by drone IDs.
   */
  droneIds?: string[];

  /**
   * Maximum number of items to return.
   */
  limit?: number;

  /**
   * Number of items to skip (for pagination).
   */
  offset?: number;

  /**
   * Sort order by timestamp.
   * @default "desc"
   */
  sortOrder?: "asc" | "desc";
}

/**
 * Result from getAllHistory query.
 */
export interface GetAllHistoryResult {
  /**
   * The history items matching the query.
   */
  items: HistoryItem[];

  /**
   * Total number of items matching the query (before limit/offset).
   */
  total: number;
}

/**
 * Result from getHistory query.
 */
export interface GetHistoryResult {
  /**
   * The history items matching the query.
   */
  items: HistoryItem[];

  /**
   * Total number of items matching the query (before limit/offset).
   */
  total: number;
}

/**
 * Partial update for a history item.
 * Used primarily for updating tool execution status.
 */
export type HistoryItemUpdate = Partial<
  Pick<ToolExecutionItem, "status" | "result" | "durationMs">
>;

/**
 * History store interface.
 *
 * Provides an abstraction for storing and retrieving conversation history.
 * Implementations can use in-memory storage, Redis, PostgreSQL, etc.
 *
 * @example
 * ```typescript
 * // In-memory (default)
 * const store = new InMemoryHistoryStore();
 *
 * // With Colony
 * const colony = new AIColony({
 *   historyStore: store,
 * });
 * ```
 */
export interface HistoryStore {
  /**
   * Append a new item to history.
   *
   * @param item - The history item to append
   */
  append(item: HistoryItem): Promise<void>;

  /**
   * Update an existing history item.
   * Primarily used for updating tool execution status when a tool completes.
   *
   * @param droneId - The drone ID
   * @param itemId - The item ID to update
   * @param updates - Partial updates to apply
   */
  update(droneId: string, itemId: string, updates: HistoryItemUpdate): Promise<void>;

  /**
   * Get history for a drone with optional filtering and pagination.
   *
   * @param droneId - The drone ID
   * @param options - Query options (types, limit, offset)
   * @returns History items and total count
   */
  getHistory(droneId: string, options?: GetHistoryOptions): Promise<GetHistoryResult>;

  /**
   * Clear all history for a drone.
   *
   * @param droneId - The drone ID
   */
  clear(droneId: string): Promise<void>;

  /**
   * Delete all history for a drone (used when drone is retired).
   *
   * @param droneId - The drone ID
   */
  delete(droneId: string): Promise<void>;

  /**
   * Get history across all drones with optional filtering and pagination.
   *
   * @param options - Query options (types, droneIds, limit, offset, sortOrder)
   * @returns History items and total count
   */
  getAllHistory(options?: GetAllHistoryOptions): Promise<GetAllHistoryResult>;
}
