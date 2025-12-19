/**
 * In-memory history store implementation.
 *
 * Stores conversation history in memory. Suitable for development,
 * testing, and single-instance deployments where persistence is not required.
 *
 * For production use with persistence, consider using Redis or PostgreSQL
 * adapters (available in future packages).
 */

import type {
  HistoryStore,
  HistoryItem,
  HistoryItemUpdate,
  GetHistoryOptions,
  GetHistoryResult,
  GetAllHistoryOptions,
  GetAllHistoryResult,
} from "./types";

/**
 * Configuration options for InMemoryHistoryStore.
 */
export interface InMemoryHistoryStoreOptions {
  /**
   * Maximum number of items to store per drone.
   * When exceeded, oldest items are removed.
   * @default undefined (no limit)
   */
  maxItemsPerDrone?: number;
}

/**
 * In-memory implementation of HistoryStore.
 *
 * @example
 * ```typescript
 * const store = new InMemoryHistoryStore();
 *
 * // With limits
 * const limitedStore = new InMemoryHistoryStore({
 *   maxItemsPerDrone: 1000,
 * });
 * ```
 */
export class InMemoryHistoryStore implements HistoryStore {
  private readonly _history = new Map<string, HistoryItem[]>();
  private readonly _maxItemsPerDrone: number | undefined;

  constructor(options?: InMemoryHistoryStoreOptions) {
    this._maxItemsPerDrone = options?.maxItemsPerDrone;
  }

  append(item: HistoryItem): Promise<void> {
    const items = this._history.get(item.droneId) ?? [];
    items.push(item);

    // Enforce max items limit
    if (this._maxItemsPerDrone !== undefined && items.length > this._maxItemsPerDrone) {
      items.shift(); // Remove oldest item
    }

    this._history.set(item.droneId, items);
    return Promise.resolve();
  }

  update(droneId: string, itemId: string, updates: HistoryItemUpdate): Promise<void> {
    const items = this._history.get(droneId);
    if (!items) return Promise.resolve();

    const index = items.findIndex((item) => item.id === itemId);
    if (index === -1) return Promise.resolve();

    const item = items[index];
    if (!item) return Promise.resolve();

    // Only tool and tool_input items can be updated
    if (item.type === "tool") {
      // Type-safe update for tool execution items
      const updatedItem = { ...item };
      if (updates.status !== undefined) {
        updatedItem.status = updates.status as typeof item.status;
      }
      if (updates.result !== undefined) {
        updatedItem.result = updates.result;
      }
      if (updates.durationMs !== undefined) {
        updatedItem.durationMs = updates.durationMs;
      }
      items[index] = updatedItem;
    } else if (item.type === "tool_input") {
      // Type-safe update for tool input items
      const updatedItem = { ...item };
      if (updates.status !== undefined) {
        updatedItem.status = updates.status as typeof item.status;
      }
      if (updates.result !== undefined) {
        updatedItem.result = updates.result;
      }
      if (updates.durationMs !== undefined) {
        updatedItem.durationMs = updates.durationMs;
      }
      items[index] = updatedItem;
    }
    return Promise.resolve();
  }

  getHistory(droneId: string, options?: GetHistoryOptions): Promise<GetHistoryResult> {
    let items = this._history.get(droneId) ?? [];

    // Filter by types
    if (options?.types && options.types.length > 0) {
      const types = new Set(options.types);
      items = items.filter((item) => types.has(item.type));
    }

    const total = items.length;

    // Apply offset
    if (options?.offset !== undefined && options.offset > 0) {
      items = items.slice(options.offset);
    }

    // Apply limit
    if (options?.limit !== undefined && options.limit > 0) {
      items = items.slice(0, options.limit);
    }

    return Promise.resolve({ items, total });
  }

  clear(droneId: string): Promise<void> {
    this._history.set(droneId, []);
    return Promise.resolve();
  }

  delete(droneId: string): Promise<void> {
    this._history.delete(droneId);
    return Promise.resolve();
  }

  getAllHistory(options?: GetAllHistoryOptions): Promise<GetAllHistoryResult> {
    // Collect all items from all drones
    let allItems: HistoryItem[] = [];

    for (const [droneId, items] of this._history.entries()) {
      // Filter by droneIds if specified
      if (options?.droneIds !== undefined && options.droneIds.length > 0) {
        if (!options.droneIds.includes(droneId)) {
          continue;
        }
      }
      allItems = allItems.concat(items);
    }

    // Filter by types
    if (options?.types !== undefined && options.types.length > 0) {
      const types = new Set(options.types);
      allItems = allItems.filter((item) => types.has(item.type));
    }

    // Sort by timestamp
    const sortOrder = options?.sortOrder ?? "desc";
    allItems.sort((a, b) => {
      const diff = a.timestamp.getTime() - b.timestamp.getTime();
      return sortOrder === "desc" ? -diff : diff;
    });

    const total = allItems.length;

    // Apply offset
    if (options?.offset !== undefined && options.offset > 0) {
      allItems = allItems.slice(options.offset);
    }

    // Apply limit
    if (options?.limit !== undefined && options.limit > 0) {
      allItems = allItems.slice(0, options.limit);
    }

    return Promise.resolve({ items: allItems, total });
  }

  /**
   * Get all drone IDs that have history.
   * Useful for debugging and testing.
   */
  getDroneIds(): string[] {
    return Array.from(this._history.keys());
  }

  /**
   * Get the total number of items stored across all drones.
   * Useful for debugging and testing.
   */
  getTotalItemCount(): number {
    let count = 0;
    for (const items of this._history.values()) {
      count += items.length;
    }
    return count;
  }
}
