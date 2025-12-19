import type { ReactNode } from "react";

type BadgeVariant =
  | "default"
  | "success"
  | "warning"
  | "error"
  | "info"
  | "cyan"
  | "magenta"
  | "awaiting";
type BadgeSize = "sm" | "md";

interface BadgeProps {
  variant?: BadgeVariant;
  size?: BadgeSize;
  children: ReactNode;
  dot?: boolean;
  pulse?: boolean;
  className?: string;
}

const variantClasses: Record<BadgeVariant, string> = {
  default: "bg-bg-elevated text-text-secondary border-border",
  success: "bg-success/10 text-success border-success/30",
  warning: "bg-warning/10 text-warning border-warning/30",
  error: "bg-error/10 text-error border-error/30",
  info: "bg-info/10 text-info border-info/30",
  cyan: "bg-neon-cyan/10 text-neon-cyan border-neon-cyan/30",
  magenta: "bg-neon-magenta/10 text-neon-magenta border-neon-magenta/30",
  awaiting: "bg-awaiting/10 text-awaiting border-awaiting/30",
};

const dotVariantClasses: Record<BadgeVariant, string> = {
  default: "bg-text-secondary",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
  info: "bg-info",
  cyan: "bg-neon-cyan",
  magenta: "bg-neon-magenta",
  awaiting: "bg-awaiting",
};

const sizeClasses: Record<BadgeSize, string> = {
  sm: "px-2 py-0.5 text-xs",
  md: "px-2.5 py-1 text-sm",
};

export function Badge({
  variant = "default",
  size = "sm",
  children,
  dot = false,
  pulse = false,
  className = "",
}: BadgeProps) {
  // Auto-pulse for awaiting variant
  const shouldPulse = pulse || variant === "awaiting";

  return (
    <span
      className={`
        inline-flex items-center gap-1.5
        rounded-full border font-medium
        ${variantClasses[variant]}
        ${sizeClasses[size]}
        ${shouldPulse ? "animate-attention-pulse" : ""}
        ${className}
      `}
    >
      {dot && (
        <span
          className={`
            w-1.5 h-1.5 rounded-full
            ${dotVariantClasses[variant]}
            ${shouldPulse ? "animate-status-pulse" : ""}
          `}
        />
      )}
      {children}
    </span>
  );
}
