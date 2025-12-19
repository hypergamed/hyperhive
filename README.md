# Hyperhive

A provider-agnostic LLM Agent SDK wrapper library for building AI-powered applications with safe parallel execution.

[![CI](https://github.com/Hypergamed/Hyperhive/actions/workflows/ci.yml/badge.svg)](https://github.com/Hypergamed/Hyperhive/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@hyperhive/colony.svg)](https://www.npmjs.com/package/@hyperhive/colony)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

> **Warning**
> This project is under active development and is not yet ready for production use. APIs may change without notice.

## Features

- **Hive-based Code Scopes** - Define repositories and manage git worktrees for parallel AI work
- **Safe Parallel Execution** - One drone per worktree constraint prevents git conflicts
- **Automatic Task Queuing** - Tasks queue when worktrees are busy, auto-process when available
- **Event-Driven API** - Real-time events for messages, tool execution, and status changes
- **Session Management** - Pause and resume LLM conversations
- **Interactive Tools** - Support for tools that require user input
- **Pluggable Storage** - Custom history stores and task queues

## Table of Contents

- [Nomenclature](#nomenclature)
- [Architecture](#architecture)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Hive & Worktree Management](#hive--worktree-management)
- [Task Queue](#task-queue)
- [Packages](#packages)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

## Nomenclature

Hyperhive uses bee-inspired naming conventions:

| Term         | Description                                                     |
| ------------ | --------------------------------------------------------------- |
| **AIColony** | Central controller - orchestrates hives, drones, and task queue |
| **Hive**     | Code scope - repository(s) with worktrees for parallel work     |
| **Worktree** | Git worktree - isolated working directory for a drone           |
| **Drone**    | Autonomous LLM agent that executes tasks within a worktree      |
| **buzz()**   | Method to send prompts to the LLM                               |

## Architecture

### High-Level Overview

```
┌──────────────────────────────────────────────────────────────────────────┐
│                              AIColony                                     │
│                        (Central Controller)                               │
├──────────────────────────────────────────────────────────────────────────┤
│  • Manages Hives, Worktrees, and Drones                                  │
│  • Orchestrates worktree creation/cleanup                                │
│  • Enforces one-drone-per-worktree constraint                            │
│  • Handles automatic task queuing                                        │
│  • Emits events for all operations                                       │
└──────────────────────────────────────────────────────────────────────────┘
         │                        │                        │
         ▼                        ▼                        ▼
┌─────────────────┐    ┌─────────────────────┐    ┌─────────────────┐
│   HiveManager   │    │     TaskQueue       │    │   HistoryStore  │
│                 │    │                     │    │                 │
│ • Hive CRUD     │    │ • Priority ordering │    │ • Message logs  │
│ • Worktree CRUD │    │ • Auto-dequeue      │    │ • Tool history  │
│ • Drone assign  │    │ • Pluggable backend │    │ • Persistence   │
└─────────────────┘    └─────────────────────┘    └─────────────────┘
```

### Hive & Worktree Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          Hive: "my-project"                              │
│                                                                          │
│  Repositories:                        Worktree Base Directory:           │
│  ┌──────────────────────┐            ../.hyperhive-worktrees/my-project/ │
│  │ name: "main"         │                                                │
│  │ path: /code/project  │                                                │
│  │ defaultBranch: main  │                                                │
│  └──────────────────────┘                                                │
│                                                                          │
│  Cleanup Policy: "auto" | "manual" | "on-success" | "on-error"           │
└─────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                           Worktrees                                      │
│                                                                          │
│  ┌─────────────────────┐  ┌─────────────────────┐  ┌─────────────────┐  │
│  │ Worktree #1         │  │ Worktree #2         │  │ Worktree #3     │  │
│  │                     │  │                     │  │                 │  │
│  │ branch: feat/auth   │  │ branch: feat/api    │  │ branch: fix/bug │  │
│  │ status: in-use      │  │ status: in-use      │  │ status: ready   │  │
│  │ drone: drone_abc    │  │ drone: drone_def    │  │ drone: (none)   │  │
│  └─────────────────────┘  └─────────────────────┘  └─────────────────┘  │
│           │                        │                                     │
│           ▼                        ▼                                     │
│  ┌─────────────────────┐  ┌─────────────────────┐                       │
│  │ Drone: drone_abc    │  │ Drone: drone_def    │                       │
│  │ model: sonnet       │  │ model: opus         │                       │
│  │ status: thinking    │  │ status: idle        │                       │
│  └─────────────────────┘  └─────────────────────┘                       │
└─────────────────────────────────────────────────────────────────────────┘
```

### Task Queue Flow

```
                    ┌─────────────────────┐
                    │  hatchInHive()      │
                    │  called             │
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Can create         │──── Yes ───▶ Create Worktree
                    │  worktree?          │              Hatch Drone
                    └──────────┬──────────┘              Return Drone
                               │
                               No (repo busy)
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Queue enabled?     │──── No ────▶ Throw Error
                    └──────────┬──────────┘
                               │
                               Yes
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Enqueue Task       │
                    │  (priority-based)   │
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Wait for slot...   │◀────────────────────┐
                    └──────────┬──────────┘                     │
                               │                                │
                               ▼                                │
                    ┌─────────────────────┐                     │
                    │  Drone Retires      │                     │
                    │  Worktree Released  ├─────────────────────┘
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Auto-dequeue       │
                    │  Next Task          │
                    └──────────┬──────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Hatch Drone        │
                    │  Return to caller   │
                    └─────────────────────┘
```

### One-Drone-Per-Worktree Constraint

```
┌───────────────────────────────────────────────────────────────────────┐
│                        CONSTRAINT ENFORCEMENT                          │
│                                                                        │
│   ┌─────────────┐         ┌─────────────┐         ┌─────────────┐     │
│   │  Worktree   │◀────────│   Drone     │         │   Drone     │     │
│   │  (in-use)   │         │  Assigned   │         │  Waiting    │     │
│   └─────────────┘         └─────────────┘         └─────────────┘     │
│         │                                                │             │
│         │                                                │             │
│         ▼                                                ▼             │
│   ┌─────────────────────────────────────────────────────────────┐     │
│   │  Only ONE drone can be assigned to a worktree at a time     │     │
│   │  → Prevents git conflicts                                   │     │
│   │  → Enables safe parallel development                        │     │
│   │  → Other drones queue automatically                         │     │
│   └─────────────────────────────────────────────────────────────┘     │
└───────────────────────────────────────────────────────────────────────┘
```

## Installation

```bash
# Using npm
npm install @hyperhive/colony

# Using pnpm
pnpm add @hyperhive/colony

# Using yarn
yarn add @hyperhive/colony
```

**Requirements:**

- Node.js 22+
- `ANTHROPIC_API_KEY` environment variable

## Quick Start

### Basic Usage (Without Hive)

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
drone.on("message", (msg) => {
  console.log("AI:", msg.content);
});

drone.on("tool:start", ({ tool }) => {
  console.log(`Running ${tool}...`);
});

drone.on("complete", ({ usage, durationMs }) => {
  console.log(`Done in ${durationMs}ms`);
});

// Send a prompt
await drone.buzz("Fix the authentication bug");

// Clean up
colony.retire(drone.id);
```

### With Fastify

```typescript
import Fastify from "fastify";
import { colonyPlugin } from "@hyperhive/plugin-fastify";

const app = Fastify();

await app.register(colonyPlugin, {
  defaults: { model: "sonnet" },
});

// Access via app.colony
const drone = await app.colony.hatch({ cwd: "/project" });

await app.listen({ port: 3000 });
```

## Hive & Worktree Management

Hives enable safe parallel AI development by managing git worktrees.

### Registering a Hive

```typescript
import { AIColony } from "@hyperhive/colony";

const colony = new AIColony();

// Register a hive with one or more repositories
const hive = colony.registerHive({
  id: "my-project",
  name: "My Project",
  repositories: [
    {
      name: "main",
      path: "/code/my-project",
      defaultBranch: "main",
    },
    {
      name: "docs",
      path: "/code/my-project-docs",
      defaultBranch: "main",
    },
  ],
  cleanupPolicy: "auto", // auto | manual | on-success | on-error
});
```

### Hatching a Drone in a Hive

```typescript
// Hatch a drone with automatic worktree creation
const drone = await colony.hatchInHive(
  "my-project",
  {
    repositoryName: "main",
    newBranch: "feat/user-auth", // Creates new branch in worktree
  },
  {
    model: "sonnet",
    systemPrompt: "Implement user authentication",
  }
);

// drone.cwd is now the worktree path
// drone.hiveId = "my-project"
// drone.worktreeId = "wt_xxx"

await drone.buzz("Add login and logout functionality");

// When done, retire the drone (worktree cleaned based on policy)
colony.retire(drone.id);
```

### Worktree Configuration Options

```typescript
interface WorktreeConfig {
  repositoryName: string; // Which repository in the hive
  branch?: string; // Existing branch to checkout
  newBranch?: string; // Create a new branch
  suffix?: string; // Custom worktree directory suffix
}
```

### Cleanup Policies

| Policy       | Behavior                                      |
| ------------ | --------------------------------------------- |
| `auto`       | Always clean up worktree when drone retires   |
| `manual`     | Never auto-clean (user must remove manually)  |
| `on-success` | Clean up only if drone completed successfully |
| `on-error`   | Clean up only if drone failed                 |

### Listing Hives and Worktrees

```typescript
// List all hives
const hives = colony.listHives();
// [{ id, name, repositories, activeWorktreeCount, ... }]

// List worktrees for a hive
const worktrees = colony.listWorktrees("my-project");
// [{ id, path, branch, status, droneId, ... }]

// Get worktree for a specific drone
const worktree = colony.getWorktreeForDrone(drone.id);
```

## Task Queue

When a worktree can't be created (repository busy), tasks automatically queue.

### How It Works

```typescript
const colony = new AIColony();
// TaskQueue is enabled by default (InMemoryTaskQueue)

colony.registerHive({
  id: "my-project",
  repositories: [{ name: "main", path: "/code/project" }],
});

// First drone gets a worktree immediately
const drone1 = await colony.hatchInHive("my-project", {
  repositoryName: "main",
  newBranch: "feat/task-1",
});

// Second drone for same repo is queued (repo busy)
const taskId = await colony.enqueueTask({
  hiveId: "my-project",
  repositoryName: "main",
  worktreeConfig: { repositoryName: "main", newBranch: "feat/task-2" },
  droneConfig: { model: "sonnet" },
  prompt: "Implement feature X",
  priority: 5, // Higher priority = processed first
});

// When drone1 retires, queued task auto-processes
colony.retire(drone1.id);
// → feat/task-2 drone automatically hatches
```

### Queue Configuration

```typescript
import { AIColony, InMemoryTaskQueue } from "@hyperhive/colony";

// Default: InMemoryTaskQueue with no limits
const colony = new AIColony();

// Custom queue configuration
const colony = new AIColony({
  taskQueue: new InMemoryTaskQueue({
    maxSize: 100, // Maximum queued tasks
    defaultPriority: 0, // Default priority for tasks
  }),
});

// Disable queue (fail immediately if busy)
const colony = new AIColony({
  taskQueue: null,
});
```

### Queue Operations

```typescript
// Get all queued tasks
const tasks = await colony.getQueuedTasks();

// Get tasks for specific hive
const hiveTasks = await colony.getQueuedTasks("my-project");

// Cancel a queued task
const cancelled = await colony.cancelQueuedTask(taskId);
```

### Custom Queue Implementation

Implement `TaskQueue` interface for custom backends (Redis, PostgreSQL, etc.):

```typescript
import type { TaskQueue, QueuedTask, TaskQueueInfo } from "@hyperhive/colony";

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

  // Event emitter methods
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

const colony = new AIColony({
  taskQueue: new RedisTaskQueue(redisClient),
});
```

## Packages

| Package                                                 | Description    | npm                                                                                                                           |
| ------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| [@hyperhive/colony](./packages/colony)                  | Core library   | [![npm](https://img.shields.io/npm/v/@hyperhive/colony.svg)](https://www.npmjs.com/package/@hyperhive/colony)                 |
| [@hyperhive/plugin-fastify](./packages/plugins/fastify) | Fastify plugin | [![npm](https://img.shields.io/npm/v/@hyperhive/plugin-fastify.svg)](https://www.npmjs.com/package/@hyperhive/plugin-fastify) |

## Development

### Prerequisites

- Node.js 22+
- pnpm 9+

### Setup

```bash
# Clone repository
git clone https://github.com/Hypergamed/Hyperhive.git
cd Hyperhive

# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run tests
pnpm test
```

### Project Structure

```
hyperhive/
├── packages/
│   ├── colony/                  # Core library
│   │   ├── src/
│   │   │   ├── colony.ts        # AIColony class
│   │   │   ├── drone.ts         # Drone class
│   │   │   ├── types.ts         # Core types
│   │   │   ├── hive/            # Hive & Worktree management
│   │   │   │   ├── hive-manager.ts
│   │   │   │   ├── worktree-manager.ts
│   │   │   │   ├── types.ts
│   │   │   │   └── errors.ts
│   │   │   ├── queue/           # Task queue
│   │   │   │   ├── task-queue.ts
│   │   │   │   └── types.ts
│   │   │   └── history/         # History store
│   │   └── tests/
│   └── plugins/
│       └── fastify/             # Fastify integration
├── .changeset/                  # Changesets for versioning
└── turbo.json                   # Turborepo config
```

### Scripts

| Script           | Description                       |
| ---------------- | --------------------------------- |
| `pnpm build`     | Build all packages                |
| `pnpm test`      | Run all tests                     |
| `pnpm lint`      | Lint all packages                 |
| `pnpm lint:fix`  | Fix linting issues                |
| `pnpm format`    | Format code with Prettier         |
| `pnpm typecheck` | Run TypeScript type checking      |
| `pnpm changeset` | Create a changeset for versioning |

### Running Single Package

```bash
# Run tests for colony package
pnpm --filter @hyperhive/colony test

# Run specific test file
pnpm --filter @hyperhive/colony test tests/drone.test.ts

# Build specific package
pnpm --filter @hyperhive/colony build
```

## Contributing

Contributions are welcome! Please read our contributing guidelines before submitting a pull request.

### Commit Convention

We use [Conventional Commits](https://www.conventionalcommits.org/):

| Prefix      | Description      |
| ----------- | ---------------- |
| `feat:`     | New features     |
| `fix:`      | Bug fixes        |
| `docs:`     | Documentation    |
| `chore:`    | Maintenance      |
| `refactor:` | Code refactoring |
| `test:`     | Test additions   |

### Creating a Changeset

When making changes that should be released:

```bash
pnpm changeset
```

Follow the prompts to select packages, bump type, and describe changes.

## License

MIT
