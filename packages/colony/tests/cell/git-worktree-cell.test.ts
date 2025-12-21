import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { EventEmitter } from "node:events";
import type {
  Cell,
  CellStatus,
  CellInfo,
  HiveContext,
  CellEvents,
  CommandResult,
  ExecOptions,
  GitWorktreeCellConfig,
  RepositoryConfig,
} from "../../src/cell/types";

/**
 * Mock Git command executor for testing.
 */
interface GitCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Mock implementation of GitWorktreeCell for testing.
 * This simulates git worktree operations without actually creating worktrees.
 */
class MockGitWorktreeCell extends EventEmitter implements Cell {
  readonly id: string;
  readonly type = "git-worktree" as const;
  readonly createdAt: Date;

  private _status: CellStatus = "pending";
  private _hiveId: string | undefined;
  private _droneId: string | undefined;
  private _workingDirectory: string | undefined;
  private _config: GitWorktreeCellConfig;
  private _repositoryPath: string | undefined;

  // Mock git command executor
  private gitExecutor: (cmd: string) => Promise<GitCommandResult>;

  constructor(
    id: string,
    config: GitWorktreeCellConfig,
    gitExecutor?: (cmd: string) => Promise<GitCommandResult>
  ) {
    super();

    // Validate branch names to prevent command injection (matching real implementation)
    if (config.branch) {
      this.validateBranchName(config.branch, "branch");
    }
    if (config.newBranch) {
      this.validateBranchName(config.newBranch, "newBranch");
    }
    if (config.baseBranch) {
      this.validateBranchName(config.baseBranch, "baseBranch");
    }
    if (config.suffix) {
      this.validateBranchName(config.suffix, "suffix");
    }

    this.id = id;
    this.createdAt = new Date();
    this._config = config;
    this.gitExecutor = gitExecutor ?? this.defaultGitExecutor.bind(this);
  }

  get status(): CellStatus {
    return this._status;
  }

  get hiveId(): string | undefined {
    return this._hiveId;
  }

  get droneId(): string | undefined {
    return this._droneId;
  }

  async attach(context: HiveContext): Promise<void> {
    if (this._hiveId !== undefined) {
      throw new Error("Cell is already attached to a hive");
    }

    if (this._status !== "pending") {
      throw new Error(`Cannot attach cell in status: ${this._status}`);
    }

    this.setStatus("creating");

    try {
      // Get repository config
      const repo = context.getRepository(this._config.repository);
      if (!repo) {
        throw new Error(`Repository not found: ${this._config.repository}`);
      }

      // Validate config
      if (this._config.branch && this._config.newBranch) {
        throw new Error("Cannot specify both branch and newBranch");
      }

      this._repositoryPath = repo.path ?? context.getRepositoryPath(this._config.repository);
      if (!this._repositoryPath) {
        throw new Error(`No path found for repository: ${this._config.repository}`);
      }

      // Generate worktree path
      const suffix = this._config.suffix ?? this.id;
      const worktreeName = `${this._config.repository}-${suffix}`;
      this._workingDirectory = `/tmp/worktrees/${worktreeName}`;

      // Create worktree via git command
      if (this._config.newBranch) {
        const baseBranch = this._config.baseBranch ?? repo.defaultBranch ?? "HEAD";
        const cmd = `git worktree add -b ${this._config.newBranch} ${this._workingDirectory} ${baseBranch}`;
        const result = await this.gitExecutor(cmd);

        if (result.exitCode !== 0) {
          throw new Error(`Failed to create worktree: ${result.stderr}`);
        }
      } else {
        const branch = this._config.branch ?? repo.defaultBranch ?? "main";
        const cmd = `git worktree add ${this._workingDirectory} ${branch}`;
        const result = await this.gitExecutor(cmd);

        if (result.exitCode !== 0) {
          throw new Error(`Failed to create worktree: ${result.stderr}`);
        }
      }

      this._hiveId = context.hiveId;
      this.setStatus("idle");
    } catch (error) {
      this.setStatus("error");
      const errorObj = error instanceof Error ? error : new Error(String(error));
      this.emit("error", errorObj);
      throw errorObj;
    }
  }

