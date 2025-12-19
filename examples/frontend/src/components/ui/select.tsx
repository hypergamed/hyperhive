import type { SelectHTMLAttributes, ReactNode } from "react";
import { forwardRef } from "react";
import { ChevronDown } from "lucide-react";

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
  icon?: ReactNode;
}

const baseSelectClasses = `
  w-full rounded-lg appearance-none
  bg-[var(--color-bg-surface)] border border-[var(--color-border)]
  pl-4 pr-12 py-2.5
  text-[var(--color-text-primary)]
  transition-all duration-200
  focus:outline-none focus:border-[var(--color-neon-cyan)] focus:ring-1 focus:ring-[var(--color-neon-cyan)]/50
  disabled:opacity-50 disabled:cursor-not-allowed
  cursor-pointer
`;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, hint, icon, className = "", children, ...props }, ref) => {
    return (
      <div className="w-full">
        {label && (
          <label className="mb-1.5 block text-sm font-medium text-[var(--color-text-secondary)]">
            {label}
          </label>
        )}
        <div className="relative">
          {icon && (
            <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]">
              {icon}
            </div>
          )}
          <select
            ref={ref}
            className={`
              ${baseSelectClasses}
              ${icon ? "pl-10" : ""}
              ${error ? "border-[var(--color-error)] focus:border-[var(--color-error)] focus:ring-[var(--color-error)]/50" : ""}
              ${className}
            `}
            {...props}
          >
            {children}
          </select>
          <div className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]">
            <ChevronDown className="w-4 h-4" />
          </div>
        </div>
        {hint && !error && <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">{hint}</p>}
        {error && <p className="mt-1.5 text-sm text-[var(--color-error)]">{error}</p>}
      </div>
    );
  }
);

Select.displayName = "Select";
