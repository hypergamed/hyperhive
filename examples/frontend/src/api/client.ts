import type {
  DroneInfo,
  CreateDroneBody,
  BuzzDroneBody,
  BuzzResponse,
  ErrorResponse,
  HistoryResponse,
  GetHistoryOptions,
  AllHistoryResponse,
  GetAllHistoryOptions,
  HiveInfo,
  RegisterHiveBody,
  WorktreeInfo,
  CreateWorktreeBody,
  QueuedTask,
  TaskQueueInfo,
  EnqueueTaskBody,
  ListTasksQuery,
} from "./types";

const API_DRONES = "/api/drones";
const API_HIVES = "/api/hives";
const API_QUEUE = "/api/queue";

class ApiError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code?: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = (await response.json().catch(() => ({
      error: response.statusText,
    }))) as ErrorResponse;
    throw new ApiError(error.error, response.status, error.code, error.details);
  }
  return response.json() as Promise<T>;
}

export const api = {
  // ==================== Drone Methods ====================

  /**
   * List all drones.
   */
  async listDrones(): Promise<DroneInfo[]> {
    const response = await fetch(API_DRONES);
    return handleResponse<DroneInfo[]>(response);
  },

  /**
   * Get a single drone by ID.
   */
  async getDrone(id: string): Promise<DroneInfo> {
    const response = await fetch(`${API_DRONES}/${id}`);
    return handleResponse<DroneInfo>(response);
  },

  /**
   * Create a new drone.
   */
  async createDrone(body: CreateDroneBody): Promise<DroneInfo> {
    const response = await fetch(API_DRONES, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return handleResponse<DroneInfo>(response);
  },

  /**
   * Retire (delete) a drone.
   */
  async retireDrone(id: string): Promise<{ success: boolean }> {
    const response = await fetch(`${API_DRONES}/${id}`, {
      method: "DELETE",
    });
    return handleResponse<{ success: boolean }>(response);
  },

  /**
   * Send a buzz via REST (waits for completion).
   */
  async buzz(id: string, body: BuzzDroneBody): Promise<BuzzResponse> {
    const response = await fetch(`${API_DRONES}/${id}/buzz`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return handleResponse<BuzzResponse>(response);
  },

  /**
   * Interrupt a drone's current operation.
   */
  async interrupt(id: string): Promise<{ success: boolean; status: string }> {
    const response = await fetch(`${API_DRONES}/${id}/interrupt`, {
      method: "POST",
    });
    return handleResponse<{ success: boolean; status: string }>(response);
  },

  /**
   * Get drone history with optional filtering and pagination.
   */
  async getDroneHistory(id: string, options?: GetHistoryOptions): Promise<HistoryResponse> {
    const params = new URLSearchParams();
    if (options?.types && options.types.length > 0) {
      params.set("types", options.types.join(","));
    }
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    if (options?.offset !== undefined) {
      params.set("offset", String(options.offset));
    }
    const query = params.toString();
    const url = `${API_DRONES}/${id}/history${query ? `?${query}` : ""}`;
    const response = await fetch(url);
    return handleResponse<HistoryResponse>(response);
  },

  /**
   * Get colony-wide history with optional filtering and pagination.
   */
  async getAllHistory(options?: GetAllHistoryOptions): Promise<AllHistoryResponse> {
    const params = new URLSearchParams();
    if (options?.types && options.types.length > 0) {
      params.set("types", options.types.join(","));
    }
    if (options?.droneIds && options.droneIds.length > 0) {
      params.set("droneIds", options.droneIds.join(","));
    }
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    if (options?.offset !== undefined) {
      params.set("offset", String(options.offset));
    }
    if (options?.sortOrder !== undefined) {
      params.set("sortOrder", options.sortOrder);
    }
    const query = params.toString();
    const url = `${API_DRONES}/history${query ? `?${query}` : ""}`;
    const response = await fetch(url);
    return handleResponse<AllHistoryResponse>(response);
  },

  /**
   * Get WebSocket URL for a drone.
   */
  getWebSocketUrl(id: string): string {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    return `${protocol}//${host}${API_DRONES}/${id}/ws`;
  },

  // ==================== Hive Methods ====================

  /**
   * List all hives.
   */
  async listHives(): Promise<HiveInfo[]> {
    const response = await fetch(API_HIVES);
    return handleResponse<HiveInfo[]>(response);
  },

  /**
   * Get a single hive by ID.
   */
  async getHive(id: string): Promise<HiveInfo> {
    const response = await fetch(`${API_HIVES}/${id}`);
    return handleResponse<HiveInfo>(response);
  },

  /**
   * Register a new hive.
   */
  async registerHive(body: RegisterHiveBody): Promise<HiveInfo> {
    const response = await fetch(API_HIVES, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return handleResponse<HiveInfo>(response);
  },

  /**
   * Remove a hive.
   */
  async removeHive(id: string): Promise<{ success: boolean }> {
    const response = await fetch(`${API_HIVES}/${id}`, {
      method: "DELETE",
    });
    return handleResponse<{ success: boolean }>(response);
  },

  /**
   * Get worktrees for a hive.
   */
  async getWorktrees(hiveId: string): Promise<WorktreeInfo[]> {
    const response = await fetch(`${API_HIVES}/${hiveId}/worktrees`);
    return handleResponse<WorktreeInfo[]>(response);
  },

  /**
   * Get a single worktree by ID.
   */
  async getWorktree(hiveId: string, worktreeId: string): Promise<WorktreeInfo> {
    const response = await fetch(`${API_HIVES}/${hiveId}/worktrees/${worktreeId}`);
    return handleResponse<WorktreeInfo>(response);
  },

  /**
   * Create a worktree without a drone.
   */
  async createWorktree(hiveId: string, body: CreateWorktreeBody): Promise<WorktreeInfo> {
    const response = await fetch(`${API_HIVES}/${hiveId}/worktrees`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return handleResponse<WorktreeInfo>(response);
  },

  /**
   * Remove a worktree.
   */
  async removeWorktree(hiveId: string, worktreeId: string): Promise<{ success: boolean }> {
    const response = await fetch(`${API_HIVES}/${hiveId}/worktrees/${worktreeId}`, {
      method: "DELETE",
    });
    return handleResponse<{ success: boolean }>(response);
  },

  // ==================== Queue Methods ====================

  /**
   * Get queue info (counts).
   */
  async getQueueInfo(): Promise<TaskQueueInfo> {
    const response = await fetch(`${API_QUEUE}/info`);
    return handleResponse<TaskQueueInfo>(response);
  },

  /**
   * List queued tasks with optional filtering.
   */
  async listTasks(options?: ListTasksQuery): Promise<QueuedTask[]> {
    const params = new URLSearchParams();
    if (options?.hiveId !== undefined) {
      params.set("hiveId", options.hiveId);
    }
    if (options?.status !== undefined) {
      params.set("status", options.status);
    }
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    if (options?.offset !== undefined) {
      params.set("offset", String(options.offset));
    }
    const query = params.toString();
    const url = `${API_QUEUE}${query ? `?${query}` : ""}`;
    const response = await fetch(url);
    return handleResponse<QueuedTask[]>(response);
  },

  /**
   * Get a single task by ID.
   */
  async getTask(taskId: string): Promise<QueuedTask> {
    const response = await fetch(`${API_QUEUE}/${taskId}`);
    return handleResponse<QueuedTask>(response);
  },

  /**
   * Enqueue a new task.
   */
  async enqueueTask(body: EnqueueTaskBody): Promise<QueuedTask> {
    const response = await fetch(API_QUEUE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return handleResponse<QueuedTask>(response);
  },

  /**
   * Cancel a queued task.
   */
  async cancelTask(taskId: string): Promise<{ success: boolean }> {
    const response = await fetch(`${API_QUEUE}/${taskId}`, {
      method: "DELETE",
    });
    return handleResponse<{ success: boolean }>(response);
  },
};

export { ApiError };
