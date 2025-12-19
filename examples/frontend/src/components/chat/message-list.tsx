import { useEffect, useRef } from "react";
import type { ChatItem } from "../../api/types";
import { MessageItem } from "./message-item";
import { InlineToolItem } from "./inline-tool-item";
import { AskQuestionItem } from "./ask-question-item";

interface MessageListProps {
  items: ChatItem[];
  respondToToolInput: (id: string, result: Record<string, unknown>) => void;
  skipToolInput: (id: string, reason?: string) => void;
}

export function MessageList({ items, respondToToolInput, skipToolInput }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [items]);

  if (items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
        <div className="text-text-muted mb-4">
          <svg className="w-16 h-16 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
        </div>
        <h3 className="text-lg font-medium text-text-primary mb-2">Start a conversation</h3>
        <p className="text-text-secondary max-w-sm">
          Type a message below to start chatting with this drone. The assistant can help you with
          coding tasks, file operations, and more.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-2">
      {items.map((item) => {
        if (item.kind === "message") {
          return <MessageItem key={item.data.id} message={item.data} />;
        }
        if (item.kind === "tool") {
          return <InlineToolItem key={item.data.id} tool={item.data} />;
        }
        // item.kind === "tool_input"
        return (
          <AskQuestionItem
            key={item.data.id}
            toolInput={item.data}
            onRespond={respondToToolInput}
            onSkip={skipToolInput}
          />
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
