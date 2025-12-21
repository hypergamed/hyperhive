import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PanelRightOpen, PanelRightClose } from "lucide-react";
import { useChat } from "../../hooks/use-chat";
import { useDroneContext } from "../../context/drone-context";
import { MessageList } from "./message-list";
import { ChatInput } from "./chat-input";
import { DroneSidebar } from "./drone-sidebar";
import { DroneStatus, ConnectionStatus } from "../drone/drone-status";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { formatTokens } from "../../utils/format";

interface ChatContainerProps {
  droneId: string;
}

export function ChatContainer({ droneId }: ChatContainerProps) {
  const navigate = useNavigate();
  const { updateDroneStatus, getDrone, retireDrone } = useDroneContext();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const drone = getDrone(droneId);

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

  const handleRetire = async () => {
    await retireDrone(droneId);
    void navigate("/drones");
  };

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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSidebarOpen(!sidebarOpen);
            }}
            title={sidebarOpen ? "Close sidebar" : "Open sidebar"}
          >
            {sidebarOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Content area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Main chat column */}
        <div className="flex flex-1 flex-col overflow-hidden">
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

        {/* Sidebar - conditionally rendered */}
        {sidebarOpen && drone && (
          <DroneSidebar
            drone={drone}
            onClose={() => {
              setSidebarOpen(false);
            }}
            onClearHistory={clearMessages}
            onRetire={() => void handleRetire()}
          />
        )}
      </div>
    </div>
  );
}
