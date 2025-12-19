import { type ReactNode, useState, type HTMLAttributes } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";

export interface ExpandableRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** The always-visible header content */
  header: ReactNode;
  /** The expandable content */
  children: ReactNode;
  /** Whether the row is expanded (controlled) */
  expanded?: boolean;
  /** Callback when expand state changes */
  onExpandChange?: (expanded: boolean) => void;
  /** Whether to show the expand chevron */
  showChevron?: boolean;
  /** Additional classes for the header row */
  headerClassName?: string;
  /** Additional classes for the content area */
  contentClassName?: string;
  /** Whether clicking the header toggles expansion */
  clickToExpand?: boolean;
}

/**
 * Collapsible content row with header and expandable body.
 *
 * @example
 * ```tsx
 * <ExpandableRow
 *   header={<TaskRowHeader task={task} />}
 *   expanded={isExpanded}
 *   onExpandChange={setIsExpanded}
 * >
 *   <TaskRowExpanded task={task} />
 * </ExpandableRow>
 * ```
 */
export function ExpandableRow({
  header,
  children,
  expanded: controlledExpanded,
  onExpandChange,
  showChevron = true,
  headerClassName = "",
  contentClassName = "",
  clickToExpand = true,
  className = "",
  ...props
}: ExpandableRowProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = controlledExpanded ?? internalExpanded;

  const handleToggle = () => {
    const newExpanded = !isExpanded;
    if (onExpandChange) {
      onExpandChange(newExpanded);
    } else {
      setInternalExpanded(newExpanded);
    }
  };

  return (
    <div
      className={`border-b border-[var(--color-border)] last:border-b-0 ${className}`}
      {...props}
    >
      {/* Header row */}
      <div
        className={`
          flex items-center gap-3 py-3 px-4
          ${clickToExpand ? "cursor-pointer hover:bg-[var(--color-bg-hover)]" : ""}
          transition-colors duration-150
          ${headerClassName}
        `}
        onClick={clickToExpand ? handleToggle : undefined}
        role="button"
        aria-expanded={isExpanded}
      >
        {/* Chevron */}
        {showChevron && (
          <button
            className="p-1 hover:bg-[var(--color-bg-elevated)] rounded transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              handleToggle();
            }}
            aria-label={isExpanded ? "Collapse" : "Expand"}
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 text-[var(--color-text-muted)]" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[var(--color-text-muted)]" />
            )}
          </button>
        )}

        {/* Header content */}
        <div className="flex-1 min-w-0">{header}</div>
      </div>

      {/* Expandable content */}
      {isExpanded && (
        <div
          className={`
            bg-[var(--color-bg-dark)]/50
            border-t border-[var(--color-border)]
            ${contentClassName}
          `}
        >
          {children}
        </div>
      )}
    </div>
  );
}
