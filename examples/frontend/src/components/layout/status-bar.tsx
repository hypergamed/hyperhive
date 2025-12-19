import { Bot, ListTodo, Loader2 } from "lucide-react";
import { useDroneContext } from "../../context/drone-context";
import { useQueueContext } from "../../context/queue-context";
import { StatusIndicator } from "../ui/status-indicator";

/**
 * Bottom status bar showing global stats and status.
 */
export function StatusBar() {
  const { drones, awaitingCount, runningCount } = useDroneContext();
  const { queueInfo, processingTasks, pendingTasks } = useQueueContext();

  const totalDrones = drones.length;
  const queuePending = queueInfo?.pendingCount ?? pendingTasks.length;
  const queueProcessing = queueInfo?.processingCount ?? processingTasks.length;

  return (
    <footer className="h-8 px-4 flex items-center gap-6 bg-[var(--color-bg-dark)] border-t border-[var(--color-border)] text-xs">
      {/* Drones status */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5 text-[var(--color-text-secondary)]">
          <Bot className="w-3.5 h-3.5" />
          <span>
            {totalDrones} drone{totalDrones !== 1 ? "s" : ""}
          </span>
        </div>

        {runningCount > 0 && (
          <div className="flex items-center gap-1.5 text-[var(--color-neon-cyan)]">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>{runningCount} running</span>
          </div>
        )}

        {awaitingCount > 0 && (
          <div className="flex items-center gap-1.5 text-[var(--color-awaiting)]">
            <StatusIndicator status="awaiting_input" size="xs" pulse />
            <span>{awaitingCount} awaiting input</span>
          </div>
        )}
      </div>

      {/* Separator */}
      <div className="w-px h-4 bg-[var(--color-border)]" />

      {/* Queue status */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5 text-[var(--color-text-secondary)]">
          <ListTodo className="w-3.5 h-3.5" />
          <span>Queue</span>
        </div>

        {queuePending > 0 && (
          <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
            <span>{queuePending} pending</span>
          </div>
        )}

        {queueProcessing > 0 && (
          <div className="flex items-center gap-1.5 text-[var(--color-neon-cyan)]">
            <span>{queueProcessing} processing</span>
          </div>
        )}

        {queuePending === 0 && queueProcessing === 0 && (
          <span className="text-[var(--color-text-muted)]">Empty</span>
        )}
      </div>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Connection status or version */}
      <div className="flex items-center gap-1.5 text-[var(--color-text-muted)]">
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-success)]" />
        <span>Connected</span>
      </div>
    </footer>
  );
}
