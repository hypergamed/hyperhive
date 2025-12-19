import { Streamdown } from "streamdown";

interface MarkdownContentProps {
  content: string;
  isStreaming?: boolean | undefined;
}

export function MarkdownContent({ content, isStreaming = false }: MarkdownContentProps) {
  if (!content) {
    return null;
  }

  return (
    <div className="markdown-content">
      <Streamdown className="prose-cyberpunk" shikiTheme={["github-dark", "github-dark"]}>
        {content}
      </Streamdown>
      {isStreaming && (
        <span className="inline-block w-2 h-4 bg-neon-cyan ml-0.5 animate-blink align-middle" />
      )}
    </div>
  );
}
