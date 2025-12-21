# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Hyperhive is a provider-agnostic LLM Agent SDK wrapper library. It uses bee-inspired naming conventions:

- **AIColony**: Organization/workspace level controller
- **Hive**: Project-level manager that coordinates cells and drones
- **Cell**: Execution environment (git-worktree, ssh, container, local)
- **Drone**: Autonomous agent (LLM session) that executes tasks in a cell
- **buzz()**: Method to send prompts to the LLM

## Common Commands

```bash
# Install dependencies
pnpm install

# Build all packages
pnpm build

# Run all tests
pnpm test

# Run tests in watch mode
pnpm test:watch

# Run tests with coverage
pnpm test:coverage

# Lint all packages
pnpm lint

# Fix linting issues
pnpm lint:fix

# Format code
pnpm format

# Type check all packages
pnpm typecheck

# Run single package test (from root)
pnpm --filter @hyperhive/colony test

# Run single test file
pnpm --filter @hyperhive/colony test tests/drone.test.ts
```

## Monorepo Structure

- `packages/colony/` - Core library (`@hyperhive/colony`) - wraps Claude Agent SDK
- `packages/plugins/fastify/` - Fastify plugin (`@hyperhive/plugin-fastify`)
- `packages/configs/eslint/` - Shared ESLint config (`@hyperhive/config-eslint`)
- `packages/configs/typescript/` - Shared TypeScript config (`@hyperhive/config-typescript`)

Uses pnpm workspaces with Turborepo for build orchestration. Shared dependencies are managed via `pnpm-workspace.yaml` catalog.

## Architecture

### V2 Architecture (Current)

The v2 architecture introduces a hierarchical structure: Colony → Hive → Cell → Drone

```typescript
// Create colony (organization/workspace level)
const colony = new AIColony({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Create hive (project level)
const hive = colony.createHive({
  name: "my-project",
  repositories: [{ name: "main", url: "https://github.com/org/repo" }],
});

// Create and add cell (execution environment)
const cell = new GitWorktreeCell({
  repository: "main",
  branch: "feature-branch",
  path: "/workspace/cells/feature-branch",
});
await hive.addCell(cell);

// Spawn drone (LLM session)
const drone = hive.spawnDrone({
  cellId: cell.id,
  model: "claude-opus-4",
});

// Execute tasks
await drone.buzz("Implement feature X");

// Retire drone when done
drone.retire();
```

### Colony Package (`packages/colony/src/`)

- `colony.ts` - **AIColony** class: organization-level controller, creates hives
- `hive.ts` - **Hive** class: project-level manager, manages cells and spawns drones
- `cells/` - Cell implementations (GitWorktreeCell, LocalCell, SSHCell, ContainerCell)
- `drone.ts` - **Drone** class: LLM session bound to a cell, processes prompts via `buzz()`, has `retire()` method
- `types.ts` - All TypeScript types/interfaces for config, events, and messages
- `sdk-adapters/claude-agent-sdk-adapter.ts` - Abstraction over Claude Agent SDK with `setGlobalSdkQuery()` for testing
- `index.ts` - Public exports only

### Event-Driven API

**Hive events:**

```typescript
hive.on("cell:added", ({ cell }) => {
  /* cell added to hive */
});
hive.on("cell:removed", ({ cellId }) => {
  /* cell removed from hive */
});
hive.on("drone:spawned", ({ drone }) => {
  /* drone spawned */
});
hive.on("drone:retired", ({ droneId }) => {
  /* drone retired */
});
```

**Drone events:**

```typescript
drone.on("message", (msg) => {
  /* complete message */
});
drone.on("message:partial", (chunk) => {
  /* streaming chunk */
});
drone.on("tool:start", ({ id, tool, input }) => {
  /* tool execution started */
});
drone.on("tool:end", ({ id, tool, result, isError, durationMs }) => {
  /* tool completed */
});
drone.on("complete", ({ success, usage, durationMs }) => {
  /* buzz finished */
});
drone.on("retired", () => {
  /* drone has been retired */
});
```

### V1 APIs (Deprecated)

The v1 APIs (`colony.registerHive()`, `colony.createWorktree()`, `hive.hatch()`) are deprecated. Use v2 architecture with `colony.createHive()`, cell creation, and `hive.spawnDrone()` instead.

### Testing

Tests use Vitest with mock SDK responses via `createMockSdkQuery()` and `setGlobalSdkQuery()`. See `packages/colony/tests/drone.test.ts` for examples of mocking SDK responses including streaming, tool use, and error scenarios.

## Code Style

- Strict TypeScript with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`
- ESLint with `typescript-eslint` strict + stylistic configs
- Uses Prettier for formatting
- Conventional commits: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`

## Linear Project Management

This repository is tracked in Linear under:

- **Project**: Hyperhive OSL
- **Team**: Hypergamed

When working with Linear issues for this repository, always filter by and create issues within the "Hyperhive OSL" project in the Hypergamed team.
