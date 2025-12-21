import * as path from "path";
import type {
  HiveConfig,
  Hive,
  HiveInfo,
  Worktree,
  WorktreeInfo,
  WorktreeConfig,
  WorktreeCleanupPolicy,
  WorktreeManager,
  HiveManagerEvents,
} from "./types";
import { HiveError, WorktreeError } from "./errors";
import { createTypedEmitter } from "../types";

/**
 * Manages hives and their worktrees.
 */
export class HiveManager extends createTypedEmitter<HiveManagerEvents>() {
  private readonly _hives = new Map<string, Hive>();
  private readonly _worktrees = new Map<string, Worktree>();
  private readonly _worktreesByHive = new Map<string, Set<string>>();
  private readonly _worktreesByDrone = new Map<string, string>();
  private readonly _worktreeManager: WorktreeManager;

  constructor(worktreeManager: WorktreeManager) {
    super();
    this._worktreeManager = worktreeManager;
  }

  /**
   * Registers a new hive.
   *
   * @param config - Hive configuration
   * @returns The registered hive
   * @throws {HiveError} If hive with same ID already exists or no repositories provided
   */
  registerHive(config: HiveConfig): Hive {
    if (this._hives.has(config.id)) {
      throw new HiveError(`Hive with ID "${config.id}" already exists`, config.id);
    }

    if (config.repositories.length === 0) {
      throw new HiveError("Hive must have at least one repository", config.id);
    }

    // Determine worktree base directory
    const firstRepo = config.repositories[0];
    if (!firstRepo) {
      throw new HiveError("Hive must have at least one repository", config.id);
    }

    const worktreeBaseDir =
      config.worktreeBaseDir ??
      path.join(path.dirname(firstRepo.path), ".hyperhive-worktrees", config.id);

    const hive: Hive = {
      id: config.id,
      name: config.name,
      repositories: Object.freeze([...config.repositories]),
      worktreeBaseDir,
      cleanupPolicy: config.cleanupPolicy ?? "auto",
      registeredAt: new Date(),
      metadata: config.metadata ?? {},
    };

    this._hives.set(config.id, hive);
    this._worktreesByHive.set(config.id, new Set());
    this.emit("hive:registered", hive);

    return hive;
  }

  /**
   * Gets a hive by ID.
   *
   * @param hiveId - The hive ID
   * @returns The hive if found, undefined otherwise
   */
  getHive(hiveId: string): Hive | undefined {
    return this._hives.get(hiveId);
  }

  /**
   * Lists all registered hives.
   *
   * @returns Array of hive info
   */
  listHives(): HiveInfo[] {
    return Array.from(this._hives.values()).map((hive) => ({
      id: hive.id,
      name: hive.name,
      repositories: hive.repositories,
      worktreeBaseDir: hive.worktreeBaseDir,
      cleanupPolicy: hive.cleanupPolicy,
      registeredAt: hive.registeredAt,
      activeWorktreeCount: this._worktreesByHive.get(hive.id)?.size ?? 0,
      metadata: hive.metadata,
    }));
  }

