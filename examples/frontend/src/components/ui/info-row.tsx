import { Link } from "react-router-dom";

interface InfoRowProps {
  /** Label text displayed above the value */
  label: string;
  /** Value to display */
  value: string;
  /** Use monospace font for the value */
  mono?: boolean;
  /** Optional link URL to wrap the value */
  link?: string;
}

/**
 * A labeled info row component for displaying key-value pairs.
 * Used in sidebars and drawers for showing entity details.
 */
export function InfoRow({ label, value, mono = false, link }: InfoRowProps) {
  const valueContent = (
    <dd
      className={`text-sm text-[var(--color-text-primary)] truncate ${mono ? "font-mono" : ""} ${link ? "hover:text-[var(--color-neon-cyan)] transition-colors" : ""}`}
      title={value}
    >
      {value}
    </dd>
  );

  return (
    <div>
      <dt className="text-xs text-[var(--color-text-muted)]">{label}</dt>
      {link ? (
        <Link to={link} className="block">
          {valueContent}
        </Link>
      ) : (
        valueContent
      )}
    </div>
  );
}
