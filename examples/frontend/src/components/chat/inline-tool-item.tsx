import { useState } from "react";
import type { ToolExecution } from "../../api/types";

interface InlineToolItemProps {
  tool: ToolExecution;
}

export function InlineToolItem({ tool }: InlineToolItemProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const isRunning = tool.status === "running";
  const isError = tool.status === "error";

  const statusColor = isRunning ? "text-neon-cyan" : isError ? "text-error" : "text-success";

  const statusBg = isRunning
    ? "bg-neon-cyan/10 border-neon-cyan/30"
    : isError
      ? "bg-error/10 border-error/30"
      : "bg-success/10 border-success/30";

  const formatResult = (result: unknown): string => {
    if (result === undefined || result === null) return "null";
    if (typeof result === "string") {
      // Truncate long strings
      return result.length > 200 ? `${result.slice(0, 200)}...` : result;
    }
    if (typeof result === "number" || typeof result === "boolean") {
      return JSON.stringify(result);
    }
    try {
      const json = JSON.stringify(result, null, 2);
      return json.length > 300 ? `${json.slice(0, 300)}...` : json;
    } catch {
      return "[Unable to display result]";
    }
  };

  return (
    <div className="flex justify-start my-2">
      <div className={`inline-tool-item ${statusBg} border rounded-lg`}>
        {/* Compact header - always visible */}
        <button
          type="button"
          onClick={() => {
            setIsExpanded(!isExpanded);
          }}
          className="flex items-center gap-2 px-3 py-1.5 w-full text-left hover:bg-white/5 transition-colors rounded-lg"
        >
          {/* Status indicator */}
          {isRunning ? (
            <span className="inline-tool-spinner" />
          ) : (
            <span className={`w-2 h-2 rounded-full ${isError ? "bg-error" : "bg-success"}`} />
          )}

          {/* Tool icon */}
          <svg
            className={`w-3.5 h-3.5 ${statusColor}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
            />
          </svg>

          {/* Tool name */}
          <span className="font-mono text-xs text-text-primary">{tool.tool}</span>

          {/* Duration badge */}
          {tool.durationMs !== undefined && (
            <span className="text-[10px] text-text-muted ml-1">
              {tool.durationMs < 1000
                ? `${String(tool.durationMs)}ms`
                : `${(tool.durationMs / 1000).toFixed(1)}s`}
            </span>
          )}

          {/* Status text for running */}
          {isRunning && (
            <span className="text-[10px] text-neon-cyan animate-pulse">running...</span>
          )}

          {/* Expand/collapse chevron */}
          <svg
            className={`w-3 h-3 text-text-muted ml-auto transition-transform ${isExpanded ? "rotate-180" : ""}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {/* Expanded details */}
        {isExpanded && (
          <div className="px-3 pb-3 pt-1 border-t border-border/50 space-y-2">
            {/* Input */}
            <div>
              <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">Input</div>
              <pre className="text-xs font-mono text-text-secondary bg-bg-dark rounded p-2 overflow-x-auto max-h-32">
                {JSON.stringify(tool.input, null, 2)}
              </pre>
            </div>

            {/* Result */}
            {tool.result !== undefined && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">
                  {isError ? "Error" : "Result"}
                </div>
                <pre
                  className={`text-xs font-mono rounded p-2 overflow-x-auto max-h-40 ${
                    isError ? "text-error bg-error/5" : "text-text-secondary bg-bg-dark"
                  }`}
                >
                  {formatResult(tool.result)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
