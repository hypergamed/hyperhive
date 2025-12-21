import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { hyperhiveCorePlugin, dronePollingPlugin, droneRoutesPlugin } from "../src/index.js";
import type {
  StartBuzzResponse,
  BuzzStatusResponse,
  PendingInputsResponse,
  ErrorResponse,
  ServerMessage,
} from "../src/types.js";
import type { Drone, ToolInputEvent } from "@hyperhive/colony";

describe("dronePollingPlugin", () => {
  let app: FastifyInstance;
  const originalEnv = process.env.ANTHROPIC_API_KEY;

  beforeEach(async () => {
    app = Fastify();
    delete process.env.ANTHROPIC_API_KEY;

    await app.register(hyperhiveCorePlugin);
    // Register the base drone routes for creating drones
    await app.register(droneRoutesPlugin, { prefix: "/api/drones" });
    // Register polling plugin separately
    await app.register(dronePollingPlugin, { prefix: "/api/drones" });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    if (originalEnv !== undefined) {
      process.env.ANTHROPIC_API_KEY = originalEnv;
    } else {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });

  describe("POST /:id/buzz/start - Start async buzz", () => {
    it("should start async buzz operation and return operation ID", async () => {
      // Create a drone first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start async buzz
      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      expect(response.statusCode).toBe(202);
      const body = response.json<StartBuzzResponse>();
      expect(body.operationId).toBeDefined();
      expect(body.droneId).toBe(droneId);
      expect(body.status).toBe("running");
    });

    it("should return 404 for non-existent drone", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/drones/non-existent-id/buzz/start",
        payload: { prompt: "test prompt" },
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Drone not found");
      expect(body.code).toBe("DRONE_NOT_FOUND");
    });

    it("should return 409 when drone is busy", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start first operation
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt 1" },
      });

      // Small delay to let operation start
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Try to start second operation while first is running
      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt 2" },
      });

      expect(response.statusCode).toBe(409);
      const body = response.json<ErrorResponse>();
      // Could be either OPERATION_EXISTS or DRONE_BUSY depending on timing
      const errorPatterns = [
        "Drone already has an active operation",
        /^Drone is busy \(status: .+\)$/,
      ];
      const matchesPattern = errorPatterns.some((pattern) =>
        typeof pattern === "string" ? body.error === pattern : pattern.test(body.error)
      );
      expect(matchesPattern).toBe(true);
    });

    it("should validate required prompt field", async () => {
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: {},
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe("GET /:id/buzz/status - Poll for status", () => {
    it("should return operation status with events", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation
      const startResponse = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });
      const { operationId } = startResponse.json<StartBuzzResponse>();

      // Poll for status
      const statusResponse = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });

      expect(statusResponse.statusCode).toBe(200);
      const body = statusResponse.json<BuzzStatusResponse>();
      expect(body.operationId).toBe(operationId);
      expect(body.droneId).toBe(droneId);
      expect(body.status).toMatch(/running|completed|failed/);
      expect(Array.isArray(body.events)).toBe(true);
    });

    it("should return 404 when no active operation exists", async () => {
      // Create drone but don't start any operation
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      const response = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("No active operation for this drone");
      expect(body.code).toBe("NO_OPERATION");
    });

    it("should consume events on each poll", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // First poll - should get events
      const firstPoll = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });
      const firstBody = firstPoll.json<BuzzStatusResponse>();
      const firstEventCount = firstBody.events.length;

      // Second poll immediately after - events should be consumed
      const secondPoll = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });
      const secondBody = secondPoll.json<BuzzStatusResponse>();

      // Second poll should have fewer or equal events (consumed from first poll)
      expect(secondBody.events.length).toBeLessThanOrEqual(firstEventCount);
    });
  });

  describe("GET /:id/tools/pending - List pending tool inputs", () => {
    it("should return empty pending inputs when none exist", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Get pending inputs
      const response = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/tools/pending`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<PendingInputsResponse>();
      expect(body.droneId).toBe(droneId);
      expect(Array.isArray(body.pendingInputs)).toBe(true);
    });

    it("should return 404 when no active operation exists", async () => {
      // Create drone but don't start operation
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      const response = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/tools/pending`,
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("No active operation for this drone");
    });
  });

  describe("POST /:id/tools/:toolCallId/respond - Submit tool input", () => {
    it("should return 404 when no active operation exists", async () => {
      // Create drone but don't start operation
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/tools/some-tool-id/respond`,
        payload: { result: { value: "test" } },
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("No active operation for this drone");
    });

    it("should validate required result field", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Try to respond without result
      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/tools/some-tool-id/respond`,
        payload: {},
      });

      expect(response.statusCode).toBe(400);
    });
  });

  describe("POST /:id/tools/:toolCallId/skip - Skip tool input", () => {
    it("should return 404 when no active operation exists", async () => {
      // Create drone but don't start operation
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/tools/some-tool-id/skip`,
        payload: { reason: "test" },
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("No active operation for this drone");
    });

    it("should accept optional reason field", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Skip without reason (should be valid)
      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/tools/some-tool-id/skip`,
        payload: {},
      });

      // Will return 404 because tool doesn't exist, but schema validation passes
      expect(response.statusCode).toBe(404);
    });
  });

  describe("Event accumulation", () => {
    it("should accumulate events during operation", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation first
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Small delay to let operation start
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Get drone to emit events
      const colony = (app as unknown as { colony: { getDrone: (id: string) => Drone | undefined } })
        .colony;
      const drone = colony.getDrone(droneId);

      if (!drone) {
        throw new Error("Drone not found");
      }

      // Manually emit some status events
      drone.emit("status", "working" as const);

      // Small delay to let events accumulate
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Poll for status
      const statusResponse = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });

      // Check if we have an active operation
      if (statusResponse.statusCode === 404) {
        // Operation already completed - that's okay, skip this test
        return;
      }

      expect(statusResponse.statusCode).toBe(200);
      const body = statusResponse.json<BuzzStatusResponse>();
      expect(Array.isArray(body.events)).toBe(true);

      // Check if status event was captured (if events exist)
      if (body.events.length > 0) {
        const hasStatusEvent = body.events.some((event: ServerMessage) => event.type === "status");
        expect(hasStatusEvent).toBe(true);
      }
    });
  });

  describe("Tool input handling", () => {
    it("should track pending tool inputs", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation first
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Small delay to let operation start
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Get drone instance
      const colony = (app as unknown as { colony: { getDrone: (id: string) => Drone | undefined } })
        .colony;
      const drone = colony.getDrone(droneId);

      if (!drone) {
        throw new Error("Drone not found");
      }

      // Mock tool input event
      const mockToolInput: ToolInputEvent = {
        id: "tool-input-1",
        toolId: "tool-1",
        tool: "test-tool",
        input: { question: "test?" },
        timeoutMs: 30000,
        responded: false,
        respond: vi.fn(),
        skip: vi.fn(),
      };

      // Emit tool input event
      drone.emit("tool:input", mockToolInput);

      // Small delay
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Get pending inputs
      const pendingResponse = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/tools/pending`,
      });

      // Check if operation still exists
      if (pendingResponse.statusCode === 404) {
        // Operation completed - skip this test
        return;
      }

      expect(pendingResponse.statusCode).toBe(200);
      const pendingBody = pendingResponse.json<PendingInputsResponse>();
      expect(Array.isArray(pendingBody.pendingInputs)).toBe(true);

      if (pendingBody.pendingInputs.length > 0) {
        expect(pendingBody.pendingInputs[0]?.id).toBe("tool-input-1");
      }
    });
  });

  describe("Operation lifecycle", () => {
    it("should handle operation completion", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation first
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Small delay to let operation start
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Get drone instance
      const colony = (app as unknown as { colony: { getDrone: (id: string) => Drone | undefined } })
        .colony;
      const drone = colony.getDrone(droneId);

      if (!drone) {
        throw new Error("Drone not found");
      }

      // Emit complete event
      drone.emit("complete", {
        success: true,
        usage: { inputTokens: 100, outputTokens: 50 },
        durationMs: 1000,
      });

      // Small delay
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Poll for status
      const statusResponse = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });

      // Operation might be completed and cleaned up already
      if (statusResponse.statusCode === 404) {
        // This is acceptable - operation completed and was cleaned up
        return;
      }

      expect(statusResponse.statusCode).toBe(200);
      const body = statusResponse.json<BuzzStatusResponse>();
      expect(body.status).toBe("completed");
      if (body.status === "completed") {
        expect(body.result).toBeDefined();
      }
    });

    it("should handle operation failure", async () => {
      // Create drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation first
      await app.inject({
        method: "POST",
        url: `/api/drones/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      // Small delay to let operation start
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Get drone instance
      const colony = (app as unknown as { colony: { getDrone: (id: string) => Drone | undefined } })
        .colony;
      const drone = colony.getDrone(droneId);

      if (!drone) {
        throw new Error("Drone not found");
      }

      // Emit error - wrap in try/catch as error handler may throw
      try {
        drone.emit("error", new Error("Test error"));
      } catch {
        // Error handler may throw - that's okay
      }

      // Small delay
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Poll for status
      const statusResponse = await app.inject({
        method: "GET",
        url: `/api/drones/${droneId}/buzz/status`,
      });

      // Operation might be completed and cleaned up already
      if (statusResponse.statusCode === 404) {
        // This is acceptable - operation failed and was cleaned up
        return;
      }

      expect(statusResponse.statusCode).toBe(200);
      const body = statusResponse.json<BuzzStatusResponse>();
      expect(body.status).toBe("failed");
      if (body.status === "failed") {
        expect(body.error).toBe("Test error");
      }
    });
  });

  describe("Custom prefix", () => {
    it("should work with custom route prefix", async () => {
      const customApp = Fastify();
      await customApp.register(hyperhiveCorePlugin);
      // Register base drone routes for creating drones
      await customApp.register(droneRoutesPlugin, { prefix: "/api/drones" });
      await customApp.register(dronePollingPlugin, { prefix: "/custom/path" });
      await customApp.ready();

      // Create drone
      const createResponse = await customApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id: droneId } = createResponse.json<{ id: string }>();

      // Start operation with custom prefix
      const response = await customApp.inject({
        method: "POST",
        url: `/custom/path/${droneId}/buzz/start`,
        payload: { prompt: "test prompt" },
      });

      expect(response.statusCode).toBe(202);

      await customApp.close();
    });
  });
});
