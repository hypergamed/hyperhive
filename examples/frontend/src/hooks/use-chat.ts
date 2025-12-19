import { useState, useCallback, useRef } from "react";
import { useWebSocket } from "./use-websocket";
import type {
  ChatMessage,
  ToolExecution,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  CompleteEvent,
  DroneStatus,
} from "../api/types";

export interface UseChatOptions {
  droneId: string;
  onStatusChange?: (status: DroneStatus) => void;
}

export interface UseChatResult {
  messages: ChatMessage[];
  isConnected: boolean;
  isProcessing: boolean;
  connectionStatus: string;
  currentStatus: DroneStatus;
  lastUsage: { inputTokens: number; outputTokens: number } | null;
  sendMessage: (content: string) => void;
  interrupt: () => void;
  clearMessages: () => void;
}

export function useChat(options: UseChatOptions): UseChatResult {
  const { droneId, onStatusChange } = options;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStatus, setCurrentStatus] = useState<DroneStatus>("idle");
  const [lastUsage, setLastUsage] = useState<{ inputTokens: number; outputTokens: number } | null>(
    null
  );

  // Track current streaming message
  const streamingMessageRef = useRef<string>("");
  const currentToolsRef = useRef<ToolExecution[]>([]);

  const handlePartial = useCallback((chunk: string) => {
    streamingMessageRef.current += chunk;

    setMessages((prev) => {
      const lastMessage = prev[prev.length - 1];
      if (lastMessage?.isStreaming) {
        return [...prev.slice(0, -1), { ...lastMessage, content: streamingMessageRef.current }];
      }
      // Start new streaming message
      return [
        ...prev,
        {
          id: `stream-${String(Date.now())}`,
          type: "assistant",
          content: streamingMessageRef.current,
          timestamp: new Date(),
          isStreaming: true,
          tools: currentToolsRef.current,
        },
      ];
    });
  }, []);

  const handleMessage = useCallback((message: AssistantMessage) => {
    streamingMessageRef.current = "";

    setMessages((prev) => {
      // Replace streaming message with final message
      const filtered = prev.filter((m) => !m.isStreaming);
      return [
        ...filtered,
        {
          id: message.id,
          type: "assistant",
          content: message.content,
          timestamp: new Date(message.timestamp),
          isStreaming: false,
          tools: [...currentToolsRef.current],
        },
      ];
    });

    currentToolsRef.current = [];
  }, []);

  const handleToolStart = useCallback((event: ToolStartEvent) => {
    const newTool: ToolExecution = {
      id: event.id,
      tool: event.tool,
      input: event.input,
      status: "running",
    };

    currentToolsRef.current = [...currentToolsRef.current, newTool];

    setMessages((prev) => {
      const lastMessage = prev[prev.length - 1];
      if (lastMessage?.isStreaming) {
        return [...prev.slice(0, -1), { ...lastMessage, tools: currentToolsRef.current }];
      }
      return prev;
    });
  }, []);

  const handleToolEnd = useCallback((event: ToolEndEvent) => {
    currentToolsRef.current = currentToolsRef.current.map((t) =>
      t.id === event.id
        ? {
            ...t,
            status: event.isError ? "error" : "success",
            result: event.result,
            durationMs: event.durationMs,
          }
        : t
    );

    setMessages((prev) => {
      const lastMessage = prev[prev.length - 1];
      if (lastMessage?.isStreaming) {
        return [...prev.slice(0, -1), { ...lastMessage, tools: currentToolsRef.current }];
      }
      return prev;
    });
  }, []);

  const handleComplete = useCallback((event: CompleteEvent) => {
    setIsProcessing(false);
    setLastUsage(event.usage);
  }, []);

  const handleError = useCallback((error: string) => {
    setIsProcessing(false);
    setMessages((prev) => [
      ...prev,
      {
        id: `error-${String(Date.now())}`,
        type: "system",
        content: `Error: ${error}`,
        timestamp: new Date(),
      },
    ]);
  }, []);

  const handleStatusChange = useCallback(
    (status: DroneStatus) => {
      setCurrentStatus(status);
      onStatusChange?.(status);
    },
    [onStatusChange]
  );

  const handleInterrupted = useCallback(() => {
    setIsProcessing(false);
    streamingMessageRef.current = "";

    setMessages((prev) => [
      ...prev,
      {
        id: `interrupted-${String(Date.now())}`,
        type: "system",
        content: "Operation interrupted",
        timestamp: new Date(),
      },
    ]);
  }, []);

  const { isConnected, status, buzz, interrupt } = useWebSocket({
    droneId,
    onMessage: handleMessage,
    onPartial: handlePartial,
    onToolStart: handleToolStart,
    onToolEnd: handleToolEnd,
    onComplete: handleComplete,
    onError: handleError,
    onStatusChange: handleStatusChange,
    onInterrupted: handleInterrupted,
  });

  const sendMessage = useCallback(
    (content: string) => {
      if (!content.trim() || !isConnected) return;

      // Add user message
      setMessages((prev) => [
        ...prev,
        {
          id: `user-${String(Date.now())}`,
          type: "user",
          content,
          timestamp: new Date(),
        },
      ]);

      setIsProcessing(true);
      buzz(content);
    },
    [isConnected, buzz]
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    currentToolsRef.current = [];
    streamingMessageRef.current = "";
  }, []);

  return {
    messages,
    isConnected,
    isProcessing,
    connectionStatus: status,
    currentStatus,
    lastUsage,
    sendMessage,
    interrupt,
    clearMessages,
  };
}
