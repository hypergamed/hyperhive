import { useParams, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { ChatContainer } from "../components/chat/chat-container";
import { useDroneContext } from "../context/drone-context";
import { Spinner } from "../components/ui/spinner";
import { Button } from "../components/ui/button";

export function Chat() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { drones, loading } = useDroneContext();

  const drone = drones.find((d) => d.id === id);

  useEffect(() => {
    // Redirect to dashboard if drone not found (and we're not loading)
    if (!loading && !drone && id) {
      void navigate("/");
    }
  }, [drone, loading, id, navigate]);

  if (!id) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <p className="text-text-secondary mb-4">No drone selected</p>
          <Button
            variant="primary"
            onClick={() => {
              void navigate("/");
            }}
          >
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (loading && !drone) {
    return (
      <div className="h-full flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!drone) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <div className="text-error mb-4">
            <svg
              className="w-12 h-12 mx-auto"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <p className="text-text-secondary mb-4">Drone not found</p>
          <Button
            variant="primary"
            onClick={() => {
              void navigate("/");
            }}
          >
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  return <ChatContainer droneId={id} />;
}
