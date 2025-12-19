# @hyperhive/plugin-fastify

A modular Fastify integration for Hyperhive that exposes the AIColony controller through composable HTTP plugins. This package allows you to build web APIs and real-time interfaces for AI agent orchestration, with full control over which features you include in your application.

## Overview

Hyperhive uses bee-inspired naming conventions throughout its architecture. The core abstraction is the **AIColony**, which manages multiple **Drones** (autonomous AI agents). Each drone can process prompts through its `buzz()` method, executing tasks and using tools autonomously.

This Fastify plugin package extends these concepts to HTTP, providing REST endpoints, WebSocket streaming, and polling-based alternatives for building web applications that interact with AI agents.

## Key Concepts

### Modular Plugin Architecture

Unlike monolithic plugins that force you to include everything, this package follows Fastify's composable plugin pattern. You explicitly register only the plugins you need, giving you complete control over your application's feature set and attack surface.

The **core plugin** must always be registered first—it creates the AIColony instance and attaches it to your Fastify server. After that, you can add any combination of route plugins based on your requirements.

### Communication Patterns

The package supports three distinct patterns for client-server communication:

**Synchronous REST** is the simplest approach. When a client sends a prompt via the buzz endpoint, the server processes it completely before responding. This works well for short tasks but can cause timeout issues with long-running operations.

**WebSocket Streaming** provides real-time, bidirectional communication. Clients receive events as they happen—partial message chunks, tool execution updates, and completion notifications. This is ideal for interactive applications where users need immediate feedback.

**Polling** offers an alternative for environments where WebSockets aren't available or practical. The client initiates an async operation, then periodically checks for status updates and accumulated events. This pattern works well with serverless platforms, load balancers that don't support WebSockets, or mobile applications with intermittent connectivity.

### Hives and Worktrees

For applications where multiple AI agents need to work on code simultaneously, the **Hive** system provides Git worktree isolation. A hive represents a collection of repositories, and worktrees can be created within those repositories to provide isolated working directories with independent branches. Drones can then be assigned to worktrees, preventing agents from interfering with each other's work while allowing them to operate on the same codebase in parallel.

### Task Queue

When you need to process more tasks than you have available drone capacity, the **Task Queue** provides priority-based scheduling. Tasks wait in the queue until a drone becomes available to process them, with higher-priority tasks processed first.

## Installation

The package requires Node.js 22 or later and depends on both Fastify 5.x and the core Hyperhive colony package.

```bash
pnpm add @hyperhive/plugin-fastify @hyperhive/colony fastify
```

You'll also need an Anthropic API key, which can be set via the `ANTHROPIC_API_KEY` environment variable or passed directly to the core plugin.

## Getting Started

Every application starts by registering the core plugin, which creates the AIColony instance. From there, you add route plugins based on what functionality you need.

For a minimal REST API that allows creating drones and sending prompts:

```typescript
import Fastify from "fastify";
import { hyperhiveCorePlugin, droneRoutesPlugin } from "@hyperhive/plugin-fastify";

const app = Fastify();

await app.register(hyperhiveCorePlugin, {
  apiKey: process.env.ANTHROPIC_API_KEY,
  defaults: { model: "sonnet" },
});

await app.register(droneRoutesPlugin, { prefix: "/api/drones" });

await app.listen({ port: 3000 });
```

To add real-time streaming capabilities, include the WebSocket plugin with the same prefix:

```typescript
import { droneWebSocketPlugin } from "@hyperhive/plugin-fastify";

await app.register(droneWebSocketPlugin, { prefix: "/api/drones" });
```

For a full-featured deployment with hive management and task queuing:

```typescript
import {
  hyperhiveCorePlugin,
  droneRoutesPlugin,
  droneWebSocketPlugin,
  hiveRoutesPlugin,
  queueRoutesPlugin,
} from "@hyperhive/plugin-fastify";

await app.register(hyperhiveCorePlugin, { apiKey: "..." });
await app.register(droneRoutesPlugin, { prefix: "/api/drones" });
await app.register(droneWebSocketPlugin, { prefix: "/api/drones" });
await app.register(hiveRoutesPlugin, { prefix: "/api/hives" });
await app.register(queueRoutesPlugin, { prefix: "/api/queue" });
```

