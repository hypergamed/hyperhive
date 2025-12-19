import { Drone } from "./drone";
import type {
  ColonyConfig,
  DroneConfig,
  DroneInfo,
  ColonyDefaults,
  ColonyHooks,
  AgentDefinition,
  ColonyEvents,
} from "./types";
import { createTypedEmitter } from "./types";
import type { HistoryStore } from "./history/types";
import { InMemoryHistoryStore } from "./history/in-memory-store";

/**
 * Generates a unique drone ID.
 */
function generateDroneId(): string {
  return `drone_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * AIColony is the central controller for Hyperhive.
 *
 * The AIColony manages all Drones (LLM sessions), handles configuration,
 * and provides the main entry point for the library.
 *
 * @example
 * ```typescript
 * import { AIColony } from '@hyperhive/colony';
 *
 * const colony = new AIColony({
 *   defaults: {
 *     model: 'sonnet',
 *     tools: ['Read', 'Edit', 'Bash'],
 *     permissionMode: 'acceptEdits',
 *   },
 * });
 *
 * const drone = await colony.hatch({
 *   cwd: '/path/to/project',
 * });
 *
 * drone.on('message', (msg) => console.log(msg.content));
 * drone.on('message:partial', (chunk) => process.stdout.write(chunk));
 * await drone.buzz('Fix the bug in auth.ts');
 * ```
 */
export class AIColony extends createTypedEmitter<ColonyEvents>() {
  private _defaults: ColonyDefaults;
  private readonly _agents: Record<string, AgentDefinition>;
  private readonly _hooks: ColonyHooks;
  private readonly _drones = new Map<string, Drone>();
  private readonly _historyStore: HistoryStore;

  constructor(config?: ColonyConfig) {
    super();

    this._defaults = config?.defaults ?? {};
    this._agents = config?.agents ?? {};
    this._hooks = config?.hooks ?? {};
    this._historyStore = config?.historyStore ?? new InMemoryHistoryStore();
  }

  /**
   * Gets the history store used by this colony.
   * Can be used by plugins (e.g., Fastify) to query history directly.
   */
  get historyStore(): HistoryStore {
    return this._historyStore;
  }

  /**
   * Hatches a new Drone (creates a new LLM session).
   *
   * @param config - Drone configuration
   * @returns The newly created Drone
   *
   * @example
   * ```typescript
   * const drone = await colony.hatch({
   *   cwd: '/project',
   *   model: 'opus',
   *   systemPrompt: 'You are a security expert.',
   * });
   * ```
   */
  async hatch(config: DroneConfig): Promise<Drone> {
    // Apply beforeHatch hook if defined
    let finalConfig = config;
    if (this._hooks.beforeHatch) {
      finalConfig = await this._hooks.beforeHatch(config);
    }

    // Merge colony agents with drone agents
    const mergedAgents = {
      ...this._agents,
      ...finalConfig.agents,
    };

    const hasAgents = Object.keys(mergedAgents).length > 0;

    const id = generateDroneId();
    const drone = new Drone(
      id,
      {
        ...finalConfig,
        agents: hasAgents ? mergedAgents : undefined,
      },
      this._defaults,
      this._historyStore
    );

    this._drones.set(id, drone);
    this.emit("drone:hatched", drone);

    // Apply afterHatch hook if defined
    if (this._hooks.afterHatch) {
      await this._hooks.afterHatch(drone);
    }

    return drone;
  }

  /**
   * Recalls (resumes) an existing session by SDK session ID.
   *
   * Creates a new Drone that will resume the previous session
   * when buzz() is called.
   *
   * @param sessionId - The SDK session ID to resume
   * @param config - Drone configuration (cwd is required)
   * @returns A new Drone configured to resume the session
   *
   * @example
   * ```typescript
   * // Save the session ID somewhere
   * const sessionId = drone.sessionId;
   *
   * // Later, resume the session
   * const resumed = await colony.recall(sessionId, { cwd: '/project' });
   * await resumed.buzz('Continue from where we left off');
   * ```
   */
  async recall(sessionId: string, config: DroneConfig): Promise<Drone> {
    // Apply beforeHatch hook if defined
    let finalConfig = config;
    if (this._hooks.beforeHatch) {
      finalConfig = await this._hooks.beforeHatch(config);
    }

    // Merge colony agents with drone agents
    const mergedAgents = {
      ...this._agents,
      ...finalConfig.agents,
    };

    const hasAgents = Object.keys(mergedAgents).length > 0;

    const id = generateDroneId();
    const drone = new Drone(
      id,
      {
        ...finalConfig,
        agents: hasAgents ? mergedAgents : undefined,
      },
      this._defaults,
      this._historyStore
    );

    // Set the session ID so the drone resumes on first buzz
    drone._setSessionIdForResume(sessionId);

    this._drones.set(id, drone);
    this.emit("drone:hatched", drone);

    // Apply afterHatch hook if defined
    if (this._hooks.afterHatch) {
      await this._hooks.afterHatch(drone);
    }

    return drone;
  }

  /**
   * Gets a Drone by its internal ID.
   *
   * @param droneId - The internal drone ID (not session ID)
   * @returns The Drone if found, undefined otherwise
   */
  getDrone(droneId: string): Drone | undefined {
    return this._drones.get(droneId);
  }

  /**
   * Retires a Drone and removes it from tracking.
   * Also deletes the drone's history from the history store.
   *
   * @param droneId - Drone ID to retire
   */
  retire(droneId: string): void {
    const drone = this._drones.get(droneId);
    if (drone) {
      drone.retire();
      this._drones.delete(droneId);
      // Delete history (fire and forget)
      void this._historyStore.delete(droneId);
      this.emit("drone:retired", droneId);
    }
  }

  /**
   * Lists all active Drones.
   *
   * @returns Array of drone information
   */
  listDrones(): DroneInfo[] {
    return Array.from(this._drones.values()).map((drone) => ({
      id: drone.id,
      sessionId: drone.sessionId,
      cwd: drone.cwd,
      status: drone.status,
      createdAt: drone.createdAt,
      metadata: drone.metadata,
    }));
  }

  /**
   * Gets the current default configuration.
   *
   * @returns The default configuration applied to all drones
   */
  getDefaults(): ColonyDefaults {
    return { ...this._defaults };
  }

  /**
   * Sets the default configuration.
   *
   * Note: This only affects newly hatched drones, not existing ones.
   *
   * @param defaults - New default configuration
   */
  setDefaults(defaults: ColonyDefaults): void {
    this._defaults = { ...defaults };
  }

  /**
   * Gets all registered custom agents.
   *
   * @returns Record of agent definitions
   */
  getAgents(): Record<string, AgentDefinition> {
    return { ...this._agents };
  }
}
