import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDroneContext } from "../../context/drone-context";
import { Modal } from "../ui/modal";
import { Button } from "../ui/button";
import { Input, Textarea } from "../ui/input";
import type { Model, PermissionMode, CreateDroneBody } from "../../api/types";

interface FormData {
  cwd: string;
  model: Model;
  permissionMode: PermissionMode;
  systemPrompt: string;
}

const defaultFormData: FormData = {
  cwd: "/tmp",
  model: "sonnet",
  permissionMode: "bypassPermissions",
  systemPrompt: "",
};

export function CreateDroneModal() {
  const navigate = useNavigate();
  const { showCreateModal, setShowCreateModal, createDrone } = useDroneContext();
  const [formData, setFormData] = useState<FormData>(defaultFormData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const body: CreateDroneBody = {
        cwd: formData.cwd,
        model: formData.model,
        permissionMode: formData.permissionMode,
      };
      if (formData.systemPrompt) {
        body.systemPrompt = formData.systemPrompt;
      }
      const drone = await createDrone(body);
      setShowCreateModal(false);
      setFormData(defaultFormData);
      void navigate(`/drone/${drone.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create drone");
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setShowCreateModal(false);
    setError(null);
    setFormData(defaultFormData);
  };

  return (
    <Modal
      isOpen={showCreateModal}
      onClose={handleClose}
      title="Create New Drone"
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={loading} onClick={() => void handleSubmit()}>
            Create Drone
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <div className="p-3 bg-error/10 border border-error/30 rounded-lg text-error text-sm">
            {error}
          </div>
        )}

        <Input
          label="Working Directory"
          placeholder="/path/to/project"
          value={formData.cwd}
          onChange={(e) => {
            setFormData({ ...formData, cwd: e.target.value });
          }}
          required
        />

        <div>
          <label className="mb-1.5 block text-sm font-medium text-text-secondary">Model</label>
          <select
            value={formData.model}
            onChange={(e) => {
              setFormData({ ...formData, model: e.target.value as Model });
            }}
            className="w-full rounded-lg bg-bg-surface border border-border px-4 py-2.5 text-text-primary focus:outline-none focus:border-neon-cyan focus:ring-1 focus:ring-neon-cyan/50"
          >
            <option value="sonnet">Sonnet (Recommended)</option>
            <option value="opus">Opus (Most capable)</option>
            <option value="haiku">Haiku (Fastest)</option>
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-text-secondary">
            Permission Mode
          </label>
          <select
            value={formData.permissionMode}
            onChange={(e) => {
              setFormData({ ...formData, permissionMode: e.target.value as PermissionMode });
            }}
            className="w-full rounded-lg bg-bg-surface border border-border px-4 py-2.5 text-text-primary focus:outline-none focus:border-neon-cyan focus:ring-1 focus:ring-neon-cyan/50"
          >
            <option value="bypassPermissions">Bypass Permissions (Auto-approve all)</option>
            <option value="acceptEdits">Accept Edits (Auto-approve file changes)</option>
            <option value="default">Default (Prompt for permissions)</option>
            <option value="plan">Plan Mode (Analysis only)</option>
          </select>
        </div>

        <Textarea
          label="System Prompt (Optional)"
          placeholder="Custom instructions for the assistant..."
          value={formData.systemPrompt}
          onChange={(e) => {
            setFormData({ ...formData, systemPrompt: e.target.value });
          }}
          rows={3}
        />
      </form>
    </Modal>
  );
}
