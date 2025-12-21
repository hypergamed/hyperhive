import { describe, it, expect } from "vitest";
import { AIColony } from "../src/colony";

describe("Dispose functionality", () => {
  describe("Drone.dispose()", () => {
    it("should remove all event listeners", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      // Add event listeners
      drone.on("message", () => {
        /* noop */
      });
      drone.on("status", () => {
        /* noop */
      });
      drone.on("complete", () => {
        /* noop */
      });

      // Verify listeners exist
      const beforeCounts = drone.getListenerCounts();
      expect(beforeCounts.message).toBeGreaterThan(0);
      expect(beforeCounts.status).toBeGreaterThan(0);
      expect(beforeCounts.complete).toBeGreaterThan(0);

      // Call dispose
      drone.dispose();

      // Verify all listeners removed
      const afterCounts = drone.getListenerCounts();
      expect(afterCounts.message).toBe(0);
      expect(afterCounts.status).toBe(0);
      expect(afterCounts.complete).toBe(0);
      expect(afterCounts["message:partial"]).toBe(0);
      expect(afterCounts["tool:start"]).toBe(0);
      expect(afterCounts["tool:end"]).toBe(0);
      expect(afterCounts.error).toBe(0);

      colony.dispose();
    });

    it("should set status to retired", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      expect(drone.status).toBe("idle");

      drone.dispose();

      expect(drone.status).toBe("retired");

      colony.dispose();
    });

    it("should be idempotent", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      drone.dispose();
      drone.dispose(); // Should not throw
      drone.dispose(); // Should not throw

      expect(drone.status).toBe("retired");

      colony.dispose();
    });

    it("should clear internal maps", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      // Access private properties via type assertion for testing
      const droneInternal = drone as unknown as {
        _currentToolStartTime: Map<string, number>;
        _currentToolInputs: Map<string, Record<string, unknown>>;
        _currentToolNames: Map<string, string>;
      };

      // Add some items to the maps
      droneInternal._currentToolStartTime.set("test", Date.now());
      droneInternal._currentToolInputs.set("test", {});
      droneInternal._currentToolNames.set("test", "TestTool");

      drone.dispose();

      // Verify maps are cleared
      expect(droneInternal._currentToolStartTime.size).toBe(0);
      expect(droneInternal._currentToolInputs.size).toBe(0);
      expect(droneInternal._currentToolNames.size).toBe(0);

      colony.dispose();
    });
  });

  describe("Drone.retire()", () => {
    it("should call dispose() internally", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      drone.on("message", () => {
        /* noop */
      });

      // Verify listener exists
      expect(drone.getListenerCounts().message).toBeGreaterThan(0);

      // Call retire
      drone.retire();

      // Verify dispose was called (listeners removed)
      expect(drone.getListenerCounts().message).toBe(0);
      expect(drone.status).toBe("retired");

      colony.dispose();
    });
  });

  describe("AIColony.retire()", () => {
    it("should call drone.dispose() via retire()", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      drone.on("message", () => {
        /* noop */
      });

      // Verify listener exists
      expect(drone.getListenerCounts().message).toBeGreaterThan(0);

      // Call colony.retire
      colony.retire(drone.id);

      // Verify dispose was called
      expect(drone.getListenerCounts().message).toBe(0);
      expect(drone.status).toBe("retired");

      colony.dispose();
    });
  });

  describe("AIColony.dispose()", () => {
    it("should dispose all drones", async () => {
      const colony = new AIColony();
      const drone1 = await colony.hatch({ cwd: process.cwd() });
      const drone2 = await colony.hatch({ cwd: process.cwd() });

      drone1.on("message", () => {
        /* noop */
      });
      drone2.on("message", () => {
        /* noop */
      });

      // Verify listeners exist
      expect(drone1.getListenerCounts().message).toBeGreaterThan(0);
      expect(drone2.getListenerCounts().message).toBeGreaterThan(0);

      // Call colony.dispose
      colony.dispose();

      // Verify both drones were disposed
      expect(drone1.getListenerCounts().message).toBe(0);
      expect(drone2.getListenerCounts().message).toBe(0);
      expect(drone1.status).toBe("retired");
      expect(drone2.status).toBe("retired");
    });

    it("should remove colony event listeners", () => {
      const colony = new AIColony();

      colony.on("drone:hatched", () => {
        /* noop */
      });
      colony.on("drone:retired", () => {
        /* noop */
      });

      // Verify listeners exist
      expect(colony.listenerCount("drone:hatched")).toBeGreaterThan(0);
      expect(colony.listenerCount("drone:retired")).toBeGreaterThan(0);

      // Call colony.dispose
      colony.dispose();

      // Verify listeners removed
      expect(colony.listenerCount("drone:hatched")).toBe(0);
      expect(colony.listenerCount("drone:retired")).toBe(0);
    });
  });

  describe("Drone.getListenerCounts()", () => {
    it("should return counts for all event types", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      const counts = drone.getListenerCounts();

      expect(counts).toHaveProperty("message");
      expect(counts).toHaveProperty("message:partial");
      expect(counts).toHaveProperty("tool:start");
      expect(counts).toHaveProperty("tool:end");
      expect(counts).toHaveProperty("tool:input");
      expect(counts).toHaveProperty("status");
      expect(counts).toHaveProperty("complete");
      expect(counts).toHaveProperty("error");
      expect(counts).toHaveProperty("retired");

      colony.dispose();
    });

    it("should track listener additions", async () => {
      const colony = new AIColony();
      const drone = await colony.hatch({ cwd: process.cwd() });

      const beforeCounts = drone.getListenerCounts();

      drone.on("message", () => {
        /* noop */
      });
      drone.on("message", () => {
        /* noop */
      });
      drone.on("status", () => {
        /* noop */
      });

      const afterCounts = drone.getListenerCounts();

      expect(afterCounts.message).toBe((beforeCounts.message ?? 0) + 2);
      expect(afterCounts.status).toBe((beforeCounts.status ?? 0) + 1);

      colony.dispose();
    });
  });
});
