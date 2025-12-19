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
import type { QueuedTask, TaskQueueInfo, EnqueueTaskBody, ListTasksQuery } from "../api/types";

interface QueueContextValue {
  // Task list
  tasks: QueuedTask[];
  loading: boolean;
  error: string | null;

  // Queue stats
  queueInfo: TaskQueueInfo | null;
  infoLoading: boolean;

  // Computed lists
  pendingTasks: QueuedTask[];
  processingTasks: QueuedTask[];
  completedTasks: QueuedTask[];
  failedTasks: QueuedTask[];

  // Actions
  refreshTasks: (options?: ListTasksQuery) => Promise<void>;
  refreshQueueInfo: () => Promise<void>;
  enqueueTask: (body: EnqueueTaskBody) => Promise<QueuedTask>;
  cancelTask: (taskId: string) => Promise<void>;
  getTask: (id: string) => QueuedTask | undefined;

  // Filtering
  filterHiveId: string | null;
  setFilterHiveId: (id: string | null) => void;

  // Modal state
  showEnqueueModal: boolean;
  setShowEnqueueModal: (show: boolean) => void;
}

const QueueContext = createContext<QueueContextValue | null>(null);

export function useQueueContext(): QueueContextValue {
  const context = useContext(QueueContext);
  if (!context) {
    throw new Error("useQueueContext must be used within a QueueProvider");
  }
  return context;
}

interface QueueProviderProps {
  children: ReactNode;
}

export function QueueProvider({ children }: QueueProviderProps) {
  const [tasks, setTasks] = useState<QueuedTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [queueInfo, setQueueInfo] = useState<TaskQueueInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(true);

  const [filterHiveId, setFilterHiveId] = useState<string | null>(null);
  const [showEnqueueModal, setShowEnqueueModal] = useState(false);

  // Computed task lists by status
  const pendingTasks = useMemo(() => tasks.filter((t) => t.status === "pending"), [tasks]);

  const processingTasks = useMemo(() => tasks.filter((t) => t.status === "processing"), [tasks]);

  const completedTasks = useMemo(() => tasks.filter((t) => t.status === "completed"), [tasks]);

  const failedTasks = useMemo(
    () => tasks.filter((t) => t.status === "failed" || t.status === "cancelled"),
    [tasks]
  );

  const refreshTasks = useCallback(
    async (options?: ListTasksQuery) => {
      try {
        setLoading(true);
        setError(null);
        const queryOptions = options ?? (filterHiveId ? { hiveId: filterHiveId } : undefined);
        const data = await api.listTasks(queryOptions);
        setTasks(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to fetch tasks");
      } finally {
        setLoading(false);
      }
    },
    [filterHiveId]
  );

  const refreshQueueInfo = useCallback(async () => {
    try {
      setInfoLoading(true);
      const data = await api.getQueueInfo();
      setQueueInfo(data);
    } catch (err) {
      console.error("Failed to fetch queue info:", err);
    } finally {
      setInfoLoading(false);
    }
  }, []);

  const enqueueTask = useCallback(
    async (body: EnqueueTaskBody): Promise<QueuedTask> => {
      const task = await api.enqueueTask(body);
      setTasks((prev) => [...prev, task]);
      // Refresh queue info
      void refreshQueueInfo();
      return task;
    },
    [refreshQueueInfo]
  );

  const cancelTask = useCallback(
    async (taskId: string) => {
      await api.cancelTask(taskId);
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: "cancelled" as const } : t))
      );
      // Refresh queue info
      void refreshQueueInfo();
    },
    [refreshQueueInfo]
  );

  const getTask = useCallback(
    (id: string): QueuedTask | undefined => {
      return tasks.find((t) => t.id === id);
    },
    [tasks]
  );

  // Initial load
  useEffect(() => {
    void refreshTasks();
    void refreshQueueInfo();
  }, [refreshTasks, refreshQueueInfo]);

  // Refresh when filter changes
  useEffect(() => {
    void refreshTasks();
  }, [filterHiveId, refreshTasks]);

  // Poll for updates every 5 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      void refreshTasks();
      void refreshQueueInfo();
    }, 5000);
    return () => {
      clearInterval(interval);
    };
  }, [refreshTasks, refreshQueueInfo]);

  const value: QueueContextValue = {
    tasks,
    loading,
    error,
    queueInfo,
    infoLoading,
    pendingTasks,
    processingTasks,
    completedTasks,
    failedTasks,
    refreshTasks,
    refreshQueueInfo,
    enqueueTask,
    cancelTask,
    getTask,
    filterHiveId,
    setFilterHiveId,
    showEnqueueModal,
    setShowEnqueueModal,
  };

  return <QueueContext.Provider value={value}>{children}</QueueContext.Provider>;
}
