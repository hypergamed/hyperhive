import { describe, it, expect, beforeEach, vi } from "vitest";
import { HiveManager } from "../../src/hive";
import type {
  WorktreeManager,
  Worktree,
  WorktreeOperationResult,
  HiveConfig,
  WorktreeConfig,
} from "../../src/hive/types";
import { HiveError, WorktreeError } from "../../src/hive/errors";

/**
 * Creates a mock WorktreeManager for testing.
 */
function createMockWorktreeManager(overrides?: Partial<WorktreeManager>): WorktreeManager {
  let worktreeCounter = 0;

  return {
    create: vi
      .fn()
      .mockImplementation(
        (
          hiveId: string,
          _repoPath: string,
          baseDir: string,
          config: WorktreeConfig
        ): Promise<WorktreeOperationResult> => {
          worktreeCounter++;
          const worktree: Worktree = {
            id: `wt_${String(worktreeCounter)}`,
            hiveId,
            repositoryName: config.repositoryName,
            path: `${baseDir}/${config.repositoryName}-${config.suffix ?? `auto-${String(worktreeCounter)}`}`,
            branch: config.newBranch ?? config.branch ?? "main",
            status: "ready",
            createdAt: new Date(),
          };
          return Promise.resolve({ success: true, worktree });
        }
      ),
    remove: vi.fn().mockResolvedValue({ success: true }),
    list: vi.fn().mockResolvedValue([]),
    exists: vi.fn().mockResolvedValue(false),
    ...overrides,
  };
}

