import { useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { Plus, GitBranch, Bot, Trash2, ArrowLeft } from "lucide-react";
import { useHiveContext } from "../context/hive-context";
import { useDroneContext } from "../context/drone-context";
import { useDrawerContext } from "../context/drawer-context";
import { GlassCard } from "../components/ui/glass-card";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { StatusIndicator } from "../components/ui/status-indicator";

/**
 * Hive detail page - shows worktrees and their associated drones/tasks.
 */
export function HiveDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    currentHive,
    setCurrentHiveId,
    worktrees,
    worktreesLoading,
    setShowCreateWorktreeModal,
    removeHive,
    refreshWorktrees,
  } = useHiveContext();
  const { getDrone } = useDroneContext();
  const { openDrawer } = useDrawerContext();

  // Set current hive when page loads
  useEffect(() => {
    if (id) {
      setCurrentHiveId(id);
    }
    return () => {
      setCurrentHiveId(null);
    };
  }, [id, setCurrentHiveId]);

  // Refresh worktrees when hive changes
  useEffect(() => {
    if (id) {
      void refreshWorktrees();
    }
  }, [id, refreshWorktrees]);

  const handleRemoveHive = async () => {
    if (!id) return;
    if (confirm("Are you sure you want to remove this hive? All worktrees will be cleaned up.")) {
      await removeHive(id);
      void navigate("/hives");
    }
  };

  if (!currentHive) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-lg font-medium text-[var(--color-text-primary)] mb-2">
            Hive not found
          </h2>
          <p className="text-sm text-[var(--color-text-secondary)] mb-4">
            The hive you're looking for doesn't exist.
          </p>
          <Link to="/hives">
            <Button variant="secondary">
              <ArrowLeft className="w-4 h-4" />
              Back to Hives
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  // Sort worktrees: in-use with awaiting input first
  const sortedWorktrees = [...worktrees].sort((a, b) => {
    // Get drone status for each worktree
    const droneA = a.droneId ? getDrone(a.droneId) : null;
    const droneB = b.droneId ? getDrone(b.droneId) : null;

    // Awaiting input first
    const aAwaiting = droneA?.status === "awaiting_input" ? 0 : 1;
    const bAwaiting = droneB?.status === "awaiting_input" ? 0 : 1;
    if (aAwaiting !== bAwaiting) return aAwaiting - bAwaiting;

    // Then by status
    const statusOrder: Record<string, number> = {
      "in-use": 0,
      ready: 1,
      creating: 2,
      removing: 3,
      error: 4,
    };
    return (statusOrder[a.status] ?? 5) - (statusOrder[b.status] ?? 5);
  });

  return (
    <div className="h-full overflow-y-auto p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-4">
          <Link
            to="/hives"
            className="p-2 hover:bg-[var(--color-bg-hover)] rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-[var(--color-text-muted)]" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-[var(--color-neon-cyan)]" />
              <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">
                {currentHive.name ?? currentHive.id}
              </h1>
            </div>
            <p className="text-sm text-[var(--color-text-secondary)] mt-1">
              {currentHive.repositories.length} repositor
              {currentHive.repositories.length === 1 ? "y" : "ies"} &bull;{" "}
              {currentHive.activeWorktreeCount} active worktree
              {currentHive.activeWorktreeCount === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => {
              setShowCreateWorktreeModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            New Worktree
          </Button>
          <Button variant="danger" onClick={() => void handleRemoveHive()}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Loading state */}
      {worktreesLoading && worktrees.length === 0 && (
        <div className="flex items-center justify-center h-64 text-[var(--color-text-muted)]">
          Loading worktrees...
        </div>
      )}

      {/* Empty state */}
      {!worktreesLoading && worktrees.length === 0 && (
        <div className="flex flex-col items-center justify-center h-64 text-center">
          <div className="w-16 h-16 mb-4 flex items-center justify-center rounded-full bg-[var(--color-bg-elevated)]">
            <GitBranch className="w-8 h-8 text-[var(--color-text-muted)]" />
          </div>
          <h3 className="text-lg font-medium text-[var(--color-text-primary)] mb-2">
            No worktrees
          </h3>
          <p className="text-sm text-[var(--color-text-secondary)] mb-4 max-w-md">
            Create a worktree to start working with drones in an isolated Git environment.
          </p>
          <Button
            onClick={() => {
              setShowCreateWorktreeModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Create Worktree
          </Button>
        </div>
      )}

      {/* Worktree list */}
      {sortedWorktrees.length > 0 && (
        <div className="space-y-4">
          {sortedWorktrees.map((worktree) => {
            const drone = worktree.droneId ? getDrone(worktree.droneId) : null;
            const isAwaiting = drone?.status === "awaiting_input";

            return (
              <GlassCard
                key={worktree.id}
                hover
                awaiting={isAwaiting}
                className="cursor-pointer"
                onClick={() => {
                  openDrawer("worktree", worktree.id);
                }}
              >
                <GlassCard.Content>
                  <div className="flex items-start justify-between">
                    {/* Left side - worktree info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 mb-2">
                        <StatusIndicator
                          status={worktree.status}
                          size="md"
                          pulse={worktree.status === "creating"}
                        />
                        <h3 className="font-medium text-[var(--color-text-primary)] truncate">
                          {worktree.branch}
                        </h3>
                        <Badge
                          variant={
                            worktree.status === "ready"
                              ? "success"
                              : worktree.status === "in-use"
                                ? "cyan"
                                : worktree.status === "error"
                                  ? "error"
                                  : "default"
                          }
                          size="sm"
                        >
                          {worktree.status}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-4 text-sm text-[var(--color-text-secondary)]">
                        <span>{worktree.repositoryName}</span>
                        <span className="font-mono text-xs text-[var(--color-text-muted)] truncate">
                          {worktree.path}
                        </span>
                      </div>
                    </div>

                    {/* Right side - drone info */}
                    {drone && (
                      <div className="flex items-center gap-3 ml-4">
                        <div className="text-right">
                          <div className="flex items-center gap-2 justify-end">
                            <Bot className="w-4 h-4 text-[var(--color-text-muted)]" />
                            <span className="text-sm font-mono text-[var(--color-text-secondary)]">
                              {drone.id.slice(0, 8)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 justify-end mt-1">
                            <StatusIndicator status={drone.status} size="xs" pulse={isAwaiting} />
                            <span
                              className={`text-xs ${isAwaiting ? "text-[var(--color-awaiting)]" : "text-[var(--color-text-muted)]"}`}
                            >
                              {drone.status.replace("_", " ")}
                            </span>
                          </div>
                        </div>
                        <Link
                          to={`/drone/${drone.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                          className="p-2 hover:bg-[var(--color-bg-hover)] rounded-lg transition-colors"
                        >
                          <Bot className="w-5 h-5 text-[var(--color-neon-cyan)]" />
                        </Link>
                      </div>
                    )}
                  </div>
                </GlassCard.Content>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