## Available Plugins

### Core Plugin (`hyperhiveCorePlugin`)

The foundation of your Hyperhive integration. This plugin decorates your Fastify server with an AIColony instance, making it available to all subsequent plugins and your own route handlers.

The core plugin doesn't register any routes—it only sets up the colony. This separation allows you to use the colony directly in custom routes without exposing any built-in endpoints.

The plugin supports two configuration patterns:

**Bring your own colony** gives you complete control over the AIColony configuration. Create the colony yourself with any custom history stores, worktree managers, task queues, or lifecycle hooks, then pass it directly to the plugin. This approach is ideal when you need features like database-backed history persistence, custom Redis-based queuing, or colony-level event hooks.

```typescript
import { AIColony } from "@hyperhive/colony";
import { hyperhiveCorePlugin } from "@hyperhive/plugin-fastify";

const colony = new AIColony({
  defaults: { model: "sonnet" },
  historyStore: new PostgresHistoryStore(db),
  taskQueue: new RedisTaskQueue(redis),
  hooks: {
    onDroneHatched: (drone) => metrics.increment("drones.created"),
  },
});

await app.register(hyperhiveCorePlugin, { colony });
```

**Plugin-managed colony** is simpler for basic setups. Pass configuration options directly and let the plugin create the AIColony internally. Note that colony-level hooks are not available in this mode—use the route plugin hooks instead for HTTP-level lifecycle events.

```typescript
await app.register(hyperhiveCorePlugin, {
  apiKey: process.env.ANTHROPIC_API_KEY,
  defaults: { model: "sonnet" },
});
```

#### Options (Bring Your Own Colony)

| Option          | Type       | Default    | Description                                                           |
| --------------- | ---------- | ---------- | --------------------------------------------------------------------- |
| `colony`        | `AIColony` | (required) | Pre-configured AIColony instance with full control over all features. |
| `decoratorName` | `string`   | `"colony"` | The property name used to attach the colony to Fastify.               |

#### Options (Plugin-Managed Colony)

| Option            | Type                              | Default    | Description                                                                                                  |
| ----------------- | --------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| `apiKey`          | `string`                          | —          | Anthropic API key. Sets `process.env.ANTHROPIC_API_KEY` if provided.                                         |
| `decoratorName`   | `string`                          | `"colony"` | The property name used to attach the colony to Fastify.                                                      |
| `defaults`        | `ColonyDefaults`                  | —          | Default configuration applied to all drones. Includes model selection, system prompts, and permission modes. |
| `agents`          | `Record<string, AgentDefinition>` | —          | Custom agents available to all drones for specialized tasks.                                                 |
| `historyStore`    | `HistoryStore`                    | —          | Custom implementation for persisting conversation history. Uses in-memory storage by default.                |
| `worktreeManager` | `WorktreeManager`                 | —          | Custom worktree manager for git operations.                                                                  |
| `taskQueue`       | `TaskQueue`                       | —          | Custom task queue implementation for managing pending work.                                                  |

### Drone Routes Plugin (`droneRoutesPlugin`)

Provides REST endpoints for the complete drone lifecycle: creating drones, listing them, retrieving individual drone information, retiring drones, and sending prompts.

The buzz endpoint (`POST /:id/buzz`) is synchronous—it waits for the drone to complete processing before returning. This makes it simple to use but unsuitable for long-running operations. For async behavior, use either the WebSocket or polling plugins.

This plugin also exposes history endpoints for retrieving past interactions, both for individual drones and across the entire colony.

| Option          | Type          | Default    | Description                                            |
| --------------- | ------------- | ---------- | ------------------------------------------------------ |
| `prefix`        | `string`      | (required) | URL prefix for all routes.                             |
| `hooks`         | `PluginHooks` | —          | Lifecycle callbacks triggered during drone operations. |
| `decoratorName` | `string`      | `"colony"` | Must match the core plugin's decorator name.           |

