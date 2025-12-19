# @hyperhive/plugin-fastify

Fastify plugin for Hyperhive - integrates the AIColony controller with Fastify applications, providing auto-registered REST routes, WebSocket streaming, and lifecycle hooks.

## Features

- **Auto-registered REST API** - Full CRUD operations for drones with configurable prefix
- **WebSocket Streaming** - Real-time streaming via `@fastify/websocket`
- **Lifecycle Hooks** - Hook into drone events with HTTP request context
- **Hive & Queue Access** - Full access to hive management and task queue via decorator
- **Bring Your Own Auth** - Add preValidation hooks for authentication

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [REST API Routes](#rest-api-routes)
- [WebSocket Protocol](#websocket-protocol)
- [Hive & Queue Access](#hive--queue-access)
- [Plugin Options](#plugin-options)
- [Lifecycle Hooks](#lifecycle-hooks)
- [Manual API Access](#manual-api-access)
- [TypeScript](#typescript)

## Installation

```bash
npm install @hyperhive/plugin-fastify @hyperhive/colony fastify
# or
pnpm add @hyperhive/plugin-fastify @hyperhive/colony fastify
```

**Requirements:**

- Node.js 22+
- `ANTHROPIC_API_KEY` environment variable

## Quick Start

```typescript
import Fastify from "fastify";
import { hyperhivePlugin } from "@hyperhive/plugin-fastify";

const app = Fastify();

// Add your own auth hook
app.addHook("preValidation", async (request, reply) => {
  if (!isAuthenticated(request)) {
    return reply.code(401).send({ error: "Unauthorized" });
  }
});

await app.register(hyperhivePlugin, {
  routePrefix: "/api/v1/drones",
  defaults: { model: "sonnet" },
  hooks: {
    onDroneHatched: (drone) => console.log(`Created: ${drone.id}`),
    onComplete: (drone, result) => trackUsage(result.usage),
  },
});

await app.listen({ port: 3000 });
// REST routes available at /api/v1/drones/*
// WebSocket at ws://localhost:3000/api/v1/drones/:id/ws
```

## REST API Routes

| Method | Path                     | Description                            |
| ------ | ------------------------ | -------------------------------------- |
| POST   | `{prefix}`               | Create a new drone                     |
| GET    | `{prefix}`               | List all drones                        |
| GET    | `{prefix}/history`       | Get colony-wide history (all drones)   |
| GET    | `{prefix}/:id`           | Get drone info                         |
| GET    | `{prefix}/:id/history`   | Get conversation history for one drone |
| DELETE | `{prefix}/:id`           | Retire a drone                         |
| POST   | `{prefix}/:id/buzz`      | Send prompt (waits for completion)     |
| POST   | `{prefix}/:id/interrupt` | Interrupt current operation            |
| GET    | `{prefix}/:id/ws`        | WebSocket upgrade for real-time events |

Default prefix: `/api/drones`

### Create Drone

```bash
curl -X POST http://localhost:3000/api/drones \
  -H "Content-Type: application/json" \
  -d '{"cwd": "/project", "model": "sonnet"}'
```

### Send Prompt (REST)

```bash
curl -X POST http://localhost:3000/api/drones/{id}/buzz \
  -H "Content-Type: application/json" \
  -d '{"prompt": "What files are in this directory?"}'
```

### Get History

Retrieve conversation history with optional filtering and pagination.

```bash
# Get all history
curl http://localhost:3000/api/drones/{id}/history

# Filter by type (user, assistant, tool, tool_input)
curl "http://localhost:3000/api/drones/{id}/history?types=user,assistant"

# With pagination
curl "http://localhost:3000/api/drones/{id}/history?limit=50&offset=0"
```

**Query Parameters:**

| Parameter | Type   | Description                                                     |
| --------- | ------ | --------------------------------------------------------------- |
| `types`   | string | Comma-separated list: `user`, `assistant`, `tool`, `tool_input` |
| `limit`   | number | Maximum number of items to return                               |
| `offset`  | number | Number of items to skip                                         |

**Response:**

```typescript
{
  items: HistoryItem[];  // Array of history items
  total: number;         // Total count (before pagination)
}
```

### Get Colony-Wide History

```bash
# Get all history (newest first)
curl http://localhost:3000/api/drones/history

# Filter by specific drones
curl "http://localhost:3000/api/drones/history?droneIds=drone_1,drone_2"

# With pagination and sort order
curl "http://localhost:3000/api/drones/history?limit=50&sortOrder=desc"
```

## WebSocket Protocol

Connect to `ws://localhost:3000/api/drones/:id/ws` for real-time streaming.

### Client to Server Messages

```typescript
// Send a prompt
{ type: "buzz", content: "Your prompt here" }

// Interrupt current operation
{ type: "interrupt" }

// Respond to interactive tool input
{ type: "tool:respond", id: "event_id", data: { answers: { "Question?": "Answer" } } }

// Skip interactive tool input
{ type: "tool:skip", id: "event_id", reason: "User cancelled" }

// Keep-alive ping
{ type: "ping" }
```

### Server to Client Messages

```typescript
// Initial connection
{ type: "connected", droneId: string, sessionId: string }

// Streaming content chunk
{ type: "message:partial", chunk: string }

// Complete message
{ type: "message", data: AssistantMessage }

// Tool execution started
{ type: "tool:start", data: { id, tool, input } }

// Tool execution completed
{ type: "tool:end", data: { id, tool, result, isError, durationMs } }

// Interactive tool requesting user input
{ type: "tool:input", data: { id, toolId, tool, input, timeoutMs? } }

// Status change
{ type: "status", status: "idle" | "thinking" | "tool_running" | "awaiting_input" | "error" }

// Buzz completed
{ type: "complete", data: { success, usage, durationMs } }

// Error occurred
{ type: "error", error: string, code?: string }

// Operation interrupted
{ type: "interrupted" }

// Pong response
{ type: "pong" }
```

### Interactive Tools via WebSocket

When a drone uses an interactive tool (like `AskUserQuestion`), the server sends a `tool:input` message. The client must respond with either `tool:respond` or `tool:skip`.

```typescript
// 1. Server sends tool:input
{
  type: "tool:input",
  data: {
    id: "input_abc123",
    toolId: "tool_xyz789",
    tool: "AskUserQuestion",
    input: {
      questions: [
        {
          question: "Which database do you want to use?",
          header: "Database",
          options: [
            { label: "PostgreSQL", description: "Relational database" },
            { label: "MongoDB", description: "Document database" }
          ],
          multiSelect: false
        }
      ]
    },
    timeoutMs: 60000
  }
}

// 2. Client responds
{ type: "tool:respond", id: "input_abc123", data: { answers: { "Which database?": "PostgreSQL" } } }
```

## Hive & Queue Access

The full Hive and TaskQueue functionality from `@hyperhive/colony` is accessible via the `app.colony` decorator.

### Hive Management

```typescript
import Fastify from "fastify";
import { hyperhivePlugin } from "@hyperhive/plugin-fastify";

const app = Fastify();
await app.register(hyperhivePlugin);

// Register a hive
const hive = app.colony.registerHive({
  id: "my-project",
  name: "My Project",
  repositories: [{ name: "main", path: "/code/project", defaultBranch: "main" }],
  cleanupPolicy: "auto",
});

// Hatch drone in hive (creates worktree automatically)
app.post("/api/hive/:hiveId/drone", async (request) => {
  const { hiveId } = request.params as { hiveId: string };
  const { branch, prompt } = request.body as { branch: string; prompt: string };

  const drone = await app.colony.hatchInHive(
    hiveId,
    { repositoryName: "main", newBranch: branch },
    { model: "sonnet" }
  );

  await drone.buzz(prompt);
  return { droneId: drone.id, worktreeId: drone.worktreeId };
});

// List hives
app.get("/api/hives", async () => {
  return app.colony.listHives();
});

// List worktrees for a hive
app.get("/api/hive/:hiveId/worktrees", async (request) => {
  const { hiveId } = request.params as { hiveId: string };
  return app.colony.listWorktrees(hiveId);
});
```

### Task Queue

```typescript
// Enqueue a task (when worktree is busy)
app.post("/api/hive/:hiveId/queue", async (request) => {
  const { hiveId } = request.params as { hiveId: string };
  const { branch, prompt, priority } = request.body as {
    branch: string;
    prompt: string;
    priority?: number;
  };

  const taskId = await app.colony.enqueueTask({
    hiveId,
    repositoryName: "main",
    worktreeConfig: { repositoryName: "main", newBranch: branch },
    droneConfig: { model: "sonnet" },
    prompt,
    priority,
  });

  return { taskId };
});

// Get queued tasks
app.get("/api/hive/:hiveId/queue", async (request) => {
  const { hiveId } = request.params as { hiveId: string };
  return app.colony.getQueuedTasks(hiveId);
});

// Cancel a queued task
app.delete("/api/queue/:taskId", async (request) => {
  const { taskId } = request.params as { taskId: string };
  const cancelled = await app.colony.cancelQueuedTask(taskId);
  return { cancelled };
});
```

### Colony Events

Subscribe to colony-wide events for real-time updates:

```typescript
// Hive events
app.colony.on("hive:registered", (hive) => {
  console.log(`Hive registered: ${hive.id}`);
});

app.colony.on("hive:removed", (hiveId) => {
  console.log(`Hive removed: ${hiveId}`);
});

// Worktree events
app.colony.on("worktree:created", (worktree) => {
  console.log(`Worktree created: ${worktree.id} in ${worktree.path}`);
});

app.colony.on("worktree:removed", (worktreeId, hiveId) => {
  console.log(`Worktree removed: ${worktreeId} from hive ${hiveId}`);
});

// Queue events
app.colony.on("task:queued", (task) => {
  console.log(`Task queued: ${task.id} with priority ${task.priority}`);
});

app.colony.on("task:dequeued", (taskId, hiveId) => {
  console.log(`Task dequeued: ${taskId} from hive ${hiveId}`);
});
```

## Plugin Options

| Option            | Type               | Default             | Description                          |
| ----------------- | ------------------ | ------------------- | ------------------------------------ | ----------------------------------- |
| `decoratorName`   | `string`           | `"colony"`          | Name for Fastify decorator           |
| `routePrefix`     | `string`           | `"/api/drones"`     | Route prefix for all endpoints       |
| `registerRoutes`  | `boolean`          | `true`              | Auto-register REST routes            |
| `websocket`       | `WebSocketOptions` | `{ enabled: true }` | WebSocket configuration              |
| `defaults`        | `ColonyDefaults`   | -                   | Default configuration for all drones |
| `hooks`           | `PluginHooks`      | -                   | Lifecycle hooks                      |
| `historyStore`    | `HistoryStore`     | -                   | Custom history store                 |
| `worktreeManager` | `WorktreeManager`  | -                   | Custom worktree manager              |
| `taskQueue`       | `TaskQueue         | null`               | -                                    | Custom task queue (null = disabled) |

### WebSocket Options

| Option       | Type      | Default   | Description                    |
| ------------ | --------- | --------- | ------------------------------ |
| `enabled`    | `boolean` | `true`    | Enable WebSocket support       |
| `maxPayload` | `number`  | `1048576` | Max payload size (1MB default) |

## Lifecycle Hooks

All hooks receive the HTTP request context, enabling auth-aware operations:

```typescript
interface PluginHooks {
  onDroneHatched?: (drone: Drone, context: HookContext) => void | Promise<void>;
  onDroneRetired?: (droneId: string, context: HookContext) => void | Promise<void>;
  onMessage?: (
    drone: Drone,
    message: AssistantMessage,
    context: HookContext
  ) => void | Promise<void>;
  onComplete?: (drone: Drone, result: CompleteEvent, context: HookContext) => void | Promise<void>;
  onToolStart?: (drone: Drone, event: ToolStartEvent, context: HookContext) => void | Promise<void>;
  onToolEnd?: (drone: Drone, event: ToolEndEvent, context: HookContext) => void | Promise<void>;
  onToolInput?: (drone: Drone, event: ToolInputEvent, context: HookContext) => void | Promise<void>;
  onError?: (drone: Drone, error: Error, context: HookContext) => void | Promise<void>;
}

interface HookContext {
  request: FastifyRequest;
  reply: FastifyReply;
}
```

## Manual API Access

If you prefer to build custom routes, disable auto-registration:

```typescript
await app.register(hyperhivePlugin, {
  registerRoutes: false,
});

// Access AIColony directly
app.post("/custom/chat", async (request) => {
  const drone = await app.colony.hatch({ cwd: "/project" });
  await drone.buzz("Hello!");
  return { messages: drone.getMessages() };
});

// Access conversation history
app.get("/custom/history/:droneId", async (request) => {
  const { droneId } = request.params as { droneId: string };
  const result = await app.colony.historyStore.getHistory(droneId, {
    types: ["user", "assistant"],
    limit: 100,
  });
  return result;
});
```

## TypeScript

For TypeScript support, extend Fastify's type definitions:

```typescript
import { AIColony } from "@hyperhive/colony";

declare module "fastify" {
  interface FastifyInstance {
    colony: AIColony;
  }
}
```

## Migration from colonyPlugin

The `colonyPlugin` export is deprecated. Use `hyperhivePlugin` instead:

```typescript
// Before
import { colonyPlugin } from "@hyperhive/plugin-fastify";

// After
import { hyperhivePlugin } from "@hyperhive/plugin-fastify";
```

Both exports are functionally identical - `colonyPlugin` is an alias for backward compatibility.

## License

MIT
