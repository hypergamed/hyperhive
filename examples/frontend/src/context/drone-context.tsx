import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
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
  };

  return <DroneContext.Provider value={value}>{children}</DroneContext.Provider>;
}
