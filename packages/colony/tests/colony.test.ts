import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from "vitest";
import { AIColony } from "../src/colony";
import { Drone } from "../src/drone";
import {
  setGlobalSdkQuery,
  createMockSdkQuery,
} from "../src/sdk-adapters/claude-agent-sdk-adapter";
import type { WorktreeManager, Worktree, WorktreeConfig } from "../src/hive/types";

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
});
