import type { ButtonHTMLAttributes, ReactNode } from "react";

type IconButtonSize = "xs" | "sm" | "md";
type IconButtonVariant = "ghost" | "subtle";

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: ReactNode;
  size?: IconButtonSize;
  variant?: IconButtonVariant;
  label?: string; // For accessibility
}

const sizeClasses: Record<IconButtonSize, string> = {
  xs: "p-1",
  sm: "p-1.5",
  md: "p-2",
};

const variantClasses: Record<IconButtonVariant, string> = {
  ghost:
    "hover:bg-[var(--color-bg-hover)] text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)]",
  subtle:
    "hover:bg-[var(--color-bg-elevated)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]",
};

export function IconButton({
  icon,
  size = "sm",
  variant = "ghost",
  label,
  className = "",
  ...props
}: IconButtonProps) {
  return (
    <button
      className={`
        rounded-lg transition-colors cursor-pointer
        ${sizeClasses[size]}
        ${variantClasses[variant]}
        ${className}
      `}
      aria-label={label}
      title={label}
      {...props}
    >
      {icon}
    </button>
  );
}
