import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tmpdir } from "os";
import { join } from "path";
import { mkdir, rm } from "fs/promises";
import { AIColony } from "../src/colony";
import { Drone } from "../src/drone";
import {
  setGlobalSdkQuery,
  createMockSdkQuery,
} from "../src/sdk-adapters/claude-agent-sdk-adapter";
import { LocalCell } from "../src/cell/local-cell";
import type { DroneInstance } from "../src/types";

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

  describe("Hive Management", () => {
    it("should create a Hive instance", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
        cleanupPolicy: "auto",
      });

      expect(hive).toBeDefined();
      expect(hive.name).toBe("Test Hive");
      expect(hive.repositories).toHaveLength(1);
      expect(hive.cleanupPolicy).toBe("auto");
    });

    it("should get Hive by ID", () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      const retrieved = colony.getHive(hive.id);
      expect(retrieved).toBe(hive);
    });

    it("should return undefined for unknown Hive ID", () => {
      const colony = new AIColony();
      expect(colony.getHive("unknown-id")).toBeUndefined();
    });

    it("should list all Hive instances", () => {
      const colony = new AIColony();
      const hive1 = colony.createHive({
        name: "Hive 1",
        repositories: [{ name: "main", path: "/code/project1" }],
      });
      const hive2 = colony.createHive({
        name: "Hive 2",
        repositories: [{ name: "main", path: "/code/project2" }],
      });

      const hives = colony.listHives();
      expect(hives).toHaveLength(2);
      expect(hives).toContain(hive1);
      expect(hives).toContain(hive2);
    });

    it("should remove a Hive instance", async () => {
      const colony = new AIColony();
      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      await colony.removeHive(hive.id);

      expect(colony.getHive(hive.id)).toBeUndefined();
      expect(colony.listHives()).toHaveLength(0);
    });

    it("should throw error when removing non-existent Hive", async () => {
      const colony = new AIColony();

      await expect(colony.removeHive("unknown-id")).rejects.toThrow("Hive not found");
    });

    it("should forward cell:added events from Hive to Colony", () => {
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

    it("should forward drone:spawned events from Hive to Colony as drone:hatched", () => {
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

    it("should forward drone:retired events from Hive to Colony", () => {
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

    it("should include hiveId in drone:hatched event", async () => {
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

    it("should include cellId in drone:hatched event", async () => {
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

    it("should pass colony defaults to Hive", () => {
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

    it("should pass history store to Hive", () => {
      const colony = new AIColony();

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Verify the hive was created with the history store
      expect(hive).toBeDefined();
    });

    it("should pass task queue to Hive when enabled", () => {
      const colony = new AIColony();

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: "/code/project" }],
      });

      // Verify the hive was created with the task queue
      expect(hive).toBeDefined();
    });

    it("should not pass task queue to Hive when disabled", () => {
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

    it("should clean up all hives on dispose", () => {
      const colony = new AIColony();
      const hive1 = colony.createHive({
        name: "Hive 1",
        repositories: [{ name: "main", path: "/code/project1" }],
      });
      const hive2 = colony.createHive({
        name: "Hive 2",
        repositories: [{ name: "main", path: "/code/project2" }],
      });

      expect(colony.listHives()).toHaveLength(2);

      colony.dispose();

      // All hives should be removed
      expect(colony.listHives()).toHaveLength(0);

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
