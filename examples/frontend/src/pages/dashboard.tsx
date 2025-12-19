import { Link } from "react-router-dom";
import {
  Hexagon,
  GitBranch,
  Bot,
  AlertCircle,
  ListTodo,
  Plus,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { useDroneContext } from "../context/drone-context";
import { useHiveContext } from "../context/hive-context";
import { useQueueContext } from "../context/queue-context";
import { GlassCard } from "../components/ui/glass-card";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import { StatusIndicator } from "../components/ui/status-indicator";

/**
 * Command center dashboard showing system overview at a glance.
 *
 * Sections:
 * - Quick Stats: Key metrics in stat cards
 * - Needs Attention: Drones awaiting input (prominent)
 * - Your Hives: Overview cards for each hive
 * - Queue Overview: Summary of queued tasks
 */
export function Dashboard() {
  const {
    drones,
    runningCount,
    awaitingCount,
    setShowCreateModal: setShowDroneModal,
  } = useDroneContext();
  const { hives, loading: hivesLoading, setShowRegisterModal } = useHiveContext();
  const { queueInfo, pendingTasks, processingTasks } = useQueueContext();

  // Calculate total active worktrees across all hives
  const totalWorktrees = hives.reduce((sum, h) => sum + h.activeWorktreeCount, 0);

  // Get drones awaiting input
  const awaitingDrones = drones.filter((d) => d.status === "awaiting_input");

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">Command Center</h1>
            <p className="text-sm text-[var(--color-text-secondary)] mt-1">
              System overview and quick actions
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setShowRegisterModal(true);
              }}
            >
              <Plus className="w-4 h-4" />
              New Hive
            </Button>
            <Button
              onClick={() => {
                setShowDroneModal(true);
              }}
            >
              <Plus className="w-4 h-4" />
              New Drone
            </Button>
          </div>
        </div>

        {/* Quick Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard
            icon={<Hexagon className="w-5 h-5" />}
            label="Hives"
            value={hives.length}
            color="cyan"
            to="/hives"
          />
          <StatCard
            icon={<GitBranch className="w-5 h-5" />}
            label="Active Worktrees"
            value={totalWorktrees}
            color="purple"
          />
          <StatCard
            icon={<Bot className="w-5 h-5" />}
            label="Running Drones"
            value={runningCount}
            color="cyan"
            loading={runningCount > 0}
          />
          <StatCard
            icon={<AlertCircle className="w-5 h-5" />}
            label="Awaiting Input"
            value={awaitingCount}
            color="awaiting"
            pulse={awaitingCount > 0}
          />
        </div>

        {/* Needs Attention */}
        {awaitingDrones.length > 0 && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <AlertCircle className="w-5 h-5 text-[var(--color-awaiting)]" />
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
                Needs Attention
              </h2>
              <Badge variant="awaiting" size="sm">
                {awaitingDrones.length}
              </Badge>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {awaitingDrones.map((drone) => (
                <Link key={drone.id} to={`/drone/${drone.id}`}>
                  <GlassCard hover awaiting className="h-full">
                    <GlassCard.Content>
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          <div className="p-2 rounded-lg bg-[var(--color-awaiting)]/10">
                            <Bot className="w-5 h-5 text-[var(--color-awaiting)]" />
                          </div>
                          <div>
                            <h3 className="font-medium text-[var(--color-text-primary)]">
                              {drone.id.slice(0, 12)}...
                            </h3>
                            <p className="text-xs text-[var(--color-text-muted)] truncate max-w-[200px]">
                              {drone.cwd}
                            </p>
                          </div>
                        </div>
                        <StatusIndicator status="awaiting_input" size="md" pulse />
                      </div>
                      <div className="mt-3 pt-3 border-t border-[var(--color-border)]">
                        <p className="text-sm text-[var(--color-awaiting)]">
                          Waiting for your input...
                        </p>
                      </div>
                    </GlassCard.Content>
                  </GlassCard>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Your Hives */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Hexagon className="w-5 h-5 text-[var(--color-neon-cyan)]" />
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">Your Hives</h2>
            </div>
            <Link
              to="/hives"
              className="text-sm text-[var(--color-neon-cyan)] hover:underline flex items-center gap-1"
            >
              View all
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          {hivesLoading && hives.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-[var(--color-text-muted)]">
              <Loader2 className="w-5 h-5 animate-spin mr-2" />
              Loading hives...
            </div>
          ) : hives.length === 0 ? (
            <GlassCard>
              <GlassCard.Content>
                <div className="text-center py-8">
                  <div className="w-12 h-12 mx-auto mb-4 flex items-center justify-center rounded-full bg-[var(--color-bg-elevated)]">
                    <Hexagon className="w-6 h-6 text-[var(--color-text-muted)]" />
                  </div>
                  <h3 className="text-lg font-medium text-[var(--color-text-primary)] mb-2">
                    No hives yet
                  </h3>
                  <p className="text-sm text-[var(--color-text-secondary)] mb-4">
                    Register a hive to start managing worktrees and drones.
                  </p>
                  <Button
                    onClick={() => {
                      setShowRegisterModal(true);
                    }}
                  >
                    <Plus className="w-4 h-4" />
                    Register Hive
                  </Button>
                </div>
              </GlassCard.Content>
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {hives.slice(0, 6).map((hive) => (
                <HiveCard key={hive.id} hive={hive} />
              ))}
            </div>
          )}
        </section>

        {/* Queue Overview */}
        {(queueInfo?.totalCount ?? 0) > 0 && (
          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <ListTodo className="w-5 h-5 text-[var(--color-neon-purple)]" />
                <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
                  Task Queue
                </h2>
              </div>
              <Link
                to="/queue"
                className="text-sm text-[var(--color-neon-purple)] hover:underline flex items-center gap-1"
              >
                Manage queue
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <GlassCard>
              <GlassCard.Content>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2">
                      <StatusIndicator status="pending" size="md" />
                      <span className="text-sm text-[var(--color-text-secondary)]">
                        {pendingTasks.length} pending
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusIndicator status="processing" size="md" pulse />
                      <span className="text-sm text-[var(--color-text-secondary)]">
                        {processingTasks.length} processing
                      </span>
                    </div>
                  </div>
                  <Link to="/queue">
                    <Button variant="secondary" size="sm">
                      View Queue
                    </Button>
                  </Link>
                </div>
              </GlassCard.Content>
            </GlassCard>
          </section>
        )}

        {/* Standalone Drones (not in hives) */}
        {drones.filter((d) => d.status !== "awaiting_input").length > 0 && (
          <section>
            <div className="flex items-center gap-2 mb-4">
              <Bot className="w-5 h-5 text-[var(--color-text-muted)]" />
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
                Standalone Drones
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {drones
                .filter((d) => d.status !== "awaiting_input")
                .slice(0, 6)
                .map((drone) => (
                  <Link key={drone.id} to={`/drone/${drone.id}`}>
                    <GlassCard hover className="h-full">
                      <GlassCard.Content>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <Bot className="w-5 h-5 text-[var(--color-text-muted)]" />
                            <div>
                              <h3 className="font-medium text-[var(--color-text-primary)]">
                                {drone.id.slice(0, 12)}...
                              </h3>
                              <p className="text-xs text-[var(--color-text-muted)] truncate max-w-[200px]">
                                {drone.cwd}
                              </p>
                            </div>
                          </div>
                          <StatusIndicator
                            status={drone.status}
                            size="md"
                            pulse={drone.status === "thinking" || drone.status === "tool_running"}
                          />
                        </div>
                      </GlassCard.Content>
                    </GlassCard>
                  </Link>
                ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/**
 * Stat card component for quick stats section.
 */
function StatCard({
  icon,
  label,
  value,
  color,
  pulse,
  loading,
  to,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: "cyan" | "purple" | "awaiting";
  pulse?: boolean;
  loading?: boolean;
  to?: string;
}) {
  const colorClasses = {
    cyan: "text-[var(--color-neon-cyan)] bg-[var(--color-neon-cyan)]/10",
    purple: "text-[var(--color-neon-purple)] bg-[var(--color-neon-purple)]/10",
    awaiting: "text-[var(--color-awaiting)] bg-[var(--color-awaiting)]/10",
  };

  const content = (
    <GlassCard hover={!!to} className={pulse ? "awaiting-pulse" : ""}>
      <GlassCard.Content>
        <div className="flex items-center gap-3">
          <div className={`p-2 rounded-lg ${colorClasses[color]}`}>
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : icon}
          </div>
          <div>
            <p className="text-2xl font-bold text-[var(--color-text-primary)]">{value}</p>
            <p className="text-sm text-[var(--color-text-secondary)]">{label}</p>
          </div>
        </div>
      </GlassCard.Content>
    </GlassCard>
  );

  if (to) {
    return <Link to={to}>{content}</Link>;
  }

  return content;
}

/**
 * Hive card component for the hives grid.
 */
function HiveCard({
  hive,
}: {
  hive: {
    id: string;
    name?: string;
    repositories: { name: string }[];
    activeWorktreeCount: number;
  };
}) {
  return (
    <Link to={`/hives/${hive.id}`}>
      <GlassCard hover className="h-full">
        <GlassCard.Content>
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-2">
              <Hexagon className="w-5 h-5 text-[var(--color-neon-cyan)]" />
              <h3 className="font-medium text-[var(--color-text-primary)]">
                {hive.name ?? hive.id}
              </h3>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--color-text-muted)]" />
          </div>
          <div className="flex items-center gap-4 text-sm text-[var(--color-text-secondary)]">
            <span>
              {hive.repositories.length} repo{hive.repositories.length !== 1 ? "s" : ""}
            </span>
            <span className="text-[var(--color-text-muted)]">•</span>
            <span>
              {hive.activeWorktreeCount} worktree{hive.activeWorktreeCount !== 1 ? "s" : ""}
            </span>
          </div>
        </GlassCard.Content>
      </GlassCard>
    </Link>
  );
}
