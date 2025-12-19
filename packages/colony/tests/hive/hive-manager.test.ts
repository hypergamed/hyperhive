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

    it("should be no-op if hive not found", async () => {
      // removeHive silently returns if hive doesn't exist
      await expect(hiveManager.removeHive("non-existent")).resolves.toBeUndefined();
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
});
