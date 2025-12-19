import type { ReactNode } from "react";
import { useEffect, useCallback } from "react";
import { X } from "lucide-react";

type ModalSize = "sm" | "md" | "lg" | "xl";

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
}

const sizeClasses: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
};

export function Modal({ isOpen, onClose, title, children, footer, size = "md" }: ModalProps) {
  const handleEscape = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    },
    [onClose]
  );

  useEffect(() => {
    if (isOpen) {
      document.addEventListener("keydown", handleEscape);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "";
    };
  }, [isOpen, handleEscape]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div
        className={`relative z-10 w-full ${sizeClasses[size]} mx-4 max-h-[90vh] overflow-hidden`}
      >
        <div className="glass-card rounded-xl border border-[var(--color-border)] shadow-2xl overflow-hidden">
          {/* Header */}
          {title && (
            <div className="flex items-center justify-between p-4 border-b border-[var(--color-border)]">
              {typeof title === "string" ? (
                <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">{title}</h2>
              ) : (
                title
              )}
              <button
                onClick={onClose}
                className="p-2 hover:bg-[var(--color-bg-hover)] rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-[var(--color-text-muted)]" />
              </button>
            </div>
          )}

          {/* Content */}
          <div className="overflow-y-auto max-h-[calc(90vh-140px)]">{children}</div>

          {/* Footer */}
          {footer && (
            <div className="flex items-center justify-end gap-3 p-4 border-t border-[var(--color-border)] bg-[var(--color-bg-dark)]/30">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Modal body wrapper with padding.
 */
interface ModalBodyProps {
  children: ReactNode;
  className?: string;
}

export function ModalBody({ children, className = "" }: ModalBodyProps) {
  return <div className={`p-4 space-y-6 ${className}`}>{children}</div>;
}

/**
 * Form error alert for modals.
 */
interface ModalErrorProps {
  children: ReactNode;
}

export function ModalError({ children }: ModalErrorProps) {
  return (
    <div className="p-3 bg-[var(--color-error)]/10 border border-[var(--color-error)]/30 rounded-lg text-sm text-[var(--color-error)]">
      {children}
    </div>
  );
}
