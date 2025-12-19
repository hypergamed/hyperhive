# Hyperhive Fastify Example

A complete example demonstrating the `@hyperhive/plugin-fastify` with a React frontend.

## Features

- **REST API** - Full CRUD operations for drones
- **WebSocket Streaming** - Real-time message streaming and tool execution updates
- **Tool Visualization** - See tool inputs, outputs, and execution status
- **Interactive Tools** - Handle user input requests (AskUserQuestion UI)
- **Multiple Drone Sessions** - Manage multiple concurrent LLM sessions

## Prerequisites

- Node.js 20+
- pnpm 9+
- Anthropic API key

## Setup

1. From the repository root, install dependencies:

```bash
pnpm install
```

2. Build the packages:

```bash
pnpm build
```

3. Set your Anthropic API key:

```bash
export ANTHROPIC_API_KEY=your-key-here
```

## Development

Run both the Fastify server and Vite dev server:

```bash
cd examples/servers/fastify
pnpm dev
```

This starts:

- Fastify server at `http://localhost:3000`
- Vite dev server at `http://localhost:5173`

The Vite dev server proxies API requests to the Fastify server.

## Production

1. Build the frontend:

```bash
pnpm build
```

2. Run the server:

```bash
NODE_ENV=production pnpm start
```

The server will serve the built frontend at `http://localhost:3000`.

## API Endpoints

| Method | Path                        | Description                              |
| ------ | --------------------------- | ---------------------------------------- |
| GET    | `/api/health`               | Health check with drone count            |
| POST   | `/api/drones`               | Create a new drone                       |
| GET    | `/api/drones`               | List all drones                          |
| GET    | `/api/drones/:id`           | Get drone info with messages             |
| DELETE | `/api/drones/:id`           | Retire a drone                           |
| POST   | `/api/drones/:id/buzz`      | Send prompt (REST, waits for completion) |
| POST   | `/api/drones/:id/interrupt` | Interrupt current operation              |
| GET    | `/api/drones/:id/ws`        | WebSocket upgrade for streaming          |

## WebSocket Protocol

Connect to `/api/drones/:id/ws` for real-time streaming.

### Client → Server Messages

```typescript
{ type: "buzz", content: "Your prompt here" }
{ type: "interrupt" }
{ type: "tool:respond", id: "event_id", data: { answers: {...} } }
{ type: "tool:skip", id: "event_id", reason: "User cancelled" }
{ type: "ping" }
```

### Server → Client Messages

```typescript
{ type: "connected", droneId: string, sessionId: string | undefined }
{ type: "message:partial", chunk: string }
{ type: "message", data: AssistantMessage }
{ type: "tool:start", data: ToolStartEvent }
{ type: "tool:end", data: ToolEndEvent }
{ type: "tool:input", data: { id, toolId, tool, input, timeoutMs? } }
{ type: "status", status: DroneStatus }  // includes "awaiting_input"
{ type: "complete", data: CompleteEvent }
{ type: "error", error: string, code?: string }
{ type: "interrupted" }
{ type: "pong" }
```

## Configuration

### Server Options

```typescript
await app.register(hyperhivePlugin, {
  apiKey: process.env.ANTHROPIC_API_KEY, // API key (optional, uses env)
  routePrefix: "/api/drones", // Route prefix (default)
  defaults: {
    model: "sonnet", // Default model
    permissionMode: "bypassPermissions", // Permission mode
  },
  websocket: {
    enabled: true, // Enable WebSocket
  },
  hooks: {
    onDroneHatched: (drone) => {},
    onComplete: (drone, result) => {},
    onError: (drone, error) => {},
  },
});
```

### Environment Variables

| Variable            | Description       | Default     |
| ------------------- | ----------------- | ----------- |
| `ANTHROPIC_API_KEY` | Anthropic API key | Required    |
| `PORT`              | Server port       | 3000        |
| `HOST`              | Server host       | 0.0.0.0     |
| `NODE_ENV`          | Environment       | development |
