import { useChat } from "../../hooks/use-chat";
import { useDroneContext } from "../../context/drone-context";
import { MessageList } from "./message-list";
import { ChatInput } from "./chat-input";
import { DroneStatus, ConnectionStatus } from "../drone/drone-status";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { formatTokens } from "../../utils/format";

interface ChatContainerProps {
  droneId: string;
}

export function ChatContainer({ droneId }: ChatContainerProps) {
  const { updateDroneStatus } = useDroneContext();

  const {
    items,
    isConnected,
    isProcessing,
    connectionStatus,
    currentStatus,
    lastUsage,
    sendMessage,
    interrupt,
    clearMessages,
    respondToToolInput,
    skipToolInput,
  } = useChat({
    droneId,
    onStatusChange: (status) => {
      updateDroneStatus(droneId, { status });
    },
  });

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg-surface">
        <div className="flex items-center gap-3">
          <h2 className="font-mono text-lg text-text-primary">{droneId.slice(0, 8)}</h2>
          <DroneStatus status={currentStatus} />
          <ConnectionStatus
            status={connectionStatus as "disconnected" | "connecting" | "connected" | "error"}
          />
        </div>
        <div className="flex items-center gap-3">
          {lastUsage && (
            <div className="flex items-center gap-2 text-sm text-text-secondary">
              <Badge variant="default" size="sm">
                {formatTokens(lastUsage.inputTokens)} in
              </Badge>
              <Badge variant="default" size="sm">
                {formatTokens(lastUsage.outputTokens)} out
              </Badge>
            </div>
          )}
          <Button variant="ghost" size="sm" onClick={clearMessages}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
            Clear
          </Button>
        </div>
      </div>

      {/* Messages */}
      <MessageList
        items={items}
        respondToToolInput={respondToToolInput}
        skipToolInput={skipToolInput}
      />

      {/* Input */}
      <ChatInput
        onSend={sendMessage}
        onInterrupt={interrupt}
        isProcessing={isProcessing}
        isConnected={isConnected}
      />
    </div>
  );
}
