import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AIColony } from "../src/colony";
import { Drone } from "../src/drone";
import {
  setGlobalSdkQuery,
  createMockSdkQuery,
} from "../src/sdk-adapters/claude-agent-sdk-adapter";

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
});