  async detach(): Promise<void> {
    if (this._hiveId === undefined) {
      throw new Error("Cell is not attached to any hive");
    }

    if (this._status === "occupied") {
      throw new Error("Cannot detach cell while occupied by a drone");
    }

    this.setStatus("removing");

    try {
      // Remove worktree via git command
      if (this._workingDirectory) {
        const cmd = `git worktree remove ${this._workingDirectory} --force`;
        const result = await this.gitExecutor(cmd);

        if (result.exitCode !== 0) {
          throw new Error(`Failed to remove worktree: ${result.stderr}`);
        }
      }

      this._hiveId = undefined;
      this._workingDirectory = undefined;
      this._repositoryPath = undefined;
      this.setStatus("pending");
    } catch (error) {
      this.setStatus("error");
      const errorObj = error instanceof Error ? error : new Error(String(error));
      this.emit("error", errorObj);
      throw errorObj;
    }
  }

  occupy(droneId: string): void {
    if (this._status !== "idle") {
      throw new Error(`Cannot occupy cell in status: ${this._status}`);
    }

    const previousStatus = this._status;
    this._droneId = droneId;
    this._status = "occupied";
    this.emit("status", this._status, previousStatus);
    this.emit("occupied", droneId);
  }

  release(): void {
    if (this._status !== "occupied") {
      throw new Error(`Cannot release cell in status: ${this._status}`);
    }

    const previousStatus = this._status;
    const droneId = this._droneId;
    this._droneId = undefined;
    this._status = "idle";
    this.emit("status", this._status, previousStatus);
    if (droneId) {
      this.emit("released", droneId);
    }
  }

  isOccupied(): boolean {
    return this._status === "occupied";
  }

  isIdle(): boolean {
    return this._status === "idle";
  }

  isAttached(): boolean {
    return this._hiveId !== undefined;
  }

