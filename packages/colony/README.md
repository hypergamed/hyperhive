# @hyperhive/colony

Core library for Hyperhive - a TypeScript wrapper for the Claude Agent SDK with hive-based parallel execution support.

## Features

- **Hive & Worktree Management** - Safe parallel AI development with isolated working directories
- **One-Drone-Per-Worktree** - Prevents git conflicts automatically
- **Task Queue** - Automatic queuing when repositories are busy
- **Event-Driven API** - Real-time events for messages, tools, and status
- **Session Management** - Pause and resume LLM conversations
- **Interactive Tools** - Support for tools requiring user input
- **Pluggable Architecture** - Custom implementations for worktrees, queues, and storage

## Table of Contents

- [Installation](#installation)
- [Architecture & Concepts](#architecture--concepts)
- [Quick Start](#quick-start)
- [Hive Management](#hive-management)
- [Worktree Management](#worktree-management)
- [Task Queue](#task-queue)
- [Configuration](#configuration)
- [Events](#events)
- [Interactive Tools](#interactive-tools)
- [History Store](#history-store)
- [API Reference](#api-reference)
- [Error Handling](#error-handling)
- [Future: Worker Abstraction](#future-worker-abstraction)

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

## Architecture & Concepts

Hyperhive uses a layered architecture with bee-inspired naming:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              AIColony                                        │
│                         (Central Controller)                                 │
│                                                                              │
│  Orchestrates all components: hives, worktrees, drones, queues, history     │
└─────────────────────────────────────────────────────────────────────────────┘
         │                    │                    │                    │
         ▼                    ▼                    ▼                    ▼
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
│      Hive       │  │    Worktree     │  │     Drone       │  │   TaskQueue     │
│  (Code Scope)   │  │ (Isolated Dir)  │  │ (LLM Session)   │  │ (Task Backlog)  │
└─────────────────┘  └─────────────────┘  └─────────────────┘  └─────────────────┘
```

### Core Concepts

| Concept       | Description                                               | Status      |
| ------------- | --------------------------------------------------------- | ----------- |
| **AIColony**  | Central controller that orchestrates all components       | Implemented |
| **Hive**      | Code scope - defines repositories and their configuration | Implemented |
| **Worktree**  | Isolated working directory where a drone operates         | Implemented |
| **Drone**     | LLM session (Claude) that executes tasks                  | Implemented |
| **TaskQueue** | Backlog of tasks waiting for available worktrees          | Implemented |
| **Worker**    | Execution environment (local, Docker, K8s, SSH)           | Planned     |

### Concept Details

#### AIColony

The central controller that manages the entire system:

- Registers and manages hives
- Creates worktrees and assigns drones
- Handles task queuing and auto-processing
- Emits events for all operations
- Manages conversation history

#### Hive

A **code scope** that defines where drones can work:

- Contains one or more repository configurations
- Defines the base directory for worktrees
- Sets cleanup policies for worktree lifecycle
- Groups related repositories together

```typescript
// Hive is a logical grouping, NOT an execution environment
const hive = colony.registerHive({
  id: "my-project",
  repositories: [
    { name: "backend", path: "/code/backend" },
    { name: "frontend", path: "/code/frontend" },
  ],
  cleanupPolicy: "auto",
});
```

#### Worktree

An **isolated working directory** for a drone:

- By default, uses git worktrees (`git worktree add`)
- Ensures file isolation between parallel drones
- Enforces one-drone-per-worktree constraint
- Can be customized via `WorktreeManager` interface

```
Main Repository: /code/project (branch: main)
    │
    ├── Worktree 1: /.hyperhive-worktrees/project-feat-auth (branch: feat/auth)
    │       └── Drone A working here
    │
    ├── Worktree 2: /.hyperhive-worktrees/project-feat-api (branch: feat/api)
    │       └── Drone B working here
    │
    └── Worktree 3: /.hyperhive-worktrees/project-fix-bug (branch: fix/bug)
            └── (available for next drone)
```

#### Drone

An **LLM session** that executes tasks:

- Wraps the Claude Agent SDK
- Operates within a worktree's working directory
- Emits events for messages, tools, and status
- Can be interrupted and resumed

#### TaskQueue

A **backlog** for tasks when worktrees are busy:

- Priority-based ordering (higher priority first, then FIFO)
- Auto-processes when worktrees become available
- Pluggable backend (in-memory, Redis, database)

### Current Architecture Flow

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│    Hive     │────▶│  Worktree   │────▶│   Drone     │────▶│  Claude SDK │
│ (code scope)│     │(isolated dir)│     │(LLM session)│     │  (runs here)│
└─────────────┘     └─────────────┘     └─────────────┘     └─────────────┘

Currently, drones run locally in the same process as the AIColony.
The worktree provides file isolation, but execution is local.
```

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

## Hive Management

Hives define code scopes where drones can work.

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

### Creating Worktrees and Drones

```typescript
// Step 1: Create a worktree
const worktree = await colony.createWorktree("my-project", {
  repositoryName: "main",
  newBranch: "feat/user-auth",
});

// Step 2: Hatch a drone in the worktree
const drone = await colony.hatch({
  cwd: worktree.path,
  model: "sonnet",
  systemPrompt: "Implement user authentication",
  hiveId: "my-project",
  worktreeId: worktree.id,
});

// Assign drone to worktree for tracking
colony.hiveManager.assignDroneToWorktree(drone.id, worktree.id);

await drone.buzz("Add login functionality");

// Worktree cleaned based on policy
colony.retire(drone.id);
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

## Worktree Management

Worktrees provide isolated working directories. The default implementation uses git worktrees, but the interface is pluggable.

### WorktreeManager Interface

```typescript
interface WorktreeManager {
  create(
    hiveId: string,
    repositoryPath: string,
    worktreeBaseDir: string,
    config: WorktreeConfig
  ): Promise<WorktreeOperationResult>;

  remove(worktree: Worktree, force?: boolean): Promise<WorktreeOperationResult>;

  list(repositoryPath: string): Promise<WorktreeInfo[]>;

  exists(worktreePath: string): Promise<boolean>;
}
```

### Standalone Worktree Operations

You can create and manage worktrees independently of drones:

```typescript
// Create a worktree without spawning a drone
const worktree = await colony.createWorktree("my-project", {
  repositoryName: "main",
  newBranch: "feat/experiment",
});

console.log(worktree.path); // /path/to/.hyperhive-worktrees/main-wt_xxx

// Get a specific worktree
const wt = colony.getWorktree(worktree.id);

// Remove a worktree
await colony.removeWorktree(worktree.id);

// Force remove (even if drone is assigned)
await colony.removeWorktree(worktree.id, { force: true });
```

### Default: Git Worktrees

The `DefaultWorktreeManager` uses git CLI commands:

- `git worktree add` - creates isolated working directory
- `git worktree remove` - cleans up worktree
- `git worktree list` - lists existing worktrees

### Validation

The `DefaultWorktreeManager` validates before creating worktrees:

1. **Repository Validation** - Checks that the path is a valid git repository
2. **Branch Validation** - Checks that the specified branch exists (for existing branches)

```typescript
// These will fail with descriptive errors:
await colony.createWorktree("my-hive", {
  repositoryName: "main",
  branch: "non-existent-branch", // Error: Branch "non-existent-branch" does not exist
});
```

### Custom WorktreeManager

Implement your own for different isolation strategies:

```typescript
import type { WorktreeManager, WorktreeOperationResult } from "@hyperhive/colony";

// Example: Directory copy instead of git worktrees
class CopyWorktreeManager implements WorktreeManager {
  async create(hiveId, repoPath, baseDir, config): Promise<WorktreeOperationResult> {
    const worktreePath = `${baseDir}/${config.repositoryName}-${Date.now()}`;
    await fs.cp(repoPath, worktreePath, { recursive: true });
    return {
      success: true,
      worktree: {
        id: generateId(),
        hiveId,
        repositoryName: config.repositoryName,
        path: worktreePath,
        branch: "copy",
        status: "ready",
        createdAt: new Date(),
      },
    };
  }
  // ... implement other methods
}

// Example: Docker volume mounts
class DockerWorktreeManager implements WorktreeManager {
  async create(hiveId, repoPath, baseDir, config): Promise<WorktreeOperationResult> {
    // Create a Docker volume or bind mount
    // Return the mount path as the worktree path
  }
}

// Inject custom manager
const colony = new AIColony({
  worktreeManager: new CopyWorktreeManager(),
});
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

## Task Queue

Tasks automatically queue when worktrees are busy.

### Basic Usage

```typescript
const colony = new AIColony();
// TaskQueue enabled by default

// First drone - create worktree manually
const worktree1 = await colony.createWorktree("my-project", {
  repositoryName: "main",
  newBranch: "feat/task-1",
});
const drone1 = await colony.hatch({
  cwd: worktree1.path,
  hiveId: "my-project",
  worktreeId: worktree1.id,
});
colony.hiveManager.assignDroneToWorktree(drone1.id, worktree1.id);

// Queue additional tasks (auto-processed when worktree available)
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
  readonly hiveManager: HiveManager; // For advanced worktree operations

  // Worktree management
  createWorktree(hiveId: string, config: WorktreeConfig): Promise<Worktree>;
  getWorktree(worktreeId: string): Worktree | undefined;
  removeWorktree(worktreeId: string, options?: { force?: boolean }): Promise<void>;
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

## Future: Worker Abstraction

> **Status:** Planned - not yet implemented

Currently, drones run locally in the same process as the AIColony. The **Worker** abstraction will enable running drones in isolated execution environments.

### Concept

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│    Hive     │────▶│  Worktree   │────▶│   Worker    │────▶│   Drone     │
│ (code scope)│     │(isolated dir)│     │(exec environ)│    │(LLM session)│
└─────────────┘     └─────────────┘     └─────────────┘     └─────────────┘

Worker provides process/container isolation for the drone execution.
```

### Worker vs Worktree

| Aspect               | Worktree                      | Worker                           |
| -------------------- | ----------------------------- | -------------------------------- |
| **Purpose**          | File isolation                | Process/execution isolation      |
| **What it isolates** | Working directory, git state  | Runtime, dependencies, resources |
| **Default**          | Git worktree                  | Local process (same as colony)   |
| **Alternatives**     | Directory copy, Docker volume | Docker, K8s, SSH, VM             |

### Potential Worker Types

#### LocalWorker (Default)

Runs in the same process as AIColony. No additional isolation.

```typescript
// This is the current behavior
const drone = await colony.hatch({ cwd: "/project" });
```

#### DockerWorker

Runs drone inside a Docker container with Claude SDK installed.

```typescript
// Potential future API
const colony = new AIColony({
  workerManager: new DockerWorkerManager({
    image: "hyperhive/drone:latest",
    resources: { memory: "4g", cpus: 2 },
  }),
});

const worktree = await colony.createWorktree("my-project", worktreeConfig);
const drone = await colony.hatch({
  cwd: worktree.path,
  hiveId: "my-project",
  worktreeId: worktree.id,
  worker: {
    type: "docker",
    volumes: ["/shared:/shared"],
    env: { NODE_ENV: "production" },
  },
});
colony.hiveManager.assignDroneToWorktree(drone.id, worktree.id);
```

#### KubernetesWorker

Runs drone as a Kubernetes pod.

```typescript
// Potential future API
const colony = new AIColony({
  workerManager: new K8sWorkerManager({
    namespace: "hyperhive",
    serviceAccount: "drone-runner",
  }),
});

const worktree = await colony.createWorktree("my-project", worktreeConfig);
const drone = await colony.hatch({
  cwd: worktree.path,
  hiveId: "my-project",
  worktreeId: worktree.id,
  worker: {
    type: "k8s",
    resources: {
      requests: { memory: "2Gi", cpu: "1" },
      limits: { memory: "4Gi", cpu: "2" },
    },
  },
});
colony.hiveManager.assignDroneToWorktree(drone.id, worktree.id);
```

#### SSHWorker

Runs drone on a remote machine via SSH.

```typescript
// Potential future API
const colony = new AIColony({
  workerManager: new SSHWorkerManager({
    hosts: ["worker1.example.com", "worker2.example.com"],
    user: "drone",
    keyPath: "~/.ssh/drone_key",
  }),
});
```

### Worker Interface (Potential)

```typescript
interface Worker {
  readonly id: string;
  readonly type: WorkerType;
  readonly status: WorkerStatus;

  // Lifecycle
  start(): Promise<void>;
  stop(): Promise<void>;

  // Communication with drone inside worker
  send(message: WorkerMessage): Promise<void>;
  onMessage(handler: (message: DroneMessage) => void): void;
}

interface WorkerManager {
  create(config: WorkerConfig): Promise<Worker>;
  destroy(workerId: string): Promise<void>;
  list(): Promise<WorkerInfo[]>;
  get(workerId: string): Worker | undefined;
}
```

### Use Cases for Workers

1. **Resource Isolation** - Limit CPU/memory per drone
2. **Dependency Isolation** - Different Node.js versions, system packages
3. **Security Isolation** - Sandboxed execution environment
4. **Scalability** - Distribute drones across multiple machines
5. **Cost Optimization** - Use spot instances for drone execution

### Combining Worktree + Worker

```
Hive: "my-project"
  │
  ├── Worktree: /worktrees/feat-auth (file isolation)
  │       └── Worker: Docker container (process isolation)
  │               └── Drone: Claude session
  │
  └── Worktree: /worktrees/feat-api (file isolation)
          └── Worker: K8s pod (process isolation)
                  └── Drone: Claude session
```

The worktree provides the isolated file system (mounted into the worker), while the worker provides the isolated execution environment.

## License

MIT
