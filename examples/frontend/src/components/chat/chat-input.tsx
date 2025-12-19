import { useState, useRef, useEffect, type KeyboardEvent } from "react";
import { Button } from "../ui/button";

interface ChatInputProps {
  onSend: (message: string) => void;
  onInterrupt: () => void;
  isProcessing: boolean;
  isConnected: boolean;
}

export function ChatInput({ onSend, onInterrupt, isProcessing, isConnected }: ChatInputProps) {
  const [message, setMessage] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${String(Math.min(textarea.scrollHeight, 200))}px`;
    }
  }, [message]);

  const handleSubmit = () => {
    if (!message.trim() || !isConnected) return;
    onSend(message.trim());
    setMessage("");
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="border-t border-border bg-bg-surface p-4">
      <div className="flex items-end gap-3">
        <div className="flex-1 relative">
          <textarea
            ref={textareaRef}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isConnected ? "Type a message... (Shift+Enter for new line)" : "Connecting..."
            }
            disabled={!isConnected || isProcessing}
            rows={1}
            className="w-full resize-none rounded-lg bg-bg-dark border border-border px-4 py-3 text-text-primary placeholder:text-text-muted focus:outline-none focus:border-neon-cyan focus:ring-1 focus:ring-neon-cyan/50 disabled:opacity-50 disabled:cursor-not-allowed"
          />
        </div>
        {isProcessing ? (
          <Button variant="danger" onClick={onInterrupt}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z"
              />
            </svg>
            Stop
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={handleSubmit}
            disabled={!message.trim() || !isConnected}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
              />
            </svg>
            Send
          </Button>
        )}
      </div>
    </div>
  );
}
