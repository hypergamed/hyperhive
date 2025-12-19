import { HyperhiveError } from "../errors";

/**
 * Error related to hive operations.
 */
export class HiveError extends HyperhiveError {
  /**
   * The ID of the hive that encountered the error.
   */
  readonly hiveId: string;

  constructor(message: string, hiveId: string) {
    super(message);
    this.name = "HiveError";
    this.hiveId = hiveId;
  }
}

/**
 * Error related to worktree operations.
 */
export class WorktreeError extends HyperhiveError {
  /**
   * The ID of the hive this worktree belongs to.
   */
  readonly hiveId: string;

  /**
   * The name of the repository.
   */
  readonly repositoryName: string;

  /**
   * The ID of the worktree, if available.
   */
  readonly worktreeId: string | undefined;

  constructor(message: string, hiveId: string, repositoryName: string, worktreeId?: string) {
    super(message);
    this.name = "WorktreeError";
    this.hiveId = hiveId;
    this.repositoryName = repositoryName;
    this.worktreeId = worktreeId;
  }
}

/**
 * Error when git worktree command fails.
 */
export class GitWorktreeError extends WorktreeError {
  /**
   * The git command that was executed.
   */
  readonly command: string;

  /**
   * The stderr output from git.
   */
  readonly stderr: string;

  /**
   * The exit code from git, if available.
   */
  readonly exitCode: number | undefined;

  constructor(
    message: string,
    hiveId: string,
    repositoryName: string,
    command: string,
    options?: {
      stderr?: string;
      exitCode?: number;
      worktreeId?: string;
    }
  ) {
    super(message, hiveId, repositoryName, options?.worktreeId);
    this.name = "GitWorktreeError";
    this.command = command;
    this.stderr = options?.stderr ?? "";
    this.exitCode = options?.exitCode;
  }
}
