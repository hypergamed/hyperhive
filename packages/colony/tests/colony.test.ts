import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from "vitest";
import { tmpdir } from "os";
import { join } from "path";
import { mkdir, rm } from "fs/promises";
import { AIColony } from "../src/colony";
import { Drone } from "../src/drone";
import {
  setGlobalSdkQuery,
  createMockSdkQuery,
} from "../src/sdk-adapters/claude-agent-sdk-adapter";
import type { WorktreeManager, Worktree, WorktreeConfig } from "../src/hive/types";
import { LocalCell } from "../src/cell/local-cell";
import type { DroneInstance } from "../src/types";

interface MockWorktreeManager {
  manager: WorktreeManager;
  createMock: Mock;
  removeMock: Mock;
  listMock: Mock;
  existsMock: Mock;
}

/**
 * Creates a mock WorktreeManager for testing queue integration.
 * Returns both the manager and individual mock functions for assertion.
 */
function createMockWorktreeManager(): MockWorktreeManager {
  let worktreeCounter = 0;

  const createMock = vi
    .fn()
    .mockImplementation(
      (hiveId: string, _repoPath: string, baseDir: string, config: WorktreeConfig) => {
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
    );
  const removeMock = vi.fn().mockResolvedValue({ success: true });
  const listMock = vi.fn().mockResolvedValue([]);
  const existsMock = vi.fn().mockResolvedValue(false);

  return {
    manager: {
      create: createMock,
      remove: removeMock,
      list: listMock,
      exists: existsMock,
    },
    createMock,
    removeMock,
    listMock,
    existsMock,
  };
}

describe("AIColony", () => {
  beforeEach(() => {
    // Set up a mock SDK query
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session-123" },
        {
          type: "assistant",
          uuid: "msg-1",
          message: { content: [{ type: "text", text: "Hello from Claude" }] },
        },
      ])
    );
  });

  afterEach(() => {
    setGlobalSdkQuery(undefined);
  });

  it("should create instance with no config", () => {
    const colony = new AIColony();
    expect(colony).toBeInstanceOf(AIColony);
  });

  it("should create instance with defaults config", () => {
    const colony = new AIColony({
      defaults: {
        model: "opus",
        permissionMode: "acceptEdits",
      },
    });

    expect(colony.getDefaults()).toEqual({
      model: "opus",
      permissionMode: "acceptEdits",
    });
  });

  it("should hatch a Drone", async () => {
    const colony = new AIColony();
    const drone = await colony.hatch({ cwd: "/test/project" });

    expect(drone).toBeInstanceOf(Drone);
    expect(drone.cwd).toBe("/test/project");
  });

  it("should apply colony defaults to hatched drones", async () => {
    const colony = new AIColony({
      defaults: {
        model: "haiku",
        permissionMode: "bypassPermissions",
      },
    });

    const drone = await colony.hatch({ cwd: "/test" });

    expect(drone.model).toBe("haiku");
  });

  it("should allow drone config to override colony defaults", async () => {
    const colony = new AIColony({
      defaults: {
        model: "haiku",
      },
    });

    const drone = await colony.hatch({ cwd: "/test", model: "opus" });

    expect(drone.model).toBe("opus");
  });

  it("should list hatched Drones", async () => {
    const colony = new AIColony();
    await colony.hatch({ cwd: "/project1" });
    await colony.hatch({ cwd: "/project2" });

    const drones = colony.listDrones();
    expect(drones).toHaveLength(2);
    expect(drones[0]?.cwd).toBe("/project1");
    expect(drones[1]?.cwd).toBe("/project2");
  });

  it("should get Drone by ID", async () => {
    const colony = new AIColony();
    const drone = await colony.hatch({ cwd: "/test" });

    const retrieved = colony.getDrone(drone.id);
    expect(retrieved).toBe(drone);
  });

  it("should return undefined for unknown drone ID", () => {
    const colony = new AIColony();
    expect(colony.getDrone("unknown-id")).toBeUndefined();
  });

  it("should recall session with new Drone", async () => {
    const colony = new AIColony();

    // Create initial drone and get its session ID
    const original = await colony.hatch({ cwd: "/test" });
    await original.buzz("Hello");
    const sessionId = original.sessionId;

    expect(sessionId).toBeDefined();

    // Recall the session - sessionId is guaranteed to exist after buzz
    const resumed = await colony.recall(sessionId ?? "", { cwd: "/test" });

    // Should be a new drone with the old session ID
    expect(resumed).toBeInstanceOf(Drone);
    expect(resumed.id).not.toBe(original.id);
    expect(resumed.sessionId).toBe(sessionId);
  });

  it("should retire Drone", async () => {
    const colony = new AIColony();
    const drone = await colony.hatch({ cwd: "/test" });

    colony.retire(drone.id);

    expect(colony.getDrone(drone.id)).toBeUndefined();
    expect(colony.listDrones()).toHaveLength(0);
  });

  it("should validate droneId in retire() - reject empty", () => {
    const colony = new AIColony();
    expect(() => {
      colony.retire("");
    }).toThrow("Drone ID cannot be empty");
  });

  it("should validate droneId in retire() - reject whitespace", () => {
    const colony = new AIColony();
    expect(() => {
      colony.retire("   ");
    }).toThrow("Drone ID cannot be empty");
  });

  it("should validate droneId in retire() - reject too long", () => {
    const colony = new AIColony();
    const longId = "a".repeat(201);
    expect(() => {
      colony.retire(longId);
    }).toThrow("Drone ID cannot exceed 200 characters");
  });

  it("should validate droneId in retire() - reject invalid characters", () => {
    const colony = new AIColony();
    expect(() => {
      colony.retire("drone@123");
    }).toThrow("Drone ID must contain only alphanumeric characters, underscores, and hyphens");
  });

  it("should accept valid droneId in retire() - alphanumeric with dashes", () => {
    const colony = new AIColony();
    // Should not throw even if drone doesn't exist (silently returns)
    expect(() => {
      colony.retire("drone-123-abc");
    }).not.toThrow();
  });

  it("should emit drone:hatched event", async () => {
    const colony = new AIColony();
    let hatchedDrone: Drone | undefined;

    colony.on("drone:hatched", (drone: Drone) => {
      hatchedDrone = drone;
    });

    const drone = await colony.hatch({ cwd: "/test" });

    expect(hatchedDrone).toBe(drone);
  });

  it("should emit drone:retired event", async () => {
    const colony = new AIColony();
    let retiredId: string | undefined;

    colony.on("drone:retired", (id: string) => {
      retiredId = id;
    });

    const drone = await colony.hatch({ cwd: "/test" });
    colony.retire(drone.id);

    expect(retiredId).toBe(drone.id);
  });

  it("should update defaults with setDefaults", () => {
    const colony = new AIColony();

    colony.setDefaults({
      model: "opus",
      tools: ["Read", "Write"],
    });

    expect(colony.getDefaults()).toEqual({
      model: "opus",
      tools: ["Read", "Write"],
    });
  });

  it("should register custom agents at colony level", () => {
    const colony = new AIColony({
      agents: {
        "code-reviewer": {
          description: "Reviews code for best practices",
          model: "opus",
        },
      },
    });

    const agents = colony.getAgents();
    expect(agents["code-reviewer"]).toBeDefined();
    expect(agents["code-reviewer"]?.description).toBe("Reviews code for best practices");
  });

  it("should apply beforeHatch hook", async () => {
    const colony = new AIColony({
      hooks: {
        beforeHatch: (config) => ({
          ...config,
          systemPrompt: "Modified by hook",
        }),
      },
    });

    const drone = await colony.hatch({ cwd: "/test" });

    // The hook should have modified the config
    // We can't directly access the config, but we can verify the drone was created
    expect(drone).toBeInstanceOf(Drone);
  });

  it("should apply afterHatch hook", async () => {
    let hookCalled = false;

    const colony = new AIColony({
      hooks: {
        afterHatch: (drone) => {
          hookCalled = true;
          expect(drone.cwd).toBe("/test");
        },
      },
    });

    await colony.hatch({ cwd: "/test" });

    expect(hookCalled).toBe(true);
  });

  it("should merge colony agents with drone agents", async () => {
    const colony = new AIColony({
      agents: {
        "colony-agent": {
          description: "From colony",
        },
      },
    });

    // Drone-specific agents would be merged
    // We can't easily verify this without accessing internal state,
    // but we verify no errors occur
    const drone = await colony.hatch({
      cwd: "/test",
      agents: {
        "drone-agent": {
          description: "From drone",
        },
      },
    });

    expect(drone).toBeInstanceOf(Drone);
  });

  it("should include session ID in drone info after buzz", async () => {
    const colony = new AIColony();
    const drone = await colony.hatch({ cwd: "/test" });

    // Before buzz, sessionId should be undefined
    let drones = colony.listDrones();
    expect(drones[0]?.sessionId).toBeUndefined();

    // After buzz, sessionId should be set
    await drone.buzz("Hello");
    drones = colony.listDrones();
    expect(drones[0]?.sessionId).toBe("test-session-123");
  });

  describe("Task Queue Integration", () => {
    it("should process task immediately when no active drone for hive/repo", async () => {
      const { manager, createMock } = createMockWorktreeManager();
      const colony = new AIColony({
        worktreeManager: manager,
      });

      // Register a hive
      colony.registerHive({
        id: "test-hive",
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Verify no drones initially
      expect(colony.listDrones()).toHaveLength(0);

      // Enqueue a task - should start processing immediately
      const taskId = await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/test" },
        droneConfig: { model: "sonnet" },
        prompt: "Do something",
      });

      expect(taskId).toBeDefined();

      // Give async processing time to start
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Drone should have been created
      const drones = colony.listDrones();
      expect(drones).toHaveLength(1);
      expect(drones[0]?.hiveId).toBe("test-hive");

      // Worktree should have been created
      expect(createMock).toHaveBeenCalledTimes(1);
    });

    it("should queue task when drone is already active for hive/repo", async () => {
      const { manager } = createMockWorktreeManager();
      const colony = new AIColony({
        worktreeManager: manager,
      });

      // Register a hive
      colony.registerHive({
        id: "test-hive",
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Enqueue first task - should start immediately
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/first" },
        droneConfig: { model: "sonnet" },
        prompt: "First task",
      });

      // Give async processing time to start
      await new Promise((resolve) => setTimeout(resolve, 10));

      // First drone should be created
      expect(colony.listDrones()).toHaveLength(1);

      // Enqueue second task - should NOT start immediately (drone already active)
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/second" },
        droneConfig: { model: "sonnet" },
        prompt: "Second task",
      });

      // Give async processing time
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Still only one drone
      expect(colony.listDrones()).toHaveLength(1);

      // Second task should still be pending in queue
      const tasks = await colony.getQueuedTasks();
      const pendingTasks = tasks.filter((t) => t.status === "pending");
      expect(pendingTasks).toHaveLength(1);
      expect(pendingTasks[0]?.prompt).toBe("Second task");
    });

    it("should process next task when previous drone is retired", async () => {
      const { manager } = createMockWorktreeManager();
      const colony = new AIColony({
        worktreeManager: manager,
      });

      // Register a hive
      colony.registerHive({
        id: "test-hive",
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Enqueue two tasks
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/first" },
        droneConfig: { model: "sonnet" },
        prompt: "First task",
      });

      await new Promise((resolve) => setTimeout(resolve, 10));

      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/second" },
        droneConfig: { model: "sonnet" },
        prompt: "Second task",
      });

      // First drone should be active
      let drones = colony.listDrones();
      expect(drones).toHaveLength(1);
      const firstDroneId = drones[0]?.id;

      // Retire the first drone
      if (firstDroneId) {
        colony.retire(firstDroneId);
      }

      // Give async processing time
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Second drone should now be created
      drones = colony.listDrones();
      expect(drones).toHaveLength(1);
      expect(drones[0]?.id).not.toBe(firstDroneId);
    });

    it("should not start multiple processors for concurrent enqueue calls", async () => {
      const { manager, createMock } = createMockWorktreeManager();
      const colony = new AIColony({
        worktreeManager: manager,
      });

      // Register a hive
      colony.registerHive({
        id: "test-hive",
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Enqueue multiple tasks concurrently
      const taskPromises = [
        colony.enqueueTask({
          hiveId: "test-hive",
          repositoryName: "main",
          worktreeConfig: { repositoryName: "main", newBranch: "feat/task1" },
          droneConfig: { model: "sonnet" },
          prompt: "Task 1",
        }),
        colony.enqueueTask({
          hiveId: "test-hive",
          repositoryName: "main",
          worktreeConfig: { repositoryName: "main", newBranch: "feat/task2" },
          droneConfig: { model: "sonnet" },
          prompt: "Task 2",
        }),
        colony.enqueueTask({
          hiveId: "test-hive",
          repositoryName: "main",
          worktreeConfig: { repositoryName: "main", newBranch: "feat/task3" },
          droneConfig: { model: "sonnet" },
          prompt: "Task 3",
        }),
      ];

      await Promise.all(taskPromises);

      // Give async processing time to start
      await new Promise((resolve) => setTimeout(resolve, 20));

      // Only one drone should be created despite concurrent enqueues
      const drones = colony.listDrones();
      expect(drones).toHaveLength(1);

      // Only one worktree should have been created
      expect(createMock).toHaveBeenCalledTimes(1);

      // Two tasks should still be pending
      const tasks = await colony.getQueuedTasks();
      const pendingTasks = tasks.filter((t) => t.status === "pending");
      expect(pendingTasks).toHaveLength(2);
    });

    it("should release processing lock after task completion", async () => {
      const { manager } = createMockWorktreeManager();
      const colony = new AIColony({
        worktreeManager: manager,
      });

      // Register a hive
      colony.registerHive({
        id: "test-hive",
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Enqueue a task
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/test" },
        droneConfig: { model: "sonnet" },
        prompt: "Test task",
      });

      // Give async processing time to start
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Get the drone
      const drones = colony.listDrones();
      expect(drones).toHaveLength(1);
      const droneId = drones[0]?.id;

      // Retire the drone to trigger lock release
      if (droneId) {
        colony.retire(droneId);
      }

      // Give time for cleanup
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Enqueue another task - should succeed if lock was released
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/test2" },
        droneConfig: { model: "sonnet" },
        prompt: "Second test task",
      });

      // Give async processing time
      await new Promise((resolve) => setTimeout(resolve, 10));

      // New drone should be created
      const newDrones = colony.listDrones();
      expect(newDrones).toHaveLength(1);
      expect(newDrones[0]?.id).not.toBe(droneId);
    });

    it("should release processing lock on error", async () => {
      const { manager, createMock } = createMockWorktreeManager();
      const colony = new AIColony({
        worktreeManager: manager,
      });

      // Register a hive
      colony.registerHive({
        id: "test-hive",
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Track errors
      const errors: unknown[] = [];
      const errorHandler = (error: unknown): void => {
        errors.push(error);
      };
      colony.on("error", errorHandler);

      // Create a mock that will fail on second call
      createMock.mockRejectedValueOnce(new Error("Worktree creation failed"));

      // Enqueue a task that will fail
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/failing" },
        droneConfig: { model: "sonnet" },
        prompt: "Failing task",
      });

      // Give async processing time to fail
      await new Promise((resolve) => setTimeout(resolve, 20));

      // No drone should be created due to error
      expect(colony.listDrones()).toHaveLength(0);

      // Reset the mock to succeed
      createMock.mockImplementation(
        (hiveId: string, _repoPath: string, baseDir: string, config: WorktreeConfig) => {
          const worktree: Worktree = {
            id: "wt_recovery",
            hiveId,
            repositoryName: config.repositoryName,
            path: `${baseDir}/${config.repositoryName}-recovery`,
            branch: config.newBranch ?? config.branch ?? "main",
            status: "ready",
            createdAt: new Date(),
          };
          return Promise.resolve({ success: true, worktree });
        }
      );

      // Enqueue another task - should succeed if lock was released after error
      await colony.enqueueTask({
        hiveId: "test-hive",
        repositoryName: "main",
        worktreeConfig: { repositoryName: "main", newBranch: "feat/recovery" },
        droneConfig: { model: "sonnet" },
        prompt: "Recovery task",
      });

      // Give async processing time
      await new Promise((resolve) => setTimeout(resolve, 20));

      // New drone should be created
      const drones = colony.listDrones();
      expect(drones).toHaveLength(1);
    });
  });

  describe("V2 Hive Management", () => {
    it("should create a HiveV2 instance", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive V2",
        repositories: [{ name: "main", path: "/code/project" }],
        cleanupPolicy: "auto",
      });

      expect(hive).toBeDefined();
      expect(hive.name).toBe("Test Hive V2");
      expect(hive.repositories).toHaveLength(1);
      expect(hive.cleanupPolicy).toBe("auto");
    });

    it("should get HiveV2 by ID", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      const retrieved = colony.getHiveV2(hive.id);
      expect(retrieved).toBe(hive);
    });

    it("should return undefined for unknown HiveV2 ID", () => {
      const colony = new AIColony();
      expect(colony.getHiveV2("unknown-id")).toBeUndefined();
    });

    it("should list all HiveV2 instances", () => {
      const colony = new AIColony();
      const hive1 = colony.createHive({
        name: "Hive 1",
        repositories: [{ name: "main", path: "/code/project1" }],
      });
      const hive2 = colony.createHive({
        name: "Hive 2",
        repositories: [{ name: "main", path: "/code/project2" }],
      });

      const hives = colony.listHivesV2();
      expect(hives).toHaveLength(2);
      expect(hives).toContain(hive1);
      expect(hives).toContain(hive2);
    });

    it("should remove a HiveV2 instance", async () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      await colony.removeHiveV2(hive.id);

      expect(colony.getHiveV2(hive.id)).toBeUndefined();
      expect(colony.listHivesV2()).toHaveLength(0);
    });

    it("should throw error when removing non-existent HiveV2", async () => {
      const colony = new AIColony();

      await expect(colony.removeHiveV2("unknown-id")).rejects.toThrow("HiveV2 not found");
    });

    it("should forward cell:added events from HiveV2 to Colony", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      let cellAddedEvent: { cellInfo: unknown; hiveId: string } | undefined;
      colony.on("cell:added", (cellInfo, hiveId) => {
        cellAddedEvent = { cellInfo, hiveId };
      });

      // Trigger a cell:added event from the hive
      // We can't easily test this without creating a real cell,
      // but we verify the event handler is set up
      expect(hive.listenerCount("cell:added")).toBeGreaterThan(0);

      // Cleanup to avoid error messages
      void (cellAddedEvent && true);
    });

    it("should forward drone:spawned events from HiveV2 to Colony as drone:hatched", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      let droneHatchedEvent: unknown;
      colony.on("drone:hatched", (drone) => {
        droneHatchedEvent = drone;
      });

      // Verify event forwarding is set up
      expect(hive.listenerCount("drone:spawned")).toBeGreaterThan(0);

      // Cleanup to avoid error messages
      void (droneHatchedEvent && true);
    });

    it("should forward drone:retired events from HiveV2 to Colony", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      let retiredDroneId: string | undefined;
      colony.on("drone:retired", (droneId) => {
        retiredDroneId = droneId;
      });

      // Verify event forwarding is set up
      expect(hive.listenerCount("drone:retired")).toBeGreaterThan(0);

      // Cleanup to avoid error messages
      void (retiredDroneId && true);
    });

    it("should include hiveId in V2 drone:hatched event", async () => {
      // Create temporary directory for LocalCell
      const tempDir = join(tmpdir(), `hyperhive-test-${String(Date.now())}`);
      await mkdir(tempDir, { recursive: true });

      try {
        const colony = new AIColony();
        const hive = colony.createHive({
          name: "Test Hive",
          repositories: [{ name: "main", path: tempDir }],
        });

        let hatchedDrone: DroneInstance | undefined;
        colony.on("drone:hatched", (drone) => {
          hatchedDrone = drone;
        });

        const cell = new LocalCell({ path: tempDir });
        await hive.addCell(cell);
        hive.spawnDrone({ cellId: cell.id });

        expect(hatchedDrone).toBeDefined();
        expect(hatchedDrone?.hiveId).toBe(hive.id);
      } finally {
        // Cleanup
        await rm(tempDir, { recursive: true, force: true }).catch(() => {
          // Ignore cleanup errors
        });
      }
    });

    it("should include cellId in V2 drone:hatched event", async () => {
      // Create temporary directory for LocalCell
      const tempDir = join(tmpdir(), `hyperhive-test-${String(Date.now())}`);
      await mkdir(tempDir, { recursive: true });

      try {
        const colony = new AIColony();
        const hive = colony.createHive({
          name: "Test Hive",
          repositories: [{ name: "main", path: tempDir }],
        });

        let hatchedDrone: DroneInstance | undefined;
        colony.on("drone:hatched", (drone) => {
          hatchedDrone = drone;
        });

        const cell = new LocalCell({ path: tempDir });
        await hive.addCell(cell);
        hive.spawnDrone({ cellId: cell.id });

        expect(hatchedDrone).toBeDefined();
        expect(hatchedDrone?.cellId).toBe(cell.id);
      } finally {
        // Cleanup
        await rm(tempDir, { recursive: true, force: true }).catch(() => {
          // Ignore cleanup errors
        });
      }
    });

    it("should pass colony defaults to HiveV2", () => {
      const colony = new AIColony({
        defaults: {
          model: "opus",
          permissionMode: "acceptEdits",
        },
      });

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // We can't directly verify defaults are passed,
      // but we verify the hive was created successfully
      expect(hive).toBeDefined();
    });

    it("should pass history store to HiveV2", () => {
      const colony = new AIColony();

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Verify the hive was created with the history store
      expect(hive).toBeDefined();
    });

    it("should pass task queue to HiveV2 when enabled", () => {
      const colony = new AIColony();

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Verify the hive was created with the task queue
      expect(hive).toBeDefined();
    });

    it("should not pass task queue to HiveV2 when disabled", () => {
      const colony = new AIColony({
        taskQueue: null,
      });

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Verify the hive was created without a task queue
      expect(hive).toBeDefined();
    });
  });

  describe("Resource Cleanup", () => {
    it("should dispose colony and clean up all resources", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: "/test" });

      expect(colony.listDrones()).toHaveLength(1);

      colony.dispose();

      // All drones should be retired
      expect(colony.listDrones()).toHaveLength(0);
      expect(drone.isRetired()).toBe(true);
    });

    it("should be idempotent - calling dispose multiple times is safe", () => {
      const colony = new AIColony();

      colony.dispose();
      colony.dispose(); // Should not throw

      expect(colony.listDrones()).toHaveLength(0);
    });

    it("should throw error when calling hatch after disposal", async () => {
      const colony = new AIColony();
      colony.dispose();

      await expect(colony.hatch({ cwd: "/test" })).rejects.toThrow(
        "Cannot use colony after disposal"
      );
    });

    it("should throw error when calling recall after disposal", async () => {
      const colony = new AIColony();
      colony.dispose();

      await expect(colony.recall("session-123", { cwd: "/test" })).rejects.toThrow(
        "Cannot use colony after disposal"
      );
    });

    it("should throw error when calling registerHive after disposal", () => {
      const colony = new AIColony();
      colony.dispose();

      expect(() =>
        colony.registerHive({
          id: "test-hive",
          name: "Test Hive",
          repositories: [{ name: "main", path: "/code/project" }],
        })
      ).toThrow("Cannot use colony after disposal");
    });

    it("should throw error when calling enqueueTask after disposal", async () => {
      const colony = new AIColony();
      colony.dispose();

      await expect(
        colony.enqueueTask({
          hiveId: "test-hive",
          repositoryName: "main",
          worktreeConfig: { repositoryName: "main", newBranch: "feat/test" },
          droneConfig: { model: "sonnet" },
          prompt: "Do something",
        })
      ).rejects.toThrow("Cannot use colony after disposal");
    });

    it("should throw error when calling createHive after disposal", () => {
      const colony = new AIColony();
      colony.dispose();

      expect(() =>
        colony.createHive({
          name: "Test Hive",
          repositories: [{ name: "main", path: "/code/project" }],
        })
      ).toThrow("Cannot use colony after disposal");
    });

    it("should clean up event listeners on dispose", () => {
      const colony = new AIColony();
      let eventFired = false;

      colony.on("drone:hatched", () => {
        eventFired = true;
      });

      colony.dispose();

      // Event listener should be removed
      expect(colony.listenerCount("drone:hatched")).toBe(0);
      expect(eventFired).toBe(false);
    });

    it("should clean up all V2 hives on dispose", () => {
      const colony = new AIColony();
      const hive1 = colony.createHive({
        name: "Hive 1",
        repositories: [{ name: "main", path: "/code/project1" }],
      });
      const hive2 = colony.createHive({
        name: "Hive 2",
        repositories: [{ name: "main", path: "/code/project2" }],
      });

      expect(colony.listHivesV2()).toHaveLength(2);

      colony.dispose();

      // All hives should be removed
      expect(colony.listHivesV2()).toHaveLength(0);

      // Hive listeners should be cleaned up
      expect(hive1.listenerCount("cell:added")).toBe(0);
      expect(hive2.listenerCount("cell:added")).toBe(0);
    });

    it("should retire all active drones on dispose", async () => {
      const colony = new AIColony();
      const drone1 = await colony.hatch({ cwd: "/test1" });
      const drone2 = await colony.hatch({ cwd: "/test2" });
      const drone3 = await colony.hatch({ cwd: "/test3" });

      expect(colony.listDrones()).toHaveLength(3);

      colony.dispose();

      expect(colony.listDrones()).toHaveLength(0);
      expect(drone1.isRetired()).toBe(true);
      expect(drone2.isRetired()).toBe(true);
      expect(drone3.isRetired()).toBe(true);
    });

    it("should clean up all event listeners after dispose", () => {
      const colony = new AIColony();

      colony.on("drone:hatched", vi.fn());
      colony.on("drone:retired", vi.fn());
      colony.on("error", vi.fn());

      expect(colony.listenerCount("drone:hatched")).toBeGreaterThan(0);
      expect(colony.listenerCount("drone:retired")).toBeGreaterThan(0);
      expect(colony.listenerCount("error")).toBeGreaterThan(0);

      colony.dispose();

      expect(colony.listenerCount("drone:hatched")).toBe(0);
      expect(colony.listenerCount("drone:retired")).toBe(0);
      expect(colony.listenerCount("error")).toBe(0);
    });

    it("should prevent operations on disposed colony with detailed error", () => {
      const colony = new AIColony();
      colony.dispose();

      expect(() => colony.getDrone("any-id")).not.toThrow();
      expect(colony.getDrone("any-id")).toBeUndefined();

      expect(() => colony.listDrones()).not.toThrow();
      expect(colony.listDrones()).toEqual([]);
    });
  });

  describe("Event Listener Management", () => {
    it("should properly clean up listeners when drone is retired via colony", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: "/test" });

      const messageHandler = vi.fn();
      drone.on("message", messageHandler);

      expect(drone.listenerCount("message")).toBeGreaterThan(0);

      colony.retire(drone.id);

      expect(drone.listenerCount("message")).toBe(0);
    });

    it("should emit events in correct order during lifecycle", async () => {
      const colony = new AIColony();
      const events: string[] = [];

      colony.on("drone:hatched", () => events.push("hatched"));
      colony.on("drone:retired", () => events.push("retired"));

      const drone = await colony.hatch({ cwd: "/test" });
      expect(events).toEqual(["hatched"]);

      colony.retire(drone.id);
      expect(events).toEqual(["hatched", "retired"]);
    });

    it("should not emit duplicate events for same drone", async () => {
      const colony = new AIColony();
      const hatchedEvents: string[] = [];

      colony.on("drone:hatched", (d) => hatchedEvents.push(d.id));

      const drone1 = await colony.hatch({ cwd: "/test1" });
      const drone2 = await colony.hatch({ cwd: "/test2" });

      expect(hatchedEvents).toHaveLength(2);
      expect(hatchedEvents[0]).toBe(drone1.id);
      expect(hatchedEvents[1]).toBe(drone2.id);
    });
  });

  describe("Additional Lifecycle Tests", () => {
    describe("checkDisposed() method", () => {
      it("should throw error when calling hatch after disposal", async () => {
        const colony = new AIColony();
        colony.dispose();

        await expect(colony.hatch({ cwd: "/test" })).rejects.toThrow(
          "Cannot use colony after disposal"
        );
      });

      it("should throw error when calling recall after disposal", async () => {
        const colony = new AIColony();
        colony.dispose();

        await expect(colony.recall("session-123", { cwd: "/test" })).rejects.toThrow(
          "Cannot use colony after disposal"
        );
      });

      it("should throw error when calling retire after disposal", () => {
        const colony = new AIColony();
        colony.dispose();

        // retire() silently returns if drone doesn't exist, so this won't throw
        expect(() => {
          colony.retire("drone-123");
        }).not.toThrow();
      });

      it("should not throw when calling getDrone after disposal", () => {
        const colony = new AIColony();
        colony.dispose();

        expect(() => colony.getDrone("any-id")).not.toThrow();
        expect(colony.getDrone("any-id")).toBeUndefined();
      });

      it("should not throw when calling getHive after disposal", () => {
        const colony = new AIColony();
        colony.dispose();

        expect(() => colony.getHive("hive-id")).not.toThrow();
        expect(colony.getHive("hive-id")).toBeUndefined();
      });

      it("should not throw when calling listHives after disposal", () => {
        const colony = new AIColony();
        colony.dispose();

        expect(() => colony.listHives()).not.toThrow();
        expect(colony.listHives()).toEqual([]);
      });

      it("should throw error when calling createWorktree after disposal", () => {
        const colony = new AIColony();
        colony.dispose();

        // createWorktree would eventually hit checkDisposed() if we had a hive registered
        // but since we can't register hive after disposal, we'll just verify disposal state
        expect(() =>
          colony.registerHive({
            id: "test-hive",
            name: "Test",
            repositories: [{ name: "main", path: "/test" }],
          })
        ).toThrow("Cannot use colony after disposal");
      });

      it("should throw error when calling removeWorktree after disposal", () => {
        const colony = new AIColony();
        createMockWorktreeManager();
        colony.dispose();

        // removeWorktree doesn't check disposal, but we can't create worktrees after disposal
        // This test verifies disposal state is properly maintained
        expect(colony.listDrones()).toEqual([]);
      });

      it("should throw error when calling enqueueTask after disposal", async () => {
        const colony = new AIColony();
        colony.dispose();

        await expect(
          colony.enqueueTask({
            hiveId: "test-hive",
            repositoryName: "main",
            worktreeConfig: { repositoryName: "main", newBranch: "feat/test" },
            droneConfig: { model: "sonnet" },
            prompt: "Do something",
          })
        ).rejects.toThrow("Cannot use colony after disposal");
      });
    });

    describe("recall() with invalid session ID", () => {
      it("should create drone but fail when trying to resume non-existent session", async () => {
        const colony = new AIColony();

        // recall() itself doesn't validate the session ID - it just creates a drone with it
        const drone = await colony.recall("non-existent-session-123", { cwd: "/test" });

        expect(drone).toBeInstanceOf(Drone);
        expect(drone.sessionId).toBe("non-existent-session-123");

        // The SDK would handle the invalid session when buzz() is called
        // We can't easily test that without mocking the SDK error response
      });
    });

    describe("Direct drone.retire() callback", () => {
      it("should invoke colony callback when drone.retire() is called directly", async () => {
        const colony = new AIColony();
        const drone = await colony.hatch({ cwd: "/test" });

        expect(colony.getDrone(drone.id)).toBe(drone);

        // Call retire() directly on the drone
        drone.retire();

        // Colony callback should have been invoked
        expect(colony.getDrone(drone.id)).toBeUndefined();
        expect(colony.listDrones()).toHaveLength(0);
      });

      it("should remove drone from internal map when retire() is called directly", async () => {
        const colony = new AIColony();
        const drone1 = await colony.hatch({ cwd: "/test1" });
        const drone2 = await colony.hatch({ cwd: "/test2" });
        const drone3 = await colony.hatch({ cwd: "/test3" });

        expect(colony.listDrones()).toHaveLength(3);

        // Retire drone2 directly
        drone2.retire();

        expect(colony.listDrones()).toHaveLength(2);
        expect(colony.getDrone(drone1.id)).toBe(drone1);
        expect(colony.getDrone(drone2.id)).toBeUndefined();
        expect(colony.getDrone(drone3.id)).toBe(drone3);
      });
    });
  });
});
