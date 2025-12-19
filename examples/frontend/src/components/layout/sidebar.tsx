import { NavLink, useNavigate } from "react-router-dom";
import { useDroneContext } from "../../context/drone-context";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type { DroneStatus } from "../../api/types";

const statusColors: Record<DroneStatus, "default" | "success" | "warning" | "error" | "info"> = {
  idle: "default",
  thinking: "info",
  tool_running: "warning",
  awaiting_input: "info",
  error: "error",
};

export function Sidebar() {
  const { drones, setShowCreateModal } = useDroneContext();
  const navigate = useNavigate();

  return (
    <aside className="w-64 border-r border-border bg-bg-surface flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-border">
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            setShowCreateModal(true);
          }}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          New Drone
        </Button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto p-2">
        <div className="mb-2 px-3 py-2">
          <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">
            Drones
          </span>
        </div>

        {drones.length === 0 ? (
          <div className="px-3 py-4 text-center text-text-muted text-sm">No drones yet</div>
        ) : (
          <ul className="space-y-1">
            {drones.map((drone) => (
              <li key={drone.id}>
                <NavLink
                  to={`/drone/${drone.id}`}
                  className={({ isActive }) => `
                    flex items-center gap-3 px-3 py-2 rounded-lg
                    transition-colors
                    ${
                      isActive
                        ? "bg-neon-cyan/10 text-neon-cyan border-l-2 border-neon-cyan"
                        : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                    }
                  `}
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate text-sm">{drone.id.slice(0, 8)}</div>
                    <div className="text-xs text-text-muted truncate">{drone.cwd}</div>
                  </div>
                  <Badge variant={statusColors[drone.status]} size="sm">
                    {drone.status}
                  </Badge>
                </NavLink>
              </li>
            ))}
          </ul>
        )}
      </nav>

      {/* Footer */}
      <div className="p-4 border-t border-border space-y-2">
        <button
          onClick={() => {
            void navigate("/history");
          }}
          className="flex items-center gap-2 text-sm text-text-muted hover:text-text-primary transition-colors w-full"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
            />
          </svg>
          History
        </button>
        <button
          onClick={() => {
            void navigate("/");
          }}
          className="flex items-center gap-2 text-sm text-text-muted hover:text-text-primary transition-colors w-full"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
            />
          </svg>
          Dashboard
        </button>
      </div>
    </aside>
  );
}
