import { useState, useEffect } from "react";
import { X, GitBranch, FolderGit, Bot } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useHiveContext } from "../../context/hive-context";
import { useDroneContext } from "../../context/drone-context";
import { Button } from "../ui/button";
import { api } from "../../api/client";
import type { CreateWorktreeBody, Model, PermissionMode } from "../../api/types";

/**
 * Modal for creating a worktree with optional drone creation.
 *
 * Creates a git worktree and optionally spawns a drone in it.
 */
export function CreateWorktreeModal() {
  const navigate = useNavigate();
  const { showCreateWorktreeModal, setShowCreateWorktreeModal, currentHive, createWorktree } =
    useHiveContext();
  const { refreshDrones } = useDroneContext();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Worktree config
  const [repositoryName, setRepositoryName] = useState("");
  const [branch, setBranch] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [branchMode, setBranchMode] = useState<"existing" | "new">("existing");
  const [suffix, setSuffix] = useState("");

  // Drone config (optional)
  const [createDrone, setCreateDrone] = useState(false);
  const [model, setModel] = useState<Model>("sonnet");
  const [permissionMode, setPermissionMode] = useState<PermissionMode>("bypassPermissions");
  const [systemPrompt, setSystemPrompt] = useState("");

  // Reset form when hive changes
  useEffect(() => {
    if (currentHive && currentHive.repositories.length > 0) {
      const firstRepo = currentHive.repositories[0];
      if (firstRepo) {
        setRepositoryName(firstRepo.name);
        // Only set branch if defaultBranch is explicitly configured
        setBranch(firstRepo.defaultBranch ?? "");
      }
    }
  }, [currentHive]);

  const resetForm = () => {
    setBranch("");
    setNewBranch("");
    setBranchMode("existing");
    setSuffix("");
    setCreateDrone(false);
    setModel("sonnet");
    setPermissionMode("bypassPermissions");
    setSystemPrompt("");
    setError(null);
  };

  const handleClose = () => {
    setShowCreateWorktreeModal(false);
    resetForm();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentHive) {
      setError("No hive selected");
      return;
    }

    if (!repositoryName) {
      setError("Please select a repository");
      return;
    }

    // Only require branch name for new branch mode
    if (branchMode === "new" && !newBranch) {
      setError("Please enter a new branch name");
      return;
    }

    try {
      setLoading(true);

      // Step 1: Create the worktree
      const worktreeBody: CreateWorktreeBody = {
        repositoryName,
        // For existing branch: only include if specified, otherwise backend uses HEAD
        // For new branch: always include the new branch name
        ...(branchMode === "existing" && branch ? { branch } : {}),
        ...(branchMode === "new" ? { newBranch } : {}),
        ...(suffix && { suffix }),
      };

      const worktree = await createWorktree(currentHive.id, worktreeBody);

      // Step 2: Optionally create a drone in the worktree
      if (createDrone) {
        const drone = await api.createDrone({
          cwd: worktree.path,
          model,
          permissionMode,
          ...(systemPrompt && { systemPrompt }),
          hiveId: currentHive.id,
          worktreeId: worktree.id,
        });

        await refreshDrones();
        handleClose();

        // Navigate to the new drone's chat
        void navigate(`/drone/${drone.id}`);
      } else {
        handleClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create worktree");
    } finally {
      setLoading(false);
    }
  };

  if (!showCreateWorktreeModal || !currentHive) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={handleClose} />

      {/* Modal */}
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-hidden glass-card rounded-xl border border-[var(--color-border)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[var(--color-neon-cyan)]/10">
              <FolderGit className="w-5 h-5 text-[var(--color-neon-cyan)]" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
                New Worktree
              </h2>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Create worktree in{" "}
                <span className="text-[var(--color-neon-cyan)]">
                  {currentHive.name ?? currentHive.id}
                </span>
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

            {/* Repository Selection */}
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                Repository <span className="text-[var(--color-error)]">*</span>
              </label>
              <select
                value={repositoryName}
                onChange={(e) => {
                  setRepositoryName(e.target.value);
                  const repo = currentHive.repositories.find((r) => r.name === e.target.value);
                  if (repo?.defaultBranch) {
                    setBranch(repo.defaultBranch);
                  }
                }}
                className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
              >
                {currentHive.repositories.map((repo) => (
                  <option key={repo.name} value={repo.name}>
                    {repo.name} ({repo.path})
                  </option>
                ))}
              </select>
            </div>

            {/* Branch Mode Selection */}
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                Branch
              </label>
              <div className="flex gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => {
                    setBranchMode("existing");
                  }}
                  className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-colors ${
                    branchMode === "existing"
                      ? "bg-[var(--color-neon-cyan)]/10 border-[var(--color-neon-cyan)] text-[var(--color-neon-cyan)]"
                      : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]"
                  }`}
                >
                  Existing Branch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBranchMode("new");
                  }}
                  className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-colors ${
                    branchMode === "new"
                      ? "bg-[var(--color-neon-purple)]/10 border-[var(--color-neon-purple)] text-[var(--color-neon-purple)]"
                      : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]"
                  }`}
                >
                  New Branch
                </button>
              </div>

              {branchMode === "existing" ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-[var(--color-text-muted)]" />
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => {
                        setBranch(e.target.value);
                      }}
                      placeholder="Leave empty to use HEAD"
                      className="flex-1 px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                    />
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Leave empty to use the current HEAD of the repository
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-[var(--color-neon-purple)]" />
                    <input
                      type="text"
                      value={newBranch}
                      onChange={(e) => {
                        setNewBranch(e.target.value);
                      }}
                      placeholder="feature/my-new-feature"
                      className="flex-1 px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-purple)]/50"
                    />
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Will be created from the repository's current HEAD
                  </p>
                </div>
              )}
            </div>

            {/* Suffix (optional) */}
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                Worktree Suffix
              </label>
              <input
                type="text"
                value={suffix}
                onChange={(e) => {
                  setSuffix(e.target.value);
                }}
                placeholder="Optional suffix (e.g., 'experiment-1')"
                className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
              />
              <p className="mt-2 text-xs text-[var(--color-text-muted)]">
                Used to uniquely identify this worktree. If not provided, a random suffix will be
                generated.
              </p>
            </div>

            {/* Create Drone Toggle */}
            <div className="pt-2 border-t border-[var(--color-border)]">
              <label className="flex items-center gap-3 cursor-pointer">
                <div className="relative">
                  <input
                    type="checkbox"
                    checked={createDrone}
                    onChange={(e) => {
                      setCreateDrone(e.target.checked);
                    }}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-[var(--color-bg-input)] rounded-full peer peer-checked:bg-[var(--color-neon-purple)] transition-colors"></div>
                  <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-5"></div>
                </div>
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-[var(--color-neon-purple)]" />
                  <span className="text-sm font-medium text-[var(--color-text-primary)]">
                    Create drone in worktree
                  </span>
                </div>
              </label>
              <p className="mt-2 text-xs text-[var(--color-text-muted)] ml-14">
                Spawn an AI agent immediately after creating the worktree
              </p>
            </div>

            {/* Drone Config (shown when createDrone is true) */}
            {createDrone && (
              <div className="space-y-4 pl-4 border-l-2 border-[var(--color-neon-purple)]/30">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                      Model
                    </label>
                    <select
                      value={model}
                      onChange={(e) => {
                        setModel(e.target.value as Model);
                      }}
                      className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-purple)]/50"
                    >
                      <option value="haiku">Haiku (Fast)</option>
                      <option value="sonnet">Sonnet (Balanced)</option>
                      <option value="opus">Opus (Powerful)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                      Permission Mode
                    </label>
                    <select
                      value={permissionMode}
                      onChange={(e) => {
                        setPermissionMode(e.target.value as PermissionMode);
                      }}
                      className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-purple)]/50"
                    >
                      <option value="default">Default</option>
                      <option value="acceptEdits">Accept Edits</option>
                      <option value="bypassPermissions">Bypass Permissions</option>
                      <option value="plan">Plan Mode</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                    System Prompt
                  </label>
                  <textarea
                    value={systemPrompt}
                    onChange={(e) => {
                      setSystemPrompt(e.target.value);
                    }}
                    placeholder="Optional custom system prompt..."
                    rows={3}
                    className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-purple)]/50 resize-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 p-4 border-t border-[var(--color-border)] bg-[var(--color-bg-dark)]/30">
            <Button type="button" variant="ghost" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading
                ? "Creating..."
                : createDrone
                  ? "Create Worktree & Drone"
                  : "Create Worktree"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
