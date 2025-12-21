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
});