### WebSocket Plugin (`droneWebSocketPlugin`)

Adds a WebSocket endpoint for real-time, bidirectional communication with drones. Clients connect to a specific drone and receive streaming events as the AI processes prompts.

The WebSocket connection supports sending prompts, interrupting operations, and responding to interactive tool requests. Events flow back in real-time, including partial message chunks for immediate display, tool execution notifications, and completion signals.

This plugin requires `@fastify/websocket`, which it will attempt to register automatically if not already present.

| Option          | Type          | Default    | Description                                                      |
| --------------- | ------------- | ---------- | ---------------------------------------------------------------- |
| `prefix`        | `string`      | (required) | URL prefix. The WebSocket endpoint will be at `{prefix}/:id/ws`. |
| `hooks`         | `PluginHooks` | —          | Lifecycle callbacks for WebSocket operations.                    |
| `maxPayload`    | `number`      | `1048576`  | Maximum message size in bytes (default 1MB).                     |
| `decoratorName` | `string`      | `"colony"` | Must match the core plugin's decorator name.                     |

### Polling Plugin (`dronePollingPlugin`)

An alternative to WebSockets for environments where persistent connections aren't practical. Instead of maintaining an open connection, clients start an async operation and then poll for updates.

The plugin maintains an in-memory state manager that tracks active operations, accumulates events, and caches completed results. Clients consume events as they poll, receiving only new events each time. This pattern works well with load balancers, serverless functions, and clients with unreliable network connections.

Interactive tool inputs are also supported through dedicated endpoints where clients can check for pending inputs and submit responses.

| Option                 | Type          | Default    | Description                                                                                                 |
| ---------------------- | ------------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| `prefix`               | `string`      | (required) | URL prefix for polling routes.                                                                              |
| `hooks`                | `PluginHooks` | —          | Lifecycle callbacks.                                                                                        |
| `operationRetentionMs` | `number`      | `300000`   | How long completed operations remain accessible (5 minutes by default).                                     |
| `maxTrackedOperations` | `number`      | `1000`     | Maximum concurrent operations to track. Oldest completed operations are evicted when this limit is reached. |
| `decoratorName`        | `string`      | `"colony"` | Must match the core plugin's decorator name.                                                                |

### Hive Routes Plugin (`hiveRoutesPlugin`)

Exposes endpoints for managing hives and their associated worktrees. A hive groups one or more Git repositories and provides isolated worktrees for drones to work in.

The typical workflow for parallel drone development is:

1. Register a hive with repository configurations
2. Create a worktree in the desired repository via `POST /:hiveId/worktrees`
3. Create a drone via the drone routes plugin, passing the `hiveId` and `worktreeId`

This separation allows applications to manage worktrees independently from drones, supporting use cases where worktrees may be reused or managed separately. Multiple drones can work on the same repository simultaneously without interfering with each other's changes, as each operates in its own isolated worktree.

This plugin is essential for applications where AI agents perform code modifications, enabling parallel development workflows.

| Option          | Type          | Default    | Description                                       |
| --------------- | ------------- | ---------- | ------------------------------------------------- |
| `prefix`        | `string`      | (required) | URL prefix for hive routes.                       |
| `hooks`         | `PluginHooks` | —          | Callbacks for hive and worktree lifecycle events. |
| `decoratorName` | `string`      | `"colony"` | Must match the core plugin's decorator name.      |

### Queue Routes Plugin (`queueRoutesPlugin`)

Provides endpoints for managing the task queue. Tasks are configurations for future drone operations—they specify which hive and repository to use, the prompt to execute, and optional priority and metadata.

When capacity is available, queued tasks are automatically processed. Higher-priority tasks are handled first. This is useful for batch processing, background jobs, or scenarios where you receive more work than you can process immediately.

The queue requires a hive to be configured, as tasks are processed within hive worktrees.

| Option          | Type          | Default    | Description                                  |
| --------------- | ------------- | ---------- | -------------------------------------------- |
| `prefix`        | `string`      | (required) | URL prefix for queue routes.                 |
| `hooks`         | `PluginHooks` | —          | Callbacks for task lifecycle events.         |
| `decoratorName` | `string`      | `"colony"` | Must match the core plugin's decorator name. |

