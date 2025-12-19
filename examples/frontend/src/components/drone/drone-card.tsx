import { useNavigate } from "react-router-dom";
import type { DroneInfo } from "../../api/types";
import { Button } from "../ui/button";
import { DroneStatus } from "./drone-status";
import { formatRelativeTime } from "../../utils/format";

interface DroneCardProps {
  drone: DroneInfo;
  onRetire: (id: string) => void;
}

export function DroneCard({ drone, onRetire }: DroneCardProps) {
  const navigate = useNavigate();

  return (
    <div className="bg-bg-surface border border-border rounded-xl p-5 hover:border-neon-cyan/30 transition-all group">
      {/* Header */}
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="font-mono text-lg text-text-primary group-hover:text-neon-cyan transition-colors">
            {drone.id.slice(0, 8)}
          </h3>
          <p className="text-sm text-text-muted mt-0.5">
            Created {formatRelativeTime(drone.createdAt)}
          </p>
        </div>
        <DroneStatus status={drone.status} />
      </div>

      {/* Details */}
      <div className="space-y-2 mb-4">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-text-muted">CWD:</span>
          <span className="font-mono text-text-secondary truncate">{drone.cwd}</span>
        </div>
        {drone.sessionId && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-text-muted">Session:</span>
            <span className="font-mono text-text-secondary">{drone.sessionId.slice(0, 12)}...</span>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 pt-3 border-t border-border">
        <Button
          variant="primary"
          size="sm"
          className="flex-1"
          onClick={() => {
            void navigate(`/drone/${drone.id}`);
          }}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
          Chat
        </Button>
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            onRetire(drone.id);
          }}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
            />
          </svg>
        </Button>
      </div>
    </div>
  );
}
