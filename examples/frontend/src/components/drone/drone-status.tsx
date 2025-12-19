import type { DroneStatus as DroneStatusType } from "../../api/types";
import { Badge } from "../ui/badge";
import { Spinner } from "../ui/spinner";

interface DroneStatusProps {
  status: DroneStatusType;
  showLabel?: boolean;
}

const statusConfig: Record<
  DroneStatusType,
  { variant: "default" | "success" | "warning" | "error" | "info"; label: string }
> = {
  idle: { variant: "default", label: "Idle" },
  thinking: { variant: "info", label: "Thinking" },
  tool_running: { variant: "warning", label: "Running Tool" },
  awaiting_input: { variant: "info", label: "Awaiting Input" },
  error: { variant: "error", label: "Error" },
};

export function DroneStatus({ status, showLabel = true }: DroneStatusProps) {
  const config = statusConfig[status];
  const isActive =
    status === "thinking" || status === "tool_running" || status === "awaiting_input";

  return (
    <Badge variant={config.variant} dot={!isActive}>
      {isActive && <Spinner size="sm" className="mr-1" />}
      {showLabel && config.label}
    </Badge>
  );
}

interface ConnectionStatusProps {
  status: "disconnected" | "connecting" | "connected" | "error";
}

export function ConnectionStatus({ status }: ConnectionStatusProps) {
  const config: Record<
    typeof status,
    { variant: "default" | "success" | "warning" | "error"; label: string }
  > = {
    disconnected: { variant: "default", label: "Disconnected" },
    connecting: { variant: "warning", label: "Connecting" },
    connected: { variant: "success", label: "Connected" },
    error: { variant: "error", label: "Connection Error" },
  };

  const { variant, label } = config[status];

  return (
    <Badge variant={variant} dot size="sm">
      {label}
    </Badge>
  );
}
