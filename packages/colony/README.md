# @hyperhive/colony

A TypeScript library wrapping the Claude Agent SDK with a clean, event-driven API.

## Nomenclature

- **AIColony**: The central controller that manages all LLM sessions
- **Drone**: An autonomous agent - an active LLM session
- **buzz()**: Method to send prompts to the LLM

## Installation

```bash
npm install @hyperhive/colony
# or
pnpm add @hyperhive/colony
# or
yarn add @hyperhive/colony
```

**Note:** This library requires `@anthropic-ai/claude-agent-sdk` as a peer dependency. Authentication is handled via the `ANTHROPIC_API_KEY` environment variable.

## Usage

```typescript
import { AIColony } from "@hyperhive/colony";

// Create the central controller with defaults
const colony = new AIColony({
  defaults: {
    model: "sonnet",
    permissionMode: "bypassPermissions",
  },
});

// Hatch a Drone (create LLM session)
const drone = await colony.hatch({
  cwd: "/path/to/project",
  metadata: { userId: "user-123" },
});

// Listen to events
drone.on("message", (msg) => {
  console.log("Claude:", msg.content);
});

drone.on("message:partial", (chunk) => {
  process.stdout.write(chunk);
});

drone.on("tool:start", ({ tool }) => {
  console.log(`Running ${tool}...`);
});

drone.on("tool:end", ({ tool, durationMs }) => {
  console.log(`${tool} completed in ${durationMs}ms`);
});

drone.on("complete", ({ usage, durationMs }) => {
  console.log(`Tokens: ${usage.inputTokens}/${usage.outputTokens} in ${durationMs}ms`);
});

drone.on("error", (err) => {
  console.error("Error:", err.message);
});

// Send a prompt with buzz()
await drone.buzz("Fix the authentication bug in auth.ts");

// Get conversation history
const messages = drone.getMessages();

// Resume a previous session
const resumed = await colony.recall(drone.sessionId!, {
  cwd: "/path/to/project",
});

// Clean up
colony.retire(drone.id);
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
    interactiveTools?: string[]; // Tools requiring user input
    inputTimeoutMs?: number; // Timeout for interactive tool input
  };
  agents?: Record<string, AgentDefinition>;
  historyStore?: HistoryStore; // Custom history store (default: InMemoryHistoryStore)
  hooks?: {
    beforeHatch?: (config: DroneConfig) => DroneConfig | Promise<DroneConfig>;
    afterHatch?: (drone: Drone) => void | Promise<void>;
    beforeBuzz?: (prompt: string, drone: Drone) => string | Promise<string>;
    afterComplete?: (result: CompleteEvent, drone: Drone) => void | Promise<void>;
  };
}
```

### Drone Options

| Option              | Type                                                          | Default               | Description                                |
| ------------------- | ------------------------------------------------------------- | --------------------- | ------------------------------------------ |
| `cwd`               | `string`                                                      | (required)            | Working directory                          |
| `model`             | `"sonnet" \| "opus" \| "haiku"`                               | `"sonnet"`            | Model tier                                 |
| `tools`             | `string[]`                                                    | `[]`                  | Available tools (empty = all tools)        |
| `permissionMode`    | `"default" \| "acceptEdits" \| "bypassPermissions" \| "plan"` | `"default"`           | Permission mode                            |
| `maxThinkingTokens` | `number`                                                      | `undefined`           | Max tokens for extended thinking           |
| `systemPrompt`      | `string`                                                      | `undefined`           | Custom system prompt                       |
| `agents`            | `Record<string, AgentDefinition>`                             | `undefined`           | Custom agent definitions                   |
| `mcpServers`        | `Record<string, McpServerConfig>`                             | `undefined`           | MCP server configurations                  |
| `shell`             | `string`                                                      | `"/bin/bash"`         | Shell for Bash commands                    |
| `env`               | `Record<string, string>`                                      | `{}`                  | Additional environment variables           |
| `metadata`          | `Record<string, unknown>`                                     | `{}`                  | Custom metadata                            |
| `interactiveTools`  | `string[]`                                                    | `["AskUserQuestion"]` | Tools that require user input              |
| `onToolInput`       | `ToolInputHandler`                                            | `undefined`           | Callback for auto-responding to tool input |
| `inputTimeoutMs`    | `number`                                                      | `undefined`           | Timeout for interactive tool input (ms)    |

