import type { ChatMessage } from "../../api/types";
import { ToolList } from "../tools/tool-list";
import { formatTime } from "../../utils/format";
import { LoadingDots } from "../ui/spinner";
import { MarkdownContent } from "./markdown-content";

interface MessageItemProps {
  message: ChatMessage;
}

export function MessageItem({ message }: MessageItemProps) {
  const isUser = message.type === "user";
  const isSystem = message.type === "system";

  if (isSystem) {
    return (
      <div className="flex justify-center py-2">
        <span className="px-3 py-1 text-xs text-text-muted bg-bg-elevated rounded-full">
          {message.content}
        </span>
      </div>
    );
  }

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[80%] ${
          isUser
            ? "bg-neon-cyan/10 border border-neon-cyan/30"
            : "bg-bg-surface border border-border"
        } rounded-xl px-4 py-3`}
      >
        {/* Header */}
        <div className="flex items-center gap-2 mb-1">
          <span
            className={`text-xs font-medium ${isUser ? "text-neon-cyan" : "text-neon-magenta"}`}
          >
            {isUser ? "You" : "Assistant"}
          </span>
          <span className="text-xs text-text-muted">{formatTime(message.timestamp)}</span>
          {message.isStreaming && <LoadingDots className="ml-1" />}
        </div>

        {/* Content */}
        <div className="text-text-primary break-words">
          {message.content ? (
            isUser ? (
              <span className="whitespace-pre-wrap">{message.content}</span>
            ) : (
              <MarkdownContent content={message.content} isStreaming={message.isStreaming} />
            )
          ) : (
            message.isStreaming && <LoadingDots />
          )}
        </div>

        {/* Tools */}
        {message.tools && message.tools.length > 0 && <ToolList tools={message.tools} />}
      </div>
    </div>
  );
}
