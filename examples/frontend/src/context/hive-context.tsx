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
import type { HiveInfo, WorktreeInfo, RegisterHiveBody, CreateWorktreeBody } from "../api/types";

interface HiveContextValue {
  hives: HiveInfo[];
  loading: boolean;
  error: string | null;

  // Current selection
  currentHiveId: string | null;
  setCurrentHiveId: (id: string | null) => void;
  currentHive: HiveInfo | undefined;

  // Worktrees for current hive
  worktrees: WorktreeInfo[];
  worktreesLoading: boolean;

  // Computed lists
  worktreesAwaitingInput: WorktreeInfo[];

  // Actions
  refreshHives: () => Promise<void>;
  refreshWorktrees: () => Promise<void>;
  registerHive: (body: RegisterHiveBody) => Promise<HiveInfo>;
  removeHive: (id: string) => Promise<void>;
  createWorktree: (hiveId: string, body: CreateWorktreeBody) => Promise<WorktreeInfo>;
  removeWorktree: (hiveId: string, worktreeId: string) => Promise<void>;
  getHive: (id: string) => HiveInfo | undefined;
  getWorktree: (id: string) => WorktreeInfo | undefined;

  // Modals
  showRegisterModal: boolean;
  setShowRegisterModal: (show: boolean) => void;
  showCreateWorktreeModal: boolean;
  setShowCreateWorktreeModal: (show: boolean) => void;
}

const HiveContext = createContext<HiveContextValue | null>(null);

export function useHiveContext(): HiveContextValue {
  const context = useContext(HiveContext);
  if (!context) {
    throw new Error("useHiveContext must be used within a HiveProvider");
  }
  return context;
}

interface HiveProviderProps {
  children: ReactNode;
}

export function HiveProvider({ children }: HiveProviderProps) {
  const [hives, setHives] = useState<HiveInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentHiveId, setCurrentHiveId] = useState<string | null>(null);

  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [worktreesLoading, setWorktreesLoading] = useState(false);

  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showCreateWorktreeModal, setShowCreateWorktreeModal] = useState(false);

  // Get current hive
  const currentHive = useMemo(
    () => hives.find((h) => h.id === currentHiveId),
    [hives, currentHiveId]
  );

  // Computed: worktrees with awaiting input drones (sorted to top)
  const worktreesAwaitingInput = useMemo(() => {
    // Filter worktrees that have a drone in awaiting state
    // Note: We'll need the drone status from DroneContext or extend WorktreeInfo
    // For now, return worktrees that are in-use (assumption: awaiting tracked via drone)
    return worktrees.filter((w) => w.status === "in-use" && w.droneId);
  }, [worktrees]);

  const refreshHives = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.listHives();
      setHives(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch hives");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshWorktrees = useCallback(async () => {
    if (!currentHiveId) {
      setWorktrees([]);
      return;
    }

    try {
      setWorktreesLoading(true);
      const data = await api.getWorktrees(currentHiveId);
      setWorktrees(data);
    } catch (err) {
      console.error("Failed to fetch worktrees:", err);
    } finally {
      setWorktreesLoading(false);
    }
  }, [currentHiveId]);

  const registerHive = useCallback(async (body: RegisterHiveBody): Promise<HiveInfo> => {
    const hive = await api.registerHive(body);
    setHives((prev) => [...prev, hive]);
    return hive;
  }, []);

  const removeHive = useCallback(
    async (id: string) => {
      await api.removeHive(id);
      setHives((prev) => prev.filter((h) => h.id !== id));
      if (currentHiveId === id) {
        setCurrentHiveId(null);
      }
    },
    [currentHiveId]
  );

  const createWorktree = useCallback(
    async (hiveId: string, body: CreateWorktreeBody): Promise<WorktreeInfo> => {
      const worktree = await api.createWorktree(hiveId, body);
      // Refresh worktrees if we're on the current hive
      if (hiveId === currentHiveId) {
        setWorktrees((prev) => [...prev, worktree]);
      }
      return worktree;
    },
    [currentHiveId]
  );

  const removeWorktree = useCallback(
    async (hiveId: string, worktreeId: string) => {
      await api.removeWorktree(hiveId, worktreeId);
      if (hiveId === currentHiveId) {
        setWorktrees((prev) => prev.filter((w) => w.id !== worktreeId));
      }
    },
    [currentHiveId]
  );

  const getHive = useCallback(
    (id: string): HiveInfo | undefined => {
      return hives.find((h) => h.id === id);
    },
    [hives]
  );

  const getWorktree = useCallback(
    (id: string): WorktreeInfo | undefined => {
      return worktrees.find((w) => w.id === id);
    },
    [worktrees]
  );

  // Initial load
  useEffect(() => {
    void refreshHives();
  }, [refreshHives]);

  // Refresh worktrees when current hive changes
  useEffect(() => {
    void refreshWorktrees();
  }, [refreshWorktrees]);

  // Poll for updates every 10 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      void refreshHives();
      if (currentHiveId) {
        void refreshWorktrees();
      }
    }, 10000);
    return () => {
      clearInterval(interval);
    };
  }, [refreshHives, refreshWorktrees, currentHiveId]);

  const value: HiveContextValue = {
    hives,
    loading,
    error,
    currentHiveId,
    setCurrentHiveId,
    currentHive,
    worktrees,
    worktreesLoading,
    worktreesAwaitingInput,
    refreshHives,
    refreshWorktrees,
    registerHive,
    removeHive,
    createWorktree,
    removeWorktree,
    getHive,
    getWorktree,
    showRegisterModal,
    setShowRegisterModal,
    showCreateWorktreeModal,
    setShowCreateWorktreeModal,
  };

  return <HiveContext.Provider value={value}>{children}</HiveContext.Provider>;
}
