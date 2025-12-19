import { useState, useCallback, useEffect } from "react";
import { api, ApiError } from "../api/client";
import type { DroneInfo, CreateDroneBody } from "../api/types";

export interface UseDroneResult {
  drone: DroneInfo | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  retire: () => Promise<void>;
}

export function useDrone(droneId: string): UseDroneResult {
  const [drone, setDrone] = useState<DroneInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getDrone(droneId);
      setDrone(data);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 404) {
        setError("Drone not found");
      } else {
        setError(err instanceof Error ? err.message : "Failed to fetch drone");
      }
      setDrone(null);
    } finally {
      setLoading(false);
    }
  }, [droneId]);

  const retire = useCallback(async () => {
    await api.retireDrone(droneId);
    setDrone(null);
  }, [droneId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { drone, loading, error, refresh, retire };
}

export interface UseCreateDroneResult {
  create: (body: CreateDroneBody) => Promise<DroneInfo>;
  loading: boolean;
  error: string | null;
}

export function useCreateDrone(): UseCreateDroneResult {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useCallback(async (body: CreateDroneBody): Promise<DroneInfo> => {
    try {
      setLoading(true);
      setError(null);
      const drone = await api.createDrone(body);
      return drone;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create drone";
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { create, loading, error };
}
