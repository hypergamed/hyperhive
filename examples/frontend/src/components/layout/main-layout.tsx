import type { ReactNode } from "react";
import { Header } from "./header";
import { TreeSidebar } from "./tree-sidebar";
import { ContextDrawer } from "./context-drawer";
import { StatusBar } from "./status-bar";
import { CreateDroneModal } from "../drone/create-drone-modal";
import { RegisterHiveModal, CreateWorktreeModal } from "../hive";
import { EnqueueTaskModal } from "../queue";
import { useDrawerContext } from "../../context/drawer-context";

interface MainLayoutProps {
  children: ReactNode;
}

export function MainLayout({ children }: MainLayoutProps) {
  const { isOpen: drawerOpen } = useDrawerContext();

  return (
    <div className="flex flex-col h-screen bg-bg-dark">
      {/* Header */}
      <Header />

      {/* Main content area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left sidebar - tree navigation */}
        <TreeSidebar />

        {/* Main content */}
        <main className="flex-1 overflow-hidden bg-bg-dark">{children}</main>

        {/* Right drawer - context details */}
        {drawerOpen && <ContextDrawer />}
      </div>

      {/* Bottom status bar */}
      <StatusBar />

      {/* Modals */}
      <CreateDroneModal />
      <RegisterHiveModal />
      <CreateWorktreeModal />
      <EnqueueTaskModal />
    </div>
  );
}
