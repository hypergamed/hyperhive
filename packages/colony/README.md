# @hyperhive/colony

Core library for Hyperhive - a TypeScript wrapper for the Claude Agent SDK with hive-based parallel execution support.

## Features

- **Hive & Worktree Management** - Safe parallel AI development with git worktrees
- **One-Drone-Per-Worktree** - Prevents git conflicts automatically
- **Task Queue** - Automatic queuing when repositories are busy
- **Event-Driven API** - Real-time events for messages, tools, and status
- **Session Management** - Pause and resume LLM conversations
- **Interactive Tools** - Support for tools requiring user input
- **Pluggable Storage** - Custom history stores and task queues

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Hive & Worktree Management](#hive--worktree-management)
- [Task Queue](#task-queue)
- [Configuration](#configuration)
- [Events](#events)
- [Interactive Tools](#interactive-tools)
- [History Store](#history-store)
- [API Reference](#api-reference)
- [Error Handling](#error-handling)

## Installation

```bash
npm install @hyperhive/colony
# or
pnpm add @hyperhive/colony
# or
yarn add @hyperhive/colony
```

**Requirements:**

- Node.js 22+
- `ANTHROPIC_API_KEY` environment variable

## Quick Start

```typescript
import { AIColony } from "@hyperhive/colony";

// Create the colony controller
const colony = new AIColony({
  defaults: {
    model: "sonnet",
    permissionMode: "bypassPermissions",
  },
});

// Hatch a drone (create LLM session)
const drone = await colony.hatch({
  cwd: "/path/to/project",
});

// Listen to events
drone.on("message", (msg) => console.log("AI:", msg.content));
drone.on("tool:start", ({ tool }) => console.log(`Running ${tool}...`));
drone.on("complete", ({ durationMs }) => console.log(`Done in ${durationMs}ms`));

// Send a prompt
await drone.buzz("Fix the authentication bug");

// Clean up
colony.retire(drone.id);
```

## Hive & Worktree Management

Hives enable safe parallel AI development by managing git worktrees.

### Registering a Hive

```typescript
const colony = new AIColony();

const hive = colony.registerHive({
  id: "my-project",
  name: "My Project",
  repositories: [
    {
      name: "main",
      path: "/code/my-project",
      defaultBranch: "main",
    },
  ],
  cleanupPolicy: "auto", // auto | manual | on-success | on-error
});
```

### Hatching in a Hive

```typescript
// Creates worktree and hatches drone
const drone = await colony.hatchInHive(
  "my-project",
  {
    repositoryName: "main",
    newBranch: "feat/user-auth",
  },
  {
    model: "sonnet",
    systemPrompt: "Implement user authentication",
  }
);

// drone.cwd = worktree path
// drone.hiveId = "my-project"
// drone.worktreeId = "wt_xxx"

await drone.buzz("Add login functionality");

// Worktree cleaned based on policy
colony.retire(drone.id);
```

### Worktree Configuration

```typescript
interface WorktreeConfig {
  repositoryName: string; // Repository in the hive
  branch?: string; // Existing branch to checkout
  newBranch?: string; // Create new branch
  suffix?: string; // Custom directory suffix
}
```

### Cleanup Policies

| Policy       | Behavior                               |
| ------------ | -------------------------------------- |
| `auto`       | Always clean up when drone retires     |
| `manual`     | Never auto-clean                       |
| `on-success` | Clean up only on successful completion |
| `on-error`   | Clean up only on error                 |

### Listing Resources

```typescript
const hives = colony.listHives();
const worktrees = colony.listWorktrees("my-project");
const worktree = colony.getWorktreeForDrone(drone.id);
```

## Task Queue

Tasks automatically queue when worktrees are busy.

### Basic Usage

```typescript
const colony = new AIColony();
// TaskQueue enabled by default

// First drone gets worktree immediately
const drone1 = await colony.hatchInHive("my-project", {
  repositoryName: "main",
  newBranch: "feat/task-1",
});

// Second task is queued (repo busy)
const taskId = await colony.enqueueTask({
  hiveId: "my-project",
  repositoryName: "main",
  worktreeConfig: { repositoryName: "main", newBranch: "feat/task-2" },
  droneConfig: { model: "sonnet" },
  prompt: "Implement feature X",
  priority: 5,
});

// When drone1 retires, queued task auto-processes
colony.retire(drone1.id);
```

### Queue Configuration

```typescript
import { AIColony, InMemoryTaskQueue } from "@hyperhive/colony";

// Custom configuration
const colony = new AIColony({
  taskQueue: new InMemoryTaskQueue({
    maxSize: 100,
    defaultPriority: 0,
  }),
});

// Disable queue (fail immediately if busy)
const colony = new AIColony({
  taskQueue: null,
});
```

### Queue Operations

```typescript
const tasks = await colony.getQueuedTasks();
const hiveTasks = await colony.getQueuedTasks("my-project");
const cancelled = await colony.cancelQueuedTask(taskId);
```

### Custom Queue Implementation

```typescript
import type { TaskQueue, QueuedTaskConfig, QueuedTask } from "@hyperhive/colony";

class RedisTaskQueue implements TaskQueue {
  enqueue(config: QueuedTaskConfig): Promise<string> {
    /* ... */
  }
  dequeue(hiveId: string, repoName: string): Promise<QueuedTask | undefined> {
    /* ... */
  }
  peek(hiveId: string, repoName: string): Promise<QueuedTask | undefined> {
    /* ... */
  }
  remove(taskId: string): Promise<boolean> {
    /* ... */
  }
  getQueuedTasks(hiveId?: string): Promise<QueuedTask[]> {
    /* ... */
  }
  getQueueInfo(): Promise<TaskQueueInfo> {
    /* ... */
  }
  clear(hiveId?: string): Promise<void> {
    /* ... */
  }
  markProcessing(taskId: string): Promise<boolean> {
    /* ... */
  }
  markCompleted(taskId: string): Promise<boolean> {
    /* ... */
  }
  markFailed(taskId: string, error: Error): Promise<boolean> {
    /* ... */
  }
  on(event: string, listener: Function): this {
    /* ... */
  }
  off(event: string, listener: Function): this {
    /* ... */
  }
  once(event: string, listener: Function): this {
    /* ... */
  }
}
```

## Configuration

### AIColony Options

```typescript
interface ColonyConfig {
  defaults?: {
    model?: "sonnet" | "opus" | "haiku";
    tools?: string[];
    permissionMode?: "default" | "acceptEdits" | "bypassPermissions" | "plan";
    maxThinkingTokens?: number;
    shell?: string;
    env?: Record<string, string>;
    interactiveTools?: string[];
    inputTimeoutMs?: number;
  };
  agents?: Record<string, AgentDefinition>;
  historyStore?: HistoryStore;
  worktreeManager?: WorktreeManager;
  taskQueue?: TaskQueue | null; // null = disabled
  hooks?: {
    beforeHatch?: (config: DroneConfig) => DroneConfig | Promise<DroneConfig>;
    afterHatch?: (drone: Drone) => void | Promise<void>;
    beforeBuzz?: (prompt: string, drone: Drone) => string | Promise<string>;
    afterComplete?: (result: CompleteEvent, drone: Drone) => void | Promise<void>;
  };
}
```

### Drone Options

| Option              | Type                                                          | Default               | Description                   |
| ------------------- | ------------------------------------------------------------- | --------------------- | ----------------------------- |
| `cwd`               | `string`                                                      | (required)            | Working directory             |
| `model`             | `"sonnet" \| "opus" \| "haiku"`                               | `"sonnet"`            | Model tier                    |
| `tools`             | `string[]`                                                    | `[]`                  | Available tools (empty = all) |
| `permissionMode`    | `"default" \| "acceptEdits" \| "bypassPermissions" \| "plan"` | `"default"`           | Permission mode               |
| `maxThinkingTokens` | `number`                                                      | `undefined`           | Max tokens for thinking       |
| `systemPrompt`      | `string`                                                      | `undefined`           | Custom system prompt          |
| `agents`            | `Record<string, AgentDefinition>`                             | `undefined`           | Custom agent definitions      |
| `mcpServers`        | `Record<string, McpServerConfig>`                             | `undefined`           | MCP server configurations     |
| `shell`             | `string`                                                      | `"/bin/bash"`         | Shell for Bash commands       |
| `env`               | `Record<string, string>`                                      | `{}`                  | Environment variables         |
| `metadata`          | `Record<string, unknown>`                                     | `{}`                  | Custom metadata               |
| `interactiveTools`  | `string[]`                                                    | `["AskUserQuestion"]` | Tools requiring user input    |
| `onToolInput`       | `ToolInputHandler`                                            | `undefined`           | Auto-response callback        |
| `inputTimeoutMs`    | `number`                                                      | `undefined`           | Timeout for interactive input |

### Permission Modes

| Mode                  | Description                   |
| --------------------- | ----------------------------- |
| `"default"`           | Standard permission checks    |
| `"acceptEdits"`       | Auto-approve file edits       |
| `"bypassPermissions"` | Skip all permission checks    |
| `"plan"`              | Planning mode - analysis only |

## Events

### Drone Events

| Event             | Payload            | Description                  |
| ----------------- | ------------------ | ---------------------------- |
| `message`         | `AssistantMessage` | Complete message from LLM    |
| `message:partial` | `string`           | Streaming message chunk      |
| `tool:start`      | `ToolStartEvent`   | Tool execution started       |
| `tool:end`        | `ToolEndEvent`     | Tool execution completed     |
| `tool:input`      | `ToolInputEvent`   | Interactive tool needs input |
| `status`          | `DroneStatus`      | Status changed               |
| `complete`        | `CompleteEvent`    | Operation completed          |
| `error`           | `Error`            | Error occurred               |

### Colony Events

| Event              | Payload                     | Description        |
| ------------------ | --------------------------- | ------------------ |
| `drone:hatched`    | `Drone`                     | New drone created  |
| `drone:retired`    | `string`                    | Drone retired (ID) |
| `hive:registered`  | `Hive`                      | Hive registered    |
| `hive:removed`     | `string`                    | Hive removed (ID)  |
| `worktree:created` | `Worktree`                  | Worktree created   |
| `worktree:removed` | `string, string`            | Worktree removed   |
| `task:queued`      | `QueuedTask`                | Task queued        |
| `task:dequeued`    | `string, string`            | Task dequeued      |
| `error`            | `Error, Drone \| undefined` | Error occurred     |

## Interactive Tools

Interactive tools pause execution to request user input.

### Event Listener (Recommended for UI)

```typescript
drone.on("tool:input", (event) => {
  console.log(`Tool ${event.tool} requesting input`);

  if (event.tool === "AskUserQuestion") {
    // Present questions to user
    event.respond({ answers: { "Which option?": "Option A" } });
  }
});
```

### Auto-Response Callback

```typescript
const drone = await colony.hatch({
  cwd: "/project",
  onToolInput: async (event) => {
    if (event.tool === "AskUserQuestion") {
      return { answers: { "Confirm?": "Yes" } };
    }
  },
});
```

### ToolInputEvent Interface

```typescript
interface ToolInputEvent {
  readonly id: string;
  readonly toolId: string;
  readonly tool: string;
  readonly input: Record<string, unknown>;
  readonly timestamp: Date;
  readonly timeoutMs: number | undefined;
  readonly responded: boolean;
  respond(result: Record<string, unknown>): void;
  skip(reason?: string): void;
}
```

## History Store

Conversation history is recorded using a `HistoryStore`.

### Usage

```typescript
// Default: InMemoryHistoryStore
const colony = new AIColony();

// With options
const colony = new AIColony({
  historyStore: new InMemoryHistoryStore({
    maxItemsPerDrone: 1000,
  }),
});

// Get history for drone
const result = await colony.historyStore.getHistory(droneId, {
  types: ["user", "assistant"],
  limit: 50,
});

// Get colony-wide history
const allHistory = await colony.historyStore.getAllHistory({
  types: ["assistant", "tool"],
  droneIds: ["drone_1", "drone_2"],
  limit: 100,
  sortOrder: "desc",
});
```

### Custom Implementation

```typescript
import type { HistoryStore, HistoryItem, GetHistoryOptions } from "@hyperhive/colony";

class RedisHistoryStore implements HistoryStore {
  append(item: HistoryItem): Promise<void> {
    /* ... */
  }
  update(droneId: string, itemId: string, updates: HistoryItemUpdate): Promise<void> {
    /* ... */
  }
  getHistory(droneId: string, options?: GetHistoryOptions): Promise<GetHistoryResult> {
    /* ... */
  }
  getAllHistory(options?: GetAllHistoryOptions): Promise<GetAllHistoryResult> {
    /* ... */
  }
  clear(droneId: string): Promise<void> {
    /* ... */
  }
  delete(droneId: string): Promise<void> {
    /* ... */
  }
}
```

## API Reference

### AIColony

```typescript
class AIColony {
  constructor(config?: ColonyConfig);

  // Properties
  readonly historyStore: HistoryStore;

  // Drone management
  hatch(config: DroneConfig): Promise<Drone>;
  recall(sessionId: string, config?: Partial<DroneConfig>): Promise<Drone>;
  getDrone(droneId: string): Drone | undefined;
  retire(droneId: string, options?: { success?: boolean }): void;
  listDrones(): DroneInfo[];

  // Hive management
  registerHive(config: HiveConfig): Hive;
  getHive(hiveId: string): Hive | undefined;
  listHives(): HiveInfo[];
  removeHive(hiveId: string, options?: { forceRemoveWorktrees?: boolean }): Promise<void>;
  hatchInHive(
    hiveId: string,
    worktreeConfig: WorktreeConfig,
    droneConfig?: Partial<DroneConfig>
  ): Promise<Drone>;
  listWorktrees(hiveId: string): WorktreeInfo[];
  getWorktreeForDrone(droneId: string): Worktree | undefined;

  // Queue management
  enqueueTask(config: QueuedTaskConfig): Promise<string>;
  getQueuedTasks(hiveId?: string): Promise<QueuedTask[]>;
  cancelQueuedTask(taskId: string): Promise<boolean>;

  // Configuration
  getDefaults(): ColonyDefaults | undefined;
  setDefaults(defaults: ColonyDefaults): void;
  getAgents(): Record<string, AgentDefinition>;
}
```

### Drone

```typescript
class Drone extends EventEmitter {
  readonly id: string;
  readonly sessionId: string | undefined;
  readonly cwd: string;
  readonly status: DroneStatus;
  readonly createdAt: Date;
  readonly metadata: Record<string, unknown>;
  readonly model: Model;
  readonly hiveId: string | undefined;
  readonly worktreeId: string | undefined;

  buzz(prompt: string): Promise<void>;
  interrupt(): void;
  retire(): void;

  getMessages(options?: { limit?: number; offset?: number }): AssistantMessage[];
  getLastMessage(): AssistantMessage | undefined;
  clearMessages(): void;
}
```

## Error Handling

```typescript
import {
  HyperhiveError,
  DroneError,
  BuzzError,
  ToolError,
  ConfigError,
  HiveError,
  WorktreeError,
  GitWorktreeError,
} from "@hyperhive/colony";

drone.on("error", (err) => {
  if (err instanceof BuzzError) {
    console.error(`Buzz failed: ${err.message}`);
  } else if (err instanceof HiveError) {
    console.error(`Hive error: ${err.message}, hiveId: ${err.hiveId}`);
  } else if (err instanceof WorktreeError) {
    console.error(`Worktree error: ${err.message}`);
  }
});
```

| Error Class        | Description                     |
| ------------------ | ------------------------------- |
| `HyperhiveError`   | Base error class                |
| `DroneError`       | Drone operation errors          |
| `BuzzError`        | buzz() execution errors         |
| `ToolError`        | Tool execution errors           |
| `ConfigError`      | Configuration validation errors |
| `HiveError`        | Hive operation errors           |
| `WorktreeError`    | Worktree operation errors       |
| `GitWorktreeError` | Git command failures            |

## License

MIT
