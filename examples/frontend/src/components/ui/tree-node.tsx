import { type ReactNode, type HTMLAttributes, useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";

export interface TreeNodeProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  /** The label/content of the node */
  label: ReactNode;
  /** Optional icon to show before the label */
  icon?: ReactNode;
  /** Nesting depth (0-3) for background coloring */
  depth?: 0 | 1 | 2 | 3;
  /** Whether this node is currently selected */
  selected?: boolean;
  /** Whether this node is expandable */
  expandable?: boolean;
  /** Whether the node is expanded (controlled) */
  expanded?: boolean;
  /** Callback when expand state changes */
  onExpandChange?: (expanded: boolean) => void;
  /** Children nodes to render when expanded */
  children?: ReactNode;
  /** Optional badge/indicator to show after the label */
  badge?: ReactNode;
  /** Click handler for the node itself (not expand) */
  onSelect?: () => void;
}

/**
 * Sidebar tree item with depth coloring and expand/collapse support.
 *
 * @example
 * ```tsx
 * <TreeNode label="Hive 1" icon={<HiveIcon />} depth={0} expandable expanded>
 *   <TreeNode label="Worktree A" depth={1} />
 *   <TreeNode label="Worktree B" depth={1} />
 * </TreeNode>
 * ```
 */
export function TreeNode({
  label,
  icon,
  depth = 0,
  selected = false,
  expandable = false,
  expanded: controlledExpanded,
  onExpandChange,
  children,
  badge,
  onSelect,
  className = "",
  ...props
}: TreeNodeProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = controlledExpanded ?? internalExpanded;

  const handleToggleExpand = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newExpanded = !isExpanded;
    if (onExpandChange) {
      onExpandChange(newExpanded);
    } else {
      setInternalExpanded(newExpanded);
    }
  };

  const depthClasses: Record<0 | 1 | 2 | 3, string> = {
    0: "sidebar-depth-0",
    1: "sidebar-depth-1",
    2: "sidebar-depth-2",
    3: "sidebar-depth-3",
  };

  const paddingLeft = `${String(depth * 12 + 8)}px`;

  return (
    <div className={className} {...props}>
      <div
        className={`
          flex items-center gap-2 py-2 px-2 cursor-pointer
          transition-colors duration-150
          ${depthClasses[depth]}
          ${selected ? "bg-[var(--color-bg-hover)] border-l-2 border-[var(--color-neon-cyan)]" : "border-l-2 border-transparent"}
          hover:bg-[var(--color-bg-hover)]
        `}
        style={{ paddingLeft }}
        onClick={onSelect}
        role="treeitem"
        aria-selected={selected}
        aria-expanded={expandable ? isExpanded : undefined}
      >
        {/* Expand/collapse chevron */}
        {expandable && (
          <button
            className="p-0.5 hover:bg-[var(--color-bg-elevated)] rounded transition-colors"
            onClick={handleToggleExpand}
            aria-label={isExpanded ? "Collapse" : "Expand"}
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
            )}
          </button>
        )}

        {/* Spacer if not expandable but sibling nodes are */}
        {!expandable && depth > 0 && <div className="w-4" />}

        {/* Icon */}
        {icon && <span className="flex-shrink-0 text-[var(--color-text-secondary)]">{icon}</span>}

        {/* Label */}
        <span
          className={`
            flex-1 truncate text-sm
            ${selected ? "text-[var(--color-text-primary)] font-medium" : "text-[var(--color-text-secondary)]"}
          `}
        >
          {label}
        </span>

        {/* Badge */}
        {badge && <span className="flex-shrink-0">{badge}</span>}
      </div>

      {/* Children */}
      {expandable && isExpanded && children && <div role="group">{children}</div>}
    </div>
  );
}
