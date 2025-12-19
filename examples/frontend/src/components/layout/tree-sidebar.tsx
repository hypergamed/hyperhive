import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Hexagon,
  GitBranch,
  ListTodo,
  History,
  Bot,
  Plus,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useHiveContext } from "../../context/hive-context";
import { useDroneContext } from "../../context/drone-context";
import { StatusIndicator } from "../ui/status-indicator";
import { Badge } from "../ui/badge";
import { IconButton } from "../ui/icon-button";

/**
 * Tree-based sidebar navigation with hive-centric hierarchy.
 *
 * Structure:
 * - Dashboard
 * - Hives
 *   - Hive 1
 *     - Worktree A
 *     - Worktree B
 *   - Hive 2
 * - Queue
 * - Standalone Drones
 *   - Drone 1
 *   - Drone 2
 * - History
 */
export function TreeSidebar() {
  const location = useLocation();
  const { hives, loading: hivesLoading, setCurrentHiveId, setShowRegisterModal } = useHiveContext();
  const { sortedDrones, awaitingCount } = useDroneContext();

  const [expandedHives, setExpandedHives] = useState<Set<string>>(new Set());
  const [showStandaloneDrones, setShowStandaloneDrones] = useState(true);

  // Filter standalone drones (not associated with a worktree/hive)
  // For now, all drones are considered standalone until worktree integration
  const standaloneDrones = sortedDrones;

  const toggleHive = (hiveId: string) => {
    setExpandedHives((prev) => {
      const next = new Set(prev);
      if (next.has(hiveId)) {
        next.delete(hiveId);
      } else {
        next.add(hiveId);
      }
      return next;
    });
  };

  const isActive = (path: string) => location.pathname === path;
  const isHiveActive = (hiveId: string) =>
    location.pathname === `/hives/${hiveId}` || location.pathname.startsWith(`/hives/${hiveId}/`);

  return (
    <aside className="w-60 h-full flex flex-col glass-panel border-r border-[var(--color-border)]">
      {/* Logo/Brand */}
      <div className="p-4 border-b border-[var(--color-border)]">
        <Link to="/" className="flex items-center gap-2 text-lg font-semibold">
          <Hexagon className="w-6 h-6 text-[var(--color-neon-cyan)]" />
          <span className="glow-text-cyan">Hyperhive</span>
        </Link>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-2">
        {/* Dashboard */}
        <NavItem
          to="/"
          icon={<Hexagon className="w-4 h-4" />}
          label="Dashboard"
          active={isActive("/")}
          depth={0}
        />

        {/* Hives Section */}
        <SectionHeader
          label="Hives"
          icon={<GitBranch className="w-4 h-4" />}
          to="/hives"
          action={
            <IconButton
              icon={<Plus className="w-3.5 h-3.5" />}
              size="xs"
              label="Register new hive"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setShowRegisterModal(true);
              }}
            />
          }
        />

        {hivesLoading ? (
          <div className="px-4 py-2 text-xs text-[var(--color-text-muted)]">Loading...</div>
        ) : hives.length === 0 ? (
          <div className="px-4 py-2 text-xs text-[var(--color-text-muted)]">
            No hives registered
          </div>
        ) : (
          hives.map((hive) => (
            <div key={hive.id}>
              <NavItem
                to={`/hives/${hive.id}`}
                icon={<GitBranch className="w-4 h-4" />}
                label={hive.name ?? hive.id}
                active={isHiveActive(hive.id)}
                depth={1}
                expandable
                expanded={expandedHives.has(hive.id)}
                onToggle={() => {
                  toggleHive(hive.id);
                }}
                onClick={() => {
                  setCurrentHiveId(hive.id);
                }}
                badge={
                  hive.activeWorktreeCount > 0 ? (
                    <span className="text-xs text-[var(--color-text-muted)]">
                      {hive.activeWorktreeCount}
                    </span>
                  ) : undefined
                }
              />
              {/* Worktrees would go here if expanded */}
            </div>
          ))
        )}

        {/* Queue */}
        <NavItem
          to="/queue"
          icon={<ListTodo className="w-4 h-4" />}
          label="Queue"
          active={isActive("/queue")}
          depth={0}
        />

        {/* Standalone Drones Section */}
        <SectionHeader
          label="Drones"
          icon={<Bot className="w-4 h-4" />}
          expandable
          expanded={showStandaloneDrones}
          onToggle={() => {
            setShowStandaloneDrones(!showStandaloneDrones);
          }}
          badge={
            awaitingCount > 0 ? (
              <Badge variant="awaiting" size="sm" dot>
                {awaitingCount}
              </Badge>
            ) : undefined
          }
        />

        {showStandaloneDrones &&
          (standaloneDrones.length === 0 ? (
            <div className="px-4 py-2 text-xs text-[var(--color-text-muted)]">No active drones</div>
          ) : (
            standaloneDrones.map((drone) => (
              <NavItem
                key={drone.id}
                to={`/drone/${drone.id}`}
                icon={<StatusIndicator status={drone.status} size="xs" />}
                label={drone.id.slice(0, 8)}
                active={location.pathname === `/drone/${drone.id}`}
                depth={1}
                badge={
                  drone.status === "awaiting_input" ? (
                    <Badge variant="awaiting" size="sm">
                      Input
                    </Badge>
                  ) : undefined
                }
              />
            ))
          ))}

        {/* History */}
        <NavItem
          to="/history"
          icon={<History className="w-4 h-4" />}
          label="History"
          active={isActive("/history")}
          depth={0}
        />
      </nav>
    </aside>
  );
}