## REST API Reference

### Drone Endpoints

| Method   | Path                     | Description                                                                                   |
| -------- | ------------------------ | --------------------------------------------------------------------------------------------- |
| `POST`   | `{prefix}`               | Create a new drone. Accepts optional `hiveId` and `worktreeId` to assign to a worktree.       |
| `GET`    | `{prefix}`               | List all active drones.                                                                       |
| `GET`    | `{prefix}/history`       | Retrieve colony-wide conversation history with pagination and filtering.                      |
| `GET`    | `{prefix}/:id`           | Get detailed information about a specific drone.                                              |
| `GET`    | `{prefix}/:id/history`   | Get conversation history for a specific drone.                                                |
| `DELETE` | `{prefix}/:id`           | Retire a drone, freeing its resources.                                                        |
| `POST`   | `{prefix}/:id/buzz`      | Send a prompt and wait for completion. Returns the full response with tool execution details. |
| `POST`   | `{prefix}/:id/interrupt` | Interrupt any ongoing operation on the drone.                                                 |

### Hive Endpoints

| Method   | Path                                     | Description                                                     |
| -------- | ---------------------------------------- | --------------------------------------------------------------- |
| `POST`   | `{prefix}`                               | Register a new hive with repository configurations.             |
| `GET`    | `{prefix}`                               | List all registered hives.                                      |
| `GET`    | `{prefix}/:hiveId`                       | Get detailed information about a hive.                          |
| `DELETE` | `{prefix}/:hiveId`                       | Remove a hive and optionally clean up its worktrees.            |
| `GET`    | `{prefix}/:hiveId/worktrees`             | List all worktrees associated with a hive.                      |
| `POST`   | `{prefix}/:hiveId/worktrees`             | Create a worktree.                                              |
| `GET`    | `{prefix}/:hiveId/worktrees/:worktreeId` | Get information about a specific worktree.                      |
| `DELETE` | `{prefix}/:hiveId/worktrees/:worktreeId` | Remove a worktree. Use `?force=true` to force remove if in use. |

### Queue Endpoints

| Method   | Path               | Description                                                   |
| -------- | ------------------ | ------------------------------------------------------------- |
| `GET`    | `{prefix}`         | List all queued tasks, optionally filtered by hive.           |
| `GET`    | `{prefix}/info`    | Get queue statistics including pending and processing counts. |
| `POST`   | `{prefix}`         | Enqueue a new task for future processing.                     |
| `GET`    | `{prefix}/:taskId` | Get information about a specific queued task.                 |
| `DELETE` | `{prefix}/:taskId` | Cancel a queued task before it starts processing.             |

### Polling Endpoints

| Method | Path                                     | Description                                                          |
| ------ | ---------------------------------------- | -------------------------------------------------------------------- |
| `POST` | `{prefix}/:id/buzz/start`                | Start an async buzz operation. Returns an operation ID for tracking. |
| `GET`  | `{prefix}/:id/buzz/status`               | Poll for operation status and consume accumulated events.            |
| `GET`  | `{prefix}/:id/tools/pending`             | List any interactive tool inputs waiting for responses.              |
| `POST` | `{prefix}/:id/tools/:toolCallId/respond` | Submit a response to a pending tool input.                           |
| `POST` | `{prefix}/:id/tools/:toolCallId/skip`    | Skip a pending tool input, optionally providing a reason.            |

## WebSocket Communication

The WebSocket endpoint provides real-time, bidirectional communication for applications that need immediate feedback during AI operations.

### Connection

Connect to `ws://{host}{prefix}/:id/ws` where `:id` is the drone ID. Upon successful connection, you'll receive a `connected` message containing the drone and session identifiers.

### Client Messages

Clients can send the following message types:

