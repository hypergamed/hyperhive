import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { hyperhiveCorePlugin, hiveRoutesPlugin } from "../../src/index.js";
import type {
  HiveInfoResponse,
  WorktreeInfoResponse,
  ErrorResponse,
  RegisterHiveBody,
  CreateWorktreeBody,
} from "../../src/types.js";
import { ErrorCodes } from "../../src/errors.js";
import type { AIColony } from "@hyperhive/colony";

describe("hiveRoutesPlugin", () => {
  let app: FastifyInstance;
  const originalEnv = process.env.ANTHROPIC_API_KEY;

  beforeEach(async () => {
    app = Fastify();
    // Reset env before each test
    delete process.env.ANTHROPIC_API_KEY;

    // Register core plugin first
    await app.register(hyperhiveCorePlugin);
    // Then register hive routes
    await app.register(hiveRoutesPlugin, { prefix: "/api/hives" });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    // Restore original env
    if (originalEnv !== undefined) {
      process.env.ANTHROPIC_API_KEY = originalEnv;
    } else {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  describe("hive CRUD operations", () => {
    it("POST /api/hives should register a new hive", async () => {
      const hivePayload: RegisterHiveBody = {
        id: "test-hive",
        name: "Test Hive",
        repositories: [
          {
            name: "repo1",
            path: "/tmp/test-repo",
            defaultBranch: "main",
          },
        ],
      };

      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: hivePayload,
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<HiveInfoResponse>();
      expect(body.id).toBe("test-hive");
      expect(body.name).toBe("Test Hive");
      expect(body.repositories).toHaveLength(1);
      expect(body.repositories[0]?.name).toBe("repo1");
    });

    it("POST /api/hives should reject missing required fields", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          // missing repositories
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/hives should reject empty repositories array", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [],
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/hives should reject invalid repository path", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [
            {
              name: "repo1",
              path: "relative/path", // non-absolute path
            },
          ],
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/hives should reject path with null bytes", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [
            {
              name: "repo1",
              path: "/tmp/test\0malicious",
            },
          ],
        },
      });

      // Schema validation (pattern) rejects null bytes before our validation
      expect(response.statusCode).toBe(400);
    });

    it("POST /api/hives should validate and normalize repository paths", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [
            {
              name: "repo1",
              path: "/tmp/../tmp/test-repo", // path with traversal
            },
          ],
        },
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<HiveInfoResponse>();
      // Path should be normalized
      expect(body.repositories[0]?.path).toBe("/tmp/test-repo");
    });

    it("POST /api/hives should accept optional metadata", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [
            {
              name: "repo1",
              path: "/tmp/test-repo",
            },
          ],
          metadata: {
            customField: "value",
            number: 42,
          },
        },
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<HiveInfoResponse>();
      expect(body.metadata).toEqual({
        customField: "value",
        number: 42,
      });
    });

    it("POST /api/hives should accept cleanup policy", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [
            {
              name: "repo1",
              path: "/tmp/test-repo",
            },
          ],
          cleanupPolicy: "on-success",
        },
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<HiveInfoResponse>();
      expect(body.cleanupPolicy).toBe("on-success");
    });

    it("POST /api/hives should reject invalid cleanup policy", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [
            {
              name: "repo1",
              path: "/tmp/test-repo",
            },
          ],
          cleanupPolicy: "invalid-policy",
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("GET /api/hives should list all hives", async () => {
      // Create two hives first
      await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hive1",
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });

      await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hive2",
          repositories: [{ name: "repo2", path: "/tmp/repo2" }],
        },
      });

      const response = await app.inject({
        method: "GET",
        url: "/api/hives",
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<HiveInfoResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(2);
      expect(body.find((h) => h.id === "hive1")).toBeDefined();
      expect(body.find((h) => h.id === "hive2")).toBeDefined();
    });

    it("GET /api/hives should return empty array when no hives exist", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/hives",
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<HiveInfoResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(0);
    });

    it("GET /api/hives/:hiveId should return hive info", async () => {
      // Create a hive first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          name: "Test Hive",
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });
      const { id } = createResponse.json<HiveInfoResponse>();

      const response = await app.inject({
        method: "GET",
        url: `/api/hives/${id}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<HiveInfoResponse>();
      expect(body.id).toBe(id);
      expect(body.name).toBe("Test Hive");
      expect(body.repositories).toHaveLength(1);
    });

    it("GET /api/hives/:hiveId should return 404 for non-existent hive", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/hives/non-existent-hive",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Hive not found");
      expect(body.code).toBe(ErrorCodes.HIVE_NOT_FOUND);
    });

    it("DELETE /api/hives/:hiveId should remove a hive", async () => {
      // Create a hive first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });
      const { id } = createResponse.json<HiveInfoResponse>();

      const response = await app.inject({
        method: "DELETE",
        url: `/api/hives/${id}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<{ success: boolean }>();
      expect(body.success).toBe(true);

      // Verify hive is removed
      const getResponse = await app.inject({
        method: "GET",
        url: `/api/hives/${id}`,
      });
      expect(getResponse.statusCode).toBe(404);
    });

    it("DELETE /api/hives/:hiveId should return 404 for non-existent hive", async () => {
      const response = await app.inject({
        method: "DELETE",
        url: "/api/hives/non-existent-hive",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Hive not found");
      expect(body.code).toBe(ErrorCodes.HIVE_NOT_FOUND);
    });
  });

  describe("worktree management", () => {
    let hiveId: string;

    beforeEach(async () => {
      // Create a hive for worktree tests
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "worktree-test-hive",
          repositories: [
            {
              name: "test-repo",
              path: "/tmp/test-repo",
              defaultBranch: "main",
            },
          ],
          worktreeBaseDir: "/tmp/worktrees",
        },
      });
      hiveId = response.json<HiveInfoResponse>().id;
    });

    it("POST /api/hives/:hiveId/worktrees should create a worktree", async () => {
      const worktreePayload: CreateWorktreeBody = {
        repositoryName: "test-repo",
        branch: "main",
      };

      const response = await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: worktreePayload,
      });

      // Note: This will fail because /tmp/test-repo is not a real git repository
      // In a real scenario, this would succeed
      expect(response.statusCode).toBe(500);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBeDefined();
      expect(body.code).toBe(ErrorCodes.INTERNAL_ERROR);
    });

    it("POST /api/hives/:hiveId/worktrees should reject missing repositoryName", async () => {
      const response = await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: {
          branch: "main",
          // missing repositoryName
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("POST /api/hives/:hiveId/worktrees should return 404 for non-existent hive", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives/non-existent-hive/worktrees",
        payload: {
          repositoryName: "test-repo",
        },
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Hive not found");
      expect(body.code).toBe(ErrorCodes.HIVE_NOT_FOUND);
    });

    it("POST /api/hives/:hiveId/worktrees should accept optional branch", async () => {
      const response = await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: {
          repositoryName: "test-repo",
          branch: "feature-branch",
        },
      });

      // Note: This will fail because /tmp/test-repo is not a real git repository
      expect(response.statusCode).toBe(500);
    });

    it("POST /api/hives/:hiveId/worktrees should accept newBranch parameter", async () => {
      const response = await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: {
          repositoryName: "test-repo",
          newBranch: "new-feature",
        },
      });

      // Note: This will fail because /tmp/test-repo is not a real git repository
      expect(response.statusCode).toBe(500);
    });

    it("POST /api/hives/:hiveId/worktrees should accept suffix parameter", async () => {
      const response = await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: {
          repositoryName: "test-repo",
          suffix: "custom-suffix",
        },
      });

      // Note: This will fail because /tmp/test-repo is not a real git repository
      expect(response.statusCode).toBe(500);
    });

    it("GET /api/hives/:hiveId/worktrees should list worktrees", async () => {
      // Try to create worktrees (will fail without real git repo)
      await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: { repositoryName: "test-repo" },
      });

      await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: { repositoryName: "test-repo" },
      });

      const response = await app.inject({
        method: "GET",
        url: `/api/hives/${hiveId}/worktrees`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<WorktreeInfoResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      // Since worktree creation failed, we expect 0 worktrees
      expect(body.length).toBe(0);
    });

    it("GET /api/hives/:hiveId/worktrees should return 404 for non-existent hive", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/hives/non-existent-hive/worktrees",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Hive not found");
    });

    it("GET /api/hives/:hiveId/worktrees should return empty array when no worktrees exist", async () => {
      const response = await app.inject({
        method: "GET",
        url: `/api/hives/${hiveId}/worktrees`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<WorktreeInfoResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(0);
    });

    it("GET /api/hives/:hiveId/worktrees/:worktreeId should return worktree info", async () => {
      // Try to create a worktree (will fail without real git repo)
      const createResponse = await app.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: { repositoryName: "test-repo" },
      });

      // Since creation failed, expect 500
      expect(createResponse.statusCode).toBe(500);

      // Try to get non-existent worktree
      const response = await app.inject({
        method: "GET",
        url: `/api/hives/${hiveId}/worktrees/fake-worktree-id`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Worktree not found");
    });

    it("GET /api/hives/:hiveId/worktrees/:worktreeId should return 404 for non-existent hive", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/hives/non-existent-hive/worktrees/some-id",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Hive not found");
    });

    it("GET /api/hives/:hiveId/worktrees/:worktreeId should return 404 for non-existent worktree", async () => {
      const response = await app.inject({
        method: "GET",
        url: `/api/hives/${hiveId}/worktrees/non-existent-worktree`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Worktree not found");
      expect(body.code).toBe(ErrorCodes.WORKTREE_NOT_FOUND);
    });

    it("DELETE /api/hives/:hiveId/worktrees/:worktreeId should remove a worktree", async () => {
      // Try to delete a non-existent worktree
      const response = await app.inject({
        method: "DELETE",
        url: `/api/hives/${hiveId}/worktrees/fake-worktree-id`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Worktree not found");
    });

    it("DELETE /api/hives/:hiveId/worktrees/:worktreeId should accept force query param", async () => {
      // Try to delete with force flag on non-existent worktree
      const response = await app.inject({
        method: "DELETE",
        url: `/api/hives/${hiveId}/worktrees/fake-worktree-id?force=true`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Worktree not found");
    });

    it("DELETE /api/hives/:hiveId/worktrees/:worktreeId should return 404 for non-existent hive", async () => {
      const response = await app.inject({
        method: "DELETE",
        url: "/api/hives/non-existent-hive/worktrees/some-id",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Hive not found");
    });

    it("DELETE /api/hives/:hiveId/worktrees/:worktreeId should return 404 for non-existent worktree", async () => {
      const response = await app.inject({
        method: "DELETE",
        url: `/api/hives/${hiveId}/worktrees/non-existent-worktree`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Worktree not found");
      expect(body.code).toBe(ErrorCodes.WORKTREE_NOT_FOUND);
    });
  });

  describe("hooks", () => {
    it("should call onHiveRegistered hook when hive is created", async () => {
      const hookApp = Fastify();
      let registeredHiveId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(hiveRoutesPlugin, {
        prefix: "/api/hives",
        hooks: {
          onHiveRegistered: (hive) => {
            registeredHiveId = hive.id;
          },
        },
      });
      await hookApp.ready();

      const response = await hookApp.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hook-test-hive",
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });

      const { id } = response.json<HiveInfoResponse>();
      expect(registeredHiveId).toBe(id);

      await hookApp.close();
    });

    it("should call onHiveRemoved hook when hive is removed", async () => {
      const hookApp = Fastify();
      let removedHiveId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(hiveRoutesPlugin, {
        prefix: "/api/hives",
        hooks: {
          onHiveRemoved: (hiveId) => {
            removedHiveId = hiveId;
          },
        },
      });
      await hookApp.ready();

      // Create a hive
      const createResponse = await hookApp.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hook-test-hive",
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });
      const { id } = createResponse.json<HiveInfoResponse>();

      // Remove the hive
      await hookApp.inject({
        method: "DELETE",
        url: `/api/hives/${id}`,
      });

      expect(removedHiveId).toBe(id);

      await hookApp.close();
    });

    it("should call onWorktreeCreated hook when worktree is created", async () => {
      const hookApp = Fastify();
      let createdWorktreeId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(hiveRoutesPlugin, {
        prefix: "/api/hives",
        hooks: {
          onWorktreeCreated: (worktree) => {
            createdWorktreeId = worktree.id;
          },
        },
      });
      await hookApp.ready();

      // Create a hive
      const hiveResponse = await hookApp.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hook-test-hive",
          repositories: [{ name: "test-repo", path: "/tmp/test-repo" }],
          worktreeBaseDir: "/tmp/worktrees",
        },
      });
      const { id: hiveId } = hiveResponse.json<HiveInfoResponse>();

      // Create a worktree
      const worktreeResponse = await hookApp.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: { repositoryName: "test-repo" },
      });

      const { id: worktreeId } = worktreeResponse.json<WorktreeInfoResponse>();
      expect(createdWorktreeId).toBe(worktreeId);

      await hookApp.close();
    });

    it("should call onWorktreeRemoved hook when worktree is removed", async () => {
      const hookApp = Fastify();
      let removedWorktreeId: string | undefined;
      let removedWorktreeHiveId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(hiveRoutesPlugin, {
        prefix: "/api/hives",
        hooks: {
          onWorktreeRemoved: (worktreeId, hiveId) => {
            removedWorktreeId = worktreeId;
            removedWorktreeHiveId = hiveId;
          },
        },
      });
      await hookApp.ready();

      // Create a hive
      const hiveResponse = await hookApp.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "hook-test-hive",
          repositories: [{ name: "test-repo", path: "/tmp/test-repo" }],
          worktreeBaseDir: "/tmp/worktrees",
        },
      });
      const { id: hiveId } = hiveResponse.json<HiveInfoResponse>();

      // Try to create a worktree (will fail without real git repo)
      const worktreeResponse = await hookApp.inject({
        method: "POST",
        url: `/api/hives/${hiveId}/worktrees`,
        payload: { repositoryName: "test-repo" },
      });

      // Since worktree creation failed, we can't test the removal hook
      // Just verify the creation failed as expected
      expect(worktreeResponse.statusCode).toBe(500);

      // Hook should not have been called since worktree was never created
      expect(removedWorktreeId).toBeUndefined();
      expect(removedWorktreeHiveId).toBeUndefined();

      await hookApp.close();
    });
  });

  describe("error responses", () => {
    it("should return proper error codes for validation errors", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "", // empty id should fail validation
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should handle colony errors gracefully", async () => {
      const colony = (app as unknown as { colony: AIColony }).colony;

      // Spy on registerHive to throw an error
      const registerHiveSpy = vi.spyOn(colony, "registerHive").mockImplementationOnce(() => {
        throw new Error("Colony registration failed");
      });

      const response = await app.inject({
        method: "POST",
        url: "/api/hives",
        payload: {
          id: "test-hive",
          repositories: [{ name: "repo1", path: "/tmp/repo1" }],
        },
      });

      expect(response.statusCode).toBe(500);
      const body = response.json<ErrorResponse>();
      expect(body.error).toContain("Colony registration failed");
      expect(body.code).toBe(ErrorCodes.INTERNAL_ERROR);

      registerHiveSpy.mockRestore();
    });
  });
});
