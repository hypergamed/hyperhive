# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Hyperhive is a provider-agnostic LLM Agent SDK wrapper library. It uses bee-inspired naming conventions:

- **AIColony**: Central controller that manages all drones
- **Drone**: Autonomous agent (LLM session) that executes tasks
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

### Colony Package (`packages/colony/src/`)

- `colony.ts` - **AIColony** class: main entry point, manages drone lifecycle with `hatch()` (create) and `recall()` (resume session)
- `drone.ts` - **Drone** class: individual LLM session, processes prompts via `buzz()`, emits events (`message`, `message:partial`, `tool:start`, `tool:end`, `status`, `complete`, `error`)
- `types.ts` - All TypeScript types/interfaces for config, events, and messages
- `sdk-adapters/claude-agent-sdk-adapter.ts` - Abstraction over Claude Agent SDK with `setGlobalSdkQuery()` for testing
- `index.ts` - Public exports only

### Event-Driven API

Drones emit events during LLM interactions:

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
```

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
