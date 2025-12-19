import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import {
  hyperhiveCorePlugin,
  droneRoutesPlugin,
  droneWebSocketPlugin,
  dronePollingPlugin,
  hiveRoutesPlugin,
  queueRoutesPlugin,
} from "@hyperhive/plugin-fastify";
import type { AIColony } from "@hyperhive/colony";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Extend Fastify types for TypeScript
declare module "fastify" {
  interface FastifyInstance {
    colony: AIColony;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function main(): Promise<void> {
  const app = Fastify({
    logger: true,
  });

  // CORS for development (allows frontend dev server)
  await app.register(cors, {
    origin: ["http://localhost:5173", "http://localhost:3000"],
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  // Register the core plugin (creates AIColony)
  await app.register(hyperhiveCorePlugin, {
    apiKey: process.env.ANTHROPIC_API_KEY,
    defaults: {
      model: "sonnet",
      permissionMode: "bypassPermissions",
    },
  });

  // Shared hooks for route plugins
  const hooks = {
    onDroneHatched: (drone: { id: string; cwd: string }) => {
      app.log.info({ droneId: drone.id, cwd: drone.cwd }, "Drone hatched");
    },
    onDroneRetired: (droneId: string) => {
      app.log.info({ droneId }, "Drone retired");
    },
    onComplete: (
      drone: { id: string },
      result: { usage: { inputTokens: number; outputTokens: number }; durationMs: number }
    ) => {
      app.log.info(
        {
          droneId: drone.id,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          durationMs: result.durationMs,
        },
        "Buzz completed"
      );
    },
    onError: (drone: { id: string }, error: Error) => {
      app.log.error({ droneId: drone.id, error: error.message }, "Drone error");
    },
  };

  // Register drone routes
  await app.register(droneRoutesPlugin, {
    prefix: "/api/drones",
    hooks,
  });

  // Register polling routes for async operations
  await app.register(dronePollingPlugin, {
    prefix: "/api/drones",
    hooks,
  });

  // Register WebSocket support
  await app.register(droneWebSocketPlugin, {
    prefix: "/api/drones",
    hooks,
  });

  // Register hive routes
  await app.register(hiveRoutesPlugin, {
    prefix: "/api/hives",
  });

  // Register queue routes
  await app.register(queueRoutesPlugin, {
    prefix: "/api/queue",
  });

  // Health check endpoint
  app.get("/api/health", () => ({
    status: "ok",
    drones: app.colony.listDrones().length,
    timestamp: new Date().toISOString(),
  }));

  // In production, serve the built frontend
  if (process.env.NODE_ENV === "production") {
    const frontendDist = join(__dirname, "..", "..", "..", "frontend", "dist");
    await app.register(fastifyStatic, {
      root: frontendDist,
      prefix: "/",
    });

    // SPA fallback - serve index.html for all non-API routes
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith("/api")) {
        return reply.status(404).send({ error: "Not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  const port = parseInt(process.env.PORT ?? "3000", 10);
  const host = process.env.HOST ?? "0.0.0.0";

  await app.listen({ port, host });

  console.log(`
  ╔════════════════════════════════════════════════════════════╗
  ║                                                            ║
  ║   🐝 Hyperhive Fastify Server                              ║
  ║                                                            ║
  ║   Server:    http://localhost:${String(port).padEnd(4)}                       ║
  ║                                                            ║
  ║   API Endpoints:                                           ║
  ║   - Drones:  /api/drones                                   ║
  ║   - Hives:   /api/hives                                    ║
  ║   - Queue:   /api/queue                                    ║
  ║   - Health:  /api/health                                   ║
  ║                                                            ║
  ${
    process.env.NODE_ENV !== "production"
      ? `║   Frontend: http://localhost:5173 (dev server)            ║
  ║                                                            ║`
      : ""
  }
  ╚════════════════════════════════════════════════════════════╝
  `);
}

main().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
