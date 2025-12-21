import { describe, it, expect } from "vitest";
import {
  HyperhiveError,
  DroneError,
  BuzzError,
  ToolError,
  ConfigError,
  InterruptError,
  ErrorCodes,
  isFatalError,
  createErrorFromSdk,
} from "../src/errors";
import { HiveError, WorktreeError, GitWorktreeError } from "../src/hive/errors";

describe("Error Classes", () => {
  describe("HyperhiveError", () => {
    it("should create base error with message", () => {
      const error = new HyperhiveError("Test error");
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(HyperhiveError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("HyperhiveError");
    });

    it("should have proper stack trace", () => {
      const error = new HyperhiveError("Test error");
      expect(error.stack).toBeDefined();
      expect(error.stack).toContain("HyperhiveError");
    });

    it("should be instanceof Error", () => {
      const error = new HyperhiveError("Test error");
      expect(error instanceof Error).toBe(true);
    });
  });

  describe("DroneError", () => {
    it("should create error with droneId", () => {
      const error = new DroneError("Test error", "drone-123");
      expect(error).toBeInstanceOf(HyperhiveError);
      expect(error).toBeInstanceOf(DroneError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("DroneError");
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBeUndefined();
    });

    it("should create error with droneId and sessionId", () => {
      const error = new DroneError("Test error", "drone-123", "session-456");
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBe("session-456");
    });

    it("should expose droneId and sessionId properties", () => {
      const error = new DroneError("Test error", "drone-123", "session-456");
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBe("session-456");
    });
  });

  describe("BuzzError", () => {
    it("should create error with droneId", () => {
      const error = new BuzzError("Test error", "drone-123");
      expect(error).toBeInstanceOf(DroneError);
      expect(error).toBeInstanceOf(BuzzError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("BuzzError");
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBeUndefined();
      expect(error.code).toBeUndefined();
      expect(error.recoverable).toBe(false);
    });

    it("should create error with all options", () => {
      const error = new BuzzError("Test error", "drone-123", {
        sessionId: "session-456",
        code: "RATE_LIMIT",
        recoverable: true,
      });
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBe("session-456");
      expect(error.code).toBe("RATE_LIMIT");
      expect(error.recoverable).toBe(true);
    });

    it("should default recoverable to false", () => {
      const error = new BuzzError("Test error", "drone-123", {
        code: "SOME_ERROR",
      });
      expect(error.recoverable).toBe(false);
    });

    it("should expose code and recoverable properties", () => {
      const error = new BuzzError("Test error", "drone-123", {
        code: "TEST",
        recoverable: true,
      });
      expect(error.code).toBe("TEST");
      expect(error.recoverable).toBe(true);
    });
  });

  describe("ToolError", () => {
    it("should create error with droneId and tool", () => {
      const error = new ToolError("Test error", "drone-123", "Read");
      expect(error).toBeInstanceOf(DroneError);
      expect(error).toBeInstanceOf(ToolError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("ToolError");
      expect(error.droneId).toBe("drone-123");
      expect(error.tool).toBe("Read");
      expect(error.sessionId).toBeUndefined();
      expect(error.input).toBeUndefined();
    });

    it("should create error with all options", () => {
      const input = { file_path: "/test/file.ts", limit: 100 };
      const error = new ToolError("Test error", "drone-123", "Read", {
        sessionId: "session-456",
        input,
      });
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBe("session-456");
      expect(error.tool).toBe("Read");
      expect(error.input).toEqual(input);
    });

    it("should expose tool and input properties", () => {
      const input = { file_path: "/test/file.ts" };
      const error = new ToolError("Test error", "drone-123", "Read", { input });
      expect(error.tool).toBe("Read");
      expect(error.input).toEqual(input);
    });
  });

  describe("ConfigError", () => {
    it("should create error with field", () => {
      const error = new ConfigError("Invalid config", "model");
      expect(error).toBeInstanceOf(HyperhiveError);
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toBe("Invalid config");
      expect(error.name).toBe("ConfigError");
      expect(error.field).toBe("model");
      expect(error.value).toBeUndefined();
      expect(error.suggestion).toBeUndefined();
    });

    it("should create error with all options", () => {
      const error = new ConfigError("Invalid config", "model", {
        value: "invalid-model",
        suggestion: "Use 'sonnet', 'opus', or 'haiku'",
      });
      expect(error.field).toBe("model");
      expect(error.value).toBe("invalid-model");
      expect(error.suggestion).toBe("Use 'sonnet', 'opus', or 'haiku'");
    });

    it("should handle complex value types", () => {
      const complexValue = { nested: { deep: "value" } };
      const error = new ConfigError("Invalid config", "options", {
        value: complexValue,
      });
      expect(error.value).toEqual(complexValue);
    });

    it("should expose field, value, and suggestion properties", () => {
      const error = new ConfigError("Invalid config", "model", {
        value: "test",
        suggestion: "Use something else",
      });
      expect(error.field).toBe("model");
      expect(error.value).toBe("test");
      expect(error.suggestion).toBe("Use something else");
    });
  });

  describe("InterruptError", () => {
    it("should create error with default message", () => {
      const error = new InterruptError();
      expect(error).toBeInstanceOf(HyperhiveError);
      expect(error).toBeInstanceOf(InterruptError);
      expect(error.message).toBe("Operation interrupted");
      expect(error.name).toBe("InterruptError");
    });

    it("should create error with custom message", () => {
      const error = new InterruptError("Custom interrupt message");
      expect(error.message).toBe("Custom interrupt message");
    });
  });

  describe("HiveError", () => {
    it("should create error with hiveId", () => {
      const error = new HiveError("Test error", "hive-123");
      expect(error).toBeInstanceOf(HyperhiveError);
      expect(error).toBeInstanceOf(HiveError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("HiveError");
      expect(error.hiveId).toBe("hive-123");
    });

    it("should expose hiveId property", () => {
      const error = new HiveError("Test error", "hive-123");
      expect(error.hiveId).toBe("hive-123");
    });
  });

  describe("WorktreeError", () => {
    it("should create error with hiveId and repositoryName", () => {
      const error = new WorktreeError("Test error", "hive-123", "my-repo");
      expect(error).toBeInstanceOf(HyperhiveError);
      expect(error).toBeInstanceOf(WorktreeError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("WorktreeError");
      expect(error.hiveId).toBe("hive-123");
      expect(error.repositoryName).toBe("my-repo");
      expect(error.worktreeId).toBeUndefined();
    });

    it("should create error with worktreeId", () => {
      const error = new WorktreeError("Test error", "hive-123", "my-repo", "worktree-456");
      expect(error.hiveId).toBe("hive-123");
      expect(error.repositoryName).toBe("my-repo");
      expect(error.worktreeId).toBe("worktree-456");
    });

    it("should expose hiveId, repositoryName, and worktreeId properties", () => {
      const error = new WorktreeError("Test error", "hive-123", "my-repo", "worktree-456");
      expect(error.hiveId).toBe("hive-123");
      expect(error.repositoryName).toBe("my-repo");
      expect(error.worktreeId).toBe("worktree-456");
    });
  });

  describe("GitWorktreeError", () => {
    it("should create error with command", () => {
      const error = new GitWorktreeError("Test error", "hive-123", "my-repo", "git worktree add");
      expect(error).toBeInstanceOf(WorktreeError);
      expect(error).toBeInstanceOf(GitWorktreeError);
      expect(error.message).toBe("Test error");
      expect(error.name).toBe("GitWorktreeError");
      expect(error.hiveId).toBe("hive-123");
      expect(error.repositoryName).toBe("my-repo");
      expect(error.command).toBe("git worktree add");
      expect(error.stderr).toBe("");
      expect(error.exitCode).toBeUndefined();
      expect(error.worktreeId).toBeUndefined();
    });

    it("should create error with all options", () => {
      const error = new GitWorktreeError("Test error", "hive-123", "my-repo", "git worktree add", {
        stderr: "fatal: already exists",
        exitCode: 1,
        worktreeId: "worktree-456",
      });
      expect(error.command).toBe("git worktree add");
      expect(error.stderr).toBe("fatal: already exists");
      expect(error.exitCode).toBe(1);
      expect(error.worktreeId).toBe("worktree-456");
    });

    it("should default stderr to empty string", () => {
      const error = new GitWorktreeError("Test error", "hive-123", "my-repo", "git worktree add", {
        exitCode: 1,
      });
      expect(error.stderr).toBe("");
    });

    it("should expose command, stderr, and exitCode properties", () => {
      const error = new GitWorktreeError("Test error", "hive-123", "my-repo", "git worktree add", {
        stderr: "error output",
        exitCode: 1,
      });
      expect(error.command).toBe("git worktree add");
      expect(error.stderr).toBe("error output");
      expect(error.exitCode).toBe(1);
    });
  });

  describe("Error inheritance", () => {
    it("should maintain instanceof chain for DroneError", () => {
      const error = new DroneError("Test", "drone-123");
      expect(error instanceof DroneError).toBe(true);
      expect(error instanceof HyperhiveError).toBe(true);
      expect(error instanceof Error).toBe(true);
    });

    it("should maintain instanceof chain for BuzzError", () => {
      const error = new BuzzError("Test", "drone-123");
      expect(error instanceof BuzzError).toBe(true);
      expect(error instanceof DroneError).toBe(true);
      expect(error instanceof HyperhiveError).toBe(true);
      expect(error instanceof Error).toBe(true);
    });

    it("should maintain instanceof chain for ToolError", () => {
      const error = new ToolError("Test", "drone-123", "Read");
      expect(error instanceof ToolError).toBe(true);
      expect(error instanceof DroneError).toBe(true);
      expect(error instanceof HyperhiveError).toBe(true);
      expect(error instanceof Error).toBe(true);
    });

    it("should maintain instanceof chain for HiveError", () => {
      const error = new HiveError("Test", "hive-123");
      expect(error instanceof HiveError).toBe(true);
      expect(error instanceof HyperhiveError).toBe(true);
      expect(error instanceof Error).toBe(true);
    });

    it("should maintain instanceof chain for WorktreeError", () => {
      const error = new WorktreeError("Test", "hive-123", "repo");
      expect(error instanceof WorktreeError).toBe(true);
      expect(error instanceof HyperhiveError).toBe(true);
      expect(error instanceof Error).toBe(true);
    });

    it("should maintain instanceof chain for GitWorktreeError", () => {
      const error = new GitWorktreeError("Test", "hive-123", "repo", "git worktree add");
      expect(error instanceof GitWorktreeError).toBe(true);
      expect(error instanceof WorktreeError).toBe(true);
      expect(error instanceof HyperhiveError).toBe(true);
      expect(error instanceof Error).toBe(true);
    });

    it("should distinguish between different error types", () => {
      const droneError = new DroneError("Test", "drone-123");
      const buzzError = new BuzzError("Test", "drone-123");
      const toolError = new ToolError("Test", "drone-123", "Read");
      const configError = new ConfigError("Test", "field");

      expect(droneError instanceof BuzzError).toBe(false);
      expect(buzzError instanceof ToolError).toBe(false);
      expect(toolError instanceof ConfigError).toBe(false);
      expect(configError instanceof DroneError).toBe(false);
    });
  });

  describe("ErrorCodes", () => {
    it("should define all error codes", () => {
      expect(ErrorCodes.AUTHENTICATION_FAILED).toBe("AUTHENTICATION_FAILED");
      expect(ErrorCodes.RATE_LIMIT_EXCEEDED).toBe("RATE_LIMIT_EXCEEDED");
      expect(ErrorCodes.CONTEXT_LENGTH_EXCEEDED).toBe("CONTEXT_LENGTH_EXCEEDED");
      expect(ErrorCodes.PERMISSION_DENIED).toBe("PERMISSION_DENIED");
      expect(ErrorCodes.TOOL_EXECUTION_FAILED).toBe("TOOL_EXECUTION_FAILED");
      expect(ErrorCodes.SESSION_NOT_FOUND).toBe("SESSION_NOT_FOUND");
      expect(ErrorCodes.DRONE_BUSY).toBe("DRONE_BUSY");
      expect(ErrorCodes.INVALID_CONFIG).toBe("INVALID_CONFIG");
    });
  });

  describe("isFatalError", () => {
    it("should return true for non-recoverable BuzzError", () => {
      const error = new BuzzError("Test", "drone-123", { recoverable: false });
      expect(isFatalError(error)).toBe(true);
    });

    it("should return false for recoverable BuzzError", () => {
      const error = new BuzzError("Test", "drone-123", { recoverable: true });
      expect(isFatalError(error)).toBe(false);
    });

    it("should return true for authentication errors by code", () => {
      const error = new BuzzError("Test", "drone-123", {
        code: ErrorCodes.AUTHENTICATION_FAILED,
      });
      expect(isFatalError(error)).toBe(true);
    });

    it("should return true for rate limit errors by code", () => {
      const error = new BuzzError("Test", "drone-123", {
        code: ErrorCodes.RATE_LIMIT_EXCEEDED,
      });
      expect(isFatalError(error)).toBe(true);
    });

    it("should return true for context length errors by code", () => {
      const error = new BuzzError("Test", "drone-123", {
        code: ErrorCodes.CONTEXT_LENGTH_EXCEEDED,
      });
      expect(isFatalError(error)).toBe(true);
    });

    it("should return false for permission denied errors when recoverable", () => {
      const error = new BuzzError("Test", "drone-123", {
        code: ErrorCodes.PERMISSION_DENIED,
        recoverable: true,
      });
      expect(isFatalError(error)).toBe(false);
    });

    it("should detect fatal errors by message pattern - authentication", () => {
      const error = new Error("Authentication failed");
      expect(isFatalError(error)).toBe(true);
    });

    it("should detect fatal errors by message pattern - unauthorized", () => {
      const error = new Error("Unauthorized access");
      expect(isFatalError(error)).toBe(true);
    });

    it("should detect fatal errors by message pattern - rate limit", () => {
      const error = new Error("Rate limit exceeded");
      expect(isFatalError(error)).toBe(true);
    });

    it("should detect fatal errors by message pattern - context exceeded", () => {
      const error = new Error("Context length exceeded");
      expect(isFatalError(error)).toBe(true);
    });

    it("should detect fatal errors by message pattern - token limit", () => {
      const error = new Error("Token limit reached");
      expect(isFatalError(error)).toBe(true);
    });

    it("should return false for non-fatal errors", () => {
      const error = new Error("Some random error");
      expect(isFatalError(error)).toBe(false);
    });

    it("should be case insensitive for pattern matching", () => {
      const error1 = new Error("AUTHENTICATION failed");
      const error2 = new Error("rate LIMIT exceeded");
      expect(isFatalError(error1)).toBe(true);
      expect(isFatalError(error2)).toBe(true);
    });
  });

  describe("createErrorFromSdk", () => {
    it("should create ToolError when tool is provided", () => {
      const sdkError = {
        message: "Tool execution failed",
        tool: "Read",
        input: { file_path: "/test/file.ts" },
      };
      const error = createErrorFromSdk(sdkError, "drone-123", "session-456");

      expect(error).toBeInstanceOf(ToolError);
      expect(error.message).toBe("Tool execution failed");
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBe("session-456");
      if (error instanceof ToolError) {
        expect(error.tool).toBe("Read");
        expect(error.input).toEqual({ file_path: "/test/file.ts" });
      }
    });

    it("should create ToolError without sessionId", () => {
      const sdkError = {
        message: "Tool execution failed",
        tool: "Read",
      };
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error).toBeInstanceOf(ToolError);
      expect(error.sessionId).toBeUndefined();
    });

    it("should create BuzzError for authentication error", () => {
      const sdkError = {
        message: "Invalid API key",
        type: "authentication_error",
      };
      const error = createErrorFromSdk(sdkError, "drone-123", "session-456");

      expect(error).toBeInstanceOf(BuzzError);
      expect(error.message).toBe("Invalid API key");
      expect(error.droneId).toBe("drone-123");
      expect(error.sessionId).toBe("session-456");
      if (error instanceof BuzzError) {
        expect(error.code).toBe(ErrorCodes.AUTHENTICATION_FAILED);
        expect(error.recoverable).toBe(false);
      }
    });

    it("should create BuzzError for rate limit error", () => {
      const sdkError = {
        message: "Too many requests",
        type: "rate_limit_error",
      };
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error).toBeInstanceOf(BuzzError);
      if (error instanceof BuzzError) {
        expect(error.code).toBe(ErrorCodes.RATE_LIMIT_EXCEEDED);
        expect(error.recoverable).toBe(false);
      }
    });

    it("should create BuzzError for context length error", () => {
      const sdkError = {
        message: "Context too long",
        type: "context_length_exceeded",
      };
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error).toBeInstanceOf(BuzzError);
      if (error instanceof BuzzError) {
        expect(error.code).toBe(ErrorCodes.CONTEXT_LENGTH_EXCEEDED);
        expect(error.recoverable).toBe(false);
      }
    });

    it("should create recoverable BuzzError for permission denied", () => {
      const sdkError = {
        message: "Permission denied",
        type: "permission_denied",
      };
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error).toBeInstanceOf(BuzzError);
      if (error instanceof BuzzError) {
        expect(error.code).toBe(ErrorCodes.PERMISSION_DENIED);
        expect(error.recoverable).toBe(true);
      }
    });

    it("should create recoverable BuzzError for unknown error type", () => {
      const sdkError = {
        message: "Unknown error",
        type: "unknown_error",
      };
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error).toBeInstanceOf(BuzzError);
      if (error instanceof BuzzError) {
        expect(error.code).toBe("unknown_error");
        expect(error.recoverable).toBe(true);
      }
    });

    it("should use default message when not provided", () => {
      const sdkError = {};
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error.message).toBe("Unknown SDK error");
    });

    it("should create BuzzError without sessionId", () => {
      const sdkError = {
        message: "Error",
        type: "some_error",
      };
      const error = createErrorFromSdk(sdkError, "drone-123");

      expect(error).toBeInstanceOf(BuzzError);
      expect(error.sessionId).toBeUndefined();
    });
  });
});
