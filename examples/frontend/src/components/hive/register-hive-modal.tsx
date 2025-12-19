import { useState } from "react";
import { X, Plus, Trash2, Folder, GitBranch } from "lucide-react";
import { useHiveContext } from "../../context/hive-context";
import { Button } from "../ui/button";
import type { RegisterHiveBody, WorktreeCleanupPolicy } from "../../api/types";

interface RepositoryInput {
  name: string;
  path: string;
  defaultBranch: string;
}

/**
 * Modal for registering a new hive.
 *
 * A hive is a collection of repositories that can be used to create
 * isolated worktrees for drones to work in.
 */
export function RegisterHiveModal() {
  const { showRegisterModal, setShowRegisterModal, registerHive } = useHiveContext();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [hiveId, setHiveId] = useState("");
  const [hiveName, setHiveName] = useState("");
  const [repositories, setRepositories] = useState<RepositoryInput[]>([
    { name: "", path: "", defaultBranch: "" },
  ]);
  const [worktreeBaseDir, setWorktreeBaseDir] = useState("");
  const [cleanupPolicy, setCleanupPolicy] = useState<WorktreeCleanupPolicy>("manual");

  const resetForm = () => {
    setHiveId("");
    setHiveName("");
    setRepositories([{ name: "", path: "", defaultBranch: "" }]);
    setWorktreeBaseDir("");
    setCleanupPolicy("manual");
    setError(null);
  };

  const handleClose = () => {
    setShowRegisterModal(false);
    resetForm();
  };

  const addRepository = () => {
    setRepositories([...repositories, { name: "", path: "", defaultBranch: "" }]);
  };

  const removeRepository = (index: number) => {
    if (repositories.length > 1) {
      setRepositories(repositories.filter((_, i) => i !== index));
    }
  };

  const updateRepository = (index: number, field: keyof RepositoryInput, value: string) => {
    const updated = [...repositories];
    const repo = updated[index];
    if (repo) {
      repo[field] = value;
      // Auto-fill name from path if name is empty
      if (field === "path" && !repo.name) {
        const pathParts = value.split("/");
        repo.name = pathParts[pathParts.length - 1] ?? "";
      }
      setRepositories(updated);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validation
    if (!hiveId.trim()) {
      setError("Hive ID is required");
      return;
    }

    const validRepos = repositories.filter((r) => r.name.trim() && r.path.trim());
    if (validRepos.length === 0) {
      setError("At least one repository with name and path is required");
      return;
    }

    try {
      setLoading(true);

      const body: RegisterHiveBody = {
        id: hiveId.trim(),
        repositories: validRepos.map((r) => {
          const repo: { name: string; path: string; defaultBranch?: string } = {
            name: r.name.trim(),
            path: r.path.trim(),
          };
          if (r.defaultBranch.trim()) {
            repo.defaultBranch = r.defaultBranch.trim();
          }
          return repo;
        }),
        cleanupPolicy,
      };

      if (hiveName.trim()) {
        body.name = hiveName.trim();
      }

      if (worktreeBaseDir.trim()) {
        body.worktreeBaseDir = worktreeBaseDir.trim();
      }

      await registerHive(body);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register hive");
    } finally {
      setLoading(false);
    }
  };

  if (!showRegisterModal) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={handleClose} />

      {/* Modal */}
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-hidden glass-card rounded-xl border border-[var(--color-border)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[var(--color-neon-cyan)]/10">
              <GitBranch className="w-5 h-5 text-[var(--color-neon-cyan)]" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
                Register Hive
              </h2>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Create a new hive to manage repositories and worktrees
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-[var(--color-bg-hover)] rounded-lg transition-colors"
          >
            <X className="w-5 h-5 text-[var(--color-text-muted)]" />
          </button>
        </div>

        {/* Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="overflow-y-auto max-h-[calc(90vh-140px)]"
        >
          <div className="p-4 space-y-6">
            {/* Error */}
            {error && (
              <div className="p-3 bg-[var(--color-error)]/10 border border-[var(--color-error)]/30 rounded-lg text-sm text-[var(--color-error)]">
                {error}
              </div>
            )}

            {/* Hive ID and Name */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                  Hive ID <span className="text-[var(--color-error)]">*</span>
                </label>
                <input
                  type="text"
                  value={hiveId}
                  onChange={(e) => {
                    setHiveId(e.target.value);
                  }}
                  placeholder="my-project-hive"
                  className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50 focus:border-[var(--color-neon-cyan)]"
                />
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Unique identifier for this hive
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                  Display Name
                </label>
                <input
                  type="text"
                  value={hiveName}
                  onChange={(e) => {
                    setHiveName(e.target.value);
                  }}
                  placeholder="My Project"
                  className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50 focus:border-[var(--color-neon-cyan)]"
                />
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Human-readable name (optional)
                </p>
              </div>
            </div>

            {/* Repositories */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-[var(--color-text-secondary)]">
                  Repositories <span className="text-[var(--color-error)]">*</span>
                </label>
                <Button type="button" variant="ghost" size="sm" onClick={addRepository}>
                  <Plus className="w-4 h-4" />
                  Add Repository
                </Button>
              </div>
              <div className="space-y-3">
                {repositories.map((repo, index) => (
                  <div
                    key={index}
                    className="p-3 bg-[var(--color-bg-elevated)] rounded-lg border border-[var(--color-border)]"
                  >
                    <div className="flex items-start gap-3">
                      <Folder className="w-5 h-5 text-[var(--color-text-muted)] mt-2 flex-shrink-0" />
                      <div className="flex-1 grid grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={repo.name}
                          onChange={(e) => {
                            updateRepository(index, "name", e.target.value);
                          }}
                          placeholder="repo-name"
                          className="px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                        />
                        <input
                          type="text"
                          value={repo.path}
                          onChange={(e) => {
                            updateRepository(index, "path", e.target.value);
                          }}
                          placeholder="/path/to/repository"
                          className="col-span-2 px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm font-mono text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={repo.defaultBranch}
                          onChange={(e) => {
                            updateRepository(index, "defaultBranch", e.target.value);
                          }}
                          placeholder="auto"
                          title="Leave empty to auto-detect from HEAD"
                          className="w-24 px-2 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            removeRepository(index);
                          }}
                          disabled={repositories.length === 1}
                          className="p-2 hover:bg-[var(--color-bg-hover)] rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-4 h-4 text-[var(--color-text-muted)]" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Advanced Options */}
            <details className="group">
              <summary className="cursor-pointer text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]">
                Advanced Options
              </summary>
              <div className="mt-4 space-y-4 pl-4 border-l-2 border-[var(--color-border)]">
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                    Worktree Base Directory
                  </label>
                  <input
                    type="text"
                    value={worktreeBaseDir}
                    onChange={(e) => {
                      setWorktreeBaseDir(e.target.value);
                    }}
                    placeholder="/tmp/worktrees (auto-generated if empty)"
                    className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm font-mono text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                    Cleanup Policy
                  </label>
                  <select
                    value={cleanupPolicy}
                    onChange={(e) => {
                      setCleanupPolicy(e.target.value as WorktreeCleanupPolicy);
                    }}
                    className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                  >
                    <option value="manual">Manual - Keep worktrees until explicitly removed</option>
                    <option value="on-complete">
                      On Complete - Remove worktree when drone retires
                    </option>
                    <option value="on-error">On Error - Remove worktree only on error</option>
                  </select>
                </div>
              </div>
            </details>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 p-4 border-t border-[var(--color-border)] bg-[var(--color-bg-dark)]/30">
            <Button type="button" variant="ghost" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Registering..." : "Register Hive"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
