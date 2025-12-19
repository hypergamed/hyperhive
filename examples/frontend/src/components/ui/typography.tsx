import type { ReactNode, HTMLAttributes } from "react";

/**
 * Form label component for consistent labeling across all forms.
 */
interface FormLabelProps extends HTMLAttributes<HTMLLabelElement> {
  required?: boolean;
  children: ReactNode;
  htmlFor?: string;
}

export function FormLabel({ required, children, className = "", ...props }: FormLabelProps) {
  return (
    <label
      className={`block text-sm font-medium text-[var(--color-text-secondary)] mb-2 ${className}`}
      {...props}
    >
      {children}
      {required && <span className="text-[var(--color-error)] ml-0.5">*</span>}
    </label>
  );
}

/**
 * Hint text for form fields.
 */
interface FormHintProps {
  children: ReactNode;
  className?: string;
}

export function FormHint({ children, className = "" }: FormHintProps) {
  return <p className={`mt-1.5 text-xs text-[var(--color-text-muted)] ${className}`}>{children}</p>;
}

/**
 * Error text for form fields.
 */
interface FormErrorProps {
  children: ReactNode;
  className?: string;
}

export function FormError({ children, className = "" }: FormErrorProps) {
  return <p className={`mt-1.5 text-sm text-[var(--color-error)] ${className}`}>{children}</p>;
}

/**
 * Section title for modal sections or form groups.
 */
interface SectionTitleProps {
  children: ReactNode;
  className?: string;
}

export function SectionTitle({ children, className = "" }: SectionTitleProps) {
  return (
    <h3 className={`text-sm font-semibold text-[var(--color-text-primary)] mb-3 ${className}`}>
      {children}
    </h3>
  );
}

/**
 * Text component with various style variants.
 */
type TextVariant = "body" | "small" | "muted" | "mono";

interface TextProps extends HTMLAttributes<HTMLParagraphElement> {
  variant?: TextVariant;
  as?: "p" | "span" | "div";
  children: ReactNode;
}

const textVariantClasses: Record<TextVariant, string> = {
  body: "text-sm text-[var(--color-text-primary)]",
  small: "text-xs text-[var(--color-text-secondary)]",
  muted: "text-sm text-[var(--color-text-muted)]",
  mono: "text-sm font-mono text-[var(--color-text-primary)]",
};

export function Text({
  variant = "body",
  as: Component = "p",
  children,
  className = "",
  ...props
}: TextProps) {
  return (
    <Component className={`${textVariantClasses[variant]} ${className}`} {...props}>
      {children}
    </Component>
  );
}

/**
 * Page heading component.
 */
interface PageTitleProps {
  children: ReactNode;
  subtitle?: ReactNode;
  className?: string;
}

export function PageTitle({ children, subtitle, className = "" }: PageTitleProps) {
  return (
    <div className={className}>
      <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">{children}</h1>
      {subtitle && <p className="text-sm text-[var(--color-text-secondary)] mt-1">{subtitle}</p>}
    </div>
  );
}

/**
 * Modal/Dialog title with icon support.
 */
interface ModalTitleProps {
  icon?: ReactNode;
  iconColor?: "cyan" | "purple" | "error" | "success";
  title: ReactNode;
  subtitle?: ReactNode;
  className?: string;
}

const iconColorClasses = {
  cyan: "bg-[var(--color-neon-cyan)]/10 text-[var(--color-neon-cyan)]",
  purple: "bg-[var(--color-neon-purple)]/10 text-[var(--color-neon-purple)]",
  error: "bg-[var(--color-error)]/10 text-[var(--color-error)]",
  success: "bg-[var(--color-success)]/10 text-[var(--color-success)]",
};

export function ModalTitle({
  icon,
  iconColor = "cyan",
  title,
  subtitle,
  className = "",
}: ModalTitleProps) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {icon && <div className={`p-2 rounded-lg ${iconColorClasses[iconColor]}`}>{icon}</div>}
      <div>
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">{title}</h2>
        {subtitle && <p className="text-sm text-[var(--color-text-secondary)]">{subtitle}</p>}
      </div>
    </div>
  );
}
