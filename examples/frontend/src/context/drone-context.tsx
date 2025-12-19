import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode,
} from "react";
import { api } from "../api/client";
import type { DroneInfo, CreateDroneBody } from "../api/types";

interface DroneContextValue {
  drones: DroneInfo[];
  loading: boolean;
  error: string | null;
  showCreateModal: boolean;
  setShowCreateModal: (show: boolean) => void;
  refreshDrones: () => Promise<void>;
  createDrone: (body: CreateDroneBody) => Promise<DroneInfo>;
  retireDrone: (id: string) => Promise<void>;
  getDrone: (id: string) => DroneInfo | undefined;
  updateDroneStatus: (id: string, updates: Partial<DroneInfo>) => void;

  // Computed lists
  dronesAwaitingInput: DroneInfo[];
  sortedDrones: DroneInfo[];
  awaitingCount: number;
  runningCount: number;
}

const DroneContext = createContext<DroneContextValue | null>(null);

export function useDroneContext(): DroneContextValue {
  const context = useContext(DroneContext);
  if (!context) {
    throw new Error("useDroneContext must be used within a DroneProvider");
  }
  return context;
}

interface DroneProviderProps {
  children: ReactNode;
}

export function DroneProvider({ children }: DroneProviderProps) {
  const [drones, setDrones] = useState<DroneInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Computed: drones awaiting input
  const dronesAwaitingInput = useMemo(
    () => drones.filter((d) => d.status === "awaiting_input"),
    [drones]
  );

  // Computed: sorted drones (awaiting input first, then by status priority)
  const sortedDrones = useMemo(() => {
    const statusPriority: Record<string, number> = {
      awaiting_input: 0,
      thinking: 1,
      tool_running: 2,
      error: 3,
      idle: 4,
    };

    return [...drones].sort((a, b) => {
      const priorityA = statusPriority[a.status] ?? 5;
      const priorityB = statusPriority[b.status] ?? 5;
      if (priorityA !== priorityB) return priorityA - priorityB;
      // Secondary sort by creation date (newest first)
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [drones]);

  // Computed counts
  const awaitingCount = dronesAwaitingInput.length;
  const runningCount = useMemo(
    () => drones.filter((d) => d.status === "thinking" || d.status === "tool_running").length,
    [drones]
  );

  const refreshDrones = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.listDrones();
      setDrones(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch drones");
    } finally {
      setLoading(false);
    }
  }, []);

  const createDrone = useCallback(async (body: CreateDroneBody): Promise<DroneInfo> => {
    const drone = await api.createDrone(body);
    setDrones((prev) => [...prev, drone]);
    return drone;
  }, []);

  const retireDrone = useCallback(async (id: string) => {
    await api.retireDrone(id);
    setDrones((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const getDrone = useCallback(
    (id: string): DroneInfo | undefined => {
      return drones.find((d) => d.id === id);
    },
    [drones]
  );

  const updateDroneStatus = useCallback((id: string, updates: Partial<DroneInfo>) => {
    setDrones((prev) => prev.map((d) => (d.id === id ? { ...d, ...updates } : d)));
  }, []);

  useEffect(() => {
    void refreshDrones();
  }, [refreshDrones]);

  // Poll for updates every 5 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      void refreshDrones();
    }, 5000);
    return () => {
      clearInterval(interval);
    };
  }, [refreshDrones]);

  const value: DroneContextValue = {
    drones,
    loading,
    error,
    showCreateModal,
    setShowCreateModal,
    refreshDrones,
    createDrone,
    retireDrone,
    getDrone,
    updateDroneStatus,
    dronesAwaitingInput,
    sortedDrones,
    awaitingCount,
    runningCount,
  };

  return <DroneContext.Provider value={value}>{children}</DroneContext.Provider>;
}
