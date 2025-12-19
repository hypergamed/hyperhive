import { useLocation, useParams } from "react-router-dom";
import { Badge } from "../ui/badge";
import { Breadcrumbs, type BreadcrumbItem } from "../ui/breadcrumbs";
import { useDroneContext } from "../../context/drone-context";
import { useHiveContext } from "../../context/hive-context";
import { Hexagon, GitBranch, ListTodo, Bot, History } from "lucide-react";

export function Header() {
  const location = useLocation();
  const params = useParams();
  const { drones, runningCount, awaitingCount } = useDroneContext();
  const { getHive } = useHiveContext();

  // Build breadcrumbs based on current route
  const breadcrumbs = buildBreadcrumbs(location.pathname, params, { getHive, drones });

  return (
    <header className="h-14 border-b border-border glass-panel">
      <div className="flex items-center justify-between h-full px-4">
        {/* Breadcrumbs */}
        <Breadcrumbs items={breadcrumbs} />

        {/* Stats */}
        <div className="flex items-center gap-4">
          {/* Drones count */}
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            <Bot className="w-4 h-4" />
            <Badge variant={drones.length > 0 ? "cyan" : "default"} size="sm">
              {drones.length}
            </Badge>
          </div>

          {/* Running count */}
          {runningCount > 0 && (
            <div className="flex items-center gap-2 text-sm text-text-secondary">
              <Badge variant="success" size="sm" dot>
                {runningCount} running
              </Badge>
            </div>
          )}

          {/* Awaiting input count */}
          {awaitingCount > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <Badge variant="awaiting" size="sm" dot>
                {awaitingCount} awaiting
              </Badge>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

interface RouteContext {
  getHive: (id: string) => { id: string; name?: string } | undefined;
  drones: { id: string }[];
}

function buildBreadcrumbs(
  pathname: string,
  params: Record<string, string | undefined>,
  context: RouteContext
): BreadcrumbItem[] {
  const items: BreadcrumbItem[] = [];

  // Root/Dashboard
  if (pathname === "/") {
    items.push({
      label: "Dashboard",
      icon: <Hexagon className="w-4 h-4" />,
    });
    return items;
  }

  // Hives routes
  if (pathname.startsWith("/hives")) {
    items.push({
      label: "Hives",
      href: "/hives",
      icon: <GitBranch className="w-4 h-4" />,
    });

    if (params.id) {
      const hive = context.getHive(params.id);
      items.push({
        label: hive?.name ?? params.id,
      });
    }

    return items;
  }

  // Drone routes
  if (pathname.startsWith("/drone")) {
    items.push({
      label: "Drones",
      href: "/",
      icon: <Bot className="w-4 h-4" />,
    });

    if (params.id) {
      items.push({
        label: params.id.slice(0, 8),
      });
    }

    return items;
  }

  // Queue routes
  if (pathname.startsWith("/queue")) {
    items.push({
      label: "Queue",
      icon: <ListTodo className="w-4 h-4" />,
    });
    return items;
  }

  // History routes
  if (pathname.startsWith("/history")) {
    items.push({
      label: "History",
      icon: <History className="w-4 h-4" />,
    });
    return items;
  }

  // Default fallback
  items.push({ label: pathname });
  return items;
}