### Permission Modes

| Mode                  | Description                                   |
| --------------------- | --------------------------------------------- |
| `"default"`           | Standard permission checks with user prompts  |
| `"acceptEdits"`       | Auto-approve file edits without prompting     |
| `"bypassPermissions"` | Skip all permission checks (use with caution) |
| `"plan"`              | Planning mode - analysis only, no execution   |

### Shell and Environment

The `shell` option defaults to `/bin/bash` to avoid issues with shell aliases that may not work in non-TTY mode (e.g., `ls` aliased to `eza`).

Environment variables are merged in order: `process.env` < `colony.defaults.env` < `drone.env`, with the shell always set from the `shell` option.

```typescript
const colony = new AIColony({
  defaults: {
    shell: "/bin/zsh", // Use zsh instead of bash
    env: { MY_API_KEY: "xxx" },
  },
});

const drone = await colony.hatch({
  cwd: "/project",
  env: { CUSTOM_VAR: "value" }, // Merged with defaults
});
```

### History Store

The library automatically records conversation history (user prompts, assistant messages, and tool executions) using a `HistoryStore`. By default, `InMemoryHistoryStore` is used, but you can provide your own implementation for persistence.

```typescript
import { AIColony, InMemoryHistoryStore } from "@hyperhive/colony";

// Default: uses InMemoryHistoryStore automatically
const colony = new AIColony();

// With custom options
const colony = new AIColony({
  historyStore: new InMemoryHistoryStore({
    maxItemsPerDrone: 1000, // Limit items per drone (optional)
  }),
});

// Access history for a specific drone
const result = await colony.historyStore.getHistory(droneId, {
  types: ["user", "assistant"], // Filter by type (optional)
  limit: 50, // Pagination (optional)
  offset: 0, // Pagination (optional)
});

console.log(result.items); // Array of history items
console.log(result.total); // Total count (before pagination)

// Access history across ALL drones (colony-wide)
const allHistory = await colony.historyStore.getAllHistory({
  types: ["assistant", "tool"], // Filter by type (optional)
  droneIds: ["drone_1", "drone_2"], // Filter by specific drones (optional)
  limit: 100, // Pagination (optional)
  offset: 0, // Pagination (optional)
  sortOrder: "desc", // Sort by timestamp: "asc" or "desc" (default: "desc")
});

console.log(allHistory.items); // Array of history items from all drones
console.log(allHistory.total); // Total count across all drones
```

#### Custom History Store

Implement the `HistoryStore` interface for custom persistence (e.g., Redis, PostgreSQL):

```typescript
import type {
  HistoryStore,
  HistoryItem,
  GetHistoryOptions,
  GetHistoryResult,
} from "@hyperhive/colony";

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

const colony = new AIColony({
  historyStore: new RedisHistoryStore(),
});
```

## Interactive Tools

Interactive tools are tools that pause execution to request user input before continuing. The built-in `AskUserQuestion` tool is always included by default.

### Configuration

```typescript
const colony = new AIColony({
  defaults: {
    interactiveTools: ["AskUserQuestion", "ExitPlanMode"], // Additional interactive tools
    inputTimeoutMs: 60000, // Global timeout (60 seconds)
  },
});

const drone = await colony.hatch({
  cwd: "/project",
  interactiveTools: ["AskUserQuestion"], // Override defaults (built-ins always included)
  inputTimeoutMs: 30000, // Override global timeout
  onToolInput: async (event) => {
    // Optional auto-response callback
    return { answers: { "Question?": "Answer" } };
  },
});
```

### Handling Tool Input

There are two ways to handle interactive tool input:

#### 1. Event Listener (Recommended for UI)

