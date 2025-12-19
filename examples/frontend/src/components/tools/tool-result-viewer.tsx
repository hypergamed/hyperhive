import { CodeBlock } from "../ui/code-block";
import { formatJson } from "../../utils/format";

interface ToolResultViewerProps {
  result: unknown;
  isError?: boolean;
  maxHeight?: string;
}

export function ToolResultViewer({
  result,
  isError = false,
  maxHeight = "300px",
}: ToolResultViewerProps) {
  const formattedResult = typeof result === "string" ? result : formatJson(result);

  return (
    <div
      className={`rounded-lg border ${isError ? "border-error/30 bg-error/5" : "border-border"}`}
    >
      <CodeBlock code={formattedResult} maxHeight={maxHeight} />
    </div>
  );
}
