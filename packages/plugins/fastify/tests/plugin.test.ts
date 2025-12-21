import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { hyperhiveCorePlugin, droneRoutesPlugin } from "../src/index.js";
import type { DroneInfoResponse, ErrorResponse } from "../src/types.js";
import { AIColony } from "@hyperhive/colony";

describe("hyperhiveCorePlugin", () => {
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
      await app.register(hyperhiveCorePlugin);

      expect(app.hasDecorator("colony")).toBe(true);
    });

    it("should create AIColony instance", async () => {
      await app.register(hyperhiveCorePlugin);

      const colony = (app as unknown as { colony: AIColony }).colony;
      expect(colony).toBeInstanceOf(AIColony);
    });

    it("should not set API key in environment when provided (deprecated)", async () => {
      // Track if warning was called
      let warningMessage: string | undefined;
      const originalWarn = app.log.warn.bind(app.log);
      app.log.warn = (msg: string) => {
        warningMessage = msg;
        originalWarn(msg);
      };

      await app.register(hyperhiveCorePlugin, {
        apiKey: "test-api-key-123",
      });

      // API key should NOT be set in environment for security reasons
      expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();

      // Should log a deprecation warning
      expect(warningMessage).toBe(
        "apiKey option is deprecated and will be ignored. " +
          "Set ANTHROPIC_API_KEY environment variable before starting the application instead."
      );
    });

    it("should not modify environment when apiKey is not provided", async () => {
      await app.register(hyperhiveCorePlugin);

      expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
    });

    it("should use custom decorator name", async () => {
      await app.register(hyperhiveCorePlugin, {
        decoratorName: "hive",
      });

      expect(app.hasDecorator("hive")).toBe(true);
      expect(app.hasDecorator("colony")).toBe(false);
    });

    it("should throw error if decorator already exists", async () => {
      app.decorate("colony", {});

      await expect(app.register(hyperhiveCorePlugin)).rejects.toThrow(
        'Decorator "colony" is already registered'
      );
    });

    it("should apply default configuration", async () => {
      await app.register(hyperhiveCorePlugin, {
        defaults: {
          model: "opus",
          permissionMode: "bypassPermissions",
        },
      });

      const colony = (app as unknown as { colony: AIColony }).colony;
      const defaults = colony.getDefaults();

      expect(defaults.model).toBe("opus");
      expect(defaults.permissionMode).toBe("bypassPermissions");
    });

    it("should allow hatching Drones via the decorator", async () => {
      await app.register(hyperhiveCorePlugin);

      const colony = (app as unknown as { colony: AIColony }).colony;
      const drone = await colony.hatch({ cwd: "/test" });

      expect(drone.cwd).toBe("/test");
      expect(drone.id).toBeDefined();

      // Clean up
      colony.retire(drone.id);
    });
  });

  describe("bring your own colony", () => {
    it("should use pre-built colony when provided", async () => {
      const preBuiltColony = new AIColony({
        defaults: { model: "opus" },
      });

      await app.register(hyperhiveCorePlugin, { colony: preBuiltColony });

      const decoratedColony = (app as unknown as { colony: AIColony }).colony;
      expect(decoratedColony).toBe(preBuiltColony);
      expect(decoratedColony.getDefaults().model).toBe("opus");
    });

    it("should not set environment API key when using pre-built colony", async () => {
      const preBuiltColony = new AIColony();

      await app.register(hyperhiveCorePlugin, { colony: preBuiltColony });

      // API key should remain unset
      expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
    });

    it("should use custom decorator name with pre-built colony", async () => {
      const preBuiltColony = new AIColony();

      await app.register(hyperhiveCorePlugin, {
        colony: preBuiltColony,
        decoratorName: "myColony",
      });

      expect(app.hasDecorator("myColony")).toBe(true);
      expect(app.hasDecorator("colony")).toBe(false);
    });

    // Note: The hasColony type guard already validates instanceof AIColony,
    // so the additional instanceof check in the plugin implementation serves
    // as defense-in-depth. However, it's difficult to test this scenario
    // because TypeScript prevents invalid types at compile time, and runtime
    // type coercion causes Fastify internals to fail before our validation runs.

    it("should dispose colony on close when plugin-managed", async () => {
      await app.register(hyperhiveCorePlugin);

      const colony = (app as unknown as { colony: AIColony }).colony;
      let disposeCalled = false;
      const originalDispose = colony.dispose.bind(colony);
      colony.dispose = () => {
        disposeCalled = true;
        originalDispose();
      };

      await app.close();

      expect(disposeCalled).toBe(true);
    });

    it("should not dispose colony on close when user-provided", async () => {
      const preBuiltColony = new AIColony();
      let disposeCalled = false;
      const originalDispose = preBuiltColony.dispose.bind(preBuiltColony);
      preBuiltColony.dispose = () => {
        disposeCalled = true;
        originalDispose();
      };

      await app.register(hyperhiveCorePlugin, { colony: preBuiltColony });
      await app.close();

      expect(disposeCalled).toBe(false);
    });
  });

  describe("security validations", () => {
    it("should reject invalid decorator names", async () => {
      await expect(
        app.register(hyperhiveCorePlugin, {
          decoratorName: "123invalid", // Cannot start with number
        })
      ).rejects.toThrow("Invalid decorator name");
    });

    it("should reject decorator names with special characters", async () => {
      await expect(
        app.register(hyperhiveCorePlugin, {
          decoratorName: "my-colony", // Hyphen is not allowed
        })
      ).rejects.toThrow("Invalid decorator name");
    });

    it("should accept valid decorator names", async () => {
      await app.register(hyperhiveCorePlugin, {
        decoratorName: "myColony_123",
      });

      expect(app.hasDecorator("myColony_123")).toBe(true);
    });

    it("should accept decorator names with underscore and dollar sign", async () => {
      await app.register(hyperhiveCorePlugin, {
        decoratorName: "_$colony",
      });

      expect(app.hasDecorator("_$colony")).toBe(true);
    });
  });
});

