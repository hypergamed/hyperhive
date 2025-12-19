import { DroneList } from "../components/drone/drone-list";
import { useDroneContext } from "../context/drone-context";
import { Button } from "../components/ui/button";

export function Dashboard() {
  const { setShowCreateModal, refreshDrones, loading } = useDroneContext();

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold text-text-primary mb-1">Dashboard</h1>
            <p className="text-text-secondary">Manage your drones and start new conversations</p>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" onClick={() => void refreshDrones()} loading={loading}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              Refresh
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setShowCreateModal(true);
              }}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
              New Drone
            </Button>
          </div>
        </div>

        {/* Drone List */}
        <DroneList />
      </div>
    </div>
  );
}
