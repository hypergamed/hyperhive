import { Plus, ListTodo, Clock, Loader2, CheckCircle, XCircle, AlertCircle } from "lucide-react";
import { useQueueContext } from "../context/queue-context";
import { useDrawerContext } from "../context/drawer-context";
import { GlassCard } from "../components/ui/glass-card";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { StatusIndicator } from "../components/ui/status-indicator";
import { ExpandableRow } from "../components/ui/expandable-row";

/**
 * Queue page - shows global task queue with filtering.
 */
export function QueuePage() {
  const {
    tasks,
    loading,
    error,
    queueInfo,
    pendingTasks,
    processingTasks,
    completedTasks,
    failedTasks,
    setShowEnqueueModal,
  } = useQueueContext();
  const { openDrawer } = useDrawerContext();

  return (
    <div className="h-full overflow-y-auto p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">Task Queue</h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-1">
            Manage and monitor queued tasks
          </p>
        </div>
        <Button
          onClick={() => {
            setShowEnqueueModal(true);
          }}
        >
          <Plus className="w-4 h-4" />
          Enqueue Task
        </Button>
      </div>

      {/* Stats cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard
          icon={<Clock className="w-5 h-5" />}
          label="Pending"
          value={queueInfo?.pendingCount ?? pendingTasks.length}
          color="default"
        />
        <StatCard
          icon={<Loader2 className="w-5 h-5 animate-spin" />}
          label="Processing"
          value={queueInfo?.processingCount ?? processingTasks.length}
          color="cyan"
        />
        <StatCard
          icon={<CheckCircle className="w-5 h-5" />}
          label="Completed"
          value={queueInfo?.completedCount ?? completedTasks.length}
          color="success"
        />
        <StatCard
          icon={<XCircle className="w-5 h-5" />}
          label="Failed"
          value={queueInfo?.failedCount ?? failedTasks.length}
          color="error"
        />
      </div>

      {/* Error state */}
      {error && (
        <div className="flex items-center gap-3 p-4 mb-6 bg-[var(--color-error)]/10 border border-[var(--color-error)]/30 rounded-lg">
          <AlertCircle className="w-5 h-5 text-[var(--color-error)]" />
          <span className="text-sm text-[var(--color-error)]">{error}</span>
        </div>
      )}

      {/* Loading state */}
      {loading && tasks.length === 0 && (
        <div className="flex items-center justify-center h-64 text-[var(--color-text-muted)]">
          Loading tasks...
        </div>
      )}

      {/* Empty state */}
      {!loading && tasks.length === 0 && (
        <div className="flex flex-col items-center justify-center h-64 text-center">
          <div className="w-16 h-16 mb-4 flex items-center justify-center rounded-full bg-[var(--color-bg-elevated)]">
            <ListTodo className="w-8 h-8 text-[var(--color-text-muted)]" />
          </div>
          <h3 className="text-lg font-medium text-[var(--color-text-primary)] mb-2">
            Queue is empty
          </h3>
          <p className="text-sm text-[var(--color-text-secondary)] mb-4 max-w-md">
            Enqueue tasks to have them processed automatically by drones.
          </p>
          <Button
            onClick={() => {
              setShowEnqueueModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Enqueue First Task
          </Button>
        </div>
      )}

      {/* Task list */}
      {tasks.length > 0 && (
        <GlassCard>
          <GlassCard.Header>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[var(--color-text-primary)]">
                All Tasks ({tasks.length})
              </h2>
            </div>
          </GlassCard.Header>

          <div className="divide-y divide-[var(--color-border)]">
            {tasks.map((task) => (
              <ExpandableRow
                key={task.id}
                header={
                  <div className="flex items-center gap-4 w-full">
                    {/* Status */}
                    <StatusIndicator
                      status={task.status}
                      size="md"
                      pulse={task.status === "processing"}
                    />

                    {/* Task info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                          {task.prompt.slice(0, 60)}
                          {task.prompt.length > 60 ? "..." : ""}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 mt-0.5 text-xs text-[var(--color-text-muted)]">
                        <span>{task.hiveId}</span>
                        <span>&bull;</span>
                        <span>{task.repositoryName}</span>
                      </div>
                    </div>

                    {/* Status badge */}
                    <Badge
                      variant={
                        task.status === "completed"
                          ? "success"
                          : task.status === "processing"
                            ? "cyan"
                            : task.status === "failed"
                              ? "error"
                              : task.status === "cancelled"
                                ? "warning"
                                : "default"
                      }
                      size="sm"
                    >
                      {task.status}
                    </Badge>

                    {/* Priority */}
                    <span className="text-xs text-[var(--color-text-muted)]">P{task.priority}</span>
                  </div>
                }
              >
                {/* Expanded content */}
                <div className="p-4 space-y-3">
                  <div>
                    <h4 className="text-xs font-medium text-[var(--color-text-muted)] mb-1">
                      Full Prompt
                    </h4>
                    <p className="text-sm text-[var(--color-text-primary)]">{task.prompt}</p>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                    <div>
                      <dt className="text-xs text-[var(--color-text-muted)]">Task ID</dt>
                      <dd className="font-mono text-[var(--color-text-secondary)]">
                        {task.id.slice(0, 8)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--color-text-muted)]">Branch</dt>
                      <dd className="text-[var(--color-text-secondary)]">
                        {task.worktreeConfig.branch ?? task.worktreeConfig.newBranch ?? "default"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[var(--color-text-muted)]">Created</dt>
                      <dd className="text-[var(--color-text-secondary)]">
                        {new Date(task.createdAt).toLocaleString()}
                      </dd>
                    </div>
                    {task.startedAt && (
                      <div>
                        <dt className="text-xs text-[var(--color-text-muted)]">Started</dt>
                        <dd className="text-[var(--color-text-secondary)]">
                          {new Date(task.startedAt).toLocaleString()}
                        </dd>
                      </div>
                    )}
                  </div>

                  {task.error && (
                    <div className="p-3 bg-[var(--color-error)]/10 border border-[var(--color-error)]/30 rounded">
                      <h4 className="text-xs font-medium text-[var(--color-error)] mb-1">Error</h4>
                      <p className="text-sm text-[var(--color-error)]">{task.error}</p>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        openDrawer("task", task.id);
                      }}
                    >
                      View Details
                    </Button>
                  </div>
                </div>
              </ExpandableRow>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: "default" | "cyan" | "success" | "error";
}

function StatCard({ icon, label, value, color }: StatCardProps) {
  const colorClasses = {
    default: "text-[var(--color-text-muted)]",
    cyan: "text-[var(--color-neon-cyan)]",
    success: "text-[var(--color-success)]",
    error: "text-[var(--color-error)]",
  };

  return (
    <GlassCard padding="md">
      <div className="flex items-center gap-3">
        <div className={colorClasses[color]}>{icon}</div>
        <div>
          <div className="text-2xl font-bold text-[var(--color-text-primary)]">{value}</div>
          <div className="text-xs text-[var(--color-text-muted)]">{label}</div>
        </div>
      </div>
    </GlassCard>
  );
}
