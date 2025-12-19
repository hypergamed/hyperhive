import { useState } from "react";
import type { ToolExecution } from "../../api/types";
import { Badge } from "../ui/badge";
import { CodeBlock } from "../ui/code-block";
import { Spinner } from "../ui/spinner";
import { formatDuration, formatJson } from "../../utils/format";

interface ToolCardProps {
  tool: ToolExecution;
}

export function ToolCard({ tool }: ToolCardProps) {
  const [expanded, setExpanded] = useState(false);

  const statusConfig = {
    running: { variant: "warning" as const, label: "Running" },
    success: { variant: "success" as const, label: "Success" },
    error: { variant: "error" as const, label: "Error" },
  };

  const config = statusConfig[tool.status];

  return (
    <div className="bg-bg-dark border border-border rounded-lg overflow-hidden">
      {/* Header */}
      <button
        onClick={() => {
          setExpanded(!expanded);
        }}
        className="w-full flex items-center justify-between p-3 hover:bg-bg-hover transition-colors"
      >
        <div className="flex items-center gap-3">
          {tool.status === "running" ? (
            <Spinner size="sm" />
          ) : (
            <div
              className={`w-2 h-2 rounded-full ${
                tool.status === "success" ? "bg-success" : "bg-error"
              }`}
            />
          )}
          <span className="font-mono text-sm text-neon-cyan">{tool.tool}</span>
        </div>
        <div className="flex items-center gap-2">
          {tool.durationMs !== undefined && (
            <span className="text-xs text-text-muted">{formatDuration(tool.durationMs)}</span>
          )}
          <Badge variant={config.variant} size="sm">
            {config.label}
          </Badge>
          <svg
            className={`w-4 h-4 text-text-muted transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>

      {/* Expanded Content */}
      {expanded && (
        <div className="border-t border-border p-3 space-y-3">
          {/* Input */}
          <div>
            <h4 className="text-xs font-medium text-text-muted uppercase mb-2">Input</h4>
            <CodeBlock code={formatJson(tool.input)} maxHeight="150px" />
          </div>

          {/* Result */}
          {tool.result !== undefined && (
            <div>
              <h4 className="text-xs font-medium text-text-muted uppercase mb-2">Result</h4>
              <CodeBlock
                code={typeof tool.result === "string" ? tool.result : formatJson(tool.result)}
                maxHeight="200px"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
