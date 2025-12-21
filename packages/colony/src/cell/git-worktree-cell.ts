import { exec } from "child_process";
import { promisify } from "util";
import * as path from "path";
import * as fs from "fs/promises";
import { glob } from "glob";
import { BaseCell } from "./base-cell";
import type { GitWorktreeCellConfig, HiveContext, CommandResult, ExecOptions } from "./types";

const execAsync = promisify(exec);

/**
 * Escape a shell argument to prevent command injection.
 * This function escapes dangerous shell metacharacters.
 *
 * @param arg - The argument to escape
 * @returns The escaped argument safe for shell execution
 */
function escapeShellArg(arg: string): string {
  // Replace single quotes with '\'' (end quote, escaped quote, start quote)
  // This is the safest way to escape for POSIX shells
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

/**
 * Validate that a branch name doesn't contain dangerous shell metacharacters.
 *
 * @param branchName - The branch name to validate
 * @param fieldName - The name of the field (for error messages)
 * @throws {Error} If the branch name contains dangerous characters
 */
function validateBranchName(branchName: string, fieldName: string): void {
  // Check for shell metacharacters that could enable command injection
  const dangerousChars = /[;|&$`()'"\\<>\n\r\t]/;
  if (dangerousChars.test(branchName)) {
    throw new Error(
      `Invalid ${fieldName}: "${branchName}" contains dangerous shell metacharacters`
    );
  }
}

/**
 * Error specific to GitWorktreeCell operations.
 */
export class GitWorktreeCellError extends Error {
  constructor(
    message: string,
    public readonly cellId: string,
    public readonly command?: string,
    public readonly stderr?: string
  ) {
    super(message);
    this.name = "GitWorktreeCellError";
  }
}

/**
 * Cell implementation using git worktrees for isolated branch work.
 *
 * A GitWorktreeCell creates a git worktree for a specific branch,
 * providing an isolated working directory for a drone to operate in.
 *
 * Lifecycle:
 * 1. attach(): Creates git worktree and sets up environment
 * 2. occupy(): Marks cell as in-use by a drone
 * 3. release(): Marks cell as available
 * 4. detach(): Removes git worktree and cleans up
 *
 * @example
 * ```typescript
 * const cell = new GitWorktreeCell({
 *   repository: "myrepo",
 *   branch: "feature/new-feature"
 * });
 *
 * await cell.attach(hiveContext);
 * const files = await cell.listFiles("**\/*.ts");
 * await cell.detach();
 * ```
 */
export class GitWorktreeCell extends BaseCell {
  override readonly type = "git-worktree" as const;

  private readonly config: GitWorktreeCellConfig;
  private worktreePath: string | undefined;
  private repositoryPath: string | undefined;

  /**
   * Creates a new GitWorktreeCell.
   *
   * @param config - Configuration for the git worktree cell
   */
  constructor(config: GitWorktreeCellConfig) {
    super("git-worktree");
    if (!config.repository || config.repository.trim() === "") {
      throw new Error("Repository name is required");
    }

    // Validate branch names to prevent command injection
    if (config.branch) {
      validateBranchName(config.branch, "branch");
    }
    if (config.newBranch) {
      validateBranchName(config.newBranch, "newBranch");
    }
    if (config.baseBranch) {
      validateBranchName(config.baseBranch, "baseBranch");
    }
    if (config.suffix) {
      validateBranchName(config.suffix, "suffix");
    }

    this.config = config;
  }

  // =========================================================================
  // Lifecycle Methods
  // =========================================================================

  /**
   * Attach this cell to a hive by creating a git worktree.
   *
   * This method:
   * 1. Retrieves the repository path from the hive context
   * 2. Validates that it's a git repository
   * 3. Creates a git worktree for the specified branch
   * 4. Sets the cell status to idle
   *
   * @param context - Hive context providing repository information
   * @throws {GitWorktreeCellError} If repository is not found, invalid, or worktree creation fails
   */
  async attach(context: HiveContext): Promise<void> {
    if (this.isAttached()) {
      throw new GitWorktreeCellError(
        `Cell ${this.id} is already attached to hive ${this._hiveId ?? "unknown"}`,
        this.id
      );
    }

    this.setStatus("creating");

    try {
      // Get repository config and path from context
      const repositoryConfig = context.getRepository(this.config.repository);
      this.repositoryPath = context.getRepositoryPath(this.config.repository);

      if (!this.repositoryPath) {
        throw new GitWorktreeCellError(
          `Repository "${this.config.repository}" not found in hive`,
          this.id
        );
      }

      // Validate it's a git repository
      const isValidRepo = await this.isGitRepository(this.repositoryPath);
      if (!isValidRepo) {
        throw new GitWorktreeCellError(
          `Path "${this.repositoryPath}" is not a valid git repository`,
          this.id,
          "git rev-parse --git-dir"
        );
      }

      // Validate branch configuration
      if (this.config.branch && this.config.newBranch) {
        throw new GitWorktreeCellError(
          "Cannot specify both 'branch' and 'newBranch' - they are mutually exclusive",
          this.id
        );
      }

      // If checking out existing branch, validate it exists
      if (this.config.branch && !this.config.newBranch) {
        const branchValid = await this.branchExists(this.repositoryPath, this.config.branch);
        if (!branchValid) {
          throw new GitWorktreeCellError(
            `Branch "${this.config.branch}" does not exist in repository`,
            this.id,
            `git rev-parse --verify "${this.config.branch}"`
          );
        }
      }

      // Create worktree path
      const suffix = this.config.suffix ?? this.id;
      const worktreeBaseName = `${this.config.repository}-${suffix}`;

      // Use a standard location for worktrees (adjacent to repo)
      const worktreeBaseDir = path.join(path.dirname(this.repositoryPath), ".worktrees");
      await fs.mkdir(worktreeBaseDir, { recursive: true });

      this.worktreePath = path.join(worktreeBaseDir, worktreeBaseName);

      // Build git worktree add command with proper escaping
      let command = "git worktree add";

      if (this.config.newBranch) {
        command += ` -b ${escapeShellArg(this.config.newBranch)}`;
      }

      command += ` ${escapeShellArg(this.worktreePath)}`;

      if (this.config.newBranch) {
        // When creating a new branch, use: baseBranch > repo.defaultBranch > "HEAD"
        const baseBranch = this.config.baseBranch ?? repositoryConfig?.defaultBranch ?? "HEAD";
        command += ` ${escapeShellArg(baseBranch)}`;
      } else if (this.config.branch) {
        // Checking out existing branch
        command += ` ${escapeShellArg(this.config.branch)}`;
      }

      // Execute git worktree add
      try {
        await execAsync(command, { cwd: this.repositoryPath });
        this.setHiveId(context.hiveId);
        this.setStatus("idle");
      } catch (error) {
        // Cleanup worktree if it was created
        if (this.worktreePath) {
          try {
            await execAsync(`git worktree remove --force ${escapeShellArg(this.worktreePath)}`, {
              cwd: this.repositoryPath,
            });
          } catch {
            // Ignore cleanup errors - best effort
          }

          // Remove empty worktree base directory if possible
          const worktreeBaseDir = path.dirname(this.worktreePath);
          try {
            const remaining = await fs.readdir(worktreeBaseDir);
            if (remaining.length === 0) {
              await fs.rmdir(worktreeBaseDir);
            }
          } catch {
            // Ignore - best effort cleanup
          }

          this.worktreePath = undefined;
        }
        throw error;
      }
    } catch (error) {
      this.setStatus("error");

      if (error instanceof GitWorktreeCellError) {
        throw error;
      }

      const err = error as { stderr?: string; code?: number; message?: string };
      throw new GitWorktreeCellError(
        `Failed to create git worktree: ${err.stderr ?? err.message ?? String(error)}`,
        this.id,
        "git worktree add",
        err.stderr
      );
    }
  }

  /**
   * Detach this cell from its hive by removing the git worktree.
   *
   * This method:
   * 1. Validates the cell is not occupied by a drone
   * 2. Removes the git worktree
   * 3. Cleans up the cell state
   *
   * @throws {GitWorktreeCellError} If cell is occupied or worktree removal fails
   */
  async detach(): Promise<void> {
    this.ensureNotOccupied();

    if (!this.isAttached()) {
      throw new GitWorktreeCellError(`Cell ${this.id} is not attached to any hive`, this.id);
    }

    this.setStatus("removing");

    try {
      if (this.worktreePath && this.repositoryPath) {
        // Build git worktree remove command with proper escaping
        const command = `git worktree remove --force ${escapeShellArg(this.worktreePath)}`;

        // Execute git worktree remove
        await execAsync(command, { cwd: this.repositoryPath });
      }

      // Reset state
      this.worktreePath = undefined;
      this.repositoryPath = undefined;
      this.clearHiveId();
      this.setStatus("pending");
    } catch (error) {
      this.setStatus("error");

      const err = error as { stderr?: string; code?: number; message?: string };
      throw new GitWorktreeCellError(
        `Failed to remove git worktree: ${err.stderr ?? err.message ?? String(error)}`,
        this.id,
        "git worktree remove",
        err.stderr
      );
    }
  }

  // =========================================================================
  // File Operations
  // =========================================================================

  /**
   * Get the working directory path for this cell.
   *
   * @returns Absolute path to the worktree directory
   * @throws {GitWorktreeCellError} If cell is not attached
   */
  getWorkingDirectory(): string {
    this.ensureAttached();

    if (!this.worktreePath) {
      throw new GitWorktreeCellError(`Cell ${this.id} has no worktree path`, this.id);
    }

    return this.worktreePath;
  }

  /**
   * Execute a command in the cell's working directory.
   *
   * @param cmd - Command to execute
   * @param options - Execution options (cwd, env, timeout)
   * @returns Command result with stdout, stderr, exitCode, and success flag
   * @throws {GitWorktreeCellError} If cell is not attached
   */
  async executeCommand(cmd: string, options?: ExecOptions): Promise<CommandResult> {
    this.ensureAttached();

    const workingDir = this.getWorkingDirectory();
    const cwd = options?.cwd ? this.validatePath(options.cwd) : workingDir;

    try {
      const execOptions: Parameters<typeof execAsync>[1] = {
        cwd,
        env: options?.env ? { ...process.env, ...options.env } : process.env,
        timeout: options?.timeout,
      };

      const { stdout, stderr } = await execAsync(cmd, execOptions);

      return {
        exitCode: 0,
        stdout: typeof stdout === "string" ? stdout.trim() : stdout.toString().trim(),
        stderr: typeof stderr === "string" ? stderr.trim() : stderr.toString().trim(),
        success: true,
      };
    } catch (error) {
      const err = error as { stdout?: string | Buffer; stderr?: string | Buffer; code?: number };

      const stdoutStr = err.stdout
        ? typeof err.stdout === "string"
          ? err.stdout.trim()
          : err.stdout.toString().trim()
        : "";

      const stderrStr = err.stderr
        ? typeof err.stderr === "string"
          ? err.stderr.trim()
          : err.stderr.toString().trim()
        : "";

      return {
        exitCode: err.code ?? 1,
        stdout: stdoutStr,
        stderr: stderrStr,
        success: false,
      };
    }
  }

  /**
   * Read a file from the cell.
   *
   * @param filePath - Relative path to the file (relative to working directory)
   * @returns File contents as a string
   * @throws {GitWorktreeCellError} If cell is not attached or file cannot be read
   */
  async readFile(filePath: string): Promise<string> {
    this.ensureAttached();

    const absolutePath = this.validatePath(filePath);

    try {
      return await fs.readFile(absolutePath, "utf-8");
    } catch (error) {
      const err = error as { code?: string; message?: string };
      throw new GitWorktreeCellError(
        `Failed to read file "${filePath}": ${err.message ?? String(error)}`,
        this.id
      );
    }
  }

  /**
   * Write a file to the cell.
   *
   * @param filePath - Relative path to the file (relative to working directory)
   * @param content - File content to write
   * @throws {GitWorktreeCellError} If cell is not attached or file cannot be written
   */
  async writeFile(filePath: string, content: string): Promise<void> {
    this.ensureAttached();

    const absolutePath = this.validatePath(filePath);

    try {
      // Ensure parent directory exists
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      await fs.writeFile(absolutePath, content, "utf-8");
    } catch (error) {
      const err = error as { code?: string; message?: string };
      throw new GitWorktreeCellError(
        `Failed to write file "${filePath}": ${err.message ?? String(error)}`,
        this.id
      );
    }
  }

  /**
   * List files matching a glob pattern.
   *
   * @param pattern - Glob pattern (e.g., "**\/*.ts", "src/**\/*.json")
   * @returns Array of file paths relative to the working directory
   * @throws {GitWorktreeCellError} If cell is not attached or glob fails
   */
  async listFiles(pattern: string): Promise<string[]> {
    this.ensureAttached();

    const workingDir = this.getWorkingDirectory();

    try {
      const files = await glob(pattern, {
        cwd: workingDir,
        nodir: true,
        dot: true,
      });

      return files;
    } catch (error) {
      const err = error as { message?: string };
      throw new GitWorktreeCellError(
        `Failed to list files with pattern "${pattern}": ${err.message ?? String(error)}`,
        this.id
      );
    }
  }

  /**
   * Check if a file exists in the cell.
   *
   * @param filePath - Relative path to the file (relative to working directory)
   * @returns true if file exists, false otherwise
   * @throws {GitWorktreeCellError} If cell is not attached
   */
  async fileExists(filePath: string): Promise<boolean> {
    this.ensureAttached();

    const absolutePath = this.validatePath(filePath);

    try {
      await fs.access(absolutePath);
      return true;
    } catch {
      return false;
    }
  }

  // =========================================================================
  // Private Helpers
  // =========================================================================

  /**
   * Check if a directory is a valid git repository.
   *
   * @param repoPath - Path to check
   * @returns true if valid git repository, false otherwise
   */
  private async isGitRepository(repoPath: string): Promise<boolean> {
    try {
      await execAsync("git rev-parse --git-dir", { cwd: repoPath });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Check if a branch exists in the repository.
   *
   * @param repoPath - Path to the repository
   * @param branch - Branch name to check
   * @returns true if branch exists, false otherwise
   */
  private async branchExists(repoPath: string, branch: string): Promise<boolean> {
    try {
      // Check local branch
      await execAsync(`git rev-parse --verify ${escapeShellArg(branch)}`, { cwd: repoPath });
      return true;
    } catch {
      // Also check remote branches (e.g., origin/main)
      try {
        await execAsync(`git rev-parse --verify ${escapeShellArg(`origin/${branch}`)}`, {
          cwd: repoPath,
        });
        return true;
      } catch {
        return false;
      }
    }
  }
}
