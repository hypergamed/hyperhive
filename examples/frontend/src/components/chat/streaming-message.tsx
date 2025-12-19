import { LoadingDots } from "../ui/spinner";

interface StreamingMessageProps {
  content: string;
}

export function StreamingMessage({ content }: StreamingMessageProps) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[80%] bg-bg-surface border border-border rounded-xl px-4 py-3">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs font-medium text-neon-magenta">Assistant</span>
          <LoadingDots />
        </div>
        <div className="text-text-primary whitespace-pre-wrap break-words">
          {content}
          <span className="inline-block w-2 h-4 bg-neon-cyan ml-0.5 animate-blink" />
        </div>
      </div>
    </div>
  );
}
