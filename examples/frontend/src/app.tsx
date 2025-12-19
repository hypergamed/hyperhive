import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { DroneProvider } from "./context/drone-context";
import { MainLayout } from "./components/layout/main-layout";
import { Dashboard } from "./pages/dashboard";
import { Chat } from "./pages/chat";
import { History } from "./pages/history";

export function App() {
  return (
    <BrowserRouter>
      <DroneProvider>
        <MainLayout>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/drone/:id" element={<Chat />} />
            <Route path="/history" element={<History />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </MainLayout>
      </DroneProvider>
    </BrowserRouter>
  );
}
