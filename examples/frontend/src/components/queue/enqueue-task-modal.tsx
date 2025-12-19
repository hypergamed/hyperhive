import { useState, useEffect } from "react";
import { X, ListTodo, GitBranch } from "lucide-react";
import { useHiveContext } from "../../context/hive-context";
import { useQueueContext } from "../../context/queue-context";
import { Button } from "../ui/button";
import type { EnqueueTaskBody, TaskPriority, Model, PermissionMode } from "../../api/types";

/**
 * Modal for enqueueing a new task.
 *
 * A task represents work to be done in a hive - it will create a worktree
 * and spawn a drone to execute the prompt.
 */
export function EnqueueTaskModal() {
  const { showEnqueueModal, setShowEnqueueModal, enqueueTask } = useQueueContext();
  const { hives } = useHiveContext();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hive and repository selection
  const [hiveId, setHiveId] = useState("");
  const [repositoryName, setRepositoryName] = useState("");

  // Worktree config
  const [branch, setBranch] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [branchMode, setBranchMode] = useState<"existing" | "new">("existing");

  // Task config
  const [prompt, setPrompt] = useState("");
  const [priority, setPriority] = useState<TaskPriority>(3);

  // Drone config
  const [model, setModel] = useState<Model>("sonnet");
  const [permissionMode, setPermissionMode] = useState<PermissionMode>("bypassPermissions");

  // Get selected hive
  const selectedHive = hives.find((h) => h.id === hiveId);

  // Initialize with first hive when hives load
  useEffect(() => {
    if (hives.length > 0 && !hiveId) {
      const firstHive = hives[0];
      if (firstHive) {
        setHiveId(firstHive.id);
        const firstRepo = firstHive.repositories[0];
        if (firstRepo) {
          setRepositoryName(firstRepo.name);
          setBranch(firstRepo.defaultBranch ?? "");
        }
      }
    }
  }, [hives, hiveId]);

  // Update repository when hive changes
  useEffect(() => {
    if (selectedHive && selectedHive.repositories.length > 0) {
      const firstRepo = selectedHive.repositories[0];
      if (firstRepo) {
        setRepositoryName(firstRepo.name);
        setBranch(firstRepo.defaultBranch ?? "");
      }
    }
  }, [selectedHive]);

  const resetForm = () => {
    setPrompt("");
    setPriority(3);
    setBranch("");
    setNewBranch("");
    setBranchMode("existing");
    setModel("sonnet");
    setPermissionMode("bypassPermissions");
    setError(null);
  };

  const handleClose = () => {
    setShowEnqueueModal(false);
    resetForm();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!hiveId) {
      setError("Please select a hive");
      return;
    }

    if (!repositoryName) {
      setError("Please select a repository");
      return;
    }

    if (!prompt.trim()) {
      setError("Please enter a prompt");
      return;
    }

    // Only require branch name for new branch mode
    if (branchMode === "new" && !newBranch) {
      setError("Please enter a new branch name");
      return;
    }

    try {
      setLoading(true);

      const body: EnqueueTaskBody = {
        hiveId,
        repositoryName,
        worktreeConfig: {
          repositoryName,
          // For existing branch: only include if specified, otherwise backend uses HEAD
          // For new branch: always include the new branch name
          ...(branchMode === "existing" && branch ? { branch } : {}),
          ...(branchMode === "new" ? { newBranch } : {}),
        },
        prompt: prompt.trim(),
        priority,
        droneConfig: {
          model,
          permissionMode,
        },
      };

      await enqueueTask(body);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to enqueue task");
    } finally {
      setLoading(false);
    }
  };

  if (!showEnqueueModal) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={handleClose} />

      {/* Modal */}
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-hidden glass-card rounded-xl border border-[var(--color-border)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-[var(--color-neon-purple)]/10">
              <ListTodo className="w-5 h-5 text-[var(--color-neon-purple)]" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">
                Enqueue Task
              </h2>
              <p className="text-sm text-[var(--color-text-secondary)]">
                Add a new task to the processing queue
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

            {/* No hives warning */}
            {hives.length === 0 && (
              <div className="p-3 bg-[var(--color-warning)]/10 border border-[var(--color-warning)]/30 rounded-lg text-sm text-[var(--color-warning)]">
                No hives registered. Please register a hive first before enqueueing tasks.
              </div>
            )}

            {/* Hive Selection */}
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                Hive <span className="text-[var(--color-error)]">*</span>
              </label>
              <select
                value={hiveId}
                onChange={(e) => {
                  setHiveId(e.target.value);
                }}
                disabled={hives.length === 0}
                className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50 disabled:opacity-50"
              >
                {hives.map((hive) => (
                  <option key={hive.id} value={hive.id}>
                    {hive.name ?? hive.id}
                  </option>
                ))}
              </select>
            </div>

            {/* Repository Selection */}
            {selectedHive && (
              <div>
                <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                  Repository <span className="text-[var(--color-error)]">*</span>
                </label>
                <select
                  value={repositoryName}
                  onChange={(e) => {
                    setRepositoryName(e.target.value);
                    const repo = selectedHive.repositories.find((r) => r.name === e.target.value);
                    if (repo?.defaultBranch) {
                      setBranch(repo.defaultBranch);
                    }
                  }}
                  className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                >
                  {selectedHive.repositories.map((repo) => (
                    <option key={repo.name} value={repo.name}>
                      {repo.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Branch Selection */}
            {selectedHive && (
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
                    Existing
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

                <div className="flex items-center gap-2">
                  <GitBranch
                    className={`w-4 h-4 ${branchMode === "new" ? "text-[var(--color-neon-purple)]" : "text-[var(--color-text-muted)]"}`}
                  />
                  <input
                    type="text"
                    value={branchMode === "existing" ? branch : newBranch}
                    onChange={(e) => {
                      if (branchMode === "existing") {
                        setBranch(e.target.value);
                      } else {
                        setNewBranch(e.target.value);
                      }
                    }}
                    placeholder={branchMode === "existing" ? "main" : "feature/my-feature"}
                    className="flex-1 px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                  />
                </div>
              </div>
            )}

            {/* Prompt */}
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                Task Prompt <span className="text-[var(--color-error)]">*</span>
              </label>
              <textarea
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                }}
                placeholder="Describe the task you want the drone to perform..."
                rows={4}
                className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50 resize-none"
              />
            </div>

            {/* Priority */}
            <div>
              <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                Priority
              </label>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setPriority(p as TaskPriority);
                    }}
                    className={`flex-1 px-3 py-2 text-sm rounded-lg border transition-colors ${
                      priority === p
                        ? "bg-[var(--color-neon-cyan)]/10 border-[var(--color-neon-cyan)] text-[var(--color-neon-cyan)]"
                        : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]"
                    }`}
                  >
                    {p === 1
                      ? "Urgent"
                      : p === 2
                        ? "High"
                        : p === 3
                          ? "Normal"
                          : p === 4
                            ? "Low"
                            : "Lowest"}
                  </button>
                ))}
              </div>
            </div>

            {/* Advanced Drone Config */}
            <details className="group">
              <summary className="cursor-pointer text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]">
                Drone Configuration
              </summary>
              <div className="mt-4 grid grid-cols-2 gap-4 pl-4 border-l-2 border-[var(--color-border)]">
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                    Model
                  </label>
                  <select
                    value={model}
                    onChange={(e) => {
                      setModel(e.target.value as Model);
                    }}
                    className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                  >
                    <option value="haiku">Haiku (Fast)</option>
                    <option value="sonnet">Sonnet (Balanced)</option>
                    <option value="opus">Opus (Powerful)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-[var(--color-text-secondary)] mb-2">
                    Permissions
                  </label>
                  <select
                    value={permissionMode}
                    onChange={(e) => {
                      setPermissionMode(e.target.value as PermissionMode);
                    }}
                    className="w-full px-3 py-2 bg-[var(--color-bg-input)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-neon-cyan)]/50"
                  >
                    <option value="default">Default</option>
                    <option value="acceptEdits">Accept Edits</option>
                    <option value="bypassPermissions">Bypass</option>
                    <option value="plan">Plan Mode</option>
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
            <Button type="submit" disabled={loading || hives.length === 0}>
              {loading ? "Enqueueing..." : "Enqueue Task"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