```typescript
drone.on("tool:input", (event) => {
  console.log(`Tool ${event.tool} is requesting input`);
  console.log("Input data:", event.input);

  // For AskUserQuestion, input contains: { questions: [...] }
  if (event.tool === "AskUserQuestion") {
    // Present questions to user via UI
    // When user responds:
    event.respond({ answers: { "Which option?": "Option A" } });
  }
});
```

#### 2. Auto-Response Callback

```typescript
const drone = await colony.hatch({
  cwd: "/project",
  onToolInput: async (event) => {
    // Automatically respond to tool input
    if (event.tool === "AskUserQuestion") {
      return { answers: { "Confirm?": "Yes" } };
    }
    // Return undefined to let event listeners handle it
  },
});
```

### ToolInputEvent Interface

```typescript
interface ToolInputEvent {
  readonly id: string; // Unique event ID
  readonly toolId: string; // SDK tool call ID
  readonly tool: string; // Tool name (e.g., "AskUserQuestion")
  readonly input: Record<string, unknown>; // Tool-specific input data
  readonly timestamp: Date; // When the request was created
  readonly timeoutMs: number | undefined; // Configured timeout
  readonly responded: boolean; // Whether already responded

  respond(result: Record<string, unknown>): void; // Provide response
  skip(reason?: string): void; // Skip without response
}
```

### Skipping and Timeouts

```typescript
drone.on("tool:input", (event) => {
  // Skip the input request
  event.skip("User cancelled");
});

// With timeout configured, input auto-rejects after timeout expires
const drone = await colony.hatch({
  cwd: "/project",
  inputTimeoutMs: 30000, // Auto-reject after 30 seconds
});
```

### Built-in Tools

| Tool              | Description                              | Input Format                                                       |
| ----------------- | ---------------------------------------- | ------------------------------------------------------------------ |
| `AskUserQuestion` | Asks user questions with multiple choice | `{ questions: Array<{ question, header, options, multiSelect }> }` |

### History Tracking

Interactive tool inputs are tracked in the history store with status:

```typescript
type ToolInputStatus = "pending" | "responded" | "skipped" | "timeout";

interface ToolInputItem {
  type: "tool_input";
  id: string;
  droneId: string;
  toolId: string;
  tool: string;
  input: Record<string, unknown>;
  status: ToolInputStatus;
  result?: unknown; // Response data if responded
  durationMs?: number; // Time until response/skip/timeout
  timestamp: Date;
}
```

## Events

### Drone Events

| Event             | Payload            | Description                          |
| ----------------- | ------------------ | ------------------------------------ |
| `message`         | `AssistantMessage` | Complete message from the LLM        |
| `message:partial` | `string`           | Streaming message chunk              |
| `tool:start`      | `ToolStartEvent`   | Tool execution started               |
| `tool:end`        | `ToolEndEvent`     | Tool execution completed             |
| `tool:input`      | `ToolInputEvent`   | Interactive tool requires user input |
| `status`          | `DroneStatus`      | Status changed                       |
| `complete`        | `CompleteEvent`    | Operation completed                  |
| `error`           | `Error`            | Error occurred                       |

### AIColony Events

| Event           | Payload         | Description        |
| --------------- | --------------- | ------------------ |
| `drone:hatched` | `Drone`         | New Drone created  |
| `drone:retired` | `string`        | Drone retired (ID) |
| `error`         | `Error, Drone?` | Error occurred     |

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
  retire(droneId: string): void;
  listDrones(): DroneInfo[];

  // Configuration
  getDefaults(): ColonyDefaults | undefined;
  setDefaults(defaults: ColonyDefaults): void;
  getAgents(): Record<string, AgentDefinition>;
}
```

### Drone

```typescript
class Drone extends EventEmitter {
  // Properties
  readonly id: string;
  readonly sessionId: string | undefined;
  readonly cwd: string;
  readonly status: DroneStatus;
  readonly createdAt: Date;
  readonly metadata: Record<string, unknown>;
  readonly model: Model;

