import { Link } from "react-router-dom";
import { Plus, GitBranch, Folder, AlertCircle } from "lucide-react";
import { useHiveContext } from "../context/hive-context";
import { GlassCard } from "../components/ui/glass-card";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";

/**
 * Hives page - shows list of all registered hives.
 */
export function HivesPage() {
  const { hives, loading, error, setShowRegisterModal } = useHiveContext();

  return (
    <div className="h-full overflow-y-auto p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">Hives</h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-1">
            Manage your Git repository hives and worktrees
          </p>
        </div>
        <Button
          onClick={() => {
            setShowRegisterModal(true);
          }}
        >
          <Plus className="w-4 h-4" />
          Register Hive
        </Button>
      </div>

      {/* Error state */}
      {error && (
        <div className="flex items-center gap-3 p-4 mb-6 bg-[var(--color-error)]/10 border border-[var(--color-error)]/30 rounded-lg">
          <AlertCircle className="w-5 h-5 text-[var(--color-error)]" />
          <span className="text-sm text-[var(--color-error)]">{error}</span>
        </div>
      )}

      {/* Loading state */}
      {loading && hives.length === 0 && (
        <div className="flex items-center justify-center h-64 text-[var(--color-text-muted)]">
          Loading hives...
        </div>
      )}

      {/* Empty state */}
      {!loading && hives.length === 0 && (
        <div className="flex flex-col items-center justify-center h-64 text-center">
          <div className="w-16 h-16 mb-4 flex items-center justify-center rounded-full bg-[var(--color-bg-elevated)]">
            <GitBranch className="w-8 h-8 text-[var(--color-text-muted)]" />
          </div>
          <h3 className="text-lg font-medium text-[var(--color-text-primary)] mb-2">
            No hives registered
          </h3>
          <p className="text-sm text-[var(--color-text-secondary)] mb-4 max-w-md">
            Register a hive to manage Git worktrees and create isolated environments for your
            drones.
          </p>
          <Button
            onClick={() => {
              setShowRegisterModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            Register Your First Hive
          </Button>
        </div>
      )}

      {/* Hive grid */}
      {hives.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {hives.map((hive) => (
            <Link key={hive.id} to={`/hives/${hive.id}`}>
              <GlassCard hover className="h-full">
                <GlassCard.Content>
                  {/* Header */}
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-5 h-5 text-[var(--color-neon-cyan)]" />
                      <h3 className="font-medium text-[var(--color-text-primary)]">
                        {hive.name ?? hive.id}
                      </h3>
                    </div>
                    {hive.activeWorktreeCount > 0 && (
                      <Badge variant="cyan" size="sm">
                        {hive.activeWorktreeCount} active
                      </Badge>
                    )}
                  </div>

                  {/* Repositories */}
                  <div className="space-y-2 mb-4">
                    {hive.repositories.slice(0, 3).map((repo) => (
                      <div
                        key={repo.name}
                        className="flex items-center gap-2 text-sm text-[var(--color-text-secondary)]"
                      >
                        <Folder className="w-3.5 h-3.5" />
                        <span className="truncate">{repo.name}</span>
                        {repo.defaultBranch && (
                          <span className="text-xs text-[var(--color-text-muted)]">
                            ({repo.defaultBranch})
                          </span>
                        )}
                      </div>
                    ))}
                    {hive.repositories.length > 3 && (
                      <div className="text-xs text-[var(--color-text-muted)]">
                        +{hive.repositories.length - 3} more
                      </div>
                    )}
                  </div>

                  {/* Footer info */}
                  <div className="flex items-center gap-4 text-xs text-[var(--color-text-muted)]">
                    <span>Cleanup: {hive.cleanupPolicy}</span>
                    <span>Created {new Date(hive.createdAt).toLocaleDateString()}</span>
                  </div>
                </GlassCard.Content>
              </GlassCard>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
