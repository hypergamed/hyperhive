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
} from "./types";

const API_BASE = "/api/drones";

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
  /**
   * List all drones.
   */
  async listDrones(): Promise<DroneInfo[]> {
    const response = await fetch(API_BASE);
    return handleResponse<DroneInfo[]>(response);
  },

  /**
   * Get a single drone by ID.
   */
  async getDrone(id: string): Promise<DroneInfo> {
    const response = await fetch(`${API_BASE}/${id}`);
    return handleResponse<DroneInfo>(response);
  },

  /**
   * Create a new drone.
   */
  async createDrone(body: CreateDroneBody): Promise<DroneInfo> {
    const response = await fetch(API_BASE, {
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
    const response = await fetch(`${API_BASE}/${id}`, {
      method: "DELETE",
    });
    return handleResponse<{ success: boolean }>(response);
  },

  /**
   * Send a buzz via REST (waits for completion).
   */
  async buzz(id: string, body: BuzzDroneBody): Promise<BuzzResponse> {
    const response = await fetch(`${API_BASE}/${id}/buzz`, {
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
    const response = await fetch(`${API_BASE}/${id}/interrupt`, {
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
    const url = `${API_BASE}/${id}/history${query ? `?${query}` : ""}`;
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
    const url = `${API_BASE}/history${query ? `?${query}` : ""}`;
    const response = await fetch(url);
    return handleResponse<AllHistoryResponse>(response);
  },

  /**
   * Get WebSocket URL for a drone.
   */
  getWebSocketUrl(id: string): string {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    return `${protocol}//${host}${API_BASE}/${id}/ws`;
  },
};

export { ApiError };
