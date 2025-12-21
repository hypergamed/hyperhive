import type { FastifyInstance } from "fastify";
import type {
  AsyncOperation,
  AsyncOperationStatus,
  BuzzResponse,
  ServerMessage,
  ToolInputData,
} from "../types.js";

/**
 * Configuration for the polling state manager.
 */
export interface PollingStateConfig {
  /**
   * How long to retain completed operations in milliseconds.
   * @default 300000 (5 minutes)
   */
  retentionMs: number;

  /**
   * Maximum number of operations to track.
   * @default 1000
   */
  maxOperations: number;
}

/**
 * Default configuration for polling state.
 */
export const DEFAULT_POLLING_CONFIG: PollingStateConfig = {
  retentionMs: 300000, // 5 minutes
  maxOperations: 1000,
};

/**
 * Manages async operation state for polling-based architecture.
 *
 * Tracks active and recently completed operations, accumulates events,
 * and handles cleanup of old operations.
 */
export class PollingStateManager {
  private operations = new Map<string, AsyncOperation>();
  private droneToOperation = new Map<string, string>(); // droneId -> operationId
  private config: PollingStateConfig;
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  constructor(config: Partial<PollingStateConfig> = {}) {
    this.config = { ...DEFAULT_POLLING_CONFIG, ...config };
    // Set up periodic cleanup
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 60000);
  }

  /**
   * Stop the cleanup interval (for graceful shutdown).
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Create a new async operation for a drone.
   *
   * This operation is atomic - it checks if an operation already exists for this drone
   * and returns null if it does, preventing race conditions.
   *
   * @returns The created operation, or null if an operation already exists for this drone
   */
  createOperation(droneId: string): AsyncOperation | null {
    // Check if operation already exists for this droneId (atomic check)
    if (this.droneToOperation.has(droneId)) {
      return null;
    }

    // Enforce max operations limit
    if (this.operations.size >= this.config.maxOperations) {
      this.evictOldest();
    }

    // Warn when approaching memory limit
    const utilizationPercent = (this.operations.size / this.config.maxOperations) * 100;
    if (utilizationPercent >= 80) {
      console.warn(
        `[PollingStateManager] High memory utilization: ${String(this.operations.size)}/${String(this.config.maxOperations)} operations (${utilizationPercent.toFixed(1)}%). Consider scaling or increasing maxOperations.`
      );
    }

    const operationId = `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
    const operation: AsyncOperation = {
      id: operationId,
      droneId,
      status: "running",
      startedAt: new Date(),
      events: [],
      pendingInputs: new Map(),
    };

    this.operations.set(operationId, operation);
    this.droneToOperation.set(droneId, operationId);

    return operation;
  }

  /**
   * Get an operation by ID.
   */
  getOperation(operationId: string): AsyncOperation | undefined {
    return this.operations.get(operationId);
  }

  /**
   * Get the active operation for a drone.
   */
  getActiveOperation(droneId: string): AsyncOperation | undefined {
    const operationId = this.droneToOperation.get(droneId);
    return operationId ? this.operations.get(operationId) : undefined;
  }

  /**
   * Check if a drone has an active operation.
   */
  hasActiveOperation(droneId: string): boolean {
    return this.droneToOperation.has(droneId);
  }

  /**
   * Add an event to an operation's event buffer.
   */
  addEvent(operationId: string, event: ServerMessage): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.events.push(event);
    }
  }

  /**
   * Consume (and clear) accumulated events for an operation.
   * Returns the events that have accumulated since the last poll.
   */
  consumeEvents(operationId: string): ServerMessage[] {
    const operation = this.operations.get(operationId);
    if (!operation) return [];

    const events = [...operation.events];
    operation.events = [];
    return events;
  }

  /**
   * Update operation status.
   */
  updateStatus(operationId: string, status: AsyncOperationStatus): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.status = status;
    }
  }

  /**
   * Mark an operation as completed.
   */
  completeOperation(operationId: string, result: BuzzResponse): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.status = "completed";
      operation.completedAt = new Date();
      operation.result = result;
      this.droneToOperation.delete(operation.droneId);
    }
  }

  /**
   * Mark an operation as failed.
   */
  failOperation(operationId: string, error: string): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.status = "failed";
      operation.completedAt = new Date();
      operation.error = error;
      this.droneToOperation.delete(operation.droneId);
    }
  }

  /**
   * Cancel an operation.
   */
  cancelOperation(operationId: string): boolean {
    const operation = this.operations.get(operationId);
    if (operation?.status === "running") {
      operation.status = "cancelled";
      operation.completedAt = new Date();
      this.droneToOperation.delete(operation.droneId);
      return true;
    }
    return false;
  }

  /**
   * Set operation status to awaiting input.
   */
  setAwaitingInput(operationId: string): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.status = "awaiting_input";
    }
  }

  /**
   * Add a pending tool input to an operation.
   */
  addPendingInput(operationId: string, input: ToolInputData): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.pendingInputs.set(input.id, input);
      operation.status = "awaiting_input";
    }
  }

  /**
   * Get pending inputs for an operation.
   */
  getPendingInputs(operationId: string): ToolInputData[] {
    const operation = this.operations.get(operationId);
    if (!operation) return [];
    return Array.from(operation.pendingInputs.values());
  }

  /**
   * Remove a pending input after it's been responded to.
   */
  removePendingInput(operationId: string, inputId: string): void {
    const operation = this.operations.get(operationId);
    if (operation) {
      operation.pendingInputs.delete(inputId);
      if (operation.pendingInputs.size === 0 && operation.status === "awaiting_input") {
        operation.status = "running";
      }
    }
  }

  /**
   * Get a pending input by ID.
   */
  getPendingInput(operationId: string, inputId: string): ToolInputData | undefined {
    const operation = this.operations.get(operationId);
    return operation?.pendingInputs.get(inputId);
  }

  /**
   * Clean up expired operations.
   */
  private cleanup(): void {
    const now = Date.now();
    for (const [id, operation] of this.operations) {
      if (
        operation.completedAt &&
        now - operation.completedAt.getTime() > this.config.retentionMs
      ) {
        this.operations.delete(id);
      }
    }
  }

  /**
   * Evict the oldest operation to make room for new ones.
   *
   * Prefers evicting completed operations first, and only evicts in-progress
   * operations as a last resort. Logs a warning when evicting in-progress operations.
   */
  private evictOldest(): void {
    // First, try to find the oldest completed operation
    let oldestCompleted: { id: string; time: number } | null = null;
    let oldestInProgress: { id: string; time: number; droneId: string } | null = null;

    for (const [id, op] of this.operations) {
      if (op.completedAt) {
        // Track oldest completed operation
        const time = op.completedAt.getTime();
        if (!oldestCompleted || time < oldestCompleted.time) {
          oldestCompleted = { id, time };
        }
      } else if (op.status === "running" || op.status === "awaiting_input") {
        // Track oldest in-progress operation as fallback
        const time = op.startedAt.getTime();
        if (!oldestInProgress || time < oldestInProgress.time) {
          oldestInProgress = { id, time, droneId: op.droneId };
        }
      }
    }

    // Prefer evicting completed operations
    if (oldestCompleted) {
      this.operations.delete(oldestCompleted.id);
    } else if (oldestInProgress) {
      // Only evict in-progress operations as last resort
      console.warn(
        `[PollingStateManager] Evicting in-progress operation ${oldestInProgress.id}. Memory limit reached with no completed operations to evict. Consider increasing maxOperations.`
      );
      // Remove from droneToOperation map before deleting operation
      this.droneToOperation.delete(oldestInProgress.droneId);
      this.operations.delete(oldestInProgress.id);
    }
  }
}

// Symbol for storing the polling state manager on Fastify instance
const POLLING_STATE_KEY = Symbol.for("hyperhive.pollingState");

/**
 * Get or create a polling state manager for a Fastify instance.
 */
export function getPollingStateManager(
  fastify: FastifyInstance,
  config?: Partial<PollingStateConfig>
): PollingStateManager {
  const instance = fastify as unknown as Record<symbol, PollingStateManager>;

  if (!instance[POLLING_STATE_KEY]) {
    const manager = new PollingStateManager(config);

    // Register cleanup on server close
    fastify.addHook("onClose", () => {
      manager.destroy();
    });

    instance[POLLING_STATE_KEY] = manager;
  }

  return instance[POLLING_STATE_KEY];
}
