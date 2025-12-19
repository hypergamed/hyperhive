import { useState, useCallback, useRef } from "react";
import { useWebSocket } from "./use-websocket";
import type {
  ChatItem,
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
  items: ChatItem[];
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

  const [items, setItems] = useState<ChatItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStatus, setCurrentStatus] = useState<DroneStatus>("idle");
  const [lastUsage, setLastUsage] = useState<{ inputTokens: number; outputTokens: number } | null>(
    null
  );

  // Track current streaming message
  const streamingMessageRef = useRef<string>("");

  // Helper to find streaming message in items
  const findStreamingMessage = (chatItems: ChatItem[]): ChatMessage | undefined => {
    for (let i = chatItems.length - 1; i >= 0; i--) {
      const item = chatItems[i];
      if (item?.kind === "message" && item.data.isStreaming) {
        return item.data;
      }
    }
    return undefined;
  };

  const handlePartial = useCallback((chunk: string) => {
    streamingMessageRef.current += chunk;

    setItems((prev) => {
      const streamingMsg = findStreamingMessage(prev);
      if (streamingMsg) {
        // Update existing streaming message
        return prev.map((item) =>
          item.kind === "message" && item.data.id === streamingMsg.id
            ? { kind: "message", data: { ...item.data, content: streamingMessageRef.current } }
            : item
        );
      }
      // Start new streaming message
      const newMessage: ChatMessage = {
        id: `stream-${String(Date.now())}`,
        type: "assistant",
        content: streamingMessageRef.current,
        timestamp: new Date(),
        isStreaming: true,
      };
      return [...prev, { kind: "message", data: newMessage }];
    });
  }, []);

  const handleMessage = useCallback((message: AssistantMessage) => {
    streamingMessageRef.current = "";

    setItems((prev) => {
      // Replace streaming message with final message
      const filtered = prev.filter((item) => !(item.kind === "message" && item.data.isStreaming));
      const finalMessage: ChatMessage = {
        id: message.id,
        type: "assistant",
        content: message.content,
        timestamp: new Date(message.timestamp),
        isStreaming: false,
      };
      return [...filtered, { kind: "message", data: finalMessage }];
    });
  }, []);

  const handleToolStart = useCallback((event: ToolStartEvent) => {
    const newTool: ToolExecution = {
      id: event.id,
      tool: event.tool,
      input: event.input,
      status: "running",
      timestamp: new Date(event.timestamp),
    };

    // Add tool as a separate item in the stream
    setItems((prev) => [...prev, { kind: "tool", data: newTool }]);
  }, []);

  const handleToolEnd = useCallback((event: ToolEndEvent) => {
    // Update the existing tool item
    setItems((prev) =>
      prev.map((item) =>
        item.kind === "tool" && item.data.id === event.id
          ? {
              kind: "tool",
              data: {
                ...item.data,
                status: event.isError ? "error" : "success",
                result: event.result,
                durationMs: event.durationMs,
              },
            }
          : item
      )
    );
  }, []);

  const handleComplete = useCallback((event: CompleteEvent) => {
    setIsProcessing(false);
    setLastUsage(event.usage);
  }, []);

  const handleError = useCallback((error: string) => {
    setIsProcessing(false);
    const errorMessage: ChatMessage = {
      id: `error-${String(Date.now())}`,
      type: "system",
      content: `Error: ${error}`,
      timestamp: new Date(),
    };
    setItems((prev) => [...prev, { kind: "message", data: errorMessage }]);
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

    const interruptedMessage: ChatMessage = {
      id: `interrupted-${String(Date.now())}`,
      type: "system",
      content: "Operation interrupted",
      timestamp: new Date(),
    };
    setItems((prev) => [...prev, { kind: "message", data: interruptedMessage }]);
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
      const userMessage: ChatMessage = {
        id: `user-${String(Date.now())}`,
        type: "user",
        content,
        timestamp: new Date(),
      };
      setItems((prev) => [...prev, { kind: "message", data: userMessage }]);

      setIsProcessing(true);
      buzz(content);
    },
    [isConnected, buzz]
  );

  const clearMessages = useCallback(() => {
    setItems([]);
    streamingMessageRef.current = "";
  }, []);

  return {
    items,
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
