/**
 * Cell factory for creating cell instances from configuration.
 */

import type { Cell, CellConfig, GitWorktreeCellConfig } from "./types";
import { GitWorktreeCell } from "./git-worktree-cell";
import { LocalCell } from "./local-cell";

/**
 * Creates a cell instance from configuration.
 *
 * @param config - Cell configuration with type discriminator
 * @returns A new cell instance of the appropriate type
 * @throws Error if cell type is not supported
 *
 * @example
 * ```typescript
 * // Create a git worktree cell
 * const gitCell = createCellFromConfig({
 *   type: "git-worktree",
 *   repository: "my-repo",
 *   branch: "main"
 * });
 *
 * // Create a local cell
 * const localCell = createCellFromConfig({
 *   type: "local",
 *   path: "/path/to/directory"
 * });
 * ```
 */
export function createCellFromConfig(config: CellConfig): Cell {
  switch (config.type) {
    case "git-worktree": {
      // Build config object without undefined values (exactOptionalPropertyTypes compliance)
      const gitConfig: GitWorktreeCellConfig = {
        repository: config.repository,
      };

      if (config.branch !== undefined) {
        gitConfig.branch = config.branch;
      }
      if (config.newBranch !== undefined) {
        gitConfig.newBranch = config.newBranch;
      }
      if (config.baseBranch !== undefined) {
        gitConfig.baseBranch = config.baseBranch;
      }
      if (config.suffix !== undefined) {
        gitConfig.suffix = config.suffix;
      }

      return new GitWorktreeCell(gitConfig);
    }

    case "local": {
      return new LocalCell({
        path: config.path,
      });
    }

    case "ssh":
      throw new Error(
        "SSH cell type is not yet implemented. Please use 'git-worktree' or 'local' cell types."
      );

    case "container":
      throw new Error(
        "Container cell type is not yet implemented. Please use 'git-worktree' or 'local' cell types."
      );

    default: {
      // Exhaustiveness check - TypeScript will error if we miss a case
      const _exhaustiveCheck: never = config;
      throw new Error(`Unknown cell type: ${(_exhaustiveCheck as CellConfig).type}`);
    }
  }
}
