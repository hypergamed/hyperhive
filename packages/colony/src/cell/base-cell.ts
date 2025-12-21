import crypto from "crypto";
import * as path from "path";
import { realpathSync, existsSync } from "fs";
import { createTypedEmitter } from "../types";
import type {
  Cell,
  CellType,
  CellStatus,
  CellInfo,
  CellEvents,
  HiveContext,
  CommandResult,
  ExecOptions,
} from "./types";

/**
 * Abstract base class for all Cell implementations.
 *
 * A Cell is an execution environment where a Drone operates.
 * This base class handles:
 * - Lifecycle management (attach/detach)
 * - Occupancy tracking (occupy/release)
 * - Status transitions with event emission
 * - Common properties (id, type, status, etc.)
 *
 * Concrete implementations must provide:
 * - attach(): Setup the execution environment
 * - detach(): Cleanup the execution environment
 * - getWorkingDirectory(): Get the working directory path
 * - executeCommand(): Execute commands in the cell
 * - readFile/writeFile/listFiles/fileExists: File operations
 *
 * @example
 * ```typescript
 * class LocalCell extends BaseCell {
 *   constructor(private config: LocalCellConfig) {
 *     super("local");
 *   }
 *
 *   async attach(context: HiveContext): Promise<void> {
 *     // Setup local environment
 *   }
 *
 *   // ... implement other abstract methods
 * }
 * ```
 */
export abstract class BaseCell extends createTypedEmitter<CellEvents>() implements Cell {
  readonly id: string;
  readonly type: CellType;
  readonly createdAt: Date;

  protected _status: CellStatus = "pending";
  protected _hiveId: string | undefined;
  protected _droneId: string | undefined;
  protected _lastError: Error | undefined;

  /**
   * Creates a new BaseCell instance.
   *
   * @param type - The cell type identifier
   */
  constructor(type: CellType) {
    super();
    this.id = `cell_${crypto.randomUUID()}`;
    this.type = type;
    this.createdAt = new Date();
  }

  /**
   * Current cell status.
   */
  get status(): CellStatus {
    return this._status;
  }

  /**
   * ID of the hive this cell is attached to.
   */
  get hiveId(): string | undefined {
    return this._hiveId;
  }

  /**
   * ID of the drone currently occupying this cell.
   */
  get droneId(): string | undefined {
    return this._droneId;
  }

  /**
   * Last error that occurred during cell operations.
   * Only set when the cell enters error state.
   */
  get lastError(): Error | undefined {
    return this._lastError;
  }

  // =========================================================================
  // Lifecycle Methods
  // =========================================================================

  /**
   * Attach this cell to a hive.
   * Must be implemented by concrete cell types.
   *
   * @param context - Hive context providing repository info
   * @throws Error if cell is already attached or setup fails
   */
  abstract attach(context: HiveContext): Promise<void>;

  /**
   * Detach this cell from its hive.
   * Must be implemented by concrete cell types.
   *
   * @throws Error if cell is occupied by a drone
   */
  abstract detach(): Promise<void>;

  // =========================================================================
  // Occupancy Methods
  // =========================================================================

  /**
   * Mark this cell as occupied by a drone.
   *
   * @param droneId - ID of the drone occupying this cell
   * @throws Error if cell is not idle or already occupied
   */
  occupy(droneId: string): void {
    if (!this.isIdle()) {
      throw new Error(
        `Cannot occupy cell ${this.id}: cell is not idle (current status: ${this._status})`
      );
    }

    this._droneId = droneId;
    this.setStatus("occupied");
    this.emit("occupied", droneId);
  }

  /**
   * Atomically try to occupy the cell. Returns true if successful, false if cell was not idle.
   *
   * While JavaScript is single-threaded in the event loop, this method ensures atomicity by:
   * 1. Checking status and updating state synchronously without any await points
   * 2. Setting all internal state before emitting events to prevent async gaps
   *
   * This prevents race conditions where multiple tryOccupy calls could interleave.
   *
   * @param droneId - ID of the drone trying to occupy this cell
   * @returns true if cell was successfully occupied, false if cell was not idle
   */
  tryOccupy(droneId: string): boolean {
    // JavaScript's single-threaded event loop makes this check-and-set atomic
    if (this._status !== "idle") {
      return false;
    }

    // Immediately update all state synchronously to prevent any async gaps
    const previousStatus = this._status;
    this._droneId = droneId;
    this._status = "occupied";

    // Events are emitted after state is fully updated
    this.emit("status", this._status, previousStatus);
    this.emit("occupied", droneId);
    return true;
  }