- **buzz**: Send a prompt for the drone to process. Only one buzz can be active at a time.
- **interrupt**: Cancel any ongoing operation.
- **tool:respond**: Submit a response to an interactive tool input, including the tool call ID and result object.
- **tool:skip**: Decline to respond to a tool input, optionally providing a reason.
- **ping**: Keep the connection alive. The server responds with a pong.

### Server Events

The server emits events as the drone processes prompts:

- **connected**: Initial connection acknowledgment with drone and session IDs.
- **message:partial**: Streaming text chunks as the AI generates its response.
- **message**: The complete assistant message once fully generated.
- **tool:start**: Notification that a tool is beginning execution, including tool name and input parameters.
- **tool:end**: Tool execution completed, including the result and duration.
- **tool:input**: An interactive tool requires user input before continuing.
- **status**: Drone status changes (idle, buzzing, etc.).
- **complete**: The entire operation finished successfully, including token usage and total duration.
- **error**: An error occurred during processing.
- **interrupted**: The operation was cancelled via interrupt.
- **pong**: Response to client ping messages.

## Polling Pattern

For environments where WebSockets aren't practical, the polling plugin provides an async alternative. The flow is:

1. Start an operation by posting to the buzz/start endpoint, receiving an operation ID.
2. Periodically poll the status endpoint to check progress and retrieve accumulated events.
3. Process the events array from each poll response—these are new events since your last poll.
4. If the status indicates `awaiting_input`, check the pending tools endpoint and submit responses as needed.
5. Continue polling until status is `completed` or `failed`.

The polling plugin manages operation state in memory, accumulating events between polls. Each poll consumes the pending events, so subsequent polls only return new events. Completed operations are retained for a configurable period to allow clients to retrieve final results.

## Lifecycle Hooks

All route plugins accept a `hooks` option for observing and reacting to events. Hooks receive the relevant entity (drone, hive, task) along with a context object containing the HTTP request and reply.

Hooks are fire-and-forget—they don't block the request response, and any errors they throw are logged but don't affect the API response.

### Drone Hooks

- **onDroneHatched**: Called after a new drone is created via the API.
- **onDroneRetired**: Called when a drone is retired.
- **onMessage**: Called when a complete message is received from the AI.
- **onComplete**: Called when a buzz operation finishes successfully.
- **onToolStart**: Called when a tool begins execution.
- **onToolEnd**: Called when a tool completes execution.
- **onToolInput**: Called when an interactive tool requires input.
- **onError**: Called when any error occurs during drone operations.

### Hive Hooks

- **onHiveRegistered**: Called after a new hive is registered.
- **onHiveRemoved**: Called when a hive is removed.
- **onWorktreeCreated**: Called after a new worktree is created for a drone.
- **onWorktreeRemoved**: Called when a worktree is cleaned up.

### Queue Hooks

- **onTaskQueued**: Called when a new task is added to the queue.
- **onTaskCompleted**: Called when a queued task finishes processing.
- **onTaskFailed**: Called when a queued task fails.

### Hook Context

Every hook receives a context object with:

- **request**: The Fastify request object, providing access to headers, query parameters, and body.
- **reply**: The Fastify reply object (optional, not available for WebSocket contexts).

This context is useful for logging, metrics, authentication checks, or triggering side effects based on who initiated the action.

## TypeScript Support

The package exports comprehensive TypeScript types for all request bodies, response shapes, and configuration options. For full type safety when accessing the colony decorator, extend Fastify's type definitions:

```typescript
import { AIColony } from "@hyperhive/colony";

declare module "fastify" {
  interface FastifyInstance {
    colony: AIColony;
  }
}
```

If you use a custom decorator name, adjust the interface property accordingly.

## Direct Colony Access

While the route plugins handle most common use cases, you can always access the AIColony instance directly for custom implementations. After registering the core plugin, the colony is available on your Fastify instance:

```typescript
app.post("/custom/endpoint", async (request, reply) => {
  const drone = await app.colony.hatch({ cwd: "/project" });
  // Custom logic with the drone
  app.colony.retire(drone.id);
  return { success: true };
});
```

This is useful for building custom workflows, integrating with other systems, or implementing features not covered by the standard route plugins.

## License

MIT
