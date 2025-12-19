import { X } from "lucide-react";
import { useDrawerContext } from "../../context/drawer-context";
import { useHiveContext } from "../../context/hive-context";
import { useQueueContext } from "../../context/queue-context";
import { useDroneContext } from "../../context/drone-context";
import { StatusIndicator, getStatusLabel } from "../ui/status-indicator";
import { Button } from "../ui/button";

/**
 * Slide-in context drawer for showing details of selected items.
 *
 * Renders different content based on the drawer type:
 * - worktree: Worktree details + actions
 * - task: Task details + logs
 * - drone: Drone info + quick actions
 */
export function ContextDrawer() {
  const { drawerState, isOpen, closeDrawer } = useDrawerContext();

  if (!isOpen) return null;

  return (
    <aside
      className={`
        w-80 h-full flex flex-col
        glass-panel border-l border-[var(--color-border)]
        transition-transform duration-150 ease-out
      `}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-[var(--color-border)]">
        <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
          {drawerState.type === "worktree" && "Worktree Details"}
          {drawerState.type === "task" && "Task Details"}
          {drawerState.type === "drone" && "Drone Details"}
        </h3>
        <button
          onClick={closeDrawer}
          className="p-1.5 hover:bg-[var(--color-bg-hover)] rounded transition-colors"
          aria-label="Close drawer"
        >
          <X className="w-4 h-4 text-[var(--color-text-muted)]" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {drawerState.type === "worktree" && drawerState.id && (
          <WorktreeDrawerContent worktreeId={drawerState.id} />
        )}
        {drawerState.type === "task" && drawerState.id && (
          <TaskDrawerContent taskId={drawerState.id} />
        )}
        {drawerState.type === "drone" && drawerState.id && (
          <DroneDrawerContent droneId={drawerState.id} />
        )}
      </div>
    </aside>
  );
}

function WorktreeDrawerContent({ worktreeId }: { worktreeId: string }) {
  const { getWorktree, removeWorktree, currentHiveId } = useHiveContext();
  const worktree = getWorktree(worktreeId);

  if (!worktree) {
    return <div className="p-4 text-sm text-[var(--color-text-muted)]">Worktree not found</div>;
  }

  const handleRemove = async () => {
    if (currentHiveId && confirm("Are you sure you want to remove this worktree?")) {
      await removeWorktree(currentHiveId, worktreeId);
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* Status */}
      <div className="flex items-center gap-2">
        <StatusIndicator status={worktree.status} />
        <span className="text-sm text-[var(--color-text-primary)]">
          {getStatusLabel(worktree.status)}
        </span>
      </div>

      {/* Info */}
      <div className="space-y-3">
        <InfoRow label="ID" value={worktree.id} mono />
        <InfoRow label="Repository" value={worktree.repositoryName} />
        <InfoRow label="Branch" value={worktree.branch} mono />
        <InfoRow label="Path" value={worktree.path} mono />
        {worktree.droneId && <InfoRow label="Drone" value={worktree.droneId.slice(0, 8)} mono />}
        <InfoRow label="Created" value={new Date(worktree.createdAt).toLocaleString()} />
      </div>

      {/* Actions */}
      <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
        {worktree.droneId && (
          <Button variant="secondary" size="sm" className="w-full">
            View Drone
          </Button>
        )}
        <Button variant="danger" size="sm" className="w-full" onClick={() => void handleRemove()}>
          Remove Worktree
        </Button>
      </div>
    </div>
  );
}

function TaskDrawerContent({ taskId }: { taskId: string }) {
  const { getTask, cancelTask } = useQueueContext();
  const task = getTask(taskId);

  if (!task) {
    return <div className="p-4 text-sm text-[var(--color-text-muted)]">Task not found</div>;
  }

  const handleCancel = async () => {
    if (confirm("Are you sure you want to cancel this task?")) {
      await cancelTask(taskId);
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* Status */}
      <div className="flex items-center gap-2">
        <StatusIndicator status={task.status} />
        <span className="text-sm text-[var(--color-text-primary)]">
          {getStatusLabel(task.status)}
        </span>
      </div>

      {/* Prompt preview */}
      <div>
        <h4 className="text-xs font-medium text-[var(--color-text-muted)] mb-1">Prompt</h4>
        <p className="text-sm text-[var(--color-text-primary)] line-clamp-3">{task.prompt}</p>
      </div>

      {/* Info */}
      <div className="space-y-3">
        <InfoRow label="ID" value={task.id} mono />
        <InfoRow label="Hive" value={task.hiveId} />
        <InfoRow label="Repository" value={task.repositoryName} />
        <InfoRow label="Priority" value={String(task.priority)} />
        <InfoRow label="Created" value={new Date(task.createdAt).toLocaleString()} />
        {task.startedAt && (
          <InfoRow label="Started" value={new Date(task.startedAt).toLocaleString()} />
        )}
        {task.droneId && <InfoRow label="Drone" value={task.droneId.slice(0, 8)} mono />}
      </div>

      {/* Error if any */}
      {task.error && (
        <div className="p-3 bg-[var(--color-error)]/10 border border-[var(--color-error)]/30 rounded-lg">
          <h4 className="text-xs font-medium text-[var(--color-error)] mb-1">Error</h4>
          <p className="text-sm text-[var(--color-error)]">{task.error}</p>
        </div>
      )}

      {/* Actions */}
      {(task.status === "pending" || task.status === "processing") && (
        <div className="pt-4 border-t border-[var(--color-border)]">
          <Button variant="danger" size="sm" className="w-full" onClick={() => void handleCancel()}>
            Cancel Task
          </Button>
        </div>
      )}
    </div>
  );
}

function DroneDrawerContent({ droneId }: { droneId: string }) {
  const { getDrone, retireDrone } = useDroneContext();
  const drone = getDrone(droneId);

  if (!drone) {
    return <div className="p-4 text-sm text-[var(--color-text-muted)]">Drone not found</div>;
  }

  const handleRetire = async () => {
    if (confirm("Are you sure you want to retire this drone?")) {
      await retireDrone(droneId);
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* Status */}
      <div className="flex items-center gap-2">
        <StatusIndicator status={drone.status} />
        <span className="text-sm text-[var(--color-text-primary)]">
          {getStatusLabel(drone.status)}
        </span>
      </div>

      {/* Info */}
      <div className="space-y-3">
        <InfoRow label="ID" value={drone.id} mono />
        <InfoRow label="CWD" value={drone.cwd} mono />
        {drone.sessionId && <InfoRow label="Session" value={drone.sessionId.slice(0, 8)} mono />}
        <InfoRow label="Created" value={new Date(drone.createdAt).toLocaleString()} />
      </div>

      {/* Actions */}
      <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
        <a href={`/drone/${drone.id}`} className="block">
          <Button variant="secondary" size="sm" className="w-full">
            Open Chat
          </Button>
        </a>
        <Button variant="danger" size="sm" className="w-full" onClick={() => void handleRetire()}>
          Retire Drone
        </Button>
      </div>
    </div>
  );
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-[var(--color-text-muted)]">{label}</dt>
      <dd
        className={`text-sm text-[var(--color-text-primary)] truncate ${mono ? "font-mono" : ""}`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}