  /**
   * Release this cell from drone occupation.
   *
   * @throws Error if cell is not occupied
   */
  release(): void {
    if (!this.isOccupied()) {
      throw new Error(
        `Cannot release cell ${this.id}: cell is not occupied (current status: ${this._status})`
      );
    }

    const droneId = this._droneId;
    this._droneId = undefined;
    this.setStatus("idle");

    if (droneId) {
      this.emit("released", droneId);
    }
  }

  /**
   * Check if the cell is currently occupied.
   */
  isOccupied(): boolean {
    return this._status === "occupied";
  }

  /**
   * Check if the cell is idle and available.
   */
  isIdle(): boolean {
    return this._status === "idle";
  }

  /**
   * Check if the cell is attached to a hive.
   */
  isAttached(): boolean {
    return this._hiveId !== undefined;
  }

  // =========================================================================
  // Operations
  // =========================================================================

  /**
   * Get the working directory for this cell.
   * Must be implemented by concrete cell types.
   *
   * @throws Error if cell is not attached
   */
  abstract getWorkingDirectory(): string;

  /**
   * Execute a command in this cell.
   * Must be implemented by concrete cell types.
   *
   * @param cmd - Command to execute
   * @param options - Execution options
   * @throws Error if cell is not attached
   */
  abstract executeCommand(cmd: string, options?: ExecOptions): Promise<CommandResult>;

  /**
   * Read a file from this cell.
   * Must be implemented by concrete cell types.
   *
   * @param path - Relative path to the file
   * @throws Error if cell is not attached or file not found
   */
  abstract readFile(path: string): Promise<string>;

  /**
   * Write a file to this cell.
   * Must be implemented by concrete cell types.
   *
   * @param path - Relative path to the file
   * @param content - File content
   * @throws Error if cell is not attached
   */
  abstract writeFile(path: string, content: string): Promise<void>;

  /**
   * List files matching a glob pattern.
   * Must be implemented by concrete cell types.
   *
   * @param pattern - Glob pattern
   * @throws Error if cell is not attached
   */
  abstract listFiles(pattern: string): Promise<string[]>;

  /**
   * Check if a file exists.
   * Must be implemented by concrete cell types.
   *
   * @param path - Relative path to the file
   * @throws Error if cell is not attached
   */
  abstract fileExists(path: string): Promise<boolean>;

  // =========================================================================
  // Info
  // =========================================================================

  /**
   * Get cell info for serialization/listing.
   */
  getInfo(): CellInfo {
    return {
      id: this.id,
      type: this.type,
      status: this._status,
      hiveId: this._hiveId,
      droneId: this._droneId,
      createdAt: this.createdAt,
      workingDirectory: this.isAttached() ? this.getWorkingDirectory() : undefined,
    };
  }

  // =========================================================================
  // Protected Helpers
  // =========================================================================

  /**
   * Set the cell status and emit status change event.
   * Handles proper state transitions.
   *
   * @param newStatus - The new status to set
   * @protected
   */
  protected setStatus(newStatus: CellStatus): void {
    const previousStatus = this._status;
    if (previousStatus === newStatus) {
      return;
    }

    this._status = newStatus;
    this.emit("status", newStatus, previousStatus);
  }

  /**
   * Set the hive ID for this cell.
   * Should be called by concrete implementations during attach().
   *
   * @param hiveId - The hive ID to set
   * @throws Error if cell is already attached to a different hive
   * @protected
   */
  protected setHiveId(hiveId: string): void {
    if (this._hiveId !== undefined && this._hiveId !== hiveId) {
      throw new Error(
        `Cell ${this.id} is already attached to hive ${this._hiveId}, cannot attach to ${hiveId}`
      );
    }
    this._hiveId = hiveId;
  }

  /**
   * Clear the hive ID for this cell.
   * Should be called by concrete implementations during detach().
   *
   * @protected
   */
  protected clearHiveId(): void {
    this._hiveId = undefined;
  }

  /**
   * Validate that the cell is attached to a hive.
   * Throws an error if not attached.
   *
   * @throws Error if cell is not attached
   * @protected
   */
  protected ensureAttached(): void {
    if (!this.isAttached()) {
      throw new Error(`Cell ${this.id} is not attached to a hive`);
    }
  }