describe("HiveManager", () => {
  let hiveManager: HiveManager;
  let mockWorktreeManager: WorktreeManager;

  beforeEach(() => {
    mockWorktreeManager = createMockWorktreeManager();
    hiveManager = new HiveManager(mockWorktreeManager);
  });

  const createHiveConfig = (overrides?: Partial<HiveConfig>): HiveConfig => ({
    id: "test-hive",
    name: "Test Hive",
    repositories: [{ name: "main", path: "/code/project", defaultBranch: "main" }],
    ...overrides,
  });

  describe("registerHive", () => {
    it("should register a new hive", () => {
      const config = createHiveConfig();
      const hive = hiveManager.registerHive(config);

      expect(hive.id).toBe("test-hive");
      expect(hive.name).toBe("Test Hive");
      expect(hive.repositories).toHaveLength(1);
    });

    it("should emit hive:registered event", () => {
      const listener = vi.fn();
      hiveManager.on("hive:registered", listener);

      const config = createHiveConfig();
      hiveManager.registerHive(config);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id: "test-hive" }));
    });

    it("should throw if hive already exists", () => {
      const config = createHiveConfig();
      hiveManager.registerHive(config);

      expect(() => hiveManager.registerHive(config)).toThrow(HiveError);
    });

    it("should set default cleanup policy", () => {
      const config = createHiveConfig();
      const hive = hiveManager.registerHive(config);

      expect(hive.cleanupPolicy).toBe("auto");
    });

    it("should use custom cleanup policy", () => {
      const config = createHiveConfig({ cleanupPolicy: "manual" });
      const hive = hiveManager.registerHive(config);

      expect(hive.cleanupPolicy).toBe("manual");
    });

    it("should set default worktree base directory", () => {
      const config = createHiveConfig();
      const hive = hiveManager.registerHive(config);

      expect(hive.worktreeBaseDir).toContain(".hyperhive-worktrees");
    });

    it("should use custom worktree base directory", () => {
      const config = createHiveConfig({
        worktreeBaseDir: "/custom/worktrees",
      });
      const hive = hiveManager.registerHive(config);

      expect(hive.worktreeBaseDir).toBe("/custom/worktrees");
    });
  });

  describe("getHive", () => {
    it("should return registered hive", () => {
      const config = createHiveConfig();
      hiveManager.registerHive(config);

      const hive = hiveManager.getHive("test-hive");

      expect(hive).toBeDefined();
      expect(hive?.id).toBe("test-hive");
    });

    it("should return undefined for non-existent hive", () => {
      const hive = hiveManager.getHive("non-existent");
      expect(hive).toBeUndefined();
    });
  });

  describe("listHives", () => {
    it("should return all registered hives", () => {
      hiveManager.registerHive(createHiveConfig({ id: "hive-1", name: "Hive 1" }));
      hiveManager.registerHive(createHiveConfig({ id: "hive-2", name: "Hive 2" }));

      const hives = hiveManager.listHives();

      expect(hives).toHaveLength(2);
      expect(hives.map((h) => h.id)).toContain("hive-1");
      expect(hives.map((h) => h.id)).toContain("hive-2");
    });

    it("should return empty array when no hives registered", () => {
      const hives = hiveManager.listHives();
      expect(hives).toHaveLength(0);
    });
  });

  describe("removeHive", () => {
    it("should remove a hive", async () => {
      hiveManager.registerHive(createHiveConfig());

      await hiveManager.removeHive("test-hive");

      expect(hiveManager.getHive("test-hive")).toBeUndefined();
    });

    it("should emit hive:removed event", async () => {
      const listener = vi.fn();
      hiveManager.on("hive:removed", listener);
      hiveManager.registerHive(createHiveConfig());

      await hiveManager.removeHive("test-hive");

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith("test-hive");
    });

    it("should throw if hive not found by default", async () => {
      await expect(hiveManager.removeHive("non-existent")).rejects.toThrow(HiveError);
      await expect(hiveManager.removeHive("non-existent")).rejects.toThrow(
        'Hive "non-existent" not found'
      );
    });

    it("should return false if hive not found with silent option", async () => {
      // removeHive returns false if hive doesn't exist when silent is true
      const result = await hiveManager.removeHive("non-existent", { silent: true });
      expect(result).toBe(false);
    });

    it("should throw if hive has active worktrees without force", async () => {
      hiveManager.registerHive(createHiveConfig());
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      await expect(hiveManager.removeHive("test-hive")).rejects.toThrow(HiveError);
    });

    it("should force remove hive with worktrees", async () => {
      hiveManager.registerHive(createHiveConfig());
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      await hiveManager.removeHive("test-hive", { forceRemoveWorktrees: true });

      expect(hiveManager.getHive("test-hive")).toBeUndefined();
    });

    it("should collect errors from failed worktree removals and throw AggregateError", async () => {
      hiveManager.registerHive(createHiveConfig());

      // Create multiple worktrees
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-2",
      });
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-3",
      });

      // Mock worktree removal to fail for some worktrees
      let callCount = 0;
      mockWorktreeManager.remove = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1 || callCount === 3) {
          return Promise.resolve({
            success: false,
            error: new Error(`Removal failed for worktree ${String(callCount)}`),
          });
        }
        return Promise.resolve({ success: true });
      });

      // Attempt to remove hive
      await expect(
        hiveManager.removeHive("test-hive", { forceRemoveWorktrees: true })
      ).rejects.toThrow(AggregateError);

      // Verify hive was still removed despite errors
      expect(hiveManager.getHive("test-hive")).toBeUndefined();
    });

    it("should continue removing all worktrees even when some fail", async () => {
      hiveManager.registerHive(createHiveConfig());

      // Create multiple worktrees
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-2",
      });

      // Mock first removal to fail
      let callCount = 0;
      mockWorktreeManager.remove = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 1) {
          return Promise.resolve({ success: false, error: new Error("First removal failed") });
        }
        return Promise.resolve({ success: true });
      });

      // Attempt to remove hive and verify it throws AggregateError
      let caughtError: Error | undefined;
      try {
        await hiveManager.removeHive("test-hive", { forceRemoveWorktrees: true });
      } catch (error) {
        caughtError = error as Error;
      }

      // Verify the error is an AggregateError
      expect(caughtError).toBeInstanceOf(AggregateError);
    });
  });

  describe("createWorktree", () => {
    beforeEach(() => {
      hiveManager.registerHive(createHiveConfig());
    });

    it("should create a worktree", async () => {
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      expect(worktree.id).toBeDefined();
      expect(worktree.hiveId).toBe("test-hive");
      expect(worktree.repositoryName).toBe("main");
    });

    it("should emit worktree:created event", async () => {
      const listener = vi.fn();
      hiveManager.on("worktree:created", listener);

      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(expect.objectContaining({ hiveId: "test-hive" }));
    });

    it("should throw if hive not found", async () => {
      await expect(
        hiveManager.createWorktree("non-existent", {
          repositoryName: "main",
          newBranch: "feature-1",
        })
      ).rejects.toThrow(HiveError);
    });

    it("should throw if repository not found", async () => {
      await expect(
        hiveManager.createWorktree("test-hive", {
          repositoryName: "non-existent",
          newBranch: "feature-1",
        })
      ).rejects.toThrow(HiveError);
    });

    it("should throw if worktree creation fails", async () => {
      mockWorktreeManager.create = vi.fn().mockResolvedValue({
        success: false,
        error: new Error("Git error"),
      });

      await expect(
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-1",
        })
      ).rejects.toThrow(WorktreeError);
    });
  });

  describe("getWorktree", () => {
    it("should return worktree by ID", async () => {
      hiveManager.registerHive(createHiveConfig());
      const created = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      const worktree = hiveManager.getWorktree(created.id);

      expect(worktree).toBeDefined();
      expect(worktree?.id).toBe(created.id);
    });

    it("should return undefined for non-existent worktree", () => {
      const worktree = hiveManager.getWorktree("non-existent");
      expect(worktree).toBeUndefined();
    });
  });

  describe("listWorktrees", () => {
    it("should return worktrees for a hive", async () => {
      hiveManager.registerHive(createHiveConfig());
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-2",
      });

      const worktrees = hiveManager.listWorktrees("test-hive");

      expect(worktrees).toHaveLength(2);
    });

    it("should return empty array for hive without worktrees", () => {
      hiveManager.registerHive(createHiveConfig());

      const worktrees = hiveManager.listWorktrees("test-hive");

      expect(worktrees).toHaveLength(0);
    });
  });

  describe("assignDroneToWorktree", () => {
    it("should assign a drone to a worktree", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const updatedWorktree = hiveManager.getWorktree(worktree.id);
      expect(updatedWorktree?.droneId).toBe("drone-1");
      expect(updatedWorktree?.status).toBe("in-use");
    });

    it("should throw if worktree not found", () => {
      expect(() => {
        hiveManager.assignDroneToWorktree("drone-1", "non-existent");
      }).toThrow(WorktreeError);
    });

    it("should throw if worktree already has a drone", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      expect(() => {
        hiveManager.assignDroneToWorktree(worktree.id, "drone-2");
      }).toThrow(WorktreeError);
    });
  });

  describe("releaseDroneFromWorktree", () => {
    it("should release a drone from a worktree", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      hiveManager.releaseDroneFromWorktree("drone-1");

      const updatedWorktree = hiveManager.getWorktree(worktree.id);
      expect(updatedWorktree?.droneId).toBeUndefined();
      expect(updatedWorktree?.status).toBe("ready");
    });

    it("should be a no-op if drone not assigned", () => {
      expect(() => {
        hiveManager.releaseDroneFromWorktree("non-existent");
      }).not.toThrow();
    });
  });

  describe("getWorktreeForDrone", () => {
    it("should return worktree assigned to drone", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const result = hiveManager.getWorktreeForDrone("drone-1");

      expect(result).toBeDefined();
      expect(result?.id).toBe(worktree.id);
    });

    it("should return undefined if drone not assigned", () => {
      const result = hiveManager.getWorktreeForDrone("non-existent");
      expect(result).toBeUndefined();
    });
  });

  describe("removeWorktree", () => {
    it("should remove a worktree", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      await hiveManager.removeWorktree(worktree.id);

      expect(hiveManager.getWorktree(worktree.id)).toBeUndefined();
    });

    it("should emit worktree:removed event", async () => {
      const listener = vi.fn();
      hiveManager.on("worktree:removed", listener);
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      await hiveManager.removeWorktree(worktree.id);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(worktree.id, "test-hive");
    });

    it("should throw if worktree has assigned drone without force", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      await expect(hiveManager.removeWorktree(worktree.id)).rejects.toThrow(WorktreeError);
    });

    it("should force remove worktree with assigned drone", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      await hiveManager.removeWorktree(worktree.id, { force: true });

      expect(hiveManager.getWorktree(worktree.id)).toBeUndefined();
    });
  });

  describe("handleDroneRetirement", () => {
    it("should handle drone retirement with auto cleanup policy", async () => {
      hiveManager.registerHive(createHiveConfig({ cleanupPolicy: "auto" }));
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const removedId = await hiveManager.handleDroneRetirement("drone-1", true);

      expect(removedId).toBe(worktree.id);
      expect(hiveManager.getWorktree(worktree.id)).toBeUndefined();
    });

    it("should handle drone retirement with manual cleanup policy", async () => {
      hiveManager.registerHive(createHiveConfig({ cleanupPolicy: "manual" }));
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const removedId = await hiveManager.handleDroneRetirement("drone-1", true);

      // With manual policy, worktree is NOT removed, but returns worktreeId anyway
      expect(removedId).toBe(worktree.id);
      const updatedWorktree = hiveManager.getWorktree(worktree.id);
      expect(updatedWorktree).toBeDefined();
      expect(updatedWorktree?.droneId).toBeUndefined();
      expect(updatedWorktree?.status).toBe("ready");
    });

    it("should handle drone retirement with on-success policy when successful", async () => {
      hiveManager.registerHive(createHiveConfig({ cleanupPolicy: "on-success" }));
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const removedId = await hiveManager.handleDroneRetirement("drone-1", true);

      expect(removedId).toBe(worktree.id);
    });

    it("should handle drone retirement with on-success policy when failed", async () => {
      hiveManager.registerHive(createHiveConfig({ cleanupPolicy: "on-success" }));
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const removedId = await hiveManager.handleDroneRetirement("drone-1", false);

      // With on-success policy and failure, worktree is NOT removed, but returns worktreeId anyway
      expect(removedId).toBe(worktree.id);
      expect(hiveManager.getWorktree(worktree.id)).toBeDefined();
    });

    it("should handle drone retirement with on-error policy when failed", async () => {
      hiveManager.registerHive(createHiveConfig({ cleanupPolicy: "on-error" }));
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const removedId = await hiveManager.handleDroneRetirement("drone-1", false);

      expect(removedId).toBe(worktree.id);
    });

    it("should return undefined if drone not assigned to worktree", async () => {
      const removedId = await hiveManager.handleDroneRetirement("non-existent", true);
      expect(removedId).toBeUndefined();
    });
  });

  describe("getWorktreeContext", () => {
    it("should return hiveId and repositoryName for existing worktree", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      const context = hiveManager.getWorktreeContext(worktree.id);

      expect(context).toBeDefined();
      expect(context?.hiveId).toBe("test-hive");
      expect(context?.repositoryName).toBe("main");
    });

    it("should return undefined for non-existent worktree", () => {
      const context = hiveManager.getWorktreeContext("non-existent-worktree");
      expect(context).toBeUndefined();
    });

    it("should return correct context for multiple worktrees", async () => {
      hiveManager.registerHive(
        createHiveConfig({
          repositories: [
            { name: "repo-1", path: "/code/repo-1", defaultBranch: "main" },
            { name: "repo-2", path: "/code/repo-2", defaultBranch: "main" },
          ],
        })
      );

      const worktree1 = await hiveManager.createWorktree("test-hive", {
        repositoryName: "repo-1",
        newBranch: "feature-1",
      });

      const worktree2 = await hiveManager.createWorktree("test-hive", {
        repositoryName: "repo-2",
        newBranch: "feature-2",
      });

      const context1 = hiveManager.getWorktreeContext(worktree1.id);
      const context2 = hiveManager.getWorktreeContext(worktree2.id);

      expect(context1?.repositoryName).toBe("repo-1");
      expect(context2?.repositoryName).toBe("repo-2");
    });
  });

  describe("assignDroneToWorktree edge cases", () => {
    beforeEach(() => {
      hiveManager.registerHive(createHiveConfig());
    });

    it("should throw if drone is already assigned to another worktree", async () => {
      const worktree1 = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      const worktree2 = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-2",
      });

      hiveManager.assignDroneToWorktree(worktree1.id, "drone-1");

      expect(() => {
        hiveManager.assignDroneToWorktree(worktree2.id, "drone-1");
      }).toThrow(WorktreeError);
      expect(() => {
        hiveManager.assignDroneToWorktree(worktree2.id, "drone-1");
      }).toThrow(/already assigned to worktree/);
    });

    it("should throw error message with worktree ID when worktree not found", () => {
      expect(() => {
        hiveManager.assignDroneToWorktree("non-existent-worktree", "drone-1");
      }).toThrow(WorktreeError);
      expect(() => {
        hiveManager.assignDroneToWorktree("non-existent-worktree", "drone-1");
      }).toThrow(/Worktree "non-existent-worktree" not found/);
    });

    it("should throw with worktree info when already in use", async () => {
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      expect(() => {
        hiveManager.assignDroneToWorktree(worktree.id, "drone-2");
      }).toThrow(/already in use by drone "drone-1"/);
    });

    it("should allow same drone to be assigned after being released", async () => {
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");
      hiveManager.releaseDroneFromWorktree("drone-1");
      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      const updatedWorktree = hiveManager.getWorktree(worktree.id);
      expect(updatedWorktree?.droneId).toBe("drone-1");
    });
  });

  describe("releaseDroneFromWorktree scenarios", () => {
    beforeEach(() => {
      hiveManager.registerHive(createHiveConfig());
    });

    it("should properly clean up drone assignment mapping", async () => {
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");
      hiveManager.releaseDroneFromWorktree("drone-1");

      const worktreeForDrone = hiveManager.getWorktreeForDrone("drone-1");
      expect(worktreeForDrone).toBeUndefined();
    });

    it("should handle releasing drone that was never assigned", () => {
      hiveManager.releaseDroneFromWorktree("never-assigned-drone");

      const worktreeForDrone = hiveManager.getWorktreeForDrone("never-assigned-drone");
      expect(worktreeForDrone).toBeUndefined();
    });

    it("should handle releasing drone multiple times", async () => {
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");
      hiveManager.releaseDroneFromWorktree("drone-1");
      hiveManager.releaseDroneFromWorktree("drone-1");

      const updatedWorktree = hiveManager.getWorktree(worktree.id);
      expect(updatedWorktree?.droneId).toBeUndefined();
      expect(updatedWorktree?.status).toBe("ready");
    });
  });

  describe("concurrent operations", () => {
    it("should handle concurrent worktree creation", async () => {
      hiveManager.registerHive(createHiveConfig());

      const promises = Array.from({ length: 5 }, (_, i) =>
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: `feature-${String(i + 1)}`,
        })
      );

      const worktrees = await Promise.all(promises);

      expect(worktrees).toHaveLength(5);
      expect(new Set(worktrees.map((w) => w.id)).size).toBe(5);

      const listed = hiveManager.listWorktrees("test-hive");
      expect(listed).toHaveLength(5);
    });

    it("should handle concurrent drone assignments to different worktrees", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktrees = await Promise.all([
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-1",
        }),
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-2",
        }),
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-3",
        }),
      ]);

      const [wt0, wt1, wt2] = worktrees;
      hiveManager.assignDroneToWorktree(wt0.id, "drone-1");
      hiveManager.assignDroneToWorktree(wt1.id, "drone-2");
      hiveManager.assignDroneToWorktree(wt2.id, "drone-3");

      expect(hiveManager.getWorktreeForDrone("drone-1")?.id).toBe(wt0.id);
      expect(hiveManager.getWorktreeForDrone("drone-2")?.id).toBe(wt1.id);
      expect(hiveManager.getWorktreeForDrone("drone-3")?.id).toBe(wt2.id);
    });

    it("should handle concurrent drone releases", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktrees = await Promise.all([
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-1",
        }),
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-2",
        }),
      ]);

      const [wt0, wt1] = worktrees;
      hiveManager.assignDroneToWorktree(wt0.id, "drone-1");
      hiveManager.assignDroneToWorktree(wt1.id, "drone-2");

      hiveManager.releaseDroneFromWorktree("drone-1");
      hiveManager.releaseDroneFromWorktree("drone-2");

      expect(hiveManager.getWorktree(wt0.id)?.droneId).toBeUndefined();
      expect(hiveManager.getWorktree(wt1.id)?.droneId).toBeUndefined();
    });

    it("should handle concurrent worktree removals", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktrees = await Promise.all([
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-1",
        }),
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-2",
        }),
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-3",
        }),
      ]);

      await Promise.all(worktrees.map((wt) => hiveManager.removeWorktree(wt.id)));

      const listed = hiveManager.listWorktrees("test-hive");
      expect(listed).toHaveLength(0);
    });

    it("should handle concurrent hive registrations", () => {
      const configs = [
        createHiveConfig({ id: "hive-1", name: "Hive 1" }),
        createHiveConfig({ id: "hive-2", name: "Hive 2" }),
        createHiveConfig({ id: "hive-3", name: "Hive 3" }),
      ];

      configs.forEach((config) => hiveManager.registerHive(config));

      const hives = hiveManager.listHives();
      expect(hives).toHaveLength(3);
      expect(hives.map((h) => h.id).sort()).toEqual(["hive-1", "hive-2", "hive-3"]);
    });
  });

  describe("error conditions", () => {
    it("should throw when creating worktree for hive without repositories", () => {
      expect(() => {
        hiveManager.registerHive(createHiveConfig({ repositories: [] }));
      }).toThrow(HiveError);
      expect(() => {
        hiveManager.registerHive(createHiveConfig({ repositories: [] }));
      }).toThrow(/must have at least one repository/);
    });

    it("should preserve worktree status during failed operations", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      hiveManager.assignDroneToWorktree(worktree.id, "drone-1");

      try {
        hiveManager.assignDroneToWorktree(worktree.id, "drone-2");
      } catch {
        // Expected error
      }

      const updatedWorktree = hiveManager.getWorktree(worktree.id);
      expect(updatedWorktree?.droneId).toBe("drone-1");
      expect(updatedWorktree?.status).toBe("in-use");
    });

    it("should emit worktree:error event on removal failure", async () => {
      hiveManager.registerHive(createHiveConfig());
      const worktree = await hiveManager.createWorktree("test-hive", {
        repositoryName: "main",
        newBranch: "feature-1",
      });

      const listener = vi.fn();
      hiveManager.on("worktree:error", listener);

      mockWorktreeManager.remove = vi.fn().mockResolvedValue({
        success: false,
        error: new Error("Removal failed"),
      });

      await expect(hiveManager.removeWorktree(worktree.id)).rejects.toThrow();

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(expect.any(Error), worktree.id);
    });

    it("should handle invalid worktree config gracefully", async () => {
      hiveManager.registerHive(createHiveConfig());

      mockWorktreeManager.create = vi.fn().mockResolvedValue({
        success: false,
        error: new Error("Invalid config"),
      });

      await expect(
        hiveManager.createWorktree("test-hive", {
          repositoryName: "main",
          newBranch: "feature-1",
        })
      ).rejects.toThrow(WorktreeError);
    });
  });
});
