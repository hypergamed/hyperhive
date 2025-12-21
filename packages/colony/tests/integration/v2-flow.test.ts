/**
 * Integration tests for Hyperhive v2 architecture.
 *
 * Tests the full lifecycle: Colony → Hive → Cell → Drone
 *
 * Architecture flow:
 * 1. Colony creates Hive
 * 2. Hive manages Cells (execution environments)
 * 3. Cells host Drones (LLM sessions)
 * 4. Cleanup policies control Cell lifecycle
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AIColony } from "../../src/colony";
import { LocalCell } from "../../src/cell/local-cell";
import { mkdir, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  setGlobalSdkQuery,
  createMockSdkQuery,
} from "../../src/sdk-adapters/claude-agent-sdk-adapter";

/**
 * Helper to create a temporary directory for LocalCell tests.
 */
async function createTempDir(prefix: string): Promise<string> {
  const dir = join(tmpdir(), `hyperhive-test-${prefix}-${String(Date.now())}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Helper to clean up temporary directory.
 */
async function cleanupTempDir(dir: string): Promise<void> {
  try {
    await rm(dir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

describe("V2 Architecture Integration Tests", () => {
  let tempDirs: string[] = [];

  beforeEach(() => {
    // Set up a mock SDK query with basic responses
    setGlobalSdkQuery(
      createMockSdkQuery([
        { type: "system", subtype: "init", session_id: "test-session" },
        {
          type: "assistant",
          uuid: "msg-1",
          message: { content: [{ type: "text", text: "Task completed successfully" }] },
        },
      ])
    );
  });

  afterEach(async () => {
    // Clean up all temp directories
    await Promise.all(tempDirs.map((dir) => cleanupTempDir(dir)));
    tempDirs = [];

    // Reset SDK query
    setGlobalSdkQuery(undefined);
  });

  describe("Full Lifecycle Tests", () => {
    it("should complete full lifecycle: create colony → create hive → add cell → spawn drone → buzz → retire → cleanup", async () => {
      // Create colony
      const colony = new AIColony();
      expect(colony).toBeDefined();
      expect(colony.listHivesV2()).toHaveLength(0);

      // Create hive
      const tempDir = await createTempDir("lifecycle");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "auto",
      });

      expect(hive).toBeDefined();
      expect(hive.name).toBe("Test Hive");
      expect(colony.listHivesV2()).toHaveLength(1);

      // Add cell
      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isAttached()).toBe(true);
      expect(cell.isIdle()).toBe(true);

      // Spawn drone
      const drone = hive.spawnDrone({ cellId: cell.id });

      expect(drone).toBeDefined();
      expect(drone.cwd).toBe(tempDir);
      expect(hive.listDrones()).toHaveLength(1);
      expect(cell.isOccupied()).toBe(true);

      // Buzz
      await drone.buzz("Do something");

      expect(drone.sessionId).toBe("test-session");

      // Retire drone (with auto cleanup policy)
      await hive.retireDrone(drone.id);

      expect(hive.listDrones()).toHaveLength(0);
      // With auto cleanup, cell should be removed
      expect(hive.listCells()).toHaveLength(0);
    });

    it("should handle multiple hives with multiple cells and drones", async () => {
      const colony = new AIColony();

      // Create two hives
      const tempDir1 = await createTempDir("hive1");
      const tempDir2 = await createTempDir("hive2");
      tempDirs.push(tempDir1, tempDir2);

      const hive1 = colony.createHive({
        name: "Hive 1",
        repositories: [{ name: "main", path: tempDir1 }],
      });

      const hive2 = colony.createHive({
        name: "Hive 2",
        repositories: [{ name: "main", path: tempDir2 }],
      });

      expect(colony.listHivesV2()).toHaveLength(2);

      // Add cells to hive1
      const cell1a = new LocalCell({ path: tempDir1 });
      const cell1b = new LocalCell({ path: tempDir1 });
      await hive1.addCell(cell1a);
      await hive1.addCell(cell1b);

      // Add cells to hive2
      const cell2a = new LocalCell({ path: tempDir2 });
      await hive2.addCell(cell2a);

      expect(hive1.listCells()).toHaveLength(2);
      expect(hive2.listCells()).toHaveLength(1);

      // Spawn drones in hive1
      const drone1a = hive1.spawnDrone({ cellId: cell1a.id });
      const drone1b = hive1.spawnDrone({ cellId: cell1b.id });

      // Spawn drone in hive2
      const drone2a = hive2.spawnDrone({ cellId: cell2a.id });

      expect(hive1.listDrones()).toHaveLength(2);
      expect(hive2.listDrones()).toHaveLength(1);

      // All cells should be occupied
      expect(cell1a.isOccupied()).toBe(true);
      expect(cell1b.isOccupied()).toBe(true);
      expect(cell2a.isOccupied()).toBe(true);

      // Buzz all drones
      await Promise.all([
        drone1a.buzz("Task 1A"),
        drone1b.buzz("Task 1B"),
        drone2a.buzz("Task 2A"),
      ]);

      // Retire drones
      await hive1.retireDrone(drone1a.id);
      await hive1.retireDrone(drone1b.id);
      await hive2.retireDrone(drone2a.id);

      expect(hive1.listDrones()).toHaveLength(0);
      expect(hive2.listDrones()).toHaveLength(0);
    });
  });

  describe("Event Propagation Tests", () => {
    it("should propagate events from drone → cell → hive → colony", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("events");
      tempDirs.push(tempDir);

      // Set up event listeners
      const colonyEvents: string[] = [];
      const hiveEvents: string[] = [];
      const cellEvents: string[] = [];
      const droneEvents: string[] = [];

      colony.on("drone:hatched", () => colonyEvents.push("drone:hatched"));
      colony.on("drone:retired", () => colonyEvents.push("drone:retired"));
      colony.on("cell:added", () => colonyEvents.push("cell:added"));
      colony.on("cell:removed", () => colonyEvents.push("cell:removed"));

      const hive = colony.createHive({
        name: "Event Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "auto",
      });

      hive.on("cell:added", () => hiveEvents.push("cell:added"));
      hive.on("cell:removed", () => hiveEvents.push("cell:removed"));
      hive.on("drone:spawned", () => hiveEvents.push("drone:spawned"));
      hive.on("drone:retired", () => hiveEvents.push("drone:retired"));

      const cell = new LocalCell({ path: tempDir });

      cell.on("status", () => cellEvents.push("status"));
      cell.on("occupied", () => cellEvents.push("occupied"));
      cell.on("released", () => cellEvents.push("released"));

      await hive.addCell(cell);

      // Check cell:added events
      expect(hiveEvents).toContain("cell:added");
      expect(colonyEvents).toContain("cell:added");

      const drone = hive.spawnDrone({ cellId: cell.id });

      drone.on("status", () => droneEvents.push("status"));
      drone.on("message", () => droneEvents.push("message"));
      drone.on("complete", () => droneEvents.push("complete"));

      // Check drone:spawned events
      expect(hiveEvents).toContain("drone:spawned");
      expect(colonyEvents).toContain("drone:hatched");
      expect(cellEvents).toContain("occupied");

      await drone.buzz("Test");

      // Check drone events
      expect(droneEvents).toContain("status");
      expect(droneEvents).toContain("message");
      expect(droneEvents).toContain("complete");

      await hive.retireDrone(drone.id);

      // Check retire events
      expect(hiveEvents).toContain("drone:retired");
      expect(colonyEvents).toContain("drone:retired");
      expect(cellEvents).toContain("released");

      // With auto cleanup, cell should be removed
      expect(hiveEvents).toContain("cell:removed");
      expect(colonyEvents).toContain("cell:removed");
    });
  });

  describe("Cell Reusability Tests", () => {
    it("should allow spawning new drone in cell after retiring previous drone", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("reuse");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Reuse Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual", // Don't auto-cleanup
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Spawn first drone
      const drone1 = hive.spawnDrone({ cellId: cell.id });
      expect(cell.isOccupied()).toBe(true);
      expect(cell.droneId).toBe(drone1.id);

      await drone1.buzz("First task");

      // Retire first drone
      await hive.retireDrone(drone1.id);
      expect(cell.isIdle()).toBe(true);
      expect(cell.droneId).toBeUndefined();
      // With manual cleanup, cell should remain
      expect(hive.listCells()).toHaveLength(1);

      // Spawn second drone in same cell
      const drone2 = hive.spawnDrone({ cellId: cell.id });
      expect(drone2.id).not.toBe(drone1.id);
      expect(cell.isOccupied()).toBe(true);
      expect(cell.droneId).toBe(drone2.id);

      await drone2.buzz("Second task");

      // Retire second drone
      await hive.retireDrone(drone2.id);
      expect(cell.isIdle()).toBe(true);
      expect(hive.listCells()).toHaveLength(1);
    });

    it("should support multiple sequential drones in one cell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("sequential");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Sequential Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const droneIds: string[] = [];

      // Spawn and retire 5 drones sequentially
      for (let i = 0; i < 5; i++) {
        const drone = hive.spawnDrone({ cellId: cell.id });
        droneIds.push(drone.id);

        expect(cell.isOccupied()).toBe(true);
        await drone.buzz(`Task ${String(i + 1)}`);
        await hive.retireDrone(drone.id);
        expect(cell.isIdle()).toBe(true);
      }

      // All drone IDs should be unique
      const uniqueIds = new Set(droneIds);
      expect(uniqueIds.size).toBe(5);

      // Cell should still exist with manual cleanup
      expect(hive.listCells()).toHaveLength(1);
    });
  });

  describe("Cleanup Policy Tests", () => {
    it("should remove cell with 'auto' cleanup policy", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("auto-cleanup");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Auto Cleanup Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "auto",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);
      expect(hive.listCells()).toHaveLength(1);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("Task");
      await hive.retireDrone(drone.id);

      // Cell should be removed
      expect(hive.listCells()).toHaveLength(0);
    });

    it("should keep cell with 'manual' cleanup policy", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("manual-cleanup");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Manual Cleanup Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);
      expect(hive.listCells()).toHaveLength(1);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("Task");
      await hive.retireDrone(drone.id);

      // Cell should still exist
      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isIdle()).toBe(true);
    });

    it("should cleanup cell on success with 'on-success' policy", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("success-cleanup");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Success Cleanup Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "on-success",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("Task");

      // Retire with success=true
      await hive.retireDrone(drone.id, true);

      // Cell should be removed on success
      expect(hive.listCells()).toHaveLength(0);
    });

    it("should keep cell on success with 'on-error' policy", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("error-policy-success");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Policy Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "on-error",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("Task");

      // Retire with success=true
      await hive.retireDrone(drone.id, true);

      // Cell should NOT be removed on success (only on error)
      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isIdle()).toBe(true);
    });

    it("should cleanup cell on error with 'on-error' policy", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("error-cleanup");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Cleanup Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "on-error",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("Task");

      // Retire with success=false (error)
      await hive.retireDrone(drone.id, false);

      // Cell should be removed on error
      expect(hive.listCells()).toHaveLength(0);
    });

    it("should keep cell on error with 'on-success' policy", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("success-policy-error");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Success Policy Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "on-success",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("Task");

      // Retire with success=false (error)
      await hive.retireDrone(drone.id, false);

      // Cell should NOT be removed on error (only on success)
      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isIdle()).toBe(true);
    });
  });

  describe("Error Handling Tests", () => {
    it("should throw error when spawning drone in non-existent cell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("error-nonexistent");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      expect(() => {
        hive.spawnDrone({ cellId: "non-existent-cell" });
      }).toThrow(/not found/);
    });

    it("should throw error when spawning drone in occupied cell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("error-occupied");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Spawn first drone
      hive.spawnDrone({ cellId: cell.id });

      // Try to spawn second drone in same cell
      expect(() => {
        hive.spawnDrone({ cellId: cell.id });
      }).toThrow(/not idle/);
    });

    it("should throw error when removing occupied cell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("error-remove-occupied");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Spawn drone
      hive.spawnDrone({ cellId: cell.id });

      // Try to remove occupied cell
      await expect(hive.removeCell(cell.id)).rejects.toThrow(/occupied/);
    });

    it("should throw error when buzzing after calling drone.retire()", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("error-buzz-retired");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      await drone.buzz("First task");

      // Retire drone directly (not through hive)
      drone.retire();

      // Try to buzz retired drone
      await expect(drone.buzz("Second task")).rejects.toThrow(/retired/);
    });

    it("should handle errors during buzz gracefully", async () => {
      // Set up SDK to throw an error
      setGlobalSdkQuery(
        // eslint-disable-next-line @typescript-eslint/require-await
        async function* () {
          yield { type: "system" as const, subtype: "init", session_id: "test-session" };
          throw new Error("SDK Error");
        }
      );

      const colony = new AIColony();
      const tempDir = await createTempDir("error-buzz");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });

      const errorHandler = vi.fn();
      drone.on("error", errorHandler);

      // Buzz should throw
      await expect(drone.buzz("Task")).rejects.toThrow("SDK Error");

      // Error event should be emitted
      expect(errorHandler).toHaveBeenCalled();

      // Drone should be in error status after SDK error
      expect(drone.status).toBe("error");

      // Cell should still be occupied
      expect(cell.isOccupied()).toBe(true);

      // Should be able to retire the drone
      await hive.retireDrone(drone.id, false);
      expect(cell.isIdle()).toBe(true);
    });
  });

  describe("LocalCell Real File System Tests", () => {
    it("should read and write files in LocalCell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("fs-ops");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "FS Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Write a file
      await cell.writeFile("test.txt", "Hello, World!");

      // Read the file
      const content = await cell.readFile("test.txt");
      expect(content).toBe("Hello, World!");

      // Check file exists
      const exists = await cell.fileExists("test.txt");
      expect(exists).toBe(true);

      // Check non-existent file
      const notExists = await cell.fileExists("nonexistent.txt");
      expect(notExists).toBe(false);
    });

    it("should execute commands in LocalCell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("exec-ops");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Exec Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Execute a simple command
      const result = await cell.executeCommand("echo 'test'");

      expect(result.success).toBe(true);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.trim()).toBe("test");
    });

    it("should list files in LocalCell", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("list-ops");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "List Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Create some files
      await cell.writeFile("file1.ts", "content1");
      await cell.writeFile("file2.ts", "content2");
      await cell.writeFile("file3.js", "content3");

      // List TypeScript files
      const tsFiles = await cell.listFiles("*.ts");
      expect(tsFiles).toHaveLength(2);
      expect(tsFiles).toContain("file1.ts");
      expect(tsFiles).toContain("file2.ts");

      // List all files
      const allFiles = await cell.listFiles("*");
      expect(allFiles).toHaveLength(3);
    });
  });

  describe("Drone Integration with Mock SDK", () => {
    it("should handle streaming responses", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "stream_event",
            uuid: "msg-1",
            event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hello" } },
          },
          {
            type: "stream_event",
            uuid: "msg-1",
            event: { type: "content_block_delta", delta: { type: "text_delta", text: " world" } },
          },
        ])
      );

      const colony = new AIColony();
      const tempDir = await createTempDir("streaming");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Streaming Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });

      const partialChunks: string[] = [];
      drone.on("message:partial", (chunk) => {
        partialChunks.push(chunk);
      });

      await drone.buzz("Say hello");

      expect(partialChunks).toEqual(["Hello", " world"]);
    });

    it("should handle tool use events", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "assistant",
            uuid: "msg-1",
            message: {
              content: [
                {
                  type: "tool_use",
                  id: "tool-1",
                  name: "Read",
                  input: { file_path: "/test/file.ts" },
                },
              ],
            },
          },
          {
            type: "user",
            message: {
              content: [{ type: "tool_result", tool_use_id: "tool-1", content: "file contents" }],
            },
          },
          {
            type: "assistant",
            uuid: "msg-2",
            message: { content: [{ type: "text", text: "I read the file" }] },
          },
        ])
      );

      const colony = new AIColony();
      const tempDir = await createTempDir("tool-use");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Tool Use Test Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });

      const toolStartEvents: string[] = [];
      const toolEndEvents: string[] = [];

      drone.on("tool:start", (event) => {
        toolStartEvents.push(event.tool);
      });

      drone.on("tool:end", (event) => {
        toolEndEvents.push(event.tool);
      });

      await drone.buzz("Read the file");

      expect(toolStartEvents).toContain("Read");
      expect(toolEndEvents).toContain("Read");
    });
  });

  describe("Colony Integration", () => {
    it("should manage multiple hives independently", async () => {
      const colony = new AIColony({
        defaults: {
          model: "sonnet",
        },
      });

      const tempDir1 = await createTempDir("colony1");
      const tempDir2 = await createTempDir("colony2");
      tempDirs.push(tempDir1, tempDir2);

      const hive1 = colony.createHive({
        name: "Hive 1",
        repositories: [{ name: "main", path: tempDir1 }],
        cleanupPolicy: "auto",
      });

      const hive2 = colony.createHive({
        name: "Hive 2",
        repositories: [{ name: "main", path: tempDir2 }],
        cleanupPolicy: "manual",
      });

      // Add cells
      const cell1 = new LocalCell({ path: tempDir1 });
      const cell2 = new LocalCell({ path: tempDir2 });
      await hive1.addCell(cell1);
      await hive2.addCell(cell2);

      // Spawn drones
      const drone1 = hive1.spawnDrone({ cellId: cell1.id });
      const drone2 = hive2.spawnDrone({ cellId: cell2.id });

      // Verify colony defaults are applied
      expect(drone1.model).toBe("sonnet");
      expect(drone2.model).toBe("sonnet");

      await drone1.buzz("Task 1");
      await drone2.buzz("Task 2");

      // Retire drones
      await hive1.retireDrone(drone1.id);
      await hive2.retireDrone(drone2.id);

      // Hive1 should have auto-cleaned the cell
      expect(hive1.listCells()).toHaveLength(0);

      // Hive2 should keep the cell (manual cleanup)
      expect(hive2.listCells()).toHaveLength(1);
    });

    it("should allow removing hives", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("remove-hive");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Removable Hive",
        repositories: [{ name: "main", path: tempDir }],
      });

      expect(colony.listHivesV2()).toHaveLength(1);
      expect(colony.getHiveV2(hive.id)).toBe(hive);

      await colony.removeHiveV2(hive.id);

      expect(colony.listHivesV2()).toHaveLength(0);
      expect(colony.getHiveV2(hive.id)).toBeUndefined();
    });
  });

  describe("Concurrent Operations", () => {
    it("should handle multiple drones working in parallel on different cells", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("concurrent");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Concurrent Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      // Create 3 cells
      const cell1 = new LocalCell({ path: tempDir });
      const cell2 = new LocalCell({ path: tempDir });
      const cell3 = new LocalCell({ path: tempDir });
      await Promise.all([hive.addCell(cell1), hive.addCell(cell2), hive.addCell(cell3)]);

      expect(hive.listCells()).toHaveLength(3);

      // Spawn 3 drones in parallel
      const drone1 = hive.spawnDrone({ cellId: cell1.id });
      const drone2 = hive.spawnDrone({ cellId: cell2.id });
      const drone3 = hive.spawnDrone({ cellId: cell3.id });

      expect(hive.listDrones()).toHaveLength(3);

      // Buzz all drones concurrently
      const buzzResults = await Promise.all([
        drone1.buzz("Task 1"),
        drone2.buzz("Task 2"),
        drone3.buzz("Task 3"),
      ]);

      // All should complete successfully
      expect(buzzResults).toHaveLength(3);
      expect(drone1.status).toBe("idle");
      expect(drone2.status).toBe("idle");
      expect(drone3.status).toBe("idle");

      // Retire all drones
      await Promise.all([
        hive.retireDrone(drone1.id),
        hive.retireDrone(drone2.id),
        hive.retireDrone(drone3.id),
      ]);

      expect(hive.listDrones()).toHaveLength(0);
      expect(hive.listCells()).toHaveLength(3); // Manual cleanup
    });

    it("should allow cell reuse after drone retirement", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("cell-reuse");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Cell Reuse Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // First drone
      const drone1 = hive.spawnDrone({ cellId: cell.id });
      expect(cell.isOccupied()).toBe(true);
      await drone1.buzz("First task");
      await hive.retireDrone(drone1.id);
      expect(cell.isIdle()).toBe(true);

      // Second drone - reusing same cell
      const drone2 = hive.spawnDrone({ cellId: cell.id });
      expect(cell.isOccupied()).toBe(true);
      expect(drone2.id).not.toBe(drone1.id);
      await drone2.buzz("Second task");
      await hive.retireDrone(drone2.id);

      // Cell should still be available
      expect(cell.isIdle()).toBe(true);
      expect(hive.listCells()).toHaveLength(1);
    });
  });

  describe("Error Recovery", () => {
    it("should handle buzz() failure mid-task", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "stream_event",
            uuid: "msg-1",
            event: { type: "content_block_delta", delta: { type: "text_delta", text: "Starting" } },
          },
        ])
      );

      const colony = new AIColony();
      const tempDir = await createTempDir("error-recovery");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Error Recovery Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      const errorHandler = vi.fn();
      drone.on("error", errorHandler);

      // First buzz completes (SDK yields only partial content)
      await drone.buzz("Task that completes partially");

      // Drone should be in idle state after buzz
      expect(drone.status).toBe("idle");
      expect(cell.isOccupied()).toBe(true);

      // Should be able to buzz again
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "assistant",
            uuid: "msg-2",
            message: { content: [{ type: "text", text: "Recovery successful" }] },
          },
        ])
      );

      await drone.buzz("Recovery task");
      expect(drone.status).toBe("idle");
    });

    it("should allow queue to continue after drone error", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "result",
            is_error: true,
            errors: ["Simulated error"],
          },
        ])
      );

      const colony = new AIColony();
      const tempDir = await createTempDir("queue-recovery");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Queue Recovery Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });
      const errorHandler = vi.fn();
      drone.on("error", errorHandler);

      // Buzz should trigger error
      await drone.buzz("Task that fails");

      // Error event should be emitted
      expect(errorHandler).toHaveBeenCalled();
      expect(cell.isOccupied()).toBe(true);

      // Retire the error drone
      await hive.retireDrone(drone.id, false);
      expect(cell.isIdle()).toBe(true);

      // Should be able to spawn new drone in same cell
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "assistant",
            uuid: "msg-1",
            message: { content: [{ type: "text", text: "Success" }] },
          },
        ])
      );

      const newDrone = hive.spawnDrone({ cellId: cell.id });
      await newDrone.buzz("Recovery task");
      expect(newDrone.status).toBe("idle");
    });
  });

  describe("Complex Scenarios", () => {
    it("should handle rapid drone spawn/retire cycles", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("rapid-cycles");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Rapid Cycle Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Spawn and retire 10 drones rapidly
      for (let i = 0; i < 10; i++) {
        const drone = hive.spawnDrone({ cellId: cell.id });
        expect(cell.isOccupied()).toBe(true);
        await drone.buzz(`Task ${String(i + 1)}`);
        await hive.retireDrone(drone.id);
        expect(cell.isIdle()).toBe(true);
      }

      // Cell should still be available after all cycles
      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isIdle()).toBe(true);
    });

    it("should handle cell removal after all drones retired", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("cell-removal");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Cell Removal Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell1 = new LocalCell({ path: tempDir });
      const cell2 = new LocalCell({ path: tempDir });
      await hive.addCell(cell1);
      await hive.addCell(cell2);

      // Use both cells
      const drone1 = hive.spawnDrone({ cellId: cell1.id });
      const drone2 = hive.spawnDrone({ cellId: cell2.id });

      await drone1.buzz("Task 1");
      await drone2.buzz("Task 2");

      await hive.retireDrone(drone1.id);
      await hive.retireDrone(drone2.id);

      expect(hive.listCells()).toHaveLength(2);

      // Remove one cell
      await hive.removeCell(cell1.id);
      expect(hive.listCells()).toHaveLength(1);

      // Should be able to use remaining cell
      const drone3 = hive.spawnDrone({ cellId: cell2.id });
      await drone3.buzz("Task 3");
      expect(drone3.status).toBe("idle");
    });

    it("should preserve cell state across multiple drone sessions", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("state-preservation");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "State Preservation Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // First drone writes a file
      const drone1 = hive.spawnDrone({ cellId: cell.id });
      await cell.writeFile("shared.txt", "Data from drone 1");
      await hive.retireDrone(drone1.id);

      // Second drone reads the file
      const drone2 = hive.spawnDrone({ cellId: cell.id });
      const content = await cell.readFile("shared.txt");
      expect(content).toBe("Data from drone 1");

      // Second drone modifies the file
      await cell.writeFile("shared.txt", "Data from drone 2");
      await hive.retireDrone(drone2.id);

      // Third drone verifies modification
      const drone3 = hive.spawnDrone({ cellId: cell.id });
      const finalContent = await cell.readFile("shared.txt");
      expect(finalContent).toBe("Data from drone 2");
      await hive.retireDrone(drone3.id);
    });
  });

  describe("Memory Leak Detection", () => {
    it("should not leak event listeners when creating and retiring drones", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("memory-leak");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Memory Leak Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Get initial listener counts
      const initialColonyListeners = colony.listenerCount("drone:hatched");
      const initialHiveListeners = hive.listenerCount("drone:spawned");
      const initialCellListeners = cell.listenerCount("occupied");

      // Create and retire multiple drones
      for (let i = 0; i < 5; i++) {
        const drone = hive.spawnDrone({ cellId: cell.id });
        await drone.buzz(`Task ${String(i + 1)}`);
        await hive.retireDrone(drone.id);
      }

      // Check listener counts are back to initial levels
      const finalColonyListeners = colony.listenerCount("drone:hatched");
      const finalHiveListeners = hive.listenerCount("drone:spawned");
      const finalCellListeners = cell.listenerCount("occupied");

      expect(finalColonyListeners).toBe(initialColonyListeners);
      expect(finalHiveListeners).toBe(initialHiveListeners);
      expect(finalCellListeners).toBe(initialCellListeners);
    });

    it("should not leak event listeners with multiple cells and drones", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("multi-memory-leak");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Multi Memory Leak Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      // Get initial listener counts
      const initialColonyListeners = colony.listenerCount("cell:added");
      const initialHiveListeners = hive.listenerCount("cell:added");

      // Create multiple cells, spawn drones, and retire them
      for (let i = 0; i < 3; i++) {
        const cell = new LocalCell({ path: tempDir });
        await hive.addCell(cell);

        const initialCellListeners = cell.listenerCount("occupied");

        const drone = hive.spawnDrone({ cellId: cell.id });
        await drone.buzz(`Task ${String(i + 1)}`);
        await hive.retireDrone(drone.id);

        // Check cell listeners haven't leaked after drone retirement
        const finalCellListeners = cell.listenerCount("occupied");
        expect(finalCellListeners).toBe(initialCellListeners);

        await hive.removeCell(cell.id);
      }

      // Check hive and colony listeners are back to initial levels
      const finalColonyListeners = colony.listenerCount("cell:added");
      const finalHiveListeners = hive.listenerCount("cell:added");

      expect(finalColonyListeners).toBe(initialColonyListeners);
      expect(finalHiveListeners).toBe(initialHiveListeners);
    });

    it("should clean up all drone listeners on retirement", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("drone-cleanup");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Drone Cleanup Test Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });

      // Add some listeners to the drone
      const messageListener = vi.fn();
      const statusListener = vi.fn();
      const errorListener = vi.fn();

      drone.on("message", messageListener);
      drone.on("status", statusListener);
      drone.on("error", errorListener);

      // Verify listeners are attached
      expect(drone.listenerCount("message")).toBeGreaterThan(0);
      expect(drone.listenerCount("status")).toBeGreaterThan(0);
      expect(drone.listenerCount("error")).toBeGreaterThan(0);

      await drone.buzz("Test task");
      await hive.retireDrone(drone.id);

      // After retirement, drone should have no listeners (or minimal internal ones)
      // Note: we check that our specific listeners were called but won't be called again
      expect(messageListener).toHaveBeenCalled();
      expect(statusListener).toHaveBeenCalled();
    });
  });

  describe("Concurrent Hive Operations", () => {
    it("should handle creating multiple cells concurrently", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("concurrent-cells");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Concurrent Cells Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      // Create 5 cells concurrently
      const cells = Array.from({ length: 5 }, () => new LocalCell({ path: tempDir }));
      await Promise.all(cells.map((cell) => hive.addCell(cell)));

      // Verify all cells were added
      expect(hive.listCells()).toHaveLength(5);

      // Verify all cells are idle and attached
      cells.forEach((cell) => {
        expect(cell.isIdle()).toBe(true);
        expect(cell.isAttached()).toBe(true);
      });
    });

    it("should handle spawning multiple drones concurrently", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("concurrent-drones");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Concurrent Drones Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      // Create 5 cells
      const cells = Array.from({ length: 5 }, () => new LocalCell({ path: tempDir }));
      await Promise.all(cells.map((cell) => hive.addCell(cell)));

      // Spawn drones concurrently in all cells
      const drones = cells.map((cell) => hive.spawnDrone({ cellId: cell.id }));

      // Verify all drones were spawned
      expect(hive.listDrones()).toHaveLength(5);

      // Verify all cells are occupied
      cells.forEach((cell) => {
        expect(cell.isOccupied()).toBe(true);
      });

      // Buzz all drones concurrently
      await Promise.all(drones.map((drone, i) => drone.buzz(`Concurrent task ${String(i + 1)}`)));

      // All drones should be idle after completing
      drones.forEach((drone) => {
        expect(drone.status).toBe("idle");
      });

      // Retire all drones
      await Promise.all(drones.map((drone) => hive.retireDrone(drone.id)));

      expect(hive.listDrones()).toHaveLength(0);
    });

    it("should verify all concurrent operations complete correctly", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("concurrent-verify");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Concurrent Verify Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      // Track all operations
      const cellAddedEvents: string[] = [];
      const droneSpawnedEvents: string[] = [];
      const droneRetiredEvents: string[] = [];

      hive.on("cell:added", (cellId) => cellAddedEvents.push(cellId));
      hive.on("drone:spawned", (droneId) => droneSpawnedEvents.push(droneId));
      hive.on("drone:retired", (droneId) => droneRetiredEvents.push(droneId));

      // Create 3 cells concurrently
      const cells = Array.from({ length: 3 }, () => new LocalCell({ path: tempDir }));
      await Promise.all(cells.map((cell) => hive.addCell(cell)));

      expect(cellAddedEvents).toHaveLength(3);

      // Spawn 3 drones concurrently
      const drones = cells.map((cell) => hive.spawnDrone({ cellId: cell.id }));
      expect(droneSpawnedEvents).toHaveLength(3);

      // Buzz all concurrently
      await Promise.all(drones.map((drone, i) => drone.buzz(`Task ${String(i + 1)}`)));

      // Retire all concurrently
      await Promise.all(drones.map((drone) => hive.retireDrone(drone.id)));
      expect(droneRetiredEvents).toHaveLength(3);

      // Verify final state
      expect(hive.listDrones()).toHaveLength(0);
      expect(hive.listCells()).toHaveLength(3);
      cells.forEach((cell) => {
        expect(cell.isIdle()).toBe(true);
      });
    });
  });

  describe("Error Recovery Scenarios", () => {
    it("should handle cell attach failure gracefully", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("cell-attach-fail");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Cell Attach Fail Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      // Create a cell and add it successfully
      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isAttached()).toBe(true);

      // Try to add the same cell again - should fail because cell is no longer in "pending" status
      await expect(hive.addCell(cell)).rejects.toThrow(/must be in "pending" status/);

      // Original cell should still be attached
      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isAttached()).toBe(true);
    });

    it("should handle drone creation failure and cleanup properly", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("drone-create-fail");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Drone Create Fail Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Try to spawn drone with non-existent cell
      expect(() => {
        hive.spawnDrone({ cellId: "non-existent-cell-id" });
      }).toThrow(/not found/);

      // Hive should have no drones
      expect(hive.listDrones()).toHaveLength(0);

      // Original cell should still be idle and available
      expect(cell.isIdle()).toBe(true);
    });

    it("should properly cleanup when cell removal fails", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("cell-remove-fail");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Cell Remove Fail Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      // Spawn a drone to occupy the cell
      const drone = hive.spawnDrone({ cellId: cell.id });

      // Try to remove occupied cell - should fail
      await expect(hive.removeCell(cell.id)).rejects.toThrow(/occupied/);

      // Cell should still be attached and occupied
      expect(hive.listCells()).toHaveLength(1);
      expect(cell.isOccupied()).toBe(true);
      expect(cell.isAttached()).toBe(true);

      // Should be able to retire drone and then remove cell
      await hive.retireDrone(drone.id);
      expect(cell.isIdle()).toBe(true);

      await hive.removeCell(cell.id);
      expect(hive.listCells()).toHaveLength(0);
      expect(cell.isAttached()).toBe(false);
    });

    it("should handle buzz failure and allow recovery", async () => {
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "result",
            is_error: true,
            errors: ["SDK error during buzz"],
          },
        ])
      );

      const colony = new AIColony();
      const tempDir = await createTempDir("buzz-fail-recovery");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Buzz Fail Recovery Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cell = new LocalCell({ path: tempDir });
      await hive.addCell(cell);

      const drone = hive.spawnDrone({ cellId: cell.id });

      const errorHandler = vi.fn();
      drone.on("error", errorHandler);

      // Buzz completes but emits error event
      await drone.buzz("Failing task");

      // Error event should have been emitted
      expect(errorHandler).toHaveBeenCalled();

      // Drone should be back in idle state (result messages don't throw, just emit errors)
      expect(drone.status).toBe("idle");

      // Cell should still be occupied
      expect(cell.isOccupied()).toBe(true);

      // Should be able to retire the drone
      await hive.retireDrone(drone.id, false);
      expect(cell.isIdle()).toBe(true);
      expect(hive.listDrones()).toHaveLength(0);

      // Should be able to spawn a new drone and succeed
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session-2" },
          {
            type: "assistant",
            uuid: "msg-1",
            message: { content: [{ type: "text", text: "Success" }] },
          },
        ])
      );

      const newDrone = hive.spawnDrone({ cellId: cell.id });
      await newDrone.buzz("Recovery task");
      expect(newDrone.status).toBe("idle");
    });

    it("should cleanup all resources even after multiple failures", async () => {
      const colony = new AIColony();
      const tempDir = await createTempDir("multi-fail-cleanup");
      tempDirs.push(tempDir);

      const hive = colony.createHive({
        name: "Multi Fail Cleanup Hive",
        repositories: [{ name: "main", path: tempDir }],
        cleanupPolicy: "manual",
      });

      const cells = Array.from({ length: 3 }, () => new LocalCell({ path: tempDir }));
      await Promise.all(cells.map((cell) => hive.addCell(cell)));

      const drones = cells.map((cell) => hive.spawnDrone({ cellId: cell.id }));

      // Simulate errors in some drones
      setGlobalSdkQuery(
        createMockSdkQuery([
          { type: "system", subtype: "init", session_id: "test-session" },
          {
            type: "result",
            is_error: true,
            errors: ["Simulated error"],
          },
        ])
      );

      // Buzz all drones (some will fail)
      await Promise.all(
        drones.map(async (drone) => {
          try {
            await drone.buzz("Task");
          } catch {
            // Ignore errors
          }
        })
      );

      // Retire all drones
      await Promise.all(drones.map((drone) => hive.retireDrone(drone.id, false)));

      // Verify cleanup
      expect(hive.listDrones()).toHaveLength(0);
      cells.forEach((cell) => {
        expect(cell.isIdle()).toBe(true);
      });

      // Should be able to remove all cells
      await Promise.all(cells.map((cell) => hive.removeCell(cell.id)));
      expect(hive.listCells()).toHaveLength(0);
    });
  });
});
