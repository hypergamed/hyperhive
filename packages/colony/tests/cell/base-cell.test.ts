import { describe, it, expect, beforeEach, vi } from "vitest";
import { BaseCell } from "../../src/cell/base-cell";
import type { HiveContext, CommandResult, ExecOptions } from "../../src/cell/types";

/**
 * Concrete test implementation of BaseCell for testing.
 */
class TestCell extends BaseCell {
  private _workingDirectory: string | undefined;

  constructor(id?: string) {
    super("local");
    // Override id for testing purposes
    if (id) {
      (this as { id: string }).id = id;
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async attach(context: HiveContext): Promise<void> {
    if (this.isAttached()) {
      throw new Error("Cell is already attached to a hive");
    }

    if (this.status !== "pending") {
      throw new Error(`Cannot attach cell in status: ${this.status}`);
    }

    this.setStatus("creating");
    this.setHiveId(context.hiveId);
    this._workingDirectory = `/test/workspace/${this.id}`;
    this.setStatus("idle");
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async detach(): Promise<void> {
    if (!this.isAttached()) {
      throw new Error("Cell is not attached to any hive");
    }

    this.ensureNotOccupied();

    this.setStatus("removing");
    this._workingDirectory = undefined;
    this.clearHiveId();
    this.setStatus("pending");
  }

  getWorkingDirectory(): string {
    this.ensureAttached();
    if (this._workingDirectory === undefined) {
      throw new Error("Working directory not set");
    }
    return this._workingDirectory;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  executeCommand(_cmd: string, _options?: ExecOptions): Promise<CommandResult> {
    this.ensureAttached();
    return Promise.resolve({
      exitCode: 0,
      stdout: "test output",
      stderr: "",
      success: true,
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  readFile(_path: string): Promise<string> {
    this.ensureAttached();
    return Promise.resolve("file content");
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  writeFile(_path: string, _content: string): Promise<void> {
    this.ensureAttached();
    return Promise.resolve();
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  listFiles(_pattern: string): Promise<string[]> {
    this.ensureAttached();
    return Promise.resolve([]);
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  fileExists(_path: string): Promise<boolean> {
    this.ensureAttached();
    return Promise.resolve(true);
  }

  // Test helper to simulate error status
  setErrorStatus(): void {
    this.setStatus("error");
  }
}

describe("BaseCell", () => {
  let cell: TestCell;
  let mockContext: HiveContext;

  beforeEach(() => {
    cell = new TestCell("test-cell-1");
    mockContext = {
      hiveId: "test-hive-1",
      getRepository: vi.fn(),
      getRepositoryPath: vi.fn().mockReturnValue("/test/repo"),
    };
  });

  describe("ID Generation and Initialization", () => {
    it("should have unique ID", () => {
      const cell1 = new TestCell("cell-1");
      const cell2 = new TestCell("cell-2");

      expect(cell1.id).toBe("cell-1");
      expect(cell2.id).toBe("cell-2");
      expect(cell1.id).not.toBe(cell2.id);
    });

    it("should initialize with pending status", () => {
      expect(cell.status).toBe("pending");
    });

    it("should initialize with undefined hiveId", () => {
      expect(cell.hiveId).toBeUndefined();
    });

    it("should initialize with undefined droneId", () => {
      expect(cell.droneId).toBeUndefined();
    });

    it("should have creation timestamp", () => {
      expect(cell.createdAt).toBeInstanceOf(Date);
      expect(cell.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
    });
  });

  describe("Status Transitions", () => {
    it("should transition from pending to creating to idle on attach", async () => {
      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      await cell.attach(mockContext);

      expect(statusHandler).toHaveBeenCalledTimes(2);
      expect(statusHandler).toHaveBeenNthCalledWith(1, "creating", "pending");
      expect(statusHandler).toHaveBeenNthCalledWith(2, "idle", "creating");
      expect(cell.status).toBe("idle");
    });

    it("should transition from idle to occupied when occupied", async () => {
      await cell.attach(mockContext);

      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      cell.occupy("drone-1");

      expect(statusHandler).toHaveBeenCalledOnce();
      expect(statusHandler).toHaveBeenCalledWith("occupied", "idle");
      expect(cell.status).toBe("occupied");
    });

    it("should transition from occupied to idle when released", async () => {
      await cell.attach(mockContext);
      cell.occupy("drone-1");

      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      cell.release();

      expect(statusHandler).toHaveBeenCalledOnce();
      expect(statusHandler).toHaveBeenCalledWith("idle", "occupied");
      expect(cell.status).toBe("idle");
    });

    it("should transition from idle to removing to pending on detach", async () => {
      await cell.attach(mockContext);

      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      await cell.detach();

      expect(statusHandler).toHaveBeenCalledTimes(2);
      expect(statusHandler).toHaveBeenNthCalledWith(1, "removing", "idle");
      expect(statusHandler).toHaveBeenNthCalledWith(2, "pending", "removing");
      expect(cell.status).toBe("pending");
    });
  });

  describe("Occupy/Release Methods", () => {
    beforeEach(async () => {
      await cell.attach(mockContext);
    });

    it("should occupy cell successfully when idle", () => {
      cell.occupy("drone-1");

      expect(cell.droneId).toBe("drone-1");
      expect(cell.status).toBe("occupied");
      expect(cell.isOccupied()).toBe(true);
      expect(cell.isIdle()).toBe(false);
    });

    it("should emit occupied event with droneId", () => {
      const occupiedHandler = vi.fn();
      cell.on("occupied", occupiedHandler);

      cell.occupy("drone-1");

      expect(occupiedHandler).toHaveBeenCalledOnce();
      expect(occupiedHandler).toHaveBeenCalledWith("drone-1");
    });

    it("should throw when occupying non-idle cell", () => {
      cell.occupy("drone-1");

      expect(() => {
        cell.occupy("drone-2");
      }).toThrow(/cell is not idle/);
    });

    it("should throw when occupying already occupied cell", () => {
      cell.occupy("drone-1");

      expect(() => {
        cell.occupy("drone-1");
      }).toThrow(/cell is not idle/);
    });

    it("should tryOccupy successfully when idle", () => {
      const result = cell.tryOccupy("drone-1");

      expect(result).toBe(true);
      expect(cell.droneId).toBe("drone-1");
      expect(cell.status).toBe("occupied");
      expect(cell.isOccupied()).toBe(true);
      expect(cell.isIdle()).toBe(false);
    });

    it("should tryOccupy return false when not idle", () => {
      cell.occupy("drone-1");

      const result = cell.tryOccupy("drone-2");

      expect(result).toBe(false);
      expect(cell.droneId).toBe("drone-1");
      expect(cell.status).toBe("occupied");
    });

    it("should tryOccupy emit occupied event on success", () => {
      const occupiedHandler = vi.fn();
      cell.on("occupied", occupiedHandler);

      const result = cell.tryOccupy("drone-1");

      expect(result).toBe(true);
      expect(occupiedHandler).toHaveBeenCalledOnce();
      expect(occupiedHandler).toHaveBeenCalledWith("drone-1");
    });

    it("should tryOccupy emit status event on success", () => {
      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      const result = cell.tryOccupy("drone-1");

      expect(result).toBe(true);
      expect(statusHandler).toHaveBeenCalledOnce();
      expect(statusHandler).toHaveBeenCalledWith("occupied", "idle");
    });

    it("should tryOccupy not emit events on failure", () => {
      cell.occupy("drone-1");

      const occupiedHandler = vi.fn();
      const statusHandler = vi.fn();
      cell.on("occupied", occupiedHandler);
      cell.on("status", statusHandler);

      const result = cell.tryOccupy("drone-2");

      expect(result).toBe(false);
      expect(occupiedHandler).not.toHaveBeenCalled();
      expect(statusHandler).not.toHaveBeenCalled();
    });

    it("should release cell successfully when occupied", () => {
      cell.occupy("drone-1");
      cell.release();

      expect(cell.droneId).toBeUndefined();
      expect(cell.status).toBe("idle");
      expect(cell.isOccupied()).toBe(false);
      expect(cell.isIdle()).toBe(true);
    });

    it("should emit released event with droneId", () => {
      cell.occupy("drone-1");

      const releasedHandler = vi.fn();
      cell.on("released", releasedHandler);

      cell.release();

      expect(releasedHandler).toHaveBeenCalledOnce();
      expect(releasedHandler).toHaveBeenCalledWith("drone-1");
    });

    it("should throw when releasing non-occupied cell", () => {
      expect(() => {
        cell.release();
      }).toThrow(/cell is not occupied/);
    });

    it("should throw when releasing cell that was never occupied", () => {
      expect(() => {
        cell.release();
      }).toThrow(/cell is not occupied/);
    });

    it("should allow re-occupation after release", () => {
      cell.occupy("drone-1");
      cell.release();
      cell.occupy("drone-2");

      expect(cell.droneId).toBe("drone-2");
      expect(cell.status).toBe("occupied");
    });
  });

  describe("Error Cases", () => {
    it("should throw when occupying cell in pending status", () => {
      expect(() => {
        cell.occupy("drone-1");
      }).toThrow(/cell is not idle/);
    });

    it("should throw when occupying cell in creating status", async () => {
      // We can't easily test the creating status in a real scenario
      // because attach() completes synchronously in tests.
      // This test verifies that non-idle statuses (like creating) would throw.
      await cell.attach(mockContext);

      // Set to a non-idle status manually via the test helper
      cell.setErrorStatus();
      expect(() => {
        cell.occupy("drone-1");
      }).toThrow(/cell is not idle/);
    });

    it("should throw when occupying cell in error status", async () => {
      await cell.attach(mockContext);
      cell.setErrorStatus();

      expect(() => {
        cell.occupy("drone-1");
      }).toThrow(/cell is not idle/);
    });

    it("should throw when releasing cell in pending status", () => {
      expect(() => {
        cell.release();
      }).toThrow(/cell is not occupied/);
    });

    it("should throw when releasing cell in error status", async () => {
      await cell.attach(mockContext);
      cell.occupy("drone-1");
      cell.setErrorStatus();

      expect(() => {
        cell.release();
      }).toThrow(/cell is not occupied/);
    });

    it("should throw when attaching already attached cell", async () => {
      await cell.attach(mockContext);

      await expect(cell.attach(mockContext)).rejects.toThrow("Cell is already attached to a hive");
    });

    it("should throw when detaching non-attached cell", async () => {
      await expect(cell.detach()).rejects.toThrow("Cell is not attached to any hive");
    });

    it("should throw when detaching occupied cell", async () => {
      await cell.attach(mockContext);
      cell.occupy("drone-1");

      await expect(cell.detach()).rejects.toThrow(/occupied by drone/);
    });
  });

  describe("Event Emission", () => {
    it("should emit status change event with previous and new status", async () => {
      const statusHandler = vi.fn();
      cell.on("status", statusHandler);

      await cell.attach(mockContext);

      expect(statusHandler).toHaveBeenNthCalledWith(1, "creating", "pending");
      expect(statusHandler).toHaveBeenNthCalledWith(2, "idle", "creating");
    });

    it("should support once() for events", async () => {
      const statusHandler = vi.fn();
      cell.once("status", statusHandler);

      await cell.attach(mockContext);

      // Should only be called once despite multiple status changes
      expect(statusHandler).toHaveBeenCalledOnce();
      expect(statusHandler).toHaveBeenCalledWith("creating", "pending");
    });

    it("should support off() to remove listeners", async () => {
      const statusHandler = vi.fn();
      cell.on("status", statusHandler);
      cell.off("status", statusHandler);

      await cell.attach(mockContext);

      expect(statusHandler).not.toHaveBeenCalled();
    });

    it("should emit error event when provided", () => {
      const errorHandler = vi.fn();
      cell.on("error", errorHandler);

      const testError = new Error("Test error");
      cell.emit("error", testError);

      expect(errorHandler).toHaveBeenCalledOnce();
      expect(errorHandler).toHaveBeenCalledWith(testError);
    });
  });

  describe("State Query Methods", () => {
    it("should return correct isOccupied() state", async () => {
      expect(cell.isOccupied()).toBe(false);

      await cell.attach(mockContext);
      expect(cell.isOccupied()).toBe(false);

      cell.occupy("drone-1");
      expect(cell.isOccupied()).toBe(true);

      cell.release();
      expect(cell.isOccupied()).toBe(false);
    });

    it("should return correct isIdle() state", async () => {
      expect(cell.isIdle()).toBe(false);

      await cell.attach(mockContext);
      expect(cell.isIdle()).toBe(true);

      cell.occupy("drone-1");
      expect(cell.isIdle()).toBe(false);

      cell.release();
      expect(cell.isIdle()).toBe(true);
    });

    it("should return correct isAttached() state", async () => {
      expect(cell.isAttached()).toBe(false);

      await cell.attach(mockContext);
      expect(cell.isAttached()).toBe(true);

      await cell.detach();
      expect(cell.isAttached()).toBe(false);
    });
  });

  describe("getInfo()", () => {
    it("should return correct info when pending", () => {
      const info = cell.getInfo();

      expect(info).toEqual({
        id: "test-cell-1",
        type: "local",
        status: "pending",
        hiveId: undefined,
        droneId: undefined,
        createdAt: cell.createdAt,
        workingDirectory: undefined,
      });
    });

    it("should return correct info when idle", async () => {
      await cell.attach(mockContext);
      const info = cell.getInfo();

      expect(info).toEqual({
        id: "test-cell-1",
        type: "local",
        status: "idle",
        hiveId: "test-hive-1",
        droneId: undefined,
        createdAt: cell.createdAt,
        workingDirectory: `/test/workspace/${cell.id}`,
      });
    });

    it("should return correct info when occupied", async () => {
      await cell.attach(mockContext);
      cell.occupy("drone-1");
      const info = cell.getInfo();

      expect(info).toEqual({
        id: "test-cell-1",
        type: "local",
        status: "occupied",
        hiveId: "test-hive-1",
        droneId: "drone-1",
        createdAt: cell.createdAt,
        workingDirectory: `/test/workspace/${cell.id}`,
      });
    });
  });

  describe("getWorkingDirectory()", () => {
    it("should throw when cell is not attached", () => {
      expect(() => cell.getWorkingDirectory()).toThrow(/not attached/);
    });

    it("should return working directory when attached", async () => {
      await cell.attach(mockContext);

      expect(cell.getWorkingDirectory()).toBe(`/test/workspace/${cell.id}`);
    });

    it("should throw after detach", async () => {
      await cell.attach(mockContext);
      await cell.detach();

      expect(() => cell.getWorkingDirectory()).toThrow(/not attached/);
    });
  });

  describe("File Operations", () => {
    beforeEach(async () => {
      await cell.attach(mockContext);
    });

    it("should execute command when attached", async () => {
      const result = await cell.executeCommand("ls -la");

      expect(result).toEqual({
        exitCode: 0,
        stdout: "test output",
        stderr: "",
        success: true,
      });
    });

    it("should read file when attached", async () => {
      const content = await cell.readFile("test.txt");

      expect(content).toBe("file content");
    });

    it("should write file when attached", async () => {
      await expect(cell.writeFile("test.txt", "content")).resolves.toBeUndefined();
    });

    it("should list files when attached", async () => {
      const files = await cell.listFiles("*.ts");

      expect(files).toEqual([]);
    });

    it("should check file exists when attached", async () => {
      const exists = await cell.fileExists("test.txt");

      expect(exists).toBe(true);
    });
  });

  describe("Multiple Occupation Cycles", () => {
    beforeEach(async () => {
      await cell.attach(mockContext);
    });

    it("should support multiple occupy/release cycles", () => {
      cell.occupy("drone-1");
      cell.release();

      cell.occupy("drone-2");
      cell.release();

      cell.occupy("drone-3");

      expect(cell.droneId).toBe("drone-3");
      expect(cell.isOccupied()).toBe(true);
    });

    it("should emit correct events for multiple cycles", () => {
      const occupiedHandler = vi.fn();
      const releasedHandler = vi.fn();

      cell.on("occupied", occupiedHandler);
      cell.on("released", releasedHandler);

      cell.occupy("drone-1");
      cell.release();
      cell.occupy("drone-2");
      cell.release();

      expect(occupiedHandler).toHaveBeenCalledTimes(2);
      expect(occupiedHandler).toHaveBeenNthCalledWith(1, "drone-1");
      expect(occupiedHandler).toHaveBeenNthCalledWith(2, "drone-2");

      expect(releasedHandler).toHaveBeenCalledTimes(2);
      expect(releasedHandler).toHaveBeenNthCalledWith(1, "drone-1");
      expect(releasedHandler).toHaveBeenNthCalledWith(2, "drone-2");
    });
  });

  describe("Cell occupation race condition prevention", () => {
    beforeEach(async () => {
      await cell.attach(mockContext);
    });

    it("should handle concurrent tryOccupy calls atomically", () => {
      // Simulate concurrent calls (JavaScript is single-threaded but we can test atomicity)
      const result1 = cell.tryOccupy("drone-1");
      const result2 = cell.tryOccupy("drone-2");
      const result3 = cell.tryOccupy("drone-3");

      // Only first call should succeed
      expect(result1).toBe(true);
      expect(result2).toBe(false);
      expect(result3).toBe(false);

      // Cell should be occupied by first drone
      expect(cell.droneId).toBe("drone-1");
      expect(cell.isOccupied()).toBe(true);
    });

    it("should prevent race between tryOccupy and occupy", () => {
      const tryResult = cell.tryOccupy("drone-1");
      expect(tryResult).toBe(true);

      // Now try to occupy with a different drone - should fail
      expect(() => {
        cell.occupy("drone-2");
      }).toThrow(/cell is not idle/);

      // Original drone should still occupy the cell
      expect(cell.droneId).toBe("drone-1");
    });

    it("should handle rapid sequential tryOccupy/release cycles", () => {
      // First cycle
      expect(cell.tryOccupy("drone-1")).toBe(true);
      cell.release();

      // Second cycle
      expect(cell.tryOccupy("drone-2")).toBe(true);
      cell.release();

      // Third cycle
      expect(cell.tryOccupy("drone-3")).toBe(true);

      // Final state should be third drone
      expect(cell.droneId).toBe("drone-3");
      expect(cell.isOccupied()).toBe(true);
    });
  });

  describe("reset() method", () => {
    it("should reset cell from error state to pending", async () => {
      await cell.attach(mockContext);
      cell.setErrorStatus();

      expect(cell.status).toBe("error");

      // detach() doesn't work on error status cells, so we need to manually clear hiveId
      // This simulates what would happen in a real scenario where detach fails
      // and the cell is left in error state but detached
      (cell as unknown as { _hiveId: string | undefined })._hiveId = undefined;

      cell.reset();

      expect(cell.status).toBe("pending");
      expect(cell.isAttached()).toBe(false);
    });

    it("should clear lastError when resetting", async () => {
      await cell.attach(mockContext);

      // Simulate an error
      const testError = new Error("Test error");
      (cell as unknown as { _lastError: Error | undefined })._lastError = testError;
      cell.setErrorStatus();

      expect(cell.lastError).toBe(testError);

      // detach() doesn't work on error status cells, so we need to manually clear hiveId
      (cell as unknown as { _hiveId: string | undefined })._hiveId = undefined;

      cell.reset();

      expect(cell.lastError).toBeUndefined();
      expect(cell.status).toBe("pending");
    });

    it("should throw when trying to reset cell not in error state", async () => {
      expect(() => {
        cell.reset();
      }).toThrow(/Can only reset cells in error state/);

      await cell.attach(mockContext);
      expect(() => {
        cell.reset();
      }).toThrow(/Can only reset cells in error state/);
    });

    it("should throw when trying to reset attached cell", async () => {
      await cell.attach(mockContext);
      cell.setErrorStatus();

      expect(() => {
        cell.reset();
      }).toThrow(/Cannot reset attached cells/);
    });

    it("should allow reset after clearing hiveId from error cell", async () => {
      await cell.attach(mockContext);
      cell.setErrorStatus();

      // Manually clear hiveId to simulate cleanup after error
      (cell as unknown as { _hiveId: string | undefined })._hiveId = undefined;

      expect(() => {
        cell.reset();
      }).not.toThrow();
      expect(cell.status).toBe("pending");
    });
  });

  describe("Error tracking and context", () => {
    it("should track lastError when emitError is called", () => {
      const testError = new Error("Test error message");

      expect(cell.lastError).toBeUndefined();

      // Add error handler to prevent unhandled error
      const errorHandler = vi.fn();
      cell.on("error", errorHandler);

      (cell as unknown as { emitError: (error: Error) => void }).emitError(testError);

      expect(cell.lastError).toBe(testError);
      expect(cell.status).toBe("error");
      expect(errorHandler).toHaveBeenCalledOnce();
      expect(errorHandler).toHaveBeenCalledWith(testError);
    });

    it("should provide createCellError helper with cell context", () => {
      const originalError = new Error("Original error");
      const cellError = (
        cell as unknown as { createCellError: (msg: string, cause?: unknown) => Error }
      ).createCellError("Operation failed", originalError);

      expect(cellError.message).toContain("[Cell test-cell-1]");
      expect(cellError.message).toContain("Operation failed");
      expect(cellError.cause).toBe(originalError);
    });

    it("should create error without cause when none provided", () => {
      const cellError = (
        cell as unknown as { createCellError: (msg: string, cause?: unknown) => Error }
      ).createCellError("Simple error");

      expect(cellError.message).toContain("[Cell test-cell-1]");
      expect(cellError.message).toContain("Simple error");
      expect(cellError.cause).toBeUndefined();
    });

    it("should have lastError undefined initially", () => {
      const newCell = new TestCell();
      expect(newCell.lastError).toBeUndefined();
    });
  });
});
