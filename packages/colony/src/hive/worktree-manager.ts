import { exec } from "child_process";
import { promisify } from "util";
import * as path from "path";
import * as fs from "fs/promises";
import type {
  WorktreeManager,
  WorktreeConfig,
  Worktree,
  WorktreeInfo,
  WorktreeOperationResult,
} from "./types";
import { GitWorktreeError } from "./errors";

const execAsync = promisify(exec);

/**
 * Generates a unique worktree ID.
 */
function generateWorktreeId(): string {
  return `wt_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Default implementation of WorktreeManager using git CLI.
 */
export class DefaultWorktreeManager implements WorktreeManager {
  /**
   * Validates that a path is a valid git repository.
   *
   * @param repositoryPath - Path to check
   * @returns true if valid git repository
   */
  async isGitRepository(repositoryPath: string): Promise<boolean> {
    try {
      await execAsync("git rev-parse --git-dir", { cwd: repositoryPath });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Checks if a branch exists in the repository.
   *
   * @param repositoryPath - Path to the repository
   * @param branch - Branch name to check
   * @returns true if branch exists
   */
  async branchExists(repositoryPath: string, branch: string): Promise<boolean> {
    try {
      // Check both local and remote branches
      await execAsync(`git rev-parse --verify "${branch}"`, { cwd: repositoryPath });
      return true;
    } catch {
      // Also check remote branches (e.g., origin/main)
      try {
        await execAsync(`git rev-parse --verify "origin/${branch}"`, { cwd: repositoryPath });
        return true;
      } catch {
        return false;
      }
    }
  }

  /**
   * Gets the current HEAD reference (branch name or commit).
   *
   * @param repositoryPath - Path to the repository
   * @returns Branch name or "HEAD" if detached
   */
  async getCurrentBranch(repositoryPath: string): Promise<string> {
    try {
      const { stdout } = await execAsync("git branch --show-current", { cwd: repositoryPath });
      return stdout.trim() || "HEAD";
    } catch {
      return "HEAD";
    }
  }

  async create(
    hiveId: string,
    repositoryPath: string,
    worktreeBaseDir: string,
    config: WorktreeConfig
  ): Promise<WorktreeOperationResult> {
    const worktreeId = generateWorktreeId();
    const suffix = config.suffix ?? worktreeId;
    const worktreePath = path.join(worktreeBaseDir, `${config.repositoryName}-${suffix}`);

    try {
      // Validate repository path
      const isValidRepo = await this.isGitRepository(repositoryPath);
      if (!isValidRepo) {
        const gitError = new GitWorktreeError(
          `Invalid git repository: ${repositoryPath}`,
          hiveId,
          config.repositoryName,
          "git rev-parse --git-dir"
        );
        return { success: false, error: gitError };
      }

      // Validate branch exists (if specified and not creating new branch)
      if (config.branch && !config.newBranch) {
        const branchValid = await this.branchExists(repositoryPath, config.branch);
        if (!branchValid) {
          const gitError = new GitWorktreeError(
            `Branch "${config.branch}" does not exist in repository`,
            hiveId,
            config.repositoryName,
            `git rev-parse --verify "${config.branch}"`
          );
          return { success: false, error: gitError };
        }
      }

      // Ensure base directory exists
      await fs.mkdir(worktreeBaseDir, { recursive: true });

      // Build git worktree command
      const args = ["worktree", "add"];

      if (config.newBranch) {
        args.push("-b", config.newBranch);
      }

      args.push(worktreePath);

      if (config.branch && !config.newBranch) {
        args.push(config.branch);
      }

      const command = `git ${args.join(" ")}`;

      await execAsync(command, { cwd: repositoryPath });

      // Determine the branch name
      let branchName: string;
      if (config.newBranch) {
        branchName = config.newBranch;
      } else if (config.branch) {
        branchName = config.branch;
      } else {
        // Get current branch from the worktree
        try {
          const { stdout } = await execAsync("git branch --show-current", {
            cwd: worktreePath,
          });
          branchName = stdout.trim() || "HEAD";
        } catch {
          branchName = "HEAD";
        }
      }

      const worktree: Worktree = {
        id: worktreeId,
        hiveId,
        repositoryName: config.repositoryName,
        path: worktreePath,
        branch: branchName,
        status: "ready",
        droneId: undefined,
        createdAt: new Date(),
      };

      return { success: true, worktree };
    } catch (error) {
      const err = error as { stderr?: string; code?: number };
      const gitError = new GitWorktreeError(
        `Failed to create worktree: ${err.stderr ?? String(error)}`,
        hiveId,
        config.repositoryName,
        `git worktree add`,
        {
          ...(err.stderr !== undefined ? { stderr: err.stderr } : {}),
          ...(err.code !== undefined ? { exitCode: err.code } : {}),
        }
      );
      return { success: false, error: gitError };
    }
  }

  async remove(worktree: Worktree, force = false): Promise<WorktreeOperationResult> {
    try {
      // Find the main repository by reading the .git file in the worktree
      const gitFilePath = path.join(worktree.path, ".git");

      let mainRepoPath: string;

      try {
        const gitContent = await fs.readFile(gitFilePath, "utf-8");
        const match = /gitdir:\s*(.+)/.exec(gitContent);

        if (!match?.[1]) {
          throw new Error("Cannot find main repository for worktree");
        }

        // gitdir points to .git/worktrees/<name>, go up to get repo
        mainRepoPath = path.resolve(path.dirname(match[1].trim()), "..", "..");
      } catch (readError) {
        // If we can't read the .git file, try to find the repo via git rev-parse
        try {
          const { stdout } = await execAsync("git rev-parse --git-common-dir", {
            cwd: worktree.path,
          });
          mainRepoPath = path.resolve(stdout.trim(), "..");
        } catch {
          throw readError;
        }
      }

      const args = ["worktree", "remove"];
      if (force) {
        args.push("--force");
      }
      args.push(worktree.path);

      const command = `git ${args.join(" ")}`;

      await execAsync(command, { cwd: mainRepoPath });

      return { success: true };
    } catch (error) {
      const err = error as { stderr?: string; code?: number };
      const gitError = new GitWorktreeError(
        `Failed to remove worktree: ${err.stderr ?? String(error)}`,
        worktree.hiveId,
        worktree.repositoryName,
        `git worktree remove`,
        {
          ...(err.stderr !== undefined ? { stderr: err.stderr } : {}),
          ...(err.code !== undefined ? { exitCode: err.code } : {}),
          worktreeId: worktree.id,
        }
      );
      return { success: false, error: gitError };
    }
  }

  async list(repositoryPath: string): Promise<WorktreeInfo[]> {
    try {
      const { stdout } = await execAsync("git worktree list --porcelain", {
        cwd: repositoryPath,
      });

      return this.parseWorktreeList(stdout);
    } catch {
      return [];
    }
  }

  async exists(worktreePath: string): Promise<boolean> {
    try {
      const stat = await fs.stat(worktreePath);
      if (!stat.isDirectory()) {
        return false;
      }

      // Check if it's a valid worktree by looking for .git file
      const gitFilePath = path.join(worktreePath, ".git");
      const gitStat = await fs.stat(gitFilePath);
      return gitStat.isFile();
    } catch {
      return false;
    }
  }

  /**
   * Parses the output of `git worktree list --porcelain`.
   *
   * Porcelain format:
   * worktree /path/to/worktree
   * HEAD abc123...
   * branch refs/heads/main
   * (blank line)
   */
  private parseWorktreeList(output: string): WorktreeInfo[] {
    const worktrees: WorktreeInfo[] = [];
    const entries = output.trim().split("\n\n");

    for (const entry of entries) {
      if (!entry.trim()) continue;

      const lines = entry.split("\n");
      let worktreePath = "";
      let branch = "";

      for (const line of lines) {
        if (line.startsWith("worktree ")) {
          worktreePath = line.slice(9);
        } else if (line.startsWith("branch ")) {
          // refs/heads/main -> main
          const refPath = line.slice(7);
          branch = refPath.replace(/^refs\/heads\//, "");
        } else if (line === "detached") {
          branch = "HEAD (detached)";
        }
      }

      if (worktreePath) {
        // We don't have full info from git worktree list, so we fill in what we can
        // The caller would need to match these with their tracked worktrees
        worktrees.push({
          id: "", // Unknown from git output
          hiveId: "", // Unknown from git output
          repositoryName: "", // Unknown from git output
          path: worktreePath,
          branch: branch || "HEAD",
          status: "ready", // Assume ready if it's in the list
          droneId: undefined,
          createdAt: new Date(), // Unknown from git output
        });
      }
    }

    return worktrees;
  }
}
