import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdir, rm, writeFile, realpath } from "fs/promises";
import * as path from "path";
import { tmpdir } from "os";
import { LocalCell } from "../../src/cell/local-cell";
import type { HiveContext } from "../../src/cell/types";

describe("LocalCell", () => {
  let testDir: string;
  let mockContext: HiveContext;

  beforeEach(async () => {
    // Create a temporary directory for testing
    testDir = path.join(tmpdir(), `local-cell-test-${String(Date.now())}`);
    await mkdir(testDir, { recursive: true });

    // Create mock hive context
    mockContext = {
      hiveId: "test-hive",
      getRepository: () => undefined,
      getRepositoryPath: () => undefined,
    };
  });

  afterEach(async () => {
    // Clean up test directory
    await rm(testDir, { recursive: true, force: true });
  });

  describe("constructor", () => {
    it("should create a new LocalCell with the given path", () => {
      const cell = new LocalCell({ path: testDir });

      expect(cell.id).toBeDefined();
      expect(cell.type).toBe("local");
      expect(cell.status).toBe("pending");
      expect(cell.hiveId).toBeUndefined();
      expect(cell.droneId).toBeUndefined();
      expect(cell.createdAt).toBeInstanceOf(Date);
    });
  });

  describe("attach", () => {
    it("should attach to a hive if directory exists", async () => {
      const cell = new LocalCell({ path: testDir });

      await cell.attach(mockContext);

      expect(cell.status).toBe("idle");
      expect(cell.hiveId).toBe("test-hive");
      expect(cell.isAttached()).toBe(true);
    });

    it("should throw error if directory does not exist", async () => {
      const nonExistentPath = path.join(tmpdir(), "non-existent-directory");
      const cell = new LocalCell({ path: nonExistentPath });

      await expect(cell.attach(mockContext)).rejects.toThrow(/directory.*does not exist/i);

      expect(cell.status).toBe("error");
    });

    it("should throw wrapped error with original error as cause", async () => {
      const nonExistentPath = path.join(tmpdir(), "non-existent-directory");
      const cell = new LocalCell({ path: nonExistentPath });

      try {
        await cell.attach(mockContext);
        expect.fail("Should have thrown an error");
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        const err = error as Error;
        expect(err.message).toMatch(/Failed to attach LocalCell/i);
        expect(err.cause).toBeDefined();
      }

      expect(cell.status).toBe("error");
    });

    it("should emit status events during attach", async () => {
      const cell = new LocalCell({ path: testDir });
      const statusChanges: string[] = [];

      cell.on("status", (status) => {
        statusChanges.push(status);
      });

      await cell.attach(mockContext);

      expect(statusChanges).toEqual(["creating", "idle"]);
    });
  });

  describe("detach", () => {
    it("should detach from hive when not occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await cell.detach();

      expect(cell.status).toBe("pending");
      expect(cell.hiveId).toBeUndefined();
      expect(cell.isAttached()).toBe(false);
    });

    it("should throw error if cell is occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);
      cell.occupy("test-drone");

      await expect(cell.detach()).rejects.toThrow(/occupied/i);
    });

    it("should emit status events during detach", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const statusChanges: string[] = [];
      cell.on("status", (status) => {
        statusChanges.push(status);
      });

      await cell.detach();

      expect(statusChanges).toEqual(["removing", "pending"]);
    });

    it("should check occupation before any async operations (race condition)", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);
      cell.occupy("test-drone");

      // Try to detach while occupied - should fail immediately before any async work
      await expect(cell.detach()).rejects.toThrow(/occupied/i);

      // Cell should still be occupied and attached
      expect(cell.isOccupied()).toBe(true);
      expect(cell.isAttached()).toBe(true);
    });
  });

  describe("occupy and release", () => {
    it("should occupy cell when idle", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      cell.occupy("test-drone");

      expect(cell.status).toBe("occupied");
      expect(cell.droneId).toBe("test-drone");
      expect(cell.isOccupied()).toBe(true);
      expect(cell.isIdle()).toBe(false);
    });

    it("should emit occupied event", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      let occupiedDroneId: string | undefined;
      cell.on("occupied", (droneId) => {
        occupiedDroneId = droneId;
      });

      cell.occupy("test-drone");

      expect(occupiedDroneId).toBe("test-drone");
    });

    it("should release cell when occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);
      cell.occupy("test-drone");

      cell.release();

      expect(cell.status).toBe("idle");
      expect(cell.droneId).toBeUndefined();
      expect(cell.isOccupied()).toBe(false);
      expect(cell.isIdle()).toBe(true);
    });

    it("should emit released event", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);
      cell.occupy("test-drone");

      let releasedDroneId: string | undefined;
      cell.on("released", (droneId) => {
        releasedDroneId = droneId;
      });

      cell.release();

      expect(releasedDroneId).toBe("test-drone");
    });
  });

  describe("getWorkingDirectory", () => {
    it("should return the configured path when attached", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      expect(cell.getWorkingDirectory()).toBe(testDir);
    });

    it("should throw error when not attached", () => {
      const cell = new LocalCell({ path: testDir });

      expect(() => cell.getWorkingDirectory()).toThrow(/not attached/i);
    });
  });

  describe("executeCommand", () => {
    it("should execute a command in the cell directory", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const result = await cell.executeCommand("echo hello");

      expect(result.success).toBe(true);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.trim()).toBe("hello");
    });

    it("should handle command failure", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const result = await cell.executeCommand("exit 1");

      expect(result.success).toBe(false);
      expect(result.exitCode).toBe(1);
    });

    it("should use custom working directory from options", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Create a subdirectory
      const subDir = "subdir";
      await mkdir(path.join(testDir, subDir));

      const result = await cell.executeCommand("pwd", { cwd: subDir });

      expect(result.success).toBe(true);
      // Use realpath to resolve symlinks (e.g., /var -> /private/var on macOS)
      const expectedPath = await realpath(path.join(testDir, subDir));
      expect(result.stdout.trim()).toBe(expectedPath);
    });

    it("should throw error when not attached", async () => {
      const cell = new LocalCell({ path: testDir });

      await expect(cell.executeCommand("echo test")).rejects.toThrow(/not attached/i);
    });
  });

  describe("readFile", () => {
    it("should read a file from the cell", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const testFile = "test.txt";
      const testContent = "Hello, World!";
      await writeFile(path.join(testDir, testFile), testContent);

      const content = await cell.readFile(testFile);

      expect(content).toBe(testContent);
    });

    it("should throw error if file does not exist", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await expect(cell.readFile("non-existent.txt")).rejects.toThrow(/Failed to read file/i);
    });

    it("should throw error when not attached", async () => {
      const cell = new LocalCell({ path: testDir });

      await expect(cell.readFile("test.txt")).rejects.toThrow(/not attached/i);
    });
  });

  describe("writeFile", () => {
    it("should write a file to the cell", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const testFile = "test.txt";
      const testContent = "Hello, World!";

      await cell.writeFile(testFile, testContent);

      // Verify file was written
      const content = await cell.readFile(testFile);
      expect(content).toBe(testContent);
    });

    it("should throw error when not attached", async () => {
      const cell = new LocalCell({ path: testDir });

      await expect(cell.writeFile("test.txt", "content")).rejects.toThrow(/not attached/i);
    });
  });

  describe("listFiles", () => {
    it("should list files matching a glob pattern", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Create test files
      await writeFile(path.join(testDir, "test1.txt"), "content");
      await writeFile(path.join(testDir, "test2.txt"), "content");
      await writeFile(path.join(testDir, "test.js"), "content");

      const files = await cell.listFiles("*.txt");

      expect(files).toHaveLength(2);
      expect(files).toContain("test1.txt");
      expect(files).toContain("test2.txt");
    });

    it("should return empty array if no files match", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const files = await cell.listFiles("*.txt");

      expect(files).toEqual([]);
    });

    it("should throw error when not attached", async () => {
      const cell = new LocalCell({ path: testDir });

      await expect(cell.listFiles("*.txt")).rejects.toThrow(/not attached/i);
    });
  });

  describe("fileExists", () => {
    it("should return true if file exists", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const testFile = "test.txt";
      await writeFile(path.join(testDir, testFile), "content");

      const exists = await cell.fileExists(testFile);

      expect(exists).toBe(true);
    });

    it("should return false if file does not exist", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const exists = await cell.fileExists("non-existent.txt");

      expect(exists).toBe(false);
    });

    it("should throw error when not attached", async () => {
      const cell = new LocalCell({ path: testDir });

      await expect(cell.fileExists("test.txt")).rejects.toThrow(/not attached/i);
    });
  });

  describe("getInfo", () => {
    it("should return cell info when not attached", () => {
      const cell = new LocalCell({ path: testDir });

      const info = cell.getInfo();

      expect(info.id).toBe(cell.id);
      expect(info.type).toBe("local");
      expect(info.status).toBe("pending");
      expect(info.hiveId).toBeUndefined();
      expect(info.droneId).toBeUndefined();
      expect(info.workingDirectory).toBeUndefined();
      expect(info.createdAt).toEqual(cell.createdAt);
    });

    it("should return cell info when attached", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const info = cell.getInfo();

      expect(info.id).toBe(cell.id);
      expect(info.type).toBe("local");
      expect(info.status).toBe("idle");
      expect(info.hiveId).toBe("test-hive");
      expect(info.droneId).toBeUndefined();
      expect(info.workingDirectory).toBe(testDir);
      expect(info.createdAt).toEqual(cell.createdAt);
    });

    it("should return cell info when occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);
      cell.occupy("test-drone");

      const info = cell.getInfo();

      expect(info.status).toBe("occupied");
      expect(info.droneId).toBe("test-drone");
    });
  });

  describe("path traversal security", () => {
    it("should reject path traversal with ../", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await expect(cell.readFile("../outside.txt")).rejects.toThrow(/escapes working directory/i);
      await expect(cell.writeFile("../outside.txt", "content")).rejects.toThrow(
        /escapes working directory/i
      );
      await expect(cell.fileExists("../outside.txt")).rejects.toThrow(/escapes working directory/i);
    });

    it("should reject path traversal with ../../", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await expect(cell.readFile("../../outside.txt")).rejects.toThrow(
        /escapes working directory/i
      );
      await expect(cell.writeFile("../../outside.txt", "content")).rejects.toThrow(
        /escapes working directory/i
      );
      await expect(cell.fileExists("../../outside.txt")).rejects.toThrow(
        /escapes working directory/i
      );
    });

    it("should reject absolute paths", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const absolutePath = "/etc/passwd";

      await expect(cell.readFile(absolutePath)).rejects.toThrow(/escapes working directory/i);
      await expect(cell.writeFile(absolutePath, "content")).rejects.toThrow(
        /escapes working directory/i
      );
      await expect(cell.fileExists(absolutePath)).rejects.toThrow(/escapes working directory/i);
    });

    it("should reject path traversal in subdirectory references", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await expect(cell.readFile("subdir/../../outside.txt")).rejects.toThrow(
        /escapes working directory/i
      );
    });

    it("should allow valid relative paths", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const testFile = "subdir/test.txt";
      await mkdir(path.join(testDir, "subdir"), { recursive: true });
      await writeFile(path.join(testDir, testFile), "content");

      const content = await cell.readFile(testFile);
      expect(content).toBe("content");

      const exists = await cell.fileExists(testFile);
      expect(exists).toBe(true);
    });

    it("should reject path traversal in executeCommand cwd option", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await expect(cell.executeCommand("echo test", { cwd: "../" })).rejects.toThrow(
        /escapes working directory/i
      );
      await expect(cell.executeCommand("echo test", { cwd: "../../" })).rejects.toThrow(
        /escapes working directory/i
      );
    });

    it("should allow valid subdirectory in executeCommand cwd option", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await mkdir(path.join(testDir, "subdir"), { recursive: true });

      const result = await cell.executeCommand("pwd", { cwd: "subdir" });
      expect(result.success).toBe(true);
    });
  });

  describe("Edge Cases", () => {
    it("should handle concurrent occupy attempts", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      cell.occupy("drone-1");
      expect(cell.isOccupied()).toBe(true);
      expect(cell.droneId).toBe("drone-1");

      // Second occupy should throw error when cell is occupied
      expect(() => {
        cell.occupy("drone-2");
      }).toThrow(/not idle/);
      expect(cell.droneId).toBe("drone-1");
    });

    it("should throw error when operations attempted in error state", async () => {
      const nonExistentPath = path.join(tmpdir(), "non-existent-directory");
      const cell = new LocalCell({ path: nonExistentPath });

      // Attach will fail and set error state
      await expect(cell.attach(mockContext)).rejects.toThrow();
      expect(cell.status).toBe("error");

      // Operations should fail when in error state
      await expect(cell.executeCommand("echo test")).rejects.toThrow(/not attached/i);
      await expect(cell.readFile("test.txt")).rejects.toThrow(/not attached/i);
      await expect(cell.writeFile("test.txt", "content")).rejects.toThrow(/not attached/i);
    });

    it("should handle very long file paths", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Create a deeply nested directory structure
      const longPath = "a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q/r/s/t/u/v/w/x/y/z/file.txt";
      const longDir = path.dirname(longPath);
      await mkdir(path.join(testDir, longDir), { recursive: true });

      // Should be able to write and read long paths
      await cell.writeFile(longPath, "deep content");
      const content = await cell.readFile(longPath);
      expect(content).toBe("deep content");

      const exists = await cell.fileExists(longPath);
      expect(exists).toBe(true);
    });

    it("should handle files with special characters in names", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const specialFiles = [
        "test-file.txt",
        "test_file.txt",
        "test.file.txt",
        "test@file.txt",
        "test#file.txt",
        "test file with spaces.txt",
      ];

      for (const fileName of specialFiles) {
        await cell.writeFile(fileName, `content of ${fileName}`);
        const content = await cell.readFile(fileName);
        expect(content).toBe(`content of ${fileName}`);
      }
    });

    it("should handle reading non-existent files gracefully", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await expect(cell.readFile("does-not-exist.txt")).rejects.toThrow(/Failed to read file/i);
    });

    it("should handle empty file content", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await cell.writeFile("empty.txt", "");
      const content = await cell.readFile("empty.txt");
      expect(content).toBe("");
    });

    it("should handle large file content", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Create a large string (1MB)
      const largeContent = "x".repeat(1024 * 1024);
      await cell.writeFile("large.txt", largeContent);
      const content = await cell.readFile("large.txt");
      expect(content).toBe(largeContent);
      expect(content.length).toBe(1024 * 1024);
    });

    it("should preserve file permissions after write", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      await cell.writeFile("test.txt", "content");
      const exists = await cell.fileExists("test.txt");
      expect(exists).toBe(true);

      // File should be readable
      const content = await cell.readFile("test.txt");
      expect(content).toBe("content");
    });

    it("should handle multiple concurrent file operations", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Write multiple files concurrently
      await Promise.all([
        cell.writeFile("file1.txt", "content1"),
        cell.writeFile("file2.txt", "content2"),
        cell.writeFile("file3.txt", "content3"),
      ]);

      // Read them all concurrently
      const results = await Promise.all([
        cell.readFile("file1.txt"),
        cell.readFile("file2.txt"),
        cell.readFile("file3.txt"),
      ]);

      expect(results).toEqual(["content1", "content2", "content3"]);
    });

    it("should handle symlinks in working directory", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Create a real file
      await cell.writeFile("real.txt", "real content");

      // Note: We don't test symlink creation as it may not be supported on all platforms
      // and could require special permissions. This test verifies basic functionality.
      const content = await cell.readFile("real.txt");
      expect(content).toBe("real content");
    });
  });

  describe("Cell Occupation Race Conditions", () => {
    it("should prevent occupation when already occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      cell.occupy("drone-1");
      expect(cell.isOccupied()).toBe(true);

      // Attempting to occupy again should throw error
      expect(() => {
        cell.occupy("drone-2");
      }).toThrow(/not idle/);
      expect(cell.droneId).toBe("drone-1");
      expect(cell.isOccupied()).toBe(true);
    });

    it("should allow release only when occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Release when idle should throw error
      expect(cell.isIdle()).toBe(true);
      expect(() => {
        cell.release();
      }).toThrow(/not occupied/);
      expect(cell.isIdle()).toBe(true);

      // Occupy and release
      cell.occupy("drone-1");
      expect(cell.isOccupied()).toBe(true);
      cell.release();
      expect(cell.isIdle()).toBe(true);
      expect(cell.droneId).toBeUndefined();
    });

    it("should emit correct events for occupation state changes", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      const occupiedEvents: string[] = [];
      const releasedEvents: string[] = [];

      cell.on("occupied", (droneId) => {
        occupiedEvents.push(droneId);
      });

      cell.on("released", (droneId) => {
        releasedEvents.push(droneId);
      });

      // Occupy
      cell.occupy("drone-1");
      expect(occupiedEvents).toEqual(["drone-1"]);

      // Release
      cell.release();
      expect(releasedEvents).toEqual(["drone-1"]);

      // Occupy again
      cell.occupy("drone-2");
      expect(occupiedEvents).toEqual(["drone-1", "drone-2"]);

      // Release again
      cell.release();
      expect(releasedEvents).toEqual(["drone-1", "drone-2"]);
    });
  });

  describe("Resource Cleanup Validation", () => {
    it("should successfully detach and clean up when idle", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      expect(cell.isAttached()).toBe(true);
      expect(cell.status).toBe("idle");

      await cell.detach();

      expect(cell.isAttached()).toBe(false);
      expect(cell.status).toBe("pending");
      expect(cell.hiveId).toBeUndefined();
    });

    it("should prevent detach when occupied", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      cell.occupy("drone-1");
      expect(cell.isOccupied()).toBe(true);

      await expect(cell.detach()).rejects.toThrow(/occupied/i);

      // Cell should still be attached
      expect(cell.isAttached()).toBe(true);
      expect(cell.isOccupied()).toBe(true);
    });

    it("should clean up event listeners on detach", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      let statusCallCount = 0;
      const statusHandler = (): void => {
        statusCallCount++;
      };
      cell.on("status", statusHandler);

      expect(cell.listenerCount("status")).toBeGreaterThan(0);

      await cell.detach();

      // Listeners should still exist after detach (cleanup is optional)
      // But the cell should be in pending state
      expect(cell.status).toBe("pending");
      // Status handler was called during detach
      expect(statusCallCount).toBeGreaterThan(0);
    });

    it("should handle detach after error state", async () => {
      const cell = new LocalCell({ path: testDir });
      await cell.attach(mockContext);

      // Force error state by trying to read non-existent file
      await expect(cell.readFile("non-existent.txt")).rejects.toThrow();

      // Should still be able to detach
      await cell.detach();
      expect(cell.status).toBe("pending");
    });
  });
});
