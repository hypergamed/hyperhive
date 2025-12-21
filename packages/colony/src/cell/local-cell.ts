/**
 * LocalCell implementation.
 * A simple cell that uses an existing local directory as the execution environment.
 */
import { access, readFile, writeFile, stat } from "fs/promises";
import { exec } from "child_process";
import { promisify } from "util";
import { glob } from "glob";
import { BaseCell } from "./base-cell";
import type { LocalCellConfig, HiveContext, CommandResult, ExecOptions } from "./types";

const execAsync = promisify(exec);

/**
 * LocalCell - A cell that uses an existing local directory.
 * This is the simplest cell type with minimal setup/teardown.
 */
export class LocalCell extends BaseCell {
  public override readonly type = "local" as const;
  private readonly _path: string;

  /**
   * Create a new LocalCell.
   *
   * @param config - LocalCell configuration
   */
  constructor(config: LocalCellConfig) {
    super("local");
    this._path = config.path;
  }

  // =========================================================================
  // Lifecycle Methods
  // =========================================================================

  /**
   * Attach this cell to a hive.
   * For LocalCell, this just verifies the directory exists.
   *
   * @param context - Hive context
   * @throws Error if directory doesn't exist or cell is already attached
   */
  public async attach(context: HiveContext): Promise<void> {
    this.setStatus("creating");

    try {
      // Verify directory exists
      await access(this._path);

      this.setHiveId(context.hiveId);
      this.setStatus("idle");
    } catch (error) {
      const wrappedError = new Error(
        `Failed to attach LocalCell: directory ${this._path} does not exist`,
        { cause: error }
      );
      this.emitError(wrappedError);
      throw wrappedError;
    }
  }

  /**
   * Detach this cell from its hive.
   * For LocalCell, this just resets state (no cleanup needed).
   *
   * @throws Error if cell is occupied
   */
  public async detach(): Promise<void> {
    // Check synchronously BEFORE any async operations to prevent race conditions
    this.ensureNotOccupied();
    this.ensureAttached();

    this.setStatus("removing");
    this.clearHiveId();
    this.setStatus("pending");

    // LocalCell has no actual async cleanup operations, but must match abstract signature
    await Promise.resolve();
  }

  // =========================================================================
  // Operations
  // =========================================================================

  /**
   * Get the working directory for this cell.
   *
   * @returns The absolute path to the working directory
   * @throws Error if cell is not attached
   */
  public getWorkingDirectory(): string {
    this.ensureAttached();
    return this._path;
  }

  /**
   * Execute a command in this cell.
   *
   * @param cmd - Command to execute
   * @param options - Execution options
   * @returns Command execution result
   * @throws Error if cell is not attached
   */
  public async executeCommand(cmd: string, options?: ExecOptions): Promise<CommandResult> {
    this.ensureAttached();

    // Validate timeout parameter
    if (options?.timeout !== undefined) {
      if (options.timeout < 0) {
        throw this.createCellError("Timeout must be non-negative");
      }
      if (options.timeout > 600000) {
        throw this.createCellError("Timeout exceeds maximum allowed (600000ms)");
      }
    }

    const cwd = options?.cwd !== undefined ? this.validatePath(options.cwd) : this._path;
    const env = options?.env !== undefined ? { ...process.env, ...options.env } : process.env;
    const timeout = options?.timeout;

    try {
      const { stdout, stderr } = await execAsync(cmd, {
        cwd,
        env,
        timeout,
      });

      return {
        exitCode: 0,
        stdout,
        stderr,
        success: true,
      };
    } catch (error) {
      // exec throws on non-zero exit codes
      if (error && typeof error === "object" && "code" in error) {
        const execError = error as {
          code?: number;
          stdout?: string;
          stderr?: string;
          killed?: boolean;
          signal?: string;
        };

        // Handle timeout errors with standard exit code 124
        if (execError.killed && execError.signal === "SIGTERM") {
          return {
            exitCode: 124, // Standard timeout exit code
            stdout: execError.stdout ?? "",
            stderr: `Command timed out\n${execError.stderr ?? ""}`,
            success: false,
          };
        }

        return {
          exitCode: execError.code ?? 1,
          stdout: execError.stdout ?? "",
          stderr: execError.stderr ?? "",
          success: false,
        };
      }

      // Other errors (e.g., spawn failure)
      throw this.createCellError(`Failed to execute command: ${cmd}`, error);
    }
  }

  /**
   * Read a file from this cell.
   *
   * @param filePath - Relative path to the file
   * @returns File contents as a string
   * @throws Error if cell is not attached or file not found
   */
  public async readFile(filePath: string): Promise<string> {
    this.ensureAttached();

    const absolutePath = this.validatePathWithSymlinkCheck(filePath);

    try {
      // Verify it's a regular file (not a directory or device)
      const fileStats = await stat(absolutePath);
      if (!fileStats.isFile()) {
        throw this.createCellError(`Path is not a regular file: ${filePath}`);
      }

      return await readFile(absolutePath, "utf-8");
    } catch (error) {
      // Re-throw our custom errors as-is
      if (error instanceof Error && error.message.includes("Path is not a regular file")) {
        throw error;
      }
      throw this.createCellError(`Failed to read file ${filePath}`, error);
    }
  }

  /**
   * Write a file to this cell.
   *
   * @param filePath - Relative path to the file
   * @param content - File content
   * @throws Error if cell is not attached
   */
  public async writeFile(filePath: string, content: string): Promise<void> {
    this.ensureAttached();

    const absolutePath = this.validatePathWithSymlinkCheck(filePath);

    try {
      await writeFile(absolutePath, content, "utf-8");
    } catch (error) {
      throw this.createCellError(`Failed to write file ${filePath}`, error);
    }
  }

  /**
   * List files matching a glob pattern.
   *
   * @param pattern - Glob pattern
   * @returns Array of relative file paths matching the pattern
   * @throws Error if cell is not attached
   */
  public async listFiles(pattern: string): Promise<string[]> {
    this.ensureAttached();

    // Validate the working directory doesn't escape via symlink
    // This protects against attacks where the cell's _path itself is a symlink
    this.validatePathWithSymlinkCheck(".");

    try {
      return await glob(pattern, {
        cwd: this._path,
        nodir: true,
      });
    } catch (error) {
      throw this.createCellError(`Failed to list files with pattern ${pattern}`, error);
    }
  }

  /**
   * Check if a file exists.
   *
   * @param filePath - Relative path to the file
   * @returns True if the file exists, false otherwise
   * @throws Error if cell is not attached
   */
  public async fileExists(filePath: string): Promise<boolean> {
    this.ensureAttached();

    const absolutePath = this.validatePath(filePath);

    try {
      await access(absolutePath);
      return true;
    } catch {
      return false;
    }
  }
}
