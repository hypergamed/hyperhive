# @hyperhive/colony

Provider-agnostic LLM Agent SDK wrapper with bee-inspired architecture for managing autonomous AI agents.

## Features

- **V2 Architecture** - Colony → Hive → Cell → Drone hierarchy for scalable agent management
- **Multiple Cell Types** - Git worktree, local directory, SSH (planned), container (planned)
- **Event-Driven API** - Real-time events for messages, tools, and status updates
- **Session Management** - Pause and resume LLM conversations
- **Task Queuing** - Automatic task management when cells are busy
- **Interactive Tools** - Support for tools requiring user input
- **Pluggable Architecture** - Custom implementations for cells, queues, and storage

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Architecture](#architecture)
- [Cell Types](#cell-types)
- [API Reference](#api-reference)
- [Events](#events)
- [Migration from v1](#migration-from-v1)
- [Advanced Topics](#advanced-topics)

## Installation

```bash
pnpm add @hyperhive/colony
```

**Requirements:**

- Node.js 22+
- `ANTHROPIC_API_KEY` environment variable

## Quick Start

```typescript
import { AIColony, GitWorktreeCell, LocalCell } from "@hyperhive/colony";

// 1. Create colony
const colony = new AIColony({
  defaults: {
    model: "sonnet",
    permissionMode: "bypassPermissions",
  },
});

// 2. Create hive (project container)
const hive = colony.createHive({
  name: "My Project",
  repositories: [{ name: "main", path: "/path/to/repo" }],
  cleanupPolicy: "auto",
});

// 3. Add a cell (execution environment)
const cell = new GitWorktreeCell({
  repository: "main",
  newBranch: "feat/new-feature",
});
await hive.addCell(cell);

// 4. Spawn a drone (LLM session)
const drone = hive.spawnDrone({ cellId: cell.id });

// 5. Listen to events
drone.on("message", (msg) => console.log("AI:", msg.content));
drone.on("tool:start", ({ tool }) => console.log(`Running ${tool}...`));

// 6. Send prompts
await drone.buzz("Implement feature X");

// 7. Retire drone (auto-cleanup removes cell)
await hive.retireDrone(drone.id);
```

## Architecture

Hyperhive v2 uses a hierarchical architecture inspired by bee colonies:

```
┌─────────────────────────────────────────────────────────────┐
│                        AIColony                             │
│                    (Central Controller)                     │
└─────────────────────────────────────────────────────────────┘
                              │
                    ┌─────────┴─────────┐
                    ▼                   ▼
         ┌───────────────┐    ┌───────────────┐
         │   Hive 1      │    │   Hive 2      │
         │  (Project)    │    │  (Project)    │
         └───────────────┘    └───────────────┘
                │                      │
        ┌───────┴───────┐      ┌──────┴──────┐
        ▼               ▼      ▼             ▼
   ┌────────┐      ┌────────┐ ...
   │ Cell 1 │      │ Cell 2 │
   │ (Env)  │      │ (Env)  │
   └────────┘      └────────┘
        │               │
        ▼               ▼
   ┌────────┐      ┌────────┐
   │ Drone  │      │ Drone  │
   │ (LLM)  │      │ (LLM)  │
   └────────┘      └────────┘
```

### Core Concepts

| Component    | Description                                   | Example                    |
| ------------ | --------------------------------------------- | -------------------------- |
| **AIColony** | Central controller managing all hives         | One per application        |
| **Hive**     | Project container with repositories and cells | "Backend API", "Frontend"  |
| **Cell**     | Isolated execution environment for a drone    | Git worktree, local folder |
| **Drone**    | LLM session that executes tasks via `buzz()`  | Claude Agent SDK session   |

### AIColony

The central controller that:

- Creates and manages hives
- Provides global configuration defaults
- Manages conversation history
- Coordinates task queues

### Hive

A project container that:

- Manages cells (execution environments)
- Spawns and retires drones
- Enforces cleanup policies
- Groups related repositories

### Cell

An execution environment that:

- Provides isolated working directory
- Can be git worktree, local dir, SSH, or container
- Occupied by one drone at a time
- Lifecycle: pending → creating → idle → occupied → removing

### Drone

An LLM session that:

- Wraps Claude Agent SDK
- Executes in a cell's working directory
- Emits events for messages and tools
- Can be interrupted and resumed

## Cell Types

Cells provide isolated execution environments for drones.

### GitWorktreeCell

Creates a git worktree for isolated branch work. Perfect for parallel development on different branches.

```typescript
import { GitWorktreeCell } from "@hyperhive/colony";

// Create new branch
const cell = new GitWorktreeCell({
  repository: "main",
  newBranch: "feat/user-auth",
  baseBranch: "main",
});

// Or checkout existing branch
const cell = new GitWorktreeCell({
  repository: "main",
  branch: "develop",
});

await hive.addCell(cell);
```

### LocalCell

Uses an existing local directory. Simplest cell type with minimal setup.

```typescript
import { LocalCell } from "@hyperhive/colony";

const cell = new LocalCell({
  path: "/path/to/project",
});

await hive.addCell(cell);
```

### SshCell (Planned)

Execute drones on remote machines via SSH.

```typescript
// Future API
const cell = new SshCell({
  host: "worker.example.com",
  user: "deploy",
  keyPath: "~/.ssh/id_rsa",
  workingDirectory: "/opt/project",
});
```

### ContainerCell (Planned)

Run drones in Docker containers for maximum isolation.

```typescript
// Future API
const cell = new ContainerCell({
  image: "node:22",
  workingDirectory: "/workspace",
  volumes: [{ host: "./src", container: "/workspace/src" }],
});
```

### Cleanup Policies

Cleanup policies control when cells are removed after drone retirement:

| Policy       | Behavior                                |
| ------------ | --------------------------------------- |
| `auto`       | Always clean up when drone retires      |
| `manual`     | Never auto-clean (must remove manually) |
| `on-success` | Clean up only on successful completion  |
| `on-error`   | Clean up only on error                  |

## API Reference

### AIColony

Central controller for managing hives.

```typescript
class AIColony {
  // Hive management
  createHive(config: HiveConfigV2): Hive;
  getHiveV2(hiveId: string): Hive | undefined;
  listHivesV2(): Hive[];
  removeHiveV2(hiveId: string): Promise<void>;

  // Configuration
  getDefaults(): ColonyDefaults | undefined;
  setDefaults(defaults: ColonyDefaults): void;
}
```

**Example:**

```typescript
const colony = new AIColony({
  defaults: {
    model: "sonnet",
    permissionMode: "bypassPermissions",
  },
});

const hive = colony.createHive({
  name: "My Project",
  repositories: [{ name: "main", path: "/path/to/repo" }],
  cleanupPolicy: "auto",
});
```

### Hive

Project container managing cells and drones.

```typescript
class Hive {
  readonly id: string;
  readonly name: string;
  readonly repositories: readonly HiveRepository[];
  readonly cleanupPolicy: CellCleanupPolicy;

  // Cell management
  addCell(cell: Cell): Promise<void>;
  removeCell(cellId: string): Promise<void>;
  getCell(cellId: string): Cell | undefined;
  listCells(): CellInfo[];

  // Drone management
  spawnDrone(config: DroneSpawnConfig): Drone;
  retireDrone(droneId: string, success?: boolean): Promise<void>;
  getDrone(droneId: string): Drone | undefined;
  listDrones(): DroneInfo[];

  // Info
  getInfo(): HiveInfo;
}
```

**Example:**

```typescript
// Add cells
const cell1 = new GitWorktreeCell({ repository: "main", newBranch: "feat/auth" });
const cell2 = new LocalCell({ path: "/tmp/test" });

await hive.addCell(cell1);
await hive.addCell(cell2);

// Spawn drones
const drone1 = hive.spawnDrone({ cellId: cell1.id });
const drone2 = hive.spawnDrone({ cellId: cell2.id });

// List resources
console.log(hive.listCells()); // [cell1, cell2]
console.log(hive.listDrones()); // [drone1, drone2]

// Retire
await hive.retireDrone(drone1.id); // Cleanup based on policy
```

### Drone

LLM session that executes tasks.

```typescript
class Drone extends EventEmitter {
  readonly id: string;
  readonly sessionId: string | undefined;
  readonly cwd: string;
  readonly status: DroneStatus;
  readonly hiveId: string | undefined;
  readonly cellId: string | undefined;

  buzz(prompt: string): Promise<void>;
  interrupt(): void;
  retire(): void;

  getMessages(options?: { limit?: number; offset?: number }): AssistantMessage[];
  getLastMessage(): AssistantMessage | undefined;
  clearMessages(): void;
}
```

**Example:**

```typescript
const drone = hive.spawnDrone({ cellId: cell.id });

drone.on("message", (msg) => console.log("AI:", msg.content));
drone.on("tool:start", ({ tool }) => console.log(`Running ${tool}...`));
drone.on("complete", ({ success, durationMs }) => {
  console.log(`Completed in ${durationMs}ms`);
});

await drone.buzz("Implement user authentication");
await drone.buzz("Add unit tests");

const messages = drone.getMessages();
console.log(`Conversation has ${messages.length} messages`);
```

### Cell Interface

All cell types implement this interface.

```typescript
interface Cell {
  readonly id: string;
  readonly type: CellType;
  readonly status: CellStatus;
  readonly hiveId: string | undefined;
  readonly droneId: string | undefined;

  // Lifecycle
  attach(context: HiveContext): Promise<void>;
  detach(): Promise<void>;

  // Occupancy
  occupy(droneId: string): void;
  release(): void;
  isOccupied(): boolean;
  isIdle(): boolean;
  isAttached(): boolean;

  // Operations
  getWorkingDirectory(): string;
  executeCommand(cmd: string, options?: ExecOptions): Promise<CommandResult>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  listFiles(pattern: string): Promise<string[]>;
  fileExists(path: string): Promise<boolean>;

  // Info
  getInfo(): CellInfo;
}
```

## Events

### Colony Events

```typescript
colony.on("hive:created", (hive: HiveInfo) => {});
colony.on("hive:removed", (hiveId: string) => {});
```

### Hive Events

```typescript
hive.on("cell:added", (cell: CellInfo) => {});
hive.on("cell:removed", (cellId: string) => {});
hive.on("drone:spawned", (drone: DroneInfo) => {});
hive.on("drone:retired", (droneId: string) => {});
hive.on("error", (error: Error) => {});
```

### Drone Events

```typescript
drone.on("message", (msg: AssistantMessage) => {});
drone.on("message:partial", (chunk: string) => {});
drone.on("tool:start", (event: ToolStartEvent) => {});
drone.on("tool:end", (event: ToolEndEvent) => {});
drone.on("tool:input", (event: ToolInputEvent) => {});
drone.on("status", (status: DroneStatus) => {});
drone.on("complete", (event: CompleteEvent) => {});
drone.on("error", (error: Error) => {});
```

### Cell Events

```typescript
cell.on("status", (status: CellStatus, previousStatus: CellStatus) => {});
cell.on("occupied", (droneId: string) => {});
cell.on("released", (droneId: string) => {});
cell.on("error", (error: Error) => {});
```

## Migration from v1

The v2 architecture introduces breaking changes. Here's how to migrate:

### Hive Registration

**v1:**

```typescript
const hive = colony.registerHive({
  id: "my-project",
  repositories: [{ name: "main", path: "/path/to/repo" }],
});
```

**v2:**

```typescript
const hive = colony.createHive({
  name: "My Project",
  repositories: [{ name: "main", path: "/path/to/repo" }],
});
```

### Worktree → Cell

**v1:**

```typescript
const worktree = await colony.createWorktree("my-project", {
  repositoryName: "main",
  newBranch: "feat/auth",
});

const drone = await colony.hatch({
  cwd: worktree.path,
  hiveId: "my-project",
  worktreeId: worktree.id,
});
```

**v2:**

```typescript
const cell = new GitWorktreeCell({
  repository: "main",
  newBranch: "feat/auth",
});
await hive.addCell(cell);

const drone = hive.spawnDrone({ cellId: cell.id });
```

### Retirement

**v1:**

```typescript
colony.retire(drone.id);
```

**v2:**

```typescript
await hive.retireDrone(drone.id);
```

### Key Changes

| v1                 | v2                   | Notes                   |
| ------------------ | -------------------- | ----------------------- |
| `registerHive()`   | `createHive()`       | Returns Hive instance   |
| `createWorktree()` | `hive.addCell()`     | Cell-based abstraction  |
| `worktreeId`       | `cellId`             | Cells replace worktrees |
| `colony.hatch()`   | `hive.spawnDrone()`  | Drones managed by hive  |
| `colony.retire()`  | `hive.retireDrone()` | Cleanup handled by hive |

## Advanced Topics

### Multiple Cells per Hive

Run parallel drones in different environments:

```typescript
const hive = colony.createHive({
  name: "Backend",
  repositories: [{ name: "main", path: "/path/to/backend" }],
});

// Cell 1: New feature branch
const cell1 = new GitWorktreeCell({
  repository: "main",
  newBranch: "feat/auth",
});
await hive.addCell(cell1);

// Cell 2: Bug fix branch
const cell2 = new GitWorktreeCell({
  repository: "main",
  newBranch: "fix/login-bug",
});
await hive.addCell(cell2);

// Spawn drones in parallel
const drone1 = hive.spawnDrone({ cellId: cell1.id });
const drone2 = hive.spawnDrone({ cellId: cell2.id });

await Promise.all([drone1.buzz("Implement OAuth"), drone2.buzz("Fix login validation")]);
```

### Interactive Tools

Handle tools that require user input:

```typescript
drone.on("tool:input", (event) => {
  console.log(`Tool ${event.tool} needs input:`, event.input);

  if (event.tool === "AskUserQuestion") {
    event.respond({
      answers: { "Proceed with changes?": "Yes" },
    });
  }
});
```

### Custom System Prompts

```typescript
const drone = hive.spawnDrone({
  cellId: cell.id,
  systemPrompt: "You are a senior backend engineer specializing in Node.js and TypeScript.",
  model: "opus",
});
```

### History Management

```typescript
// Get conversation history
const messages = drone.getMessages();
console.log(`${messages.length} messages in conversation`);

// Get last message
const lastMsg = drone.getLastMessage();
if (lastMsg) {
  console.log("Last AI response:", lastMsg.content);
}

// Clear history (start fresh)
drone.clearMessages();
```

### Error Handling

```typescript
hive.on("error", (error) => {
  console.error("Hive error:", error);
});

drone.on("error", (error) => {
  console.error("Drone error:", error);
  // Optionally retire failed drone
  hive.retireDrone(drone.id, false); // false = failure
});
```

### Cleanup Strategies

```typescript
// Auto cleanup - always remove cells after retirement
const hive = colony.createHive({
  name: "Quick Tasks",
  repositories: [{ name: "main", path: "/path/to/repo" }],
  cleanupPolicy: "auto",
});

// Manual cleanup - keep cells for reuse
const hive = colony.createHive({
  name: "Long Running",
  repositories: [{ name: "main", path: "/path/to/repo" }],
  cleanupPolicy: "manual",
});

// Later, manually remove cells
await hive.removeCell(cellId);
```

## License

MIT
