import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { hyperhivePlugin } from "../src/plugin.js";
import type { DroneInfoResponse, ErrorResponse } from "../src/types.js";
import { AIColony } from "@hyperhive/colony";

describe("hyperhivePlugin", () => {
  let app: FastifyInstance;
  const originalEnv = process.env.ANTHROPIC_API_KEY;

  beforeEach(() => {
    app = Fastify();
    // Reset env before each test
    delete process.env.ANTHROPIC_API_KEY;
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

  describe("basic plugin functionality", () => {
    it("should register plugin and decorate instance", async () => {
      await app.register(hyperhivePlugin, { registerRoutes: false });

      expect(app.hasDecorator("colony")).toBe(true);
    });

    it("should create AIColony instance", async () => {
      await app.register(hyperhivePlugin, { registerRoutes: false });

      const colony = (app as unknown as { colony: AIColony }).colony;
      expect(colony).toBeInstanceOf(AIColony);
    });

    it("should set API key in environment when provided", async () => {
      await app.register(hyperhivePlugin, {
        apiKey: "test-api-key-123",
        registerRoutes: false,
      });

      expect(process.env.ANTHROPIC_API_KEY).toBe("test-api-key-123");
    });

    it("should not modify environment when apiKey is not provided", async () => {
      await app.register(hyperhivePlugin, { registerRoutes: false });

      expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
    });

    it("should use custom decorator name", async () => {
      await app.register(hyperhivePlugin, {
        decoratorName: "hive",
        registerRoutes: false,
      });

      expect(app.hasDecorator("hive")).toBe(true);
      expect(app.hasDecorator("colony")).toBe(false);
    });

    it("should throw error if decorator already exists", async () => {
      app.decorate("colony", {});

      await expect(app.register(hyperhivePlugin, { registerRoutes: false })).rejects.toThrow(
        'Decorator "colony" is already registered'
      );
    });

    it("should apply default configuration", async () => {
      await app.register(hyperhivePlugin, {
        defaults: {
          model: "opus",
          permissionMode: "bypassPermissions",
        },
        registerRoutes: false,
      });

      const colony = (app as unknown as { colony: AIColony }).colony;
      const defaults = colony.getDefaults();

      expect(defaults.model).toBe("opus");
      expect(defaults.permissionMode).toBe("bypassPermissions");
    });

    it("should allow hatching Drones via the decorator", async () => {
      await app.register(hyperhivePlugin, { registerRoutes: false });

      const colony = (app as unknown as { colony: AIColony }).colony;
      const drone = await colony.hatch({ cwd: "/test" });

      expect(drone.cwd).toBe("/test");
      expect(drone.id).toBeDefined();

      // Clean up
      colony.retire(drone.id);
    });
  });

  describe("route registration", () => {
    it("should register routes with default prefix", async () => {
      await app.register(hyperhivePlugin, {
        websocket: { enabled: false },
      });

      await app.ready();

      // Check that routes are registered
      const routes = app.printRoutes();
      expect(routes).toContain("api/drones");
    });

    it("should register routes with custom prefix", async () => {
      await app.register(hyperhivePlugin, {
        routePrefix: "/custom/prefix",
        websocket: { enabled: false },
      });

      await app.ready();

      const routes = app.printRoutes();
      expect(routes).toContain("custom/prefix");
    });

    it("should not register routes when registerRoutes is false", async () => {
      await app.register(hyperhivePlugin, {
        registerRoutes: false,
      });

      await app.ready();

      const routes = app.printRoutes();
      expect(routes).not.toContain("/api/drones");
    });
  });

  describe("REST API routes", () => {
    beforeEach(async () => {
      await app.register(hyperhivePlugin, {
        websocket: { enabled: false },
      });
      await app.ready();
    });

    it("POST /api/drones should create a new drone", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });

      expect(response.statusCode).toBe(201);
      const body = response.json<DroneInfoResponse>();
      expect(body.id).toBeDefined();
      expect(body.cwd).toBe("/test");
      expect(body.status).toBe("idle");
    });

    it("GET /api/drones should list all drones", async () => {
      // Create a drone first
      await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });

      const response = await app.inject({
        method: "GET",
        url: "/api/drones",
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<DroneInfoResponse[]>();
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBe(1);
    });

    it("GET /api/drones/:id should return drone info", async () => {
      // Create a drone first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id } = createResponse.json<DroneInfoResponse>();

      const response = await app.inject({
        method: "GET",
        url: `/api/drones/${id}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<DroneInfoResponse>();
      expect(body.id).toBe(id);
      expect(body.cwd).toBe("/test");
    });

    it("GET /api/drones/:id should return 404 for non-existent drone", async () => {
      const response = await app.inject({
        method: "GET",
        url: "/api/drones/non-existent-id",
      });

      expect(response.statusCode).toBe(404);
      const body = response.json<ErrorResponse>();
      expect(body.error).toBe("Drone not found");
    });

    it("DELETE /api/drones/:id should retire a drone", async () => {
      // Create a drone first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id } = createResponse.json<DroneInfoResponse>();

      const response = await app.inject({
        method: "DELETE",
        url: `/api/drones/${id}`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<{ success: boolean }>();
      expect(body.success).toBe(true);

      // Verify drone is retired
      const getResponse = await app.inject({
        method: "GET",
        url: `/api/drones/${id}`,
      });
      expect(getResponse.statusCode).toBe(404);
    });

    it("POST /api/drones/:id/interrupt should interrupt a drone", async () => {
      // Create a drone first
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id } = createResponse.json<DroneInfoResponse>();

      const response = await app.inject({
        method: "POST",
        url: `/api/drones/${id}/interrupt`,
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<{ success: boolean }>();
      expect(body.success).toBe(true);
    });
  });

  describe("hooks", () => {
    it("should call onDroneHatched hook when drone is created", async () => {
      let hatchedDroneId: string | undefined;

      await app.register(hyperhivePlugin, {
        websocket: { enabled: false },
        hooks: {
          onDroneHatched: (drone) => {
            hatchedDroneId = drone.id;
          },
        },
      });
      await app.ready();

      const response = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });

      const { id } = response.json<DroneInfoResponse>();
      expect(hatchedDroneId).toBe(id);
    });

    it("should call onDroneRetired hook when drone is retired", async () => {
      let retiredDroneId: string | undefined;

      await app.register(hyperhivePlugin, {
        websocket: { enabled: false },
        hooks: {
          onDroneRetired: (droneId) => {
            retiredDroneId = droneId;
          },
        },
      });
      await app.ready();

      // Create a drone
      const createResponse = await app.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id } = createResponse.json<DroneInfoResponse>();

      // Retire the drone
      await app.inject({
        method: "DELETE",
        url: `/api/drones/${id}`,
      });

      expect(retiredDroneId).toBe(id);
    });
  });
});
