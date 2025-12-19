import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { DroneProvider } from "./context/drone-context";
import { HiveProvider } from "./context/hive-context";
import { QueueProvider } from "./context/queue-context";
import { DrawerProvider } from "./context/drawer-context";
import { MainLayout } from "./components/layout/main-layout";
import { Dashboard } from "./pages/dashboard";
import { Chat } from "./pages/chat";
import { History } from "./pages/history";
import { HivesPage } from "./pages/hives";
import { HiveDetailPage } from "./pages/hive-detail";
import { QueuePage } from "./pages/queue";

export function App() {
  return (
    <BrowserRouter>
      <DroneProvider>
        <HiveProvider>
          <QueueProvider>
            <DrawerProvider>
              <MainLayout>
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/hives" element={<HivesPage />} />
                  <Route path="/hives/:id" element={<HiveDetailPage />} />
                  <Route path="/drone/:id" element={<Chat />} />
                  <Route path="/queue" element={<QueuePage />} />
                  <Route path="/history" element={<History />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </MainLayout>
            </DrawerProvider>
          </QueueProvider>
        </HiveProvider>
      </DroneProvider>
    </BrowserRouter>
  );
}
