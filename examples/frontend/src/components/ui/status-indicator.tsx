import { cva } from "class-variance-authority";

/**
 * Status types for visual indicators.
 * Includes DroneStatus, WorktreeStatus, and QueuedTaskStatus values.
 */
export type StatusType =
  // Drone statuses
  | "idle"
  | "thinking"
  | "tool_running"
  | "awaiting_input"
  | "error"
  // Worktree statuses
  | "creating"
  | "ready"
  | "in-use"
  | "removing"
  // Queue statuses
  | "pending"
  | "processing"
  | "completed"
  | "cancelled"
  | "failed"
  // Generic
  | "running"
  | "queued";

const statusIndicatorVariants = cva("rounded-full flex-shrink-0", {
  variants: {
    size: {
      xs: "w-1.5 h-1.5",
      sm: "w-2 h-2",
      md: "w-2.5 h-2.5",
      lg: "w-3 h-3",
    },
    status: {
      idle: "bg-[var(--color-text-muted)]",
      thinking: "bg-[var(--color-neon-cyan)]",
      tool_running: "bg-[var(--color-neon-cyan)]",
      running: "bg-[var(--color-neon-cyan)]",
      awaiting_input: "bg-[var(--color-awaiting)]",
      queued: "bg-[var(--color-neon-purple)]",
      completed: "bg-[var(--color-success)]",
      error: "bg-[var(--color-error)]",
      creating: "bg-[var(--color-neon-purple)]",
      ready: "bg-[var(--color-success)]",
      "in-use": "bg-[var(--color-neon-cyan)]",
      removing: "bg-[var(--color-warning)]",
      pending: "bg-[var(--color-text-muted)]",
      processing: "bg-[var(--color-neon-cyan)]",
      cancelled: "bg-[var(--color-text-muted)]",
      failed: "bg-[var(--color-error)]",
    },
  },
  defaultVariants: {
    size: "sm",
    status: "idle",
  },
});

export interface StatusIndicatorProps {
  status: StatusType;
  size?: "xs" | "sm" | "md" | "lg";
  pulse?: boolean;
  className?: string;
  label?: string;
}

/**
 * Unified status indicator dot with optional pulse animation.
 *
 * @example
 * ```tsx
 * <StatusIndicator status="running" />
 * <StatusIndicator status="awaiting_input" pulse />
 * <StatusIndicator status="completed" size="lg" label="Done" />
 * ```
 */
export function StatusIndicator({
  status,
  size = "sm",
  pulse,
  className = "",
  label,
}: StatusIndicatorProps) {
  const shouldPulse = pulse ?? (status === "awaiting_input" || status === "running");

  const pulseClass = shouldPulse ? "animate-status-pulse" : "";

  // Add glow effect for active states
  const glowClass = [
    "running",
    "thinking",
    "tool_running",
    "awaiting_input",
    "processing",
    "in-use",
  ].includes(status)
    ? "shadow-[0_0_6px_currentColor]"
    : "";

  const indicator = (
    <span
      className={`${statusIndicatorVariants({ status, size })} ${pulseClass} ${glowClass} ${className}`}
      role="status"
      aria-label={label ?? `Status: ${status.replace("_", " ")}`}
    />
  );

  if (label) {
    return (
      <span className="inline-flex items-center gap-1.5">
        {indicator}
        <span className="text-xs text-[var(--color-text-secondary)]">{label}</span>
      </span>
    );
  }

  return indicator;
}

/**
 * Get a human-readable label for a status.
 */
export function getStatusLabel(status: StatusType): string {
  const labels: Record<StatusType, string> = {
    idle: "Idle",
    thinking: "Thinking",
    tool_running: "Running Tool",
    running: "Running",
    awaiting_input: "Awaiting Input",
    queued: "Queued",
    completed: "Completed",
    error: "Error",
    creating: "Creating",
    ready: "Ready",
    "in-use": "In Use",
    removing: "Removing",
    pending: "Pending",
    processing: "Processing",
    cancelled: "Cancelled",
    failed: "Failed",
  };
  return labels[status];
}
