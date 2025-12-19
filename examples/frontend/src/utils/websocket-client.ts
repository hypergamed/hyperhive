import type { ClientMessage, ServerMessage } from "../api/types";

export type WebSocketStatus = "disconnected" | "connecting" | "connected" | "error";

export interface WebSocketClientOptions {
  url: string;
  onMessage: (message: ServerMessage) => void;
  onStatusChange: (status: WebSocketStatus) => void;
  onError?: (error: Event) => void;
  reconnect?: boolean;
  reconnectDelay?: number;
  maxReconnectAttempts?: number;
  pingInterval?: number;
}

export class WebSocketClient {
  private ws: WebSocket | null = null;
  private options: Required<WebSocketClientOptions>;
  private reconnectAttempts = 0;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private pingIntervalId: ReturnType<typeof setInterval> | null = null;
  private isClosing = false;

  constructor(options: WebSocketClientOptions) {
    this.options = {
      reconnect: true,
      reconnectDelay: 1000,
      maxReconnectAttempts: 5,
      pingInterval: 30000,
      onError: () => {
        /* default no-op */
      },
      ...options,
    };
  }

  connect(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      return;
    }

    this.isClosing = false;
    this.options.onStatusChange("connecting");

    try {
      this.ws = new WebSocket(this.options.url);

      this.ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.options.onStatusChange("connected");
        this.startPingInterval();
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as ServerMessage;
          this.options.onMessage(message);
        } catch {
          console.error("Failed to parse WebSocket message:", event.data);
        }
      };

      this.ws.onerror = (event) => {
        this.options.onError(event);
        this.options.onStatusChange("error");
      };

      this.ws.onclose = () => {
        this.stopPingInterval();
        if (!this.isClosing) {
          this.options.onStatusChange("disconnected");
          this.attemptReconnect();
        }
      };
    } catch {
      this.options.onStatusChange("error");
      this.attemptReconnect();
    }
  }

  disconnect(): void {
    this.isClosing = true;
    this.stopPingInterval();
    this.clearReconnectTimeout();

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.options.onStatusChange("disconnected");
  }

  send(message: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    } else {
      console.warn("WebSocket not connected, message not sent:", message);
    }
  }

  buzz(content: string): void {
    this.send({ type: "buzz", content });
  }

  interrupt(): void {
    this.send({ type: "interrupt" });
  }

  ping(): void {
    this.send({ type: "ping" });
  }

  respondToToolInput(id: string, result: Record<string, unknown>): void {
    this.send({ type: "tool:respond", id, result });
  }

  skipToolInput(id: string, reason?: string): void {
    if (reason !== undefined) {
      this.send({ type: "tool:skip", id, reason });
    } else {
      this.send({ type: "tool:skip", id });
    }
  }

  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private attemptReconnect(): void {
    if (!this.options.reconnect || this.isClosing) {
      return;
    }

    if (this.reconnectAttempts >= this.options.maxReconnectAttempts) {
      console.error("Max reconnect attempts reached");
      this.options.onStatusChange("error");
      return;
    }

    const delay = this.options.reconnectDelay * Math.pow(2, this.reconnectAttempts);
    this.reconnectAttempts++;

    this.reconnectTimeout = setTimeout(() => {
      this.connect();
    }, delay);
  }

  private clearReconnectTimeout(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  private startPingInterval(): void {
    this.stopPingInterval();
    this.pingIntervalId = setInterval(() => {
      this.ping();
    }, this.options.pingInterval);
  }

  private stopPingInterval(): void {
    if (this.pingIntervalId) {
      clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
  }
}