  // Interaction
  buzz(prompt: string): Promise<void>;
  interrupt(): void;
  retire(): void;

  // History
  getMessages(options?: { limit?: number; offset?: number }): AssistantMessage[];
  getLastMessage(): AssistantMessage | undefined;
  clearMessages(): void;
}
```

## Types

```typescript
type Model = "sonnet" | "opus" | "haiku";
type PermissionMode = "default" | "acceptEdits" | "bypassPermissions" | "plan";
type DroneStatus = "idle" | "thinking" | "tool_running" | "awaiting_input" | "error";

interface AssistantMessage {
  id: string;
  role: "assistant";
  content: string;
  timestamp: Date;
}

interface ToolStartEvent {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  timestamp: Date;
}

interface ToolEndEvent {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
  timestamp: Date;
}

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

type ToolInputHandler = (
  event: ToolInputEvent
) => Promise<Record<string, unknown>> | Record<string, unknown> | undefined;

interface CompleteEvent {
  success: boolean;
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
  durationMs: number;
  timestamp: Date;
}
```

### History Types

```typescript
type HistoryItemType = "user" | "assistant" | "tool" | "tool_input";
type ToolExecutionStatus = "running" | "success" | "error";
type ToolInputStatus = "pending" | "responded" | "skipped" | "timeout";

interface UserMessageItem {
  type: "user";
  id: string;
  droneId: string;
  content: string;
  timestamp: Date;
}

interface AssistantMessageItem {
  type: "assistant";
  id: string;
  droneId: string;
  content: string;
  timestamp: Date;
}

interface ToolExecutionItem {
  type: "tool";
  id: string;
  droneId: string;
  tool: string;
  input: Record<string, unknown>;
  status: ToolExecutionStatus;
  result?: unknown;
  durationMs?: number;
  timestamp: Date;
}

interface ToolInputItem {
  type: "tool_input";
  id: string;
  droneId: string;
  toolId: string;
  tool: string;
  input: Record<string, unknown>;
  status: ToolInputStatus;
  result?: unknown;
  durationMs?: number;
  timestamp: Date;
}

type HistoryItem = UserMessageItem | AssistantMessageItem | ToolExecutionItem | ToolInputItem;

interface GetHistoryOptions {
  types?: HistoryItemType[];
  limit?: number;
  offset?: number;
}

interface GetHistoryResult {
  items: HistoryItem[];
  total: number;
}

interface GetAllHistoryOptions {
  types?: HistoryItemType[];
  droneIds?: string[];
  limit?: number;
  offset?: number;
  sortOrder?: "asc" | "desc"; // Default: "desc"
}

interface GetAllHistoryResult {
  items: HistoryItem[];
  total: number;
}

interface HistoryStore {
  append(item: HistoryItem): Promise<void>;
  update(droneId: string, itemId: string, updates: HistoryItemUpdate): Promise<void>;
  getHistory(droneId: string, options?: GetHistoryOptions): Promise<GetHistoryResult>;
  getAllHistory(options?: GetAllHistoryOptions): Promise<GetAllHistoryResult>;
  clear(droneId: string): Promise<void>;
  delete(droneId: string): Promise<void>;
}
```

## Error Handling

The library provides custom error types for better error handling:

```typescript
import { HyperhiveError, DroneError, BuzzError, ToolError, ConfigError } from "@hyperhive/colony";

drone.on("error", (err) => {
  if (err instanceof BuzzError) {
    console.error(`Buzz failed: ${err.message}`);
    console.error(`Drone: ${err.droneId}, Session: ${err.sessionId}`);
  } else if (err instanceof ToolError) {
    console.error(`Tool ${err.toolName} failed: ${err.message}`);
  }
});
```

| Error Class      | Description                             |
| ---------------- | --------------------------------------- |
| `HyperhiveError` | Base error class for all library errors |
| `DroneError`     | Errors related to Drone operations      |
| `BuzzError`      | Errors during buzz() execution          |
| `ToolError`      | Errors during tool execution            |
| `ConfigError`    | Configuration validation errors         |

## License

MIT
