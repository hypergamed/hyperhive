import { type ReactNode, type HTMLAttributes, forwardRef } from "react";
import { cva } from "class-variance-authority";

const glassCardVariants = cva("glass-card rounded-lg overflow-hidden", {
  variants: {
    hover: {
      true: "border-glow-hover cursor-pointer",
      false: "",
    },
    glow: {
      true: "border-glow-active",
      false: "",
    },
    awaiting: {
      true: "animate-attention-pulse border-[var(--color-awaiting)]",
      false: "",
    },
    padding: {
      none: "",
      sm: "p-3",
      md: "p-4",
      lg: "p-6",
    },
  },
  defaultVariants: {
    hover: false,
    glow: false,
    awaiting: false,
    padding: "none",
  },
});

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  hover?: boolean;
  glow?: boolean;
  awaiting?: boolean;
  padding?: "none" | "sm" | "md" | "lg";
}

/**
 * Reusable glass card wrapper with optional hover/glow effects.
 *
 * @example
 * ```tsx
 * <GlassCard hover glow={isSelected}>
 *   <GlassCard.Header>Title</GlassCard.Header>
 *   <GlassCard.Content>...</GlassCard.Content>
 *   <GlassCard.Footer>Actions</GlassCard.Footer>
 * </GlassCard>
 * ```
 */
const GlassCardRoot = forwardRef<HTMLDivElement, GlassCardProps>(
  ({ children, hover, glow, awaiting, padding, className = "", ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={`${glassCardVariants({ hover, glow, awaiting, padding })} ${className}`}
        {...props}
      >
        {children}
      </div>
    );
  }
);
GlassCardRoot.displayName = "GlassCard";

interface GlassCardSectionProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

function GlassCardHeader({ children, className = "", ...props }: GlassCardSectionProps) {
  return (
    <div className={`px-4 py-3 border-b border-[var(--color-border)] ${className}`} {...props}>
      {children}
    </div>
  );
}
GlassCardHeader.displayName = "GlassCard.Header";

function GlassCardContent({ children, className = "", ...props }: GlassCardSectionProps) {
  return (
    <div className={`p-4 ${className}`} {...props}>
      {children}
    </div>
  );
}
GlassCardContent.displayName = "GlassCard.Content";

function GlassCardFooter({ children, className = "", ...props }: GlassCardSectionProps) {
  return (
    <div
      className={`px-4 py-3 border-t border-[var(--color-border)] bg-[var(--color-bg-dark)]/30 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
GlassCardFooter.displayName = "GlassCard.Footer";

export const GlassCard = Object.assign(GlassCardRoot, {
  Header: GlassCardHeader,
  Content: GlassCardContent,
  Footer: GlassCardFooter,
});
