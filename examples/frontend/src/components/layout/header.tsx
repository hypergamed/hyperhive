import { Link } from "react-router-dom";
import { Badge } from "../ui/badge";
import { useDroneContext } from "../../context/drone-context";

export function Header() {
  const { drones } = useDroneContext();
  const activeDrones = drones.filter((d) => d.status !== "idle").length;

  return (
    <header className="h-16 border-b border-border bg-bg-surface/80 backdrop-blur-sm">
      <div className="flex items-center justify-between h-full px-6">
        {/* Logo */}
        <Link to="/" className="flex items-center gap-3 group">
          <div className="relative">
            <svg
              className="w-8 h-8 text-neon-cyan group-hover:glow-text-cyan transition-all"
              viewBox="0 0 100 100"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
            >
              <polygon points="50,10 90,30 90,70 50,90 10,70 10,30" />
              <circle cx="50" cy="50" r="15" fill="currentColor" />
            </svg>
          </div>
          <span className="text-xl font-bold text-text-primary">
            Hyper<span className="text-neon-cyan">hive</span>
          </span>
        </Link>

        {/* Status */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            <span>Drones:</span>
            <Badge variant={drones.length > 0 ? "cyan" : "default"}>{drones.length}</Badge>
          </div>
          {activeDrones > 0 && (
            <div className="flex items-center gap-2 text-sm text-text-secondary">
              <span>Active:</span>
              <Badge variant="success" dot>
                {activeDrones}
              </Badge>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
