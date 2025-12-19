import { useState } from "react";
import type { HistoryItem } from "../../api/types";
import { Badge } from "../ui/badge";
import { CodeBlock } from "../ui/code-block";
import { formatDuration, formatRelativeTime, formatTime, truncate } from "../../utils/format";

interface HistoryLogTableProps {
  items: HistoryItem[];
  loading: boolean;
}

export function HistoryLogTable({ items, loading }: HistoryLogTableProps) {
  return (
    <div className="bg-bg-surface border border-border rounded-lg overflow-hidden">
      <table className="w-full">
        <thead className="bg-bg-elevated border-b border-border">
          <tr>
            <th className="w-8 px-4 py-3"></th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-text-muted uppercase">
              Drone
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-text-muted uppercase">
              Type
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-text-muted uppercase">
              Tool
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-text-muted uppercase">
              Status
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-text-muted uppercase">
              Duration
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold text-text-muted uppercase">
              Time
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <HistoryLogRow key={item.id} item={item} />
          ))}
        </tbody>
      </table>
      {items.length === 0 && !loading && (
        <div className="px-4 py-8 text-center text-text-muted">No history items found</div>
      )}
      {loading && items.length > 0 && (
        <div className="px-4 py-2 bg-bg-elevated text-xs text-text-muted text-center">
          Refreshing...
        </div>
      )}
    </div>
  );
}

interface HistoryLogRowProps {
  item: HistoryItem;
}

const typeConfig = {
  user: { variant: "default" as const, label: "User" },
  assistant: { variant: "cyan" as const, label: "Assistant" },
  tool: { variant: "magenta" as const, label: "Tool" },
  tool_input: { variant: "info" as const, label: "Input" },
};

const statusConfig = {
  running: { variant: "warning" as const, label: "Running" },
  success: { variant: "success" as const, label: "Success" },
  error: { variant: "error" as const, label: "Error" },
  pending: { variant: "warning" as const, label: "Pending" },
  responded: { variant: "success" as const, label: "Responded" },
  skipped: { variant: "default" as const, label: "Skipped" },
  timeout: { variant: "error" as const, label: "Timeout" },
};

function HistoryLogRow({ item }: HistoryLogRowProps) {
  const [expanded, setExpanded] = useState(false);

  const isToolOrInput = item.type === "tool" || item.type === "tool_input";

  return (
    <>
      <tr
        className="border-b border-border hover:bg-bg-hover transition-colors cursor-pointer"
        onClick={() => {
          setExpanded(!expanded);
        }}
      >
        {/* Expand toggle */}
        <td className="px-4 py-3">
          <svg
            className={`w-4 h-4 text-text-muted transition-transform ${expanded ? "rotate-90" : ""}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </td>

        {/* Drone ID */}
        <td className="px-4 py-3 font-mono text-sm text-text-primary">
          {truncate(item.droneId, 12)}
        </td>

        {/* Type */}
        <td className="px-4 py-3">
          <Badge variant={typeConfig[item.type].variant} size="sm">
            {typeConfig[item.type].label}
          </Badge>
        </td>

        {/* Tool Name */}
        <td className="px-4 py-3 font-mono text-sm text-neon-cyan">
          {isToolOrInput ? item.tool : "-"}
        </td>

        {/* Status */}
        <td className="px-4 py-3">
          {isToolOrInput ? (
            <Badge variant={statusConfig[item.status].variant} size="sm" dot>
              {statusConfig[item.status].label}
            </Badge>
          ) : (
            <span className="text-text-muted">-</span>
          )}
        </td>

        {/* Duration */}
        <td className="px-4 py-3 text-sm text-text-secondary">
          {isToolOrInput && item.durationMs !== undefined ? formatDuration(item.durationMs) : "-"}
        </td>

        {/* Timestamp */}
        <td className="px-4 py-3 text-sm text-text-muted" title={formatTime(item.timestamp)}>
          {formatRelativeTime(item.timestamp)}
        </td>
      </tr>

      {/* Expanded content */}
      {expanded && (
        <tr className="bg-bg-dark">
          <td colSpan={7} className="px-4 py-4">
            <HistoryItemDetails item={item} />
          </td>
        </tr>
      )}
    </>
  );
}

interface HistoryItemDetailsProps {
  item: HistoryItem;
}

function HistoryItemDetails({ item }: HistoryItemDetailsProps) {
  if (item.type === "user" || item.type === "assistant") {
    return (
      <div>
        <h4 className="text-xs font-medium text-text-muted uppercase mb-2">Content</h4>
        <div className="bg-bg-surface rounded-lg p-3 text-sm text-text-primary whitespace-pre-wrap max-h-64 overflow-auto">
          {item.content}
        </div>
      </div>
    );
  }

  // Tool execution - item is narrowed to ToolExecutionItem after the type check above
  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-xs font-medium text-text-muted uppercase mb-2">Input</h4>
        <CodeBlock code={JSON.stringify(item.input, null, 2)} maxHeight="150px" />
      </div>
      {item.result !== undefined && (
        <div>
          <h4 className="text-xs font-medium text-text-muted uppercase mb-2">
            {item.status === "error" ? "Error" : "Result"}
          </h4>
          <CodeBlock
            code={
              typeof item.result === "string" ? item.result : JSON.stringify(item.result, null, 2)
            }
            maxHeight="200px"
          />
        </div>
      )}
    </div>
  );
}
