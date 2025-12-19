import type { HistoryItemType } from "../../api/types";
import { truncate } from "../../utils/format";

interface HistoryFiltersProps {
  types: HistoryItemType[];
  onTypesChange: (types: HistoryItemType[]) => void;
  droneIds: string[];
  availableDroneIds: string[];
  onDroneIdsChange: (droneIds: string[]) => void;
}

const allTypes: HistoryItemType[] = ["user", "assistant", "tool"];

export function HistoryFilters({
  types,
  onTypesChange,
  droneIds,
  availableDroneIds,
  onDroneIdsChange,
}: HistoryFiltersProps) {
  const toggleType = (type: HistoryItemType) => {
    if (types.includes(type)) {
      onTypesChange(types.filter((t) => t !== type));
    } else {
      onTypesChange([...types, type]);
    }
  };

  return (
    <div className="flex items-center gap-4 flex-wrap">
      {/* Type filters */}
      <div className="flex items-center gap-2">
        <span className="text-xs text-text-muted uppercase">Types:</span>
        {allTypes.map((type) => (
          <button
            key={type}
            onClick={() => {
              toggleType(type);
            }}
            className={`px-2 py-1 text-xs rounded-full border transition-colors ${
              types.includes(type)
                ? "bg-neon-cyan/10 border-neon-cyan/50 text-neon-cyan"
                : "bg-bg-elevated border-border text-text-muted hover:border-text-muted"
            }`}
          >
            {type}
          </button>
        ))}
      </div>

      {/* Drone filter dropdown */}
      {availableDroneIds.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-text-muted uppercase">Drone:</span>
          <select
            value={droneIds.length === 0 ? "all" : droneIds[0]}
            onChange={(e) => {
              const value = e.target.value;
              onDroneIdsChange(value === "all" ? [] : [value]);
            }}
            className="bg-bg-elevated border border-border rounded px-2 py-1 text-sm text-text-primary focus:outline-none focus:border-neon-cyan/50"
          >
            <option value="all">All Drones</option>
            {availableDroneIds.map((id) => (
              <option key={id} value={id}>
                {truncate(id, 12)}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