  getWorkingDirectory(): string {
    if (this._workingDirectory === undefined) {
      throw new Error("Cell is not attached");
    }
    return this._workingDirectory;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async executeCommand(cmd: string, options?: ExecOptions): Promise<CommandResult> {
    this.ensureAttached();

    const cwd = options?.cwd ?? this._workingDirectory ?? "";
    const fullCmd = `cd ${cwd} && ${cmd}`;

    // Simulate command execution
    return {
      exitCode: 0,
      stdout: `Executed: ${fullCmd}`,
      stderr: "",
      success: true,
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async readFile(path: string): Promise<string> {
    this.ensureAttached();
    return `Contents of ${path}`;
  }

  // eslint-disable-next-line @typescript-eslint/require-await, @typescript-eslint/no-unused-vars
  async writeFile(_path: string, _content: string): Promise<void> {
    this.ensureAttached();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async listFiles(pattern: string): Promise<string[]> {
    this.ensureAttached();
    return [`file1.ts`, `file2.ts`].filter((f) => f.includes(pattern.replace("*", "")));
  }

  // eslint-disable-next-line @typescript-eslint/require-await, @typescript-eslint/no-unused-vars
  async fileExists(_path: string): Promise<boolean> {
    this.ensureAttached();
    return true;
  }

  getInfo(): CellInfo {
    return {
      id: this.id,
      type: this.type,
      status: this._status,
      hiveId: this._hiveId,
      droneId: this._droneId,
      createdAt: this.createdAt,
      workingDirectory: this._workingDirectory,
    };
  }

  on<K extends keyof CellEvents>(event: K, listener: (...args: CellEvents[K]) => void): this {
    return super.on(event, listener);
  }

  off<K extends keyof CellEvents>(event: K, listener: (...args: CellEvents[K]) => void): this {
    return super.off(event, listener);
  }

  once<K extends keyof CellEvents>(event: K, listener: (...args: CellEvents[K]) => void): this {
    return super.once(event, listener);
  }

  // Helper methods
  private setStatus(newStatus: CellStatus): void {
    const previousStatus = this._status;
    this._status = newStatus;
    this.emit("status", newStatus, previousStatus);
  }

  private ensureAttached(): void {
    if (!this.isAttached()) {
      throw new Error("Cell is not attached");
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await, @typescript-eslint/no-unused-vars
  private async defaultGitExecutor(_cmd: string): Promise<GitCommandResult> {
    return {
      exitCode: 0,
      stdout: "Success",
      stderr: "",
    };
  }

  /**
   * Validate that a branch name doesn't contain dangerous shell metacharacters.
   * Matches the implementation in the real GitWorktreeCell.
   */
  private validateBranchName(branchName: string, fieldName: string): void {
    const dangerousChars = /[;|&$`()'"\\<>\n\r\t]/;
    if (dangerousChars.test(branchName)) {
      throw new Error(
        `Invalid ${fieldName}: "${branchName}" contains dangerous shell metacharacters`
      );
    }
  }
}

describe("GitWorktreeCell", () => {
  let cell: MockGitWorktreeCell;
  let mockContext: HiveContext;
  let gitExecutorMock: ReturnType<typeof vi.fn>;
  let mockRepo: RepositoryConfig;

  beforeEach(() => {
    mockRepo = {
      name: "test-repo",
      path: "/code/test-repo",
      defaultBranch: "main",
    };

    gitExecutorMock = vi.fn().mockResolvedValue({
      exitCode: 0,
      stdout: "Success",
      stderr: "",
    });

    mockContext = {
      hiveId: "test-hive-1",
      getRepository: vi.fn().mockReturnValue(mockRepo),
      getRepositoryPath: vi.fn().mockReturnValue("/code/test-repo"),
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("Attach - Create Worktree", () => {
    it("should create worktree with existing branch", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "feature-branch" },
        gitExecutorMock
      );

      await cell.attach(mockContext);

      expect(gitExecutorMock).toHaveBeenCalledOnce();
      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree add /tmp/worktrees/test-repo-cell-1 feature-branch"
      );
      expect(cell.status).toBe("idle");
      expect(cell.hiveId).toBe("test-hive-1");
    });

    it("should create worktree with new branch", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", newBranch: "feat/new-feature" },
        gitExecutorMock
      );

      await cell.attach(mockContext);

      expect(gitExecutorMock).toHaveBeenCalledOnce();
      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree add -b feat/new-feature /tmp/worktrees/test-repo-cell-1 main"
      );
      expect(cell.status).toBe("idle");
    });

    it("should create worktree with new branch from base branch", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        {
          repository: "test-repo",
          newBranch: "feat/new-feature",
          baseBranch: "develop",
        },
        gitExecutorMock
      );

      await cell.attach(mockContext);

      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree add -b feat/new-feature /tmp/worktrees/test-repo-cell-1 develop"
      );
    });

    it("should use default branch when no branch specified", async () => {
      cell = new MockGitWorktreeCell("cell-1", { repository: "test-repo" }, gitExecutorMock);

      await cell.attach(mockContext);

      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree add /tmp/worktrees/test-repo-cell-1 main"
      );
    });

    it("should use custom suffix in worktree path", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main", suffix: "custom-suffix" },
        gitExecutorMock
      );

      await cell.attach(mockContext);

      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree add /tmp/worktrees/test-repo-custom-suffix main"
      );
    });

    it("should emit status events during attach", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );

      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      await cell.attach(mockContext);

      expect(statusHandler).toHaveBeenCalledTimes(2);
      expect(statusHandler).toHaveBeenNthCalledWith(1, "creating", "pending");
      expect(statusHandler).toHaveBeenNthCalledWith(2, "idle", "creating");
    });

    it("should throw when repository not found", async () => {
      mockContext.getRepository = vi.fn().mockReturnValue(undefined);

      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "unknown-repo", branch: "main" },
        gitExecutorMock
      );

      await expect(cell.attach(mockContext)).rejects.toThrow("Repository not found: unknown-repo");
      expect(cell.status).toBe("error");
    });

    it("should throw when both branch and newBranch are specified", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main", newBranch: "feat/new" },
        gitExecutorMock
      );

      await expect(cell.attach(mockContext)).rejects.toThrow(
        "Cannot specify both branch and newBranch"
      );
      expect(cell.status).toBe("error");
    });

    it("should throw when git command fails", async () => {
      gitExecutorMock.mockResolvedValue({
        exitCode: 1,
        stdout: "",
        stderr: "fatal: invalid reference: nonexistent-branch",
      });

      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "nonexistent-branch" },
        gitExecutorMock
      );

      await expect(cell.attach(mockContext)).rejects.toThrow(
        "Failed to create worktree: fatal: invalid reference: nonexistent-branch"
      );
      expect(cell.status).toBe("error");
    });

    it("should emit error event when attach fails", async () => {
      gitExecutorMock.mockResolvedValue({
        exitCode: 1,
        stdout: "",
        stderr: "Git error",
      });

      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );

      const errorHandler = vi.fn();
      cell.on("error", errorHandler);

      await expect(cell.attach(mockContext)).rejects.toThrow();

      expect(errorHandler).toHaveBeenCalledOnce();
      const calledError = errorHandler.mock.calls[0]?.[0] as Error | undefined;
      expect(calledError).toBeDefined();
      expect(calledError?.message).toContain("Failed to create worktree");
    });
  });

  describe("Detach - Remove Worktree", () => {
    beforeEach(async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );
      await cell.attach(mockContext);
      gitExecutorMock.mockClear();
    });

    it("should remove worktree on detach", async () => {
      await cell.detach();

      expect(gitExecutorMock).toHaveBeenCalledOnce();
      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree remove /tmp/worktrees/test-repo-cell-1 --force"
      );
      expect(cell.status).toBe("pending");
      expect(cell.hiveId).toBeUndefined();
    });

    it("should emit status events during detach", async () => {
      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      await cell.detach();

      expect(statusHandler).toHaveBeenCalledTimes(2);
      expect(statusHandler).toHaveBeenNthCalledWith(1, "removing", "idle");
      expect(statusHandler).toHaveBeenNthCalledWith(2, "pending", "removing");
    });

    it("should throw when git worktree remove fails", async () => {
      gitExecutorMock.mockResolvedValue({
        exitCode: 1,
        stdout: "",
        stderr: "fatal: worktree not found",
      });

      await expect(cell.detach()).rejects.toThrow(
        "Failed to remove worktree: fatal: worktree not found"
      );
      expect(cell.status).toBe("error");
    });

    it("should emit error event when detach fails", async () => {
      gitExecutorMock.mockResolvedValue({
        exitCode: 1,
        stdout: "",
        stderr: "Git error",
      });

      const errorHandler = vi.fn();
      cell.on("error", errorHandler);

      await expect(cell.detach()).rejects.toThrow();

      expect(errorHandler).toHaveBeenCalledOnce();
    });
  });

  describe("File Operations", () => {
    beforeEach(async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );
      await cell.attach(mockContext);
    });

    it("should throw when reading file before attach", async () => {
      const detachedCell = new MockGitWorktreeCell(
        "cell-2",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );

      await expect(detachedCell.readFile("file.ts")).rejects.toThrow("Cell is not attached");
    });

    it("should read file from worktree", async () => {
      const content = await cell.readFile("src/index.ts");

      expect(content).toBe("Contents of src/index.ts");
    });

    it("should write file to worktree", async () => {
      await expect(cell.writeFile("src/index.ts", "new content")).resolves.toBeUndefined();
    });

    it("should list files in worktree", async () => {
      const files = await cell.listFiles("*.ts");

      expect(files).toEqual(["file1.ts", "file2.ts"]);
    });

    it("should check file exists in worktree", async () => {
      const exists = await cell.fileExists("src/index.ts");

      expect(exists).toBe(true);
    });
  });

  describe("getWorkingDirectory()", () => {
    it("should throw when not attached", () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );

      expect(() => cell.getWorkingDirectory()).toThrow("Cell is not attached");
    });

    it("should return worktree path when attached", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );
      await cell.attach(mockContext);

      expect(cell.getWorkingDirectory()).toBe("/tmp/worktrees/test-repo-cell-1");
    });

    it("should return path with custom suffix", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main", suffix: "my-suffix" },
        gitExecutorMock
      );
      await cell.attach(mockContext);

      expect(cell.getWorkingDirectory()).toBe("/tmp/worktrees/test-repo-my-suffix");
    });
  });

  describe("Execute Command", () => {
    beforeEach(async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );
      await cell.attach(mockContext);
    });

    it("should execute command in worktree directory", async () => {
      const result = await cell.executeCommand("npm test");

      expect(result.success).toBe(true);
      expect(result.stdout).toContain("cd /tmp/worktrees/test-repo-cell-1 && npm test");
    });

    it("should execute command with custom cwd", async () => {
      const result = await cell.executeCommand("ls", { cwd: "/custom/path" });

      expect(result.success).toBe(true);
      expect(result.stdout).toContain("cd /custom/path && ls");
    });

    it("should throw when executing command before attach", async () => {
      const detachedCell = new MockGitWorktreeCell(
        "cell-2",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );

      await expect(detachedCell.executeCommand("ls")).rejects.toThrow("Cell is not attached");
    });
  });

  describe("Error Handling", () => {
    it("should transition to error status on attach failure", async () => {
      mockContext.getRepository = vi.fn().mockReturnValue(undefined);

      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "unknown-repo", branch: "main" },
        gitExecutorMock
      );

      await expect(cell.attach(mockContext)).rejects.toThrow();

      expect(cell.status).toBe("error");
      expect(cell.isAttached()).toBe(false);
    });

    it("should transition to error status on detach failure", async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );
      await cell.attach(mockContext);

      gitExecutorMock.mockResolvedValue({
        exitCode: 1,
        stdout: "",
        stderr: "Error",
      });

      await expect(cell.detach()).rejects.toThrow();

      expect(cell.status).toBe("error");
    });
  });

  describe("Occupy/Release with Worktree", () => {
    beforeEach(async () => {
      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", branch: "main" },
        gitExecutorMock
      );
      await cell.attach(mockContext);
    });

    it("should occupy and release cell", () => {
      cell.occupy("drone-1");
      expect(cell.isOccupied()).toBe(true);
      expect(cell.droneId).toBe("drone-1");

      cell.release();
      expect(cell.isOccupied()).toBe(false);
      expect(cell.droneId).toBeUndefined();
    });

    it("should not allow detach when occupied", async () => {
      cell.occupy("drone-1");

      await expect(cell.detach()).rejects.toThrow("Cannot detach cell while occupied by a drone");
    });

    it("should allow detach after release", async () => {
      cell.occupy("drone-1");
      cell.release();

      await expect(cell.detach()).resolves.toBeUndefined();
      expect(cell.status).toBe("pending");
    });
  });

  describe("Security - Command Injection Prevention", () => {
    it("should reject branch name with semicolon", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main; rm -rf /" },
            gitExecutorMock
          )
      ).toThrow("Invalid branch");
    });

    it("should reject newBranch with pipe character", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", newBranch: "feat | malicious" },
            gitExecutorMock
          )
      ).toThrow("Invalid newBranch");
    });

    it("should reject baseBranch with command substitution", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", newBranch: "feature", baseBranch: "main`whoami`" },
            gitExecutorMock
          )
      ).toThrow("Invalid baseBranch");
    });

    it("should reject suffix with shell metacharacters", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main", suffix: "test$(id)" },
            gitExecutorMock
          )
      ).toThrow("Invalid suffix");
    });

    it("should accept valid branch names with slashes and dashes", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "feature/my-feature-branch" },
            gitExecutorMock
          )
      ).not.toThrow();
    });

    it("should reject branch with ampersand", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main && malicious" },
            gitExecutorMock
          )
      ).toThrow("Invalid branch");
    });

    it("should reject newBranch with dollar sign", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", newBranch: "feat$VAR" },
            gitExecutorMock
          )
      ).toThrow("Invalid newBranch");
    });

    it("should reject suffix with backslash", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main", suffix: "test\\escape" },
            gitExecutorMock
          )
      ).toThrow("Invalid suffix");
    });

    it("should reject branch with angle brackets", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main>output" },
            gitExecutorMock
          )
      ).toThrow("Invalid branch");
    });

    it("should reject newBranch with single quote", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", newBranch: "feat'quoted" },
            gitExecutorMock
          )
      ).toThrow("Invalid newBranch");
    });

    it("should reject newBranch with double quote", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", newBranch: 'feat"quoted' },
            gitExecutorMock
          )
      ).toThrow("Invalid newBranch");
    });

    it("should reject branch with newline", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main\nmalicious" },
            gitExecutorMock
          )
      ).toThrow("Invalid branch");
    });

    it("should reject suffix with tab character", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main", suffix: "test\ttab" },
            gitExecutorMock
          )
      ).toThrow("Invalid suffix");
    });

    it("should accept valid feature branch names", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "feature/JIRA-123-my-awesome-feature" },
            gitExecutorMock
          )
      ).not.toThrow();
    });

    it("should accept valid suffix with hyphens and underscores", () => {
      expect(
        () =>
          new MockGitWorktreeCell(
            "cell-1",
            { repository: "test-repo", branch: "main", suffix: "test-suffix_123" },
            gitExecutorMock
          )
      ).not.toThrow();
    });
  });

  describe("Multiple Configurations", () => {
    it("should handle repository with URL instead of path", async () => {
      const repoWithUrl: RepositoryConfig = {
        name: "remote-repo",
        url: "https://github.com/user/repo.git",
        defaultBranch: "main",
      };

      mockContext.getRepository = vi.fn().mockReturnValue(repoWithUrl);
      mockContext.getRepositoryPath = vi.fn().mockReturnValue("/cloned/remote-repo");

      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "remote-repo", branch: "main" },
        gitExecutorMock
      );

      await cell.attach(mockContext);

      expect(cell.status).toBe("idle");
      expect(gitExecutorMock).toHaveBeenCalled();
    });

    it("should use repository defaultBranch as baseBranch when not specified", async () => {
      const repoWithDifferentDefault: RepositoryConfig = {
        name: "test-repo",
        path: "/code/test-repo",
        defaultBranch: "develop",
      };

      mockContext.getRepository = vi.fn().mockReturnValue(repoWithDifferentDefault);

      cell = new MockGitWorktreeCell(
        "cell-1",
        { repository: "test-repo", newBranch: "feat/new" },
        gitExecutorMock
      );

      await cell.attach(mockContext);

      expect(gitExecutorMock).toHaveBeenCalledWith(
        "git worktree add -b feat/new /tmp/worktrees/test-repo-cell-1 develop"
      );
    });
  });
});
