import { type ReactNode, Fragment } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

export interface BreadcrumbItem {
  /** Display label */
  label: string;
  /** Route path (optional - if not provided, item is not clickable) */
  href?: string;
  /** Optional icon */
  icon?: ReactNode;
}

export interface BreadcrumbsProps {
  /** Array of breadcrumb items */
  items: BreadcrumbItem[];
  /** Optional className */
  className?: string;
}

/**
 * Navigation breadcrumb trail.
 *
 * @example
 * ```tsx
 * <Breadcrumbs
 *   items={[
 *     { label: "Hives", href: "/hives" },
 *     { label: "Production", href: "/hives/prod" },
 *     { label: "Worktree 1" }
 *   ]}
 * />
 * ```
 */
export function Breadcrumbs({ items, className = "" }: BreadcrumbsProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex items-center gap-1.5 text-sm">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;

          return (
            <Fragment key={index}>
              <li className="flex items-center gap-1.5">
                {item.icon && <span className="text-[var(--color-text-muted)]">{item.icon}</span>}
                {item.href && !isLast ? (
                  <Link
                    to={item.href}
                    className="text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    className={
                      isLast
                        ? "text-[var(--color-text-primary)] font-medium"
                        : "text-[var(--color-text-secondary)]"
                    }
                  >
                    {item.label}
                  </span>
                )}
              </li>
              {!isLast && (
                <li aria-hidden="true">
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--color-text-muted)]" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