interface NavItemProps {
  to: string;
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  depth?: 0 | 1 | 2;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  onClick?: () => void;
  badge?: React.ReactNode;
}

function NavItem({
  to,
  icon,
  label,
  active = false,
  depth = 0,
  expandable = false,
  expanded = false,
  onToggle,
  onClick,
  badge,
}: NavItemProps) {
  const depthClasses = {
    0: "sidebar-depth-0",
    1: "sidebar-depth-1",
    2: "sidebar-depth-2",
  };

  const paddingLeft = `${String(depth * 12 + 12)}px`;

  const handleClick = () => {
    onClick?.();
    if (expandable && onToggle) {
      // Don't navigate if clicking on expand area
    }
  };

  return (
    <Link
      to={to}
      className={`
        flex items-center gap-2 py-2 px-3 text-sm
        transition-colors duration-150
        ${depthClasses[depth]}
        ${active ? "bg-[var(--color-bg-hover)] border-l-2 border-[var(--color-neon-cyan)] text-[var(--color-text-primary)] font-medium" : "border-l-2 border-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]"}
      `}
      style={{ paddingLeft }}
      onClick={handleClick}
    >
      {expandable && (
        <button
          className="p-0.5 hover:bg-[var(--color-bg-elevated)] rounded transition-colors"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggle?.();
          }}
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
          )}
        </button>
      )}

      <span className="flex-shrink-0">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {badge}
    </Link>
  );
}

interface SectionHeaderProps {
  label: string;
  icon: React.ReactNode;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  action?: React.ReactNode;
  badge?: React.ReactNode;
  to?: string;
}

function SectionHeader({
  label,
  icon,
  expandable = false,
  expanded = false,
  onToggle,
  action,
  badge,
  to,
}: SectionHeaderProps) {
  const content = (
    <>
      {expandable && (
        <button className="p-0.5 cursor-pointer">
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>
      )}
      <span className="flex-shrink-0">{icon}</span>
      <span className="flex-1">{label}</span>
      {badge}
      {action}
    </>
  );

  const className = `
    flex items-center gap-2 px-3 py-2 mt-4 mb-1
    text-xs font-semibold uppercase tracking-wider
    text-[var(--color-text-muted)]
    ${expandable || to ? "cursor-pointer hover:text-[var(--color-text-secondary)]" : ""}
  `;

  if (to) {
    return (
      <Link to={to} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <div className={className} onClick={expandable ? onToggle : undefined}>
      {content}
    </div>
  );
}
