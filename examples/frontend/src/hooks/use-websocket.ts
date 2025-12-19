import { useCallback, useEffect, useRef, useState } from "react";
import { WebSocketClient, type WebSocketStatus } from "../utils/websocket-client";
import { api } from "../api/client";
import type {
  ServerMessage,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
  DroneStatus,
} from "../api/types";

export interface UseWebSocketOptions {
  droneId: string;
  autoConnect?: boolean;
  onMessage?: (message: AssistantMessage) => void;
  onPartial?: (chunk: string) => void;
  onToolStart?: (event: ToolStartEvent) => void;
  onToolEnd?: (event: ToolEndEvent) => void;
  onComplete?: (event: CompleteEvent) => void;
  onError?: (error: string) => void;
  onStatusChange?: (status: DroneStatus) => void;
  onInterrupted?: () => void;
}

export interface UseWebSocketResult {
  status: WebSocketStatus;
  isConnected: boolean;
  connect: () => void;
  disconnect: () => void;
  buzz: (content: string) => void;
  interrupt: () => void;
}

export function useWebSocket(options: UseWebSocketOptions): UseWebSocketResult {
  const {
    droneId,
    autoConnect = true,
    onMessage,
    onPartial,
    onToolStart,
    onToolEnd,
    onComplete,
    onError,
    onStatusChange,
    onInterrupted,
  } = options;

  const [status, setStatus] = useState<WebSocketStatus>("disconnected");
  const clientRef = useRef<WebSocketClient | null>(null);
  const callbacksRef = useRef({
    onMessage,
    onPartial,
    onToolStart,
    onToolEnd,
    onComplete,
    onError,
    onStatusChange,
    onInterrupted,
  });

  // Keep callbacks ref updated
  useEffect(() => {
    callbacksRef.current = {
      onMessage,
      onPartial,
      onToolStart,
      onToolEnd,
      onComplete,
      onError,
      onStatusChange,
      onInterrupted,
    };
  }, [
    onMessage,
    onPartial,
    onToolStart,
    onToolEnd,
    onComplete,
    onError,
    onStatusChange,
    onInterrupted,
  ]);

  const handleMessage = useCallback((message: ServerMessage) => {
    const callbacks = callbacksRef.current;

    switch (message.type) {
      case "connected":
        // Connection confirmed
        break;
      case "message":
        callbacks.onMessage?.(message.data);
        break;
      case "message:partial":
        callbacks.onPartial?.(message.chunk);
        break;
      case "tool:start":
        callbacks.onToolStart?.(message.data);
        break;
      case "tool:end":
        callbacks.onToolEnd?.(message.data);
        break;
      case "status":
        callbacks.onStatusChange?.(message.status);
        break;
      case "complete":
        callbacks.onComplete?.(message.data);
        break;
      case "error":
        callbacks.onError?.(message.error);
        break;
      case "interrupted":
        callbacks.onInterrupted?.();
        break;
      case "pong":
        // Heartbeat response, no action needed
        break;
    }
  }, []);

  const connect = useCallback(() => {
    if (clientRef.current) {
      clientRef.current.disconnect();
    }

    const url = api.getWebSocketUrl(droneId);
    clientRef.current = new WebSocketClient({
      url,
      onMessage: handleMessage,
      onStatusChange: setStatus,
      // Connection errors are shown via status indicator, not as chat messages
      // The onError callback in useChat is for server-side errors during message processing
    });

    clientRef.current.connect();
  }, [droneId, handleMessage]);

  const disconnect = useCallback(() => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setStatus("disconnected");
  }, []);

  const buzz = useCallback((content: string) => {
    clientRef.current?.buzz(content);
  }, []);

  const interrupt = useCallback(() => {
    clientRef.current?.interrupt();
  }, []);

  // Auto-connect on mount
  useEffect(() => {
    if (autoConnect) {
      connect();
    }

    return () => {
      clientRef.current?.disconnect();
    };
  }, [autoConnect, connect]);

  return {
    status,
    isConnected: status === "connected",
    connect,
    disconnect,
    buzz,
    interrupt,
  };
}
