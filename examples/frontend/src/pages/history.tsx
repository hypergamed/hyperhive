import { useState, useEffect, useCallback } from "react";
import { api } from "../api/client";
import { useDroneContext } from "../context/drone-context";
import type { HistoryItem, HistoryItemType } from "../api/types";
import { HistoryLogTable, HistoryFilters, HistoryPagination } from "../components/history";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";

const PAGE_SIZE = 50;

export function History() {
  const { drones } = useDroneContext();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters - default to excluding user messages
  const [types, setTypes] = useState<HistoryItemType[]>(["assistant", "tool"]);
  const [droneIds, setDroneIds] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  const fetchHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await api.getAllHistory({
        ...(types.length > 0 && { types }),
        ...(droneIds.length > 0 && { droneIds }),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
        sortOrder: "desc",
      });
      setItems(result.items);
      setTotal(result.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch history");
    } finally {
      setLoading(false);
    }
  }, [types, droneIds, page]);

  // Fetch on mount and when filters/page change
  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  // Poll every 5 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      void fetchHistory();
    }, 5000);
    return () => {
      clearInterval(interval);
    };
  }, [fetchHistory]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [types, droneIds]);

  const availableDroneIds = drones.map((d) => d.id);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-7xl mx-auto p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-text-primary mb-1">History Log</h1>
            <p className="text-text-secondary">View all activity across your drones</p>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              void fetchHistory();
            }}
            loading={loading}
          >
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
        </div>

        {/* Filters */}
        <div className="bg-bg-surface border border-border rounded-lg p-4 mb-4">
          <HistoryFilters
            types={types}
            onTypesChange={setTypes}
            droneIds={droneIds}
            availableDroneIds={availableDroneIds}
            onDroneIdsChange={setDroneIds}
          />
        </div>

        {/* Error state */}
        {error !== null && (
          <div className="bg-error/10 border border-error/30 rounded-lg p-4 mb-4 text-error">
            {error}
          </div>
        )}

        {/* Loading state (initial) */}
        {loading && items.length === 0 && (
          <div className="flex items-center justify-center h-64">
            <Spinner size="lg" />
          </div>
        )}

        {/* Empty state */}
        {!loading && items.length === 0 && error === null && (
          <div className="flex flex-col items-center justify-center h-64 text-center">
            <div className="text-text-muted mb-4">
              <svg
                className="w-16 h-16 mx-auto"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
                />
              </svg>
            </div>
            <h3 className="text-lg font-medium text-text-primary mb-2">No history yet</h3>
            <p className="text-text-secondary">
              Activity will appear here as drones process prompts
            </p>
          </div>
        )}

        {/* Table */}
        {items.length > 0 && (
          <>
            <HistoryLogTable items={items} loading={loading} />
            <HistoryPagination
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              onPageChange={setPage}
            />
          </>
        )}
      </div>
    </div>
  );
}