  /**
   * Removes a hive and optionally all its worktrees.
   *
   * @param hiveId - The hive ID to remove
   * @param options - Removal options
   * @param options.forceRemoveWorktrees - If true, removes all worktrees in the hive
   * @param options.silent - If true, silently returns if hive doesn't exist instead of throwing
   * @throws {HiveError} If hive not found (unless silent), or if hive has active worktrees and forceRemoveWorktrees is false
   * @throws {AggregateError} If one or more worktree removals fail
   */
  async removeHive(
    hiveId: string,
    options?: { forceRemoveWorktrees?: boolean; silent?: boolean }
  ): Promise<void> {
    const hive = this._hives.get(hiveId);
    if (!hive) {
      if (options?.silent) return;
      throw new HiveError(`Hive "${hiveId}" not found`, hiveId);
    }

    const worktreeIds = this._worktreesByHive.get(hiveId) ?? new Set();

    if (worktreeIds.size > 0 && !options?.forceRemoveWorktrees) {
      throw new HiveError(
        `Cannot remove hive "${hiveId}" with active worktrees. ` +
          `Use forceRemoveWorktrees: true to remove them.`,
        hiveId
      );
    }

    // Remove all worktrees, collecting errors
    const errors: Error[] = [];
    for (const worktreeId of worktreeIds) {
      try {
        await this.removeWorktree(worktreeId, { force: true });
      } catch (error) {
        errors.push(error instanceof Error ? error : new Error(String(error)));
      }
    }

    this._hives.delete(hiveId);
    this._worktreesByHive.delete(hiveId);
    this.emit("hive:removed", hiveId);

    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        `Failed to remove ${String(errors.length)} worktree${errors.length === 1 ? "" : "s"} from hive ${hiveId}`
      );
    }
  }

  /**
   * Creates a worktree in a hive.
   *
   * @param hiveId - The hive ID
   * @param config - Worktree configuration
   * @returns The created worktree
   * @throws {HiveError} If hive not found
   * @throws {WorktreeError} If repository not found or worktree creation fails
   */
  async createWorktree(hiveId: string, config: WorktreeConfig): Promise<Worktree> {
    const hive = this._hives.get(hiveId);
    if (!hive) {
      throw new HiveError(`Hive "${hiveId}" not found`, hiveId);
    }

    const repository = hive.repositories.find((r) => r.name === config.repositoryName);
    if (!repository) {
      throw new HiveError(
        `Repository "${config.repositoryName}" not found in hive "${hiveId}"`,
        hiveId
      );
    }

    const effectiveBranch = config.branch ?? repository.defaultBranch;
    const result = await this._worktreeManager.create(
      hiveId,
      repository.path,
      hive.worktreeBaseDir,
      {
        ...config,
        ...(effectiveBranch !== undefined ? { branch: effectiveBranch } : {}),
      }
    );

    if (!result.success || !result.worktree) {
      const error = result.error ?? new Error("Failed to create worktree");
      throw new WorktreeError(error.message, hiveId, config.repositoryName);
    }

    const worktree = result.worktree;
    this._worktrees.set(worktree.id, worktree);
    this._worktreesByHive.get(hiveId)?.add(worktree.id);
    this.emit("worktree:created", worktree);

    return worktree;
  }

  /**
   * Assigns a drone to a worktree.
   * Enforces the one-drone-per-worktree constraint.
   *
   * @param worktreeId - The worktree ID
   * @param droneId - The drone ID
   * @throws {WorktreeError} If worktree not found, already in use, or drone already assigned
   */
  assignDroneToWorktree(worktreeId: string, droneId: string): void {
    const worktree = this._worktrees.get(worktreeId);
    if (!worktree) {
      throw new WorktreeError(`Worktree "${worktreeId}" not found`, "", "");
    }

    if (worktree.droneId !== undefined) {
      throw new WorktreeError(
        `Worktree "${worktreeId}" is already in use by drone "${worktree.droneId}"`,
        worktree.hiveId,
        worktree.repositoryName
      );
    }

    // Check if drone is already assigned to another worktree
    const existingWorktreeId = this._worktreesByDrone.get(droneId);
    if (existingWorktreeId) {
      throw new WorktreeError(
        `Drone "${droneId}" is already assigned to worktree "${existingWorktreeId}"`,
        worktree.hiveId,
        worktree.repositoryName
      );
    }

    // Update worktree with drone assignment
    const updatedWorktree: Worktree = {
      ...worktree,
      droneId,
      status: "in-use",
    };
    this._worktrees.set(worktreeId, updatedWorktree);
    this._worktreesByDrone.set(droneId, worktreeId);
  }

  /**
   * Releases a worktree from a drone.
   *
   * @param droneId - The drone ID
   * @throws {WorktreeError} If worktree is not actually assigned to this drone
   */
  releaseDroneFromWorktree(droneId: string): void {
    const worktreeId = this._worktreesByDrone.get(droneId);
    if (!worktreeId) return;

    const worktree = this._worktrees.get(worktreeId);
    if (worktree) {
      // Verify worktree is actually assigned to this drone
      if (worktree.droneId !== droneId) {
        throw new WorktreeError(
          `Worktree ${worktreeId} is not assigned to drone ${droneId}`,
          worktree.hiveId,
          worktree.repositoryName
        );
      }

      const updatedWorktree: Worktree = {
        ...worktree,
        droneId: undefined,
        status: "ready",
      };
      this._worktrees.set(worktreeId, updatedWorktree);
    }

    this._worktreesByDrone.delete(droneId);
  }

  /**
   * Gets the worktree assigned to a drone.
   *
   * @param droneId - The drone ID
   * @returns The worktree if found, undefined otherwise
   */
  getWorktreeForDrone(droneId: string): Worktree | undefined {
    const worktreeId = this._worktreesByDrone.get(droneId);
    return worktreeId ? this._worktrees.get(worktreeId) : undefined;
  }

  /**
   * Gets a worktree by ID.
   *
   * @param worktreeId - The worktree ID
   * @returns The worktree if found, undefined otherwise
   */
  getWorktree(worktreeId: string): Worktree | undefined {
    return this._worktrees.get(worktreeId);
  }

  /**
   * Lists worktrees for a hive.
   *
   * @param hiveId - The hive ID
   * @returns Array of worktree info
   */
  listWorktrees(hiveId: string): WorktreeInfo[] {
    const worktreeIds = this._worktreesByHive.get(hiveId) ?? new Set();
    return Array.from(worktreeIds)
      .map((id) => this._worktrees.get(id))
      .filter((wt): wt is Worktree => wt !== undefined)
      .map((wt) => ({
        id: wt.id,
        hiveId: wt.hiveId,
        repositoryName: wt.repositoryName,
        path: wt.path,
        branch: wt.branch,
        status: wt.status,
        droneId: wt.droneId,
        createdAt: wt.createdAt,
      }));
  }

  /**
   * Removes a worktree.
   *
   * @param worktreeId - The worktree ID
   * @param options - Removal options
   * @throws {WorktreeError} If worktree is in use and force is false, or if removal fails
   */
  async removeWorktree(worktreeId: string, options?: { force?: boolean }): Promise<void> {
    const worktree = this._worktrees.get(worktreeId);
    if (!worktree) return;

    if (worktree.droneId && !options?.force) {
      throw new WorktreeError(
        `Cannot remove worktree "${worktreeId}" while in use by drone "${worktree.droneId}"`,
        worktree.hiveId,
        worktree.repositoryName
      );
    }

    const result = await this._worktreeManager.remove(worktree, options?.force);

    if (!result.success) {
      const error = result.error ?? new Error("Remove failed");
      this.emit("worktree:error", error, worktreeId);
      throw error;
    }

    // Release drone if force removing
    if (worktree.droneId) {
      this._worktreesByDrone.delete(worktree.droneId);
    }

    this._worktrees.delete(worktreeId);
    this._worktreesByHive.get(worktree.hiveId)?.delete(worktreeId);
    this.emit("worktree:removed", worktreeId, worktree.hiveId);
  }

  /**
   * Handles drone retirement based on cleanup policy.
   *
   * @param droneId - The drone ID
   * @param success - Whether the drone completed successfully
   * @returns The worktree ID if cleanup was performed, undefined otherwise
   */
  async handleDroneRetirement(droneId: string, success: boolean): Promise<string | undefined> {
    const worktreeId = this._worktreesByDrone.get(droneId);
    if (!worktreeId) return undefined;

    const worktree = this._worktrees.get(worktreeId);
    if (!worktree) return undefined;

    const hive = this._hives.get(worktree.hiveId);
    if (!hive) return undefined;

    // Release the worktree from drone
    this.releaseDroneFromWorktree(droneId);

    // Apply cleanup policy
    const shouldCleanup = this.shouldCleanupWorktree(hive.cleanupPolicy, success);

    if (shouldCleanup) {
      await this.removeWorktree(worktreeId, { force: true });
    }

    return worktreeId;
  }

  /**
   * Determines if a worktree should be cleaned up based on policy.
   */
  private shouldCleanupWorktree(policy: WorktreeCleanupPolicy, success: boolean): boolean {
    switch (policy) {
      case "auto":
        return true;
      case "manual":
        return false;
      case "on-success":
        return success;
      case "on-error":
        return !success;
    }
  }

  /**
   * Gets the hive ID and repository name for a worktree.
   * Used for queue processing.
   *
   * @param worktreeId - The worktree ID
   * @returns Object with hiveId and repositoryName, or undefined
   */
  getWorktreeContext(worktreeId: string): { hiveId: string; repositoryName: string } | undefined {
    const worktree = this._worktrees.get(worktreeId);
    if (!worktree) return undefined;

    return {
      hiveId: worktree.hiveId,
      repositoryName: worktree.repositoryName,
    };
  }
}
