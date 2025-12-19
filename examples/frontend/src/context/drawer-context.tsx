import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

export type DrawerType = "worktree" | "task" | "drone" | null;

interface DrawerState {
  type: DrawerType;
  id: string | null;
}

interface DrawerContextValue {
  drawerState: DrawerState;
  isOpen: boolean;
  openDrawer: (type: DrawerType, id: string) => void;
  closeDrawer: () => void;
  toggleDrawer: (type: DrawerType, id: string) => void;
}

const DrawerContext = createContext<DrawerContextValue | null>(null);

export function useDrawerContext(): DrawerContextValue {
  const context = useContext(DrawerContext);
  if (!context) {
    throw new Error("useDrawerContext must be used within a DrawerProvider");
  }
  return context;
}

interface DrawerProviderProps {
  children: ReactNode;
}

export function DrawerProvider({ children }: DrawerProviderProps) {
  const [drawerState, setDrawerState] = useState<DrawerState>({
    type: null,
    id: null,
  });

  const isOpen = drawerState.type !== null && drawerState.id !== null;

  const openDrawer = useCallback((type: DrawerType, id: string) => {
    setDrawerState({ type, id });
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerState({ type: null, id: null });
  }, []);

  const toggleDrawer = useCallback((type: DrawerType, id: string) => {
    setDrawerState((prev) => {
      if (prev.type === type && prev.id === id) {
        return { type: null, id: null };
      }
      return { type, id };
    });
  }, []);

  const value: DrawerContextValue = {
    drawerState,
    isOpen,
    openDrawer,
    closeDrawer,
    toggleDrawer,
  };

  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>;
}
