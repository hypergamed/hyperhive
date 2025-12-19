# @hyperhive/plugin-fastify

Fastify plugin for Hyperhive - integrates the AIColony controller with Fastify applications, providing auto-registered REST routes, WebSocket streaming, and lifecycle hooks.

## Installation

```bash
npm install @hyperhive/plugin-fastify @hyperhive/colony fastify
# or
pnpm add @hyperhive/plugin-fastify @hyperhive/colony fastify
```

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
  apiKey: process.env.ANTHROPIC_API_KEY,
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

## Features

- **Auto-registered REST API** - Full CRUD operations for drones with configurable prefix
- **WebSocket streaming** - Real-time streaming via `@fastify/websocket`
- **Lifecycle hooks** - Hook into drone events with HTTP request context
- **Bring your own auth** - Add preValidation hooks for authentication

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

# Filter by type (user, assistant, tool)
curl "http://localhost:3000/api/drones/{id}/history?types=user,assistant"

# With pagination
curl "http://localhost:3000/api/drones/{id}/history?limit=50&offset=0"
```

**Query Parameters:**

| Parameter | Type   | Description                                       |
| --------- | ------ | ------------------------------------------------- |
| `types`   | string | Comma-separated list: `user`, `assistant`, `tool` |
| `limit`   | number | Maximum number of items to return                 |
| `offset`  | number | Number of items to skip                           |

**Response:**

```typescript
{
  items: HistoryItem[];  // Array of history items
  total: number;         // Total count (before pagination)
}

// HistoryItem is one of:
interface UserMessageItem {
  type: "user";
  id: string;
  droneId: string;
  content: string;
  timestamp: string;
}

interface AssistantMessageItem {
  type: "assistant";
  id: string;
  droneId: string;
  content: string;
  timestamp: string;
}

interface ToolExecutionItem {
  type: "tool";
  id: string;
  droneId: string;
  tool: string;
  input: Record<string, unknown>;
  status: "running" | "success" | "error";
  result?: unknown;
  durationMs?: number;
  timestamp: string;
}
```

### Get Colony-Wide History

Retrieve conversation history across all drones in the colony.

```bash
# Get all history (newest first)
curl http://localhost:3000/api/drones/history

# Filter by type
curl "http://localhost:3000/api/drones/history?types=assistant,tool"

# Filter by specific drones
curl "http://localhost:3000/api/drones/history?droneIds=drone_1,drone_2"

# With pagination and sort order
curl "http://localhost:3000/api/drones/history?limit=50&offset=0&sortOrder=desc"
```

**Query Parameters:**

| Parameter   | Type   | Description                                       |
| ----------- | ------ | ------------------------------------------------- |
| `types`     | string | Comma-separated list: `user`, `assistant`, `tool` |
| `droneIds`  | string | Comma-separated list of drone IDs to filter       |
| `limit`     | number | Maximum number of items to return                 |
| `offset`    | number | Number of items to skip                           |
| `sortOrder` | string | Sort by timestamp: `asc` or `desc` (default)      |

**Response:** Same format as single-drone history endpoint.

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

#### Example Flow

```typescript
// 1. Server sends tool:input when interactive tool is invoked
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

// 2. Client responds with user's answer
{
  type: "tool:respond",
  id: "input_abc123",
  data: { answers: { "Which database do you want to use?": "PostgreSQL" } }
}

// Or skip the input
{
  type: "tool:skip",
  id: "input_abc123",
  reason: "User cancelled"
}
```

## Plugin Options

| Option           | Type               | Default             | Description                          |
| ---------------- | ------------------ | ------------------- | ------------------------------------ |
| `apiKey`         | `string`           | -                   | Anthropic API key                    |
| `decoratorName`  | `string`           | `"colony"`          | Name for Fastify decorator           |
| `routePrefix`    | `string`           | `"/api/drones"`     | Route prefix for all endpoints       |
| `registerRoutes` | `boolean`          | `true`              | Auto-register REST routes            |
| `websocket`      | `WebSocketOptions` | `{ enabled: true }` | WebSocket configuration              |
| `defaults`       | `ColonyDefaults`   | -                   | Default configuration for all drones |
| `hooks`          | `PluginHooks`      | -                   | Lifecycle hooks                      |

### WebSocket Options

| Option       | Type      | Default   | Description                    |
| ------------ | --------- | --------- | ------------------------------ |
| `enabled`    | `boolean` | `true`    | Enable WebSocket support       |
| `maxPayload` | `number`  | `1048576` | Max payload size (1MB default) |

### Lifecycle Hooks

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
