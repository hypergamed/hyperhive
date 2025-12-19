import { useCallback, useEffect, useRef, useState } from "react";
import { WebSocketClient, type WebSocketStatus } from "../utils/websocket-client";
import { api } from "../api/client";
import type {
  ServerMessage,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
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
  onToolInput?: (event: ToolInputEvent) => void;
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
  respondToToolInput: (id: string, result: Record<string, unknown>) => void;
  skipToolInput: (id: string, reason?: string) => void;
}

export function useWebSocket(options: UseWebSocketOptions): UseWebSocketResult {
  const {
    droneId,
    autoConnect = true,
    onMessage,
    onPartial,
    onToolStart,
    onToolEnd,
    onToolInput,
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
    onToolInput,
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
      onToolInput,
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
    onToolInput,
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
      case "tool:input":
        callbacks.onToolInput?.(message.data);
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

  const respondToToolInput = useCallback((id: string, result: Record<string, unknown>) => {
    clientRef.current?.respondToToolInput(id, result);
  }, []);

  const skipToolInput = useCallback((id: string, reason?: string) => {
    clientRef.current?.skipToolInput(id, reason);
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
    respondToToolInput,
    skipToolInput,
  };
}
