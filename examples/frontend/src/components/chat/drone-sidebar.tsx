import { X, GitBranch, FolderGit, Trash2, AlertTriangle } from "lucide-react";
import type { DroneInfo } from "../../api/types";
import { StatusIndicator, getStatusLabel } from "../ui/status-indicator";
import { InfoRow } from "../ui/info-row";
import { Button } from "../ui/button";

interface DroneSidebarProps {
  /** Drone information to display */
  drone: DroneInfo;
  /** Callback when close button is clicked */
  onClose: () => void;
  /** Callback to clear chat history */
  onClearHistory: () => void;
  /** Callback to retire the drone */
  onRetire: () => void;
}

/**
 * Sidebar panel for displaying drone details and actions.
 * Slides in from the right side of the chat page.
 */
export function DroneSidebar({ drone, onClose, onClearHistory, onRetire }: DroneSidebarProps) {
  const handleClearHistory = () => {
    if (
      confirm("Are you sure you want to clear the chat history? This only clears the local view.")
    ) {
      onClearHistory();
    }
  };

  const handleRetire = () => {
    if (confirm("Are you sure you want to retire this drone? This action cannot be undone.")) {
      onRetire();
    }
  };

  return (
    <aside className="w-80 h-full flex flex-col glass-panel border-l border-[var(--color-border)]">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-[var(--color-border)]">
        <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">Drone Details</h3>
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-[var(--color-bg-hover)] rounded transition-colors"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4 text-[var(--color-text-muted)]" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {/* Status Section */}
        <div className="flex items-center gap-2">
          <StatusIndicator status={drone.status} />
          <span className="text-sm text-[var(--color-text-primary)]">
            {getStatusLabel(drone.status)}
          </span>
        </div>

        {/* Basic Info Section */}
        <div className="space-y-3">
          <h4 className="text-xs font-medium text-[var(--color-text-muted)] uppercase tracking-wider">
            Information
          </h4>
          <div className="space-y-3">
            <InfoRow label="ID" value={drone.id} mono />
            <InfoRow label="Working Directory" value={drone.cwd} mono />
            {drone.sessionId && <InfoRow label="Session ID" value={drone.sessionId} mono />}
            <InfoRow label="Created" value={new Date(drone.createdAt).toLocaleString()} />
          </div>
        </div>

        {/* Related Entities Section */}
        {(drone.hiveId ?? drone.worktreeId) && (
          <div className="space-y-3">
            <h4 className="text-xs font-medium text-[var(--color-text-muted)] uppercase tracking-wider">
              Related
            </h4>
            <div className="space-y-2">
              {drone.hiveId && (
                <div className="flex items-center gap-2 p-2 rounded-lg bg-[var(--color-bg-elevated)]/50 hover:bg-[var(--color-bg-hover)] transition-colors">
                  <GitBranch className="w-4 h-4 text-[var(--color-neon-cyan)]" />
                  <div className="flex-1 min-w-0">
                    <InfoRow
                      label="Hive"
                      value={drone.hiveId}
                      mono
                      link={`/hive/${drone.hiveId}`}
                    />
                  </div>
                </div>
              )}
              {drone.worktreeId && (
                <div className="flex items-center gap-2 p-2 rounded-lg bg-[var(--color-bg-elevated)]/50">
                  <FolderGit className="w-4 h-4 text-[var(--color-text-muted)]" />
                  <div className="flex-1 min-w-0">
                    <InfoRow label="Worktree" value={drone.worktreeId} mono />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Prompt Section */}
        {drone.prompt && (
          <div className="space-y-2">
            <h4 className="text-xs font-medium text-[var(--color-text-muted)] uppercase tracking-wider">
              Initial Prompt
            </h4>
            <div className="p-3 rounded-lg bg-[var(--color-bg-elevated)]/50 border border-[var(--color-border)]">
              <p className="text-sm text-[var(--color-text-primary)] line-clamp-4">
                {drone.prompt}
              </p>
            </div>
          </div>
        )}

        {/* Metadata Section */}
        {Object.keys(drone.metadata).length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-medium text-[var(--color-text-muted)] uppercase tracking-wider">
              Metadata
            </h4>
            <div className="p-3 rounded-lg bg-[var(--color-bg-elevated)]/50 border border-[var(--color-border)]">
              <pre className="text-xs text-[var(--color-text-secondary)] font-mono overflow-x-auto">
                {JSON.stringify(drone.metadata, null, 2)}
              </pre>
            </div>
          </div>
        )}

        {/* Danger Zone */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--color-error)]" />
            <h4 className="text-xs font-medium text-[var(--color-error)] uppercase tracking-wider">
              Danger Zone
            </h4>
          </div>
          <div className="p-3 rounded-lg bg-[var(--color-error)]/5 border border-[var(--color-error)]/20 space-y-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
              onClick={handleClearHistory}
            >
              <Trash2 className="w-4 h-4 mr-2" />
              Clear Chat History
            </Button>
            <Button variant="danger" size="sm" className="w-full" onClick={handleRetire}>
              <Trash2 className="w-4 h-4 mr-2" />
              Retire Drone
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}