  /**
   * Validate that the cell is not occupied.
   * Throws an error if occupied by a drone.
   *
   * @throws Error if cell is occupied
   * @protected
   */
  protected ensureNotOccupied(): void {
    if (this.isOccupied()) {
      throw new Error(
        `Cell ${this.id} is occupied by drone ${this._droneId ?? "unknown"}, cannot detach`
      );
    }
  }

  /**
   * Emit an error event and set status to error.
   *
   * @param error - The error that occurred
   * @protected
   */
  protected emitError(error: Error): void {
    this._lastError = error;
    this.setStatus("error");
    this.emit("error", error);
  }

  /**
   * Create an error with cell context information.
   * Wraps the error message with cell ID and includes the original error as cause.
   *
   * @param message - Error message describing what went wrong
   * @param cause - Optional original error or value that caused this error
   * @returns Error with cell context
   * @protected
   */
  protected createCellError(message: string, cause?: unknown): Error {
    const error = new Error(`[Cell ${this.id}] ${message}`);
    if (cause instanceof Error) {
      error.cause = cause;
    }
    return error;
  }

  /**
   * Validate that a file path does not escape the working directory.
   * Prevents path traversal attacks by ensuring the resolved path
   * stays within the working directory.
   *
   * @param filePath - The file path to validate (relative or absolute)
   * @returns The validated absolute path
   * @throws Error if the path attempts to escape the working directory
   * @protected
   */
  protected validatePath(filePath: string): string {
    const workingDir = this.getWorkingDirectory();
    const absolutePath = path.resolve(workingDir, filePath);
    const relativePath = path.relative(workingDir, absolutePath);

    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      throw new Error(`Invalid file path: "${filePath}" escapes working directory`);
    }

    // Note: We don't resolve symlinks here because the file may not exist yet
    // The validation ensures the path stays within bounds before resolution
    return absolutePath;
  }

  /**
   * Validate that a file path does not escape the working directory via symlinks.
   * Resolves symlinks and ensures the real path stays within the working directory.
   * For non-existent files, validates the parent directory.
   *
   * @param filePath - The file path to validate (relative or absolute)
   * @returns The validated absolute path (not symlink-resolved, but verified safe)
   * @throws Error if the path attempts to escape the working directory via symlink
   * @protected
   */
  protected validatePathWithSymlinkCheck(filePath: string): string {
    const workingDir = this.getWorkingDirectory();
    const absolutePath = path.resolve(workingDir, filePath);
    const relativePath = path.relative(workingDir, absolutePath);

    // First, do basic path traversal check
    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      throw new Error(`Invalid file path: "${filePath}" escapes working directory`);
    }

    // Resolve working directory symlinks to get the real base path
    const realWorkingDir = realpathSync(workingDir);

    // Check if the path exists
    if (existsSync(absolutePath)) {
      // Resolve symlinks in the path
      const realPath = realpathSync(absolutePath);

      // Verify the real path is still within the real working directory
      const realRelativePath = path.relative(realWorkingDir, realPath);

      if (realRelativePath.startsWith("..") || path.isAbsolute(realRelativePath)) {
        throw new Error(
          `Invalid file path: "${filePath}" resolves via symlink to location outside working directory`
        );
      }
    } else {
      // File doesn't exist - validate parent directory
      let parentPath = path.dirname(absolutePath);

      // Find the nearest existing parent directory
      while (!existsSync(parentPath) && parentPath !== workingDir) {
        parentPath = path.dirname(parentPath);
      }

      // If we found an existing parent, check it doesn't escape via symlink
      if (existsSync(parentPath)) {
        const realParentPath = realpathSync(parentPath);
        const realRelativePath = path.relative(realWorkingDir, realParentPath);

        if (realRelativePath.startsWith("..") || path.isAbsolute(realRelativePath)) {
          throw new Error(
            `Invalid file path: "${filePath}" has parent directory that resolves via symlink to location outside working directory`
          );
        }
      }
    }

    return absolutePath;
  }

  /**
   * Reset a cell from error state back to pending.
   * Can only reset cells that are in error state and not attached.
   *
   * @throws Error if cell is not in error state or is still attached
   */
  reset(): void {
    if (this._status !== "error") {
      throw new Error("Can only reset cells in error state");
    }
    if (this.isAttached()) {
      throw new Error("Cannot reset attached cells");
    }
    this._lastError = undefined;
    this._status = "pending";
  }
}
