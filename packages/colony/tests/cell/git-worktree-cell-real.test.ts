import { describe, it, expect } from "vitest";
import { GitWorktreeCell } from "../../src/cell/git-worktree-cell";

describe("GitWorktreeCell - Real Implementation", () => {
  describe("constructor validation", () => {
    it("should throw error when repository name is empty", () => {
      expect(() => new GitWorktreeCell({ repository: "" })).toThrow("Repository name is required");
    });

    it("should throw error when repository name is whitespace only", () => {
      expect(() => new GitWorktreeCell({ repository: "   " })).toThrow(
        "Repository name is required"
      );
    });

    it("should create cell with valid repository name", () => {
      const cell = new GitWorktreeCell({ repository: "test-repo" });
      expect(cell).toBeDefined();
      expect(cell.type).toBe("git-worktree");
      expect(cell.status).toBe("pending");
    });

    it("should create cell with all valid config options", () => {
      const cell = new GitWorktreeCell({
        repository: "test-repo",
        branch: "main",
        suffix: "test-suffix",
      });
      expect(cell).toBeDefined();
      expect(cell.type).toBe("git-worktree");
      expect(cell.status).toBe("pending");
    });
  });
});