describe("droneRoutesPlugin", () => {
  let app: FastifyInstance;
  const originalEnv = process.env.ANTHROPIC_API_KEY;

  beforeEach(async () => {
    app = Fastify();
    // Reset env before each test
    delete process.env.ANTHROPIC_API_KEY;

    // Register core plugin first
    await app.register(hyperhiveCorePlugin);
    // Then register drone routes
    await app.register(droneRoutesPlugin, { prefix: "/api/drones" });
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

  describe("route registration", () => {
    it("should register routes with prefix", () => {
      const routes = app.printRoutes();
      expect(routes).toContain("api/drones");
    });
  });

  describe("REST API routes", () => {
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
      // Create a fresh app for this test
      const hookApp = Fastify();
      let hatchedDroneId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(droneRoutesPlugin, {
        prefix: "/api/drones",
        hooks: {
          onDroneHatched: (drone) => {
            hatchedDroneId = drone.id;
          },
        },
      });
      await hookApp.ready();

      const response = await hookApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });

      const { id } = response.json<DroneInfoResponse>();
      expect(hatchedDroneId).toBe(id);

      await hookApp.close();
    });

    it("should call onDroneRetired hook when drone is retired", async () => {
      // Create a fresh app for this test
      const hookApp = Fastify();
      let retiredDroneId: string | undefined;

      await hookApp.register(hyperhiveCorePlugin);
      await hookApp.register(droneRoutesPlugin, {
        prefix: "/api/drones",
        hooks: {
          onDroneRetired: (droneId) => {
            retiredDroneId = droneId;
          },
        },
      });
      await hookApp.ready();

      // Create a drone
      const createResponse = await hookApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test" },
      });
      const { id } = createResponse.json<DroneInfoResponse>();

      // Retire the drone
      await hookApp.inject({
        method: "DELETE",
        url: `/api/drones/${id}`,
      });

      expect(retiredDroneId).toBe(id);

      await hookApp.close();
    });
  });

  describe("path validation security", () => {
    let validationApp: FastifyInstance;

    beforeEach(async () => {
      validationApp = Fastify();
      await validationApp.register(hyperhiveCorePlugin);
      await validationApp.register(droneRoutesPlugin, { prefix: "/api/drones" });
      await validationApp.ready();
    });

    afterEach(async () => {
      await validationApp.close();
    });

    it("should reject paths with null bytes", async () => {
      const response = await validationApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test\0malicious" },
      });

      // Schema validation (pattern) rejects null bytes before our validation
      expect(response.statusCode).toBe(400);
    });

    it("should reject non-absolute paths", async () => {
      const response = await validationApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "relative/path" },
      });

      expect(response.statusCode).toBe(400);
    });

    it("should accept valid absolute paths", async () => {
      const response = await validationApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/valid/absolute/path" },
      });

      expect(response.statusCode).toBe(201);
    });

    it("should normalize paths with traversal sequences", async () => {
      const response = await validationApp.inject({
        method: "POST",
        url: "/api/drones",
        payload: { cwd: "/test/../another/path" },
      });

      // Should succeed because the path is normalized and still valid
      expect(response.statusCode).toBe(201);
      const body = response.json<DroneInfoResponse>();
      // The path should be normalized to /another/path
      expect(body.cwd).toBe("/another/path");
    });
  });
});
