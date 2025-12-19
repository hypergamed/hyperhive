import { useState, useCallback, useRef, useEffect } from "react";
import { useWebSocket } from "./use-websocket";
import { api } from "../api/client";
import type {
  ChatItem,
  ChatMessage,
  ToolExecution,
  ToolInputExecution,
  AssistantMessage,
  ToolStartEvent,
  ToolEndEvent,
  ToolInputEvent,
  CompleteEvent,
  DroneStatus,
  HistoryItem,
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
  respondToToolInput: (id: string, result: Record<string, unknown>) => void;
  skipToolInput: (id: string, reason?: string) => void;
}

/**
 * Converts a history item from the API to a ChatItem for display.
 */
function historyItemToChatItem(item: HistoryItem): ChatItem {
  if (item.type === "user") {
    const message: ChatMessage = {
      id: item.id,
      type: "user",
      content: item.content,
      timestamp: new Date(item.timestamp),
    };
    return { kind: "message", data: message };
  }

  if (item.type === "assistant") {
    const message: ChatMessage = {
      id: item.id,
      type: "assistant",
      content: item.content,
      timestamp: new Date(item.timestamp),
    };
    return { kind: "message", data: message };
  }

  if (item.type === "tool_input") {
    const toolInput: ToolInputExecution = {
      id: item.id,
      toolId: item.toolId,
      tool: item.tool,
      input: item.input,
      status: item.status,
      timestamp: new Date(item.timestamp),
      ...(item.result !== undefined && { result: item.result }),
      ...(item.durationMs !== undefined && { durationMs: item.durationMs }),
    };
    return { kind: "tool_input", data: toolInput };
  }

  // Tool execution - conditionally include optional fields
  const tool: ToolExecution = {
    id: item.id,
    tool: item.tool,
    input: item.input,
    status: item.status,
    timestamp: new Date(item.timestamp),
    ...(item.result !== undefined && { result: item.result }),
    ...(item.durationMs !== undefined && { durationMs: item.durationMs }),
  };
  return { kind: "tool", data: tool };
}

export function useChat(options: UseChatOptions): UseChatResult {
  const { droneId, onStatusChange } = options;

  const [items, setItems] = useState<ChatItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStatus, setCurrentStatus] = useState<DroneStatus>("idle");
  const [lastUsage, setLastUsage] = useState<{ inputTokens: number; outputTokens: number } | null>(
    null
  );
  const [historyLoaded, setHistoryLoaded] = useState(false);

  // Track current streaming message
  const streamingMessageRef = useRef<string>("");

  // Track seen item IDs for deduplication
  const seenIdsRef = useRef<Set<string>>(new Set());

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

    // Skip if already seen (from history)
    if (seenIdsRef.current.has(message.id)) {
      return;
    }
    seenIdsRef.current.add(message.id);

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
    // Check if this tool already exists (from history)
    if (seenIdsRef.current.has(event.id)) {
      return;
    }
    seenIdsRef.current.add(event.id);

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
    // Update the existing tool item (may have been loaded from history as "running")
    setItems((prev) =>
      prev.map((item) => {
        if (item.kind !== "tool" || item.data.id !== event.id) {
          return item;
        }
        // Skip update if already completed (loaded from history with final status)
        if (item.data.status === "success" || item.data.status === "error") {
          return item;
        }
        return {
          kind: "tool",
          data: {
            ...item.data,
            status: event.isError ? "error" : "success",
            result: event.result,
            durationMs: event.durationMs,
          },
        };
      })
    );
  }, []);

  const handleToolInput = useCallback((event: ToolInputEvent) => {
    // Skip if already seen (from history)
    if (seenIdsRef.current.has(event.id)) {
      return;
    }
    seenIdsRef.current.add(event.id);

    const newToolInput: ToolInputExecution = {
      id: event.id,
      toolId: event.toolId,
      tool: event.tool,
      input: event.input,
      status: "pending",
      timestamp: new Date(),
      ...(event.timeoutMs !== undefined && { timeoutMs: event.timeoutMs }),
    };

    setItems((prev) => [...prev, { kind: "tool_input", data: newToolInput }]);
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

  const {
    isConnected,
    status,
    buzz,
    interrupt,
    respondToToolInput: wsRespondToToolInput,
    skipToolInput: wsSkipToolInput,
  } = useWebSocket({
    droneId,
    onMessage: handleMessage,
    onPartial: handlePartial,
    onToolStart: handleToolStart,
    onToolEnd: handleToolEnd,
    onToolInput: handleToolInput,
    onComplete: handleComplete,
    onError: handleError,
    onStatusChange: handleStatusChange,
    onInterrupted: handleInterrupted,
  });

  // Load history when connected
  useEffect(() => {
    if (!isConnected || historyLoaded) {
      return;
    }

    const loadHistory = async () => {
      try {
        const response = await api.getDroneHistory(droneId);

        // Convert history items to chat items and track their IDs
        const chatItems: ChatItem[] = [];
        for (const item of response.items) {
          seenIdsRef.current.add(item.id);
          chatItems.push(historyItemToChatItem(item));
        }

        // Set items (replaces any existing items with historical ones)
        setItems(chatItems);
        setHistoryLoaded(true);

        // Check if drone is currently processing (has running tools or pending tool inputs)
        const hasRunningTools = response.items.some(
          (item) => item.type === "tool" && item.status === "running"
        );
        const hasPendingToolInputs = response.items.some(
          (item) => item.type === "tool_input" && item.status === "pending"
        );
        if (hasRunningTools || hasPendingToolInputs) {
          setIsProcessing(true);
        }
      } catch (error) {
        console.error("Failed to load history:", error);
        setHistoryLoaded(true); // Prevent retry loop
      }
    };

    void loadHistory();
  }, [isConnected, historyLoaded, droneId]);

  const sendMessage = useCallback(
    (content: string) => {
      if (!content.trim() || !isConnected) return;

      // Add user message with a local ID (server will use different ID)
      const localId = `user-${String(Date.now())}`;
      const userMessage: ChatMessage = {
        id: localId,
        type: "user",
        content,
        timestamp: new Date(),
      };
      seenIdsRef.current.add(localId);
      setItems((prev) => [...prev, { kind: "message", data: userMessage }]);

      setIsProcessing(true);
      buzz(content);
    },
    [isConnected, buzz]
  );

  const clearMessages = useCallback(() => {
    setItems([]);
    streamingMessageRef.current = "";
    seenIdsRef.current.clear();
    setHistoryLoaded(false);
  }, []);

  // Wrapper for respondToToolInput that also updates the local item status
  const respondToToolInput = useCallback(
    (id: string, result: Record<string, unknown>) => {
      // Update the local item status
      setItems((prev) =>
        prev.map((item) => {
          if (item.kind !== "tool_input" || item.data.id !== id) {
            return item;
          }
          return {
            kind: "tool_input",
            data: {
              ...item.data,
              status: "responded",
              result,
            },
          };
        })
      );

      // Send to server
      wsRespondToToolInput(id, result);
    },
    [wsRespondToToolInput]
  );

  // Wrapper for skipToolInput that also updates the local item status
  const skipToolInput = useCallback(
    (id: string, reason?: string) => {
      // Update the local item status
      setItems((prev) =>
        prev.map((item) => {
          if (item.kind !== "tool_input" || item.data.id !== id) {
            return item;
          }
          return {
            kind: "tool_input",
            data: {
              ...item.data,
              status: "skipped",
            },
          };
        })
      );

      // Send to server
      wsSkipToolInput(id, reason);
    },
    [wsSkipToolInput]
  );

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
    respondToToolInput,
    skipToolInput,
  };
}
