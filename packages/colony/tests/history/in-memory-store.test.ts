import { describe, it, expect, beforeEach } from "vitest";
import { InMemoryHistoryStore } from "../../src/history/in-memory-store";
import type {
  HistoryItem,
  UserMessageItem,
  ToolExecutionItem,
  ToolInputItem,
} from "../../src/history/types";

describe("InMemoryHistoryStore", () => {
  let store: InMemoryHistoryStore;

  beforeEach(() => {
    store = new InMemoryHistoryStore();
  });

  describe("Basic CRUD Operations", () => {
    it("should append and retrieve a history item", async () => {
      const item: UserMessageItem = {
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Hello",
        timestamp: new Date(),
      };

      await store.append(item);

      const result = await store.getHistory("drone-1");
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.items[0]).toEqual(item);
    });

    it("should append multiple items in order", async () => {
      const items: HistoryItem[] = [
        {
          id: "msg-1",
          droneId: "drone-1",
          type: "user",
          content: "First",
          timestamp: new Date(Date.now() - 2000),
        },
        {
          id: "msg-2",
          droneId: "drone-1",
          type: "assistant",
          content: "Second",
          timestamp: new Date(Date.now() - 1000),
        },
        {
          id: "msg-3",
          droneId: "drone-1",
          type: "user",
          content: "Third",
          timestamp: new Date(),
        },
      ];

      for (const item of items) {
        await store.append(item);
      }

      const result = await store.getHistory("drone-1");
      expect(result.items).toHaveLength(3);
      expect(result.items[0]?.id).toBe("msg-1");
      expect(result.items[1]?.id).toBe("msg-2");
      expect(result.items[2]?.id).toBe("msg-3");
    });

    it("should update tool execution status", async () => {
      const item: ToolExecutionItem = {
        id: "tool-1",
        droneId: "drone-1",
        type: "tool",
        tool: "Read",
        input: { file_path: "/test/file.ts" },
        status: "running",
        timestamp: new Date(),
      };

      await store.append(item);
      await store.update("drone-1", "tool-1", {
        status: "success",
        result: "file contents",
        durationMs: 150,
      });

      const result = await store.getHistory("drone-1");
      const updated = result.items[0] as ToolExecutionItem;
      expect(updated.status).toBe("success");
      expect(updated.result).toBe("file contents");
      expect(updated.durationMs).toBe(150);
    });

    it("should update tool input status", async () => {
      const item: ToolInputItem = {
        id: "input-1",
        droneId: "drone-1",
        type: "tool_input",
        toolId: "ask-1",
        tool: "AskUserQuestion",
        input: { question: "What is your name?" },
        status: "pending",
        timestamp: new Date(),
      };

      await store.append(item);
      await store.update("drone-1", "input-1", {
        status: "responded",
        result: { answer: "Claude" },
        durationMs: 5000,
      });

      const result = await store.getHistory("drone-1");
      const updated = result.items[0] as ToolInputItem;
      expect(updated.status).toBe("responded");
      expect(updated.result).toEqual({ answer: "Claude" });
      expect(updated.durationMs).toBe(5000);
    });

    it("should not update non-tool items", async () => {
      const item: UserMessageItem = {
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Hello",
        timestamp: new Date(),
      };

      await store.append(item);
      await store.update("drone-1", "msg-1", {
        status: "success",
        result: "should not update",
      });

      const result = await store.getHistory("drone-1");
      expect(result.items[0]).toEqual(item);
    });

    it("should not fail when updating non-existent item", async () => {
      await expect(
        store.update("drone-1", "non-existent", { status: "success" })
      ).resolves.toBeUndefined();
    });

    it("should not fail when updating item in non-existent drone", async () => {
      await expect(
        store.update("non-existent-drone", "item-1", { status: "success" })
      ).resolves.toBeUndefined();
    });

    it("should clear all history for a drone", async () => {
      const items: HistoryItem[] = [
        {
          id: "msg-1",
          droneId: "drone-1",
          type: "user",
          content: "First",
          timestamp: new Date(),
        },
        {
          id: "msg-2",
          droneId: "drone-1",
          type: "user",
          content: "Second",
          timestamp: new Date(),
        },
      ];

      for (const item of items) {
        await store.append(item);
      }

      await store.clear("drone-1");

      const result = await store.getHistory("drone-1");
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it("should delete all history for a drone", async () => {
      const items: HistoryItem[] = [
        {
          id: "msg-1",
          droneId: "drone-1",
          type: "user",
          content: "First",
          timestamp: new Date(),
        },
        {
          id: "msg-2",
          droneId: "drone-1",
          type: "user",
          content: "Second",
          timestamp: new Date(),
        },
      ];

      for (const item of items) {
        await store.append(item);
      }

      expect(store.getDroneIds()).toContain("drone-1");

      await store.delete("drone-1");

      expect(store.getDroneIds()).not.toContain("drone-1");
      const result = await store.getHistory("drone-1");
      expect(result.items).toHaveLength(0);
    });
  });

  describe("maxItemsPerDrone limit enforcement", () => {
    it("should enforce maxItemsPerDrone limit", async () => {
      const limitedStore = new InMemoryHistoryStore({ maxItemsPerDrone: 3 });

      const items: HistoryItem[] = [
        {
          id: "msg-1",
          droneId: "drone-1",
          type: "user",
          content: "First",
          timestamp: new Date(Date.now() - 4000),
        },
        {
          id: "msg-2",
          droneId: "drone-1",
          type: "user",
          content: "Second",
          timestamp: new Date(Date.now() - 3000),
        },
        {
          id: "msg-3",
          droneId: "drone-1",
          type: "user",
          content: "Third",
          timestamp: new Date(Date.now() - 2000),
        },
        {
          id: "msg-4",
          droneId: "drone-1",
          type: "user",
          content: "Fourth",
          timestamp: new Date(Date.now() - 1000),
        },
        {
          id: "msg-5",
          droneId: "drone-1",
          type: "user",
          content: "Fifth",
          timestamp: new Date(),
        },
      ];

      for (const item of items) {
        await limitedStore.append(item);
      }

      const result = await limitedStore.getHistory("drone-1");
      expect(result.items).toHaveLength(3);
      expect(result.items[0]?.id).toBe("msg-3");
      expect(result.items[1]?.id).toBe("msg-4");
      expect(result.items[2]?.id).toBe("msg-5");
    });

    it("should not enforce limit when maxItemsPerDrone is undefined", async () => {
      const unlimitedStore = new InMemoryHistoryStore();

      for (let i = 0; i < 1000; i++) {
        await unlimitedStore.append({
          id: `msg-${String(i)}`,
          droneId: "drone-1",
          type: "user",
          content: `Message ${String(i)}`,
          timestamp: new Date(),
        });
      }

      const result = await unlimitedStore.getHistory("drone-1");
      expect(result.items).toHaveLength(1000);
    });

    it("should enforce limit per drone independently", async () => {
      const limitedStore = new InMemoryHistoryStore({ maxItemsPerDrone: 2 });

      await limitedStore.append({
        id: "d1-msg-1",
        droneId: "drone-1",
        type: "user",
        content: "D1 First",
        timestamp: new Date(),
      });
      await limitedStore.append({
        id: "d2-msg-1",
        droneId: "drone-2",
        type: "user",
        content: "D2 First",
        timestamp: new Date(),
      });
      await limitedStore.append({
        id: "d1-msg-2",
        droneId: "drone-1",
        type: "user",
        content: "D1 Second",
        timestamp: new Date(),
      });
      await limitedStore.append({
        id: "d2-msg-2",
        droneId: "drone-2",
        type: "user",
        content: "D2 Second",
        timestamp: new Date(),
      });
      await limitedStore.append({
        id: "d1-msg-3",
        droneId: "drone-1",
        type: "user",
        content: "D1 Third",
        timestamp: new Date(),
      });

      const result1 = await limitedStore.getHistory("drone-1");
      expect(result1.items).toHaveLength(2);
      expect(result1.items[0]?.id).toBe("d1-msg-2");
      expect(result1.items[1]?.id).toBe("d1-msg-3");

      const result2 = await limitedStore.getHistory("drone-2");
      expect(result2.items).toHaveLength(2);
      expect(result2.items[0]?.id).toBe("d2-msg-1");
      expect(result2.items[1]?.id).toBe("d2-msg-2");
    });
  });

  describe("getHistory() filtering and pagination", () => {
    beforeEach(async () => {
      const items: HistoryItem[] = [
        {
          id: "user-1",
          droneId: "drone-1",
          type: "user",
          content: "First user message",
          timestamp: new Date(Date.now() - 5000),
        },
        {
          id: "assistant-1",
          droneId: "drone-1",
          type: "assistant",
          content: "First assistant message",
          timestamp: new Date(Date.now() - 4000),
        },
        {
          id: "tool-1",
          droneId: "drone-1",
          type: "tool",
          tool: "Read",
          input: { file_path: "/test/file.ts" },
          status: "success",
          timestamp: new Date(Date.now() - 3000),
        },
        {
          id: "user-2",
          droneId: "drone-1",
          type: "user",
          content: "Second user message",
          timestamp: new Date(Date.now() - 2000),
        },
        {
          id: "assistant-2",
          droneId: "drone-1",
          type: "assistant",
          content: "Second assistant message",
          timestamp: new Date(Date.now() - 1000),
        },
      ];

      for (const item of items) {
        await store.append(item);
      }
    });

    it("should filter by single type", async () => {
      const result = await store.getHistory("drone-1", { types: ["user"] });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.items[0]?.id).toBe("user-1");
      expect(result.items[1]?.id).toBe("user-2");
    });

    it("should filter by multiple types", async () => {
      const result = await store.getHistory("drone-1", { types: ["user", "assistant"] });
      expect(result.items).toHaveLength(4);
      expect(result.total).toBe(4);
      expect(result.items[0]?.type).toBe("user");
      expect(result.items[1]?.type).toBe("assistant");
      expect(result.items[2]?.type).toBe("user");
      expect(result.items[3]?.type).toBe("assistant");
    });

    it("should apply limit", async () => {
      const result = await store.getHistory("drone-1", { limit: 2 });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(5);
      expect(result.items[0]?.id).toBe("user-1");
      expect(result.items[1]?.id).toBe("assistant-1");
    });

    it("should apply offset", async () => {
      const result = await store.getHistory("drone-1", { offset: 2 });
      expect(result.items).toHaveLength(3);
      expect(result.total).toBe(5);
      expect(result.items[0]?.id).toBe("tool-1");
      expect(result.items[1]?.id).toBe("user-2");
      expect(result.items[2]?.id).toBe("assistant-2");
    });

    it("should apply both limit and offset", async () => {
      const result = await store.getHistory("drone-1", { limit: 2, offset: 1 });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(5);
      expect(result.items[0]?.id).toBe("assistant-1");
      expect(result.items[1]?.id).toBe("tool-1");
    });

    it("should combine type filter with pagination", async () => {
      const result = await store.getHistory("drone-1", {
        types: ["user"],
        limit: 1,
        offset: 1,
      });
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(2);
      expect(result.items[0]?.id).toBe("user-2");
    });

    it("should handle empty types array as no filter", async () => {
      const result = await store.getHistory("drone-1", { types: [] });
      expect(result.items).toHaveLength(5);
      expect(result.total).toBe(5);
    });

    it("should handle zero limit", async () => {
      const result = await store.getHistory("drone-1", { limit: 0 });
      expect(result.items).toHaveLength(5);
      expect(result.total).toBe(5);
    });

    it("should handle zero offset", async () => {
      const result = await store.getHistory("drone-1", { offset: 0 });
      expect(result.items).toHaveLength(5);
      expect(result.total).toBe(5);
    });
  });

  describe("getAllHistory() filtering and pagination", () => {
    beforeEach(async () => {
      const items: HistoryItem[] = [
        {
          id: "d1-user-1",
          droneId: "drone-1",
          type: "user",
          content: "Drone 1 message",
          timestamp: new Date(Date.now() - 5000),
        },
        {
          id: "d2-user-1",
          droneId: "drone-2",
          type: "user",
          content: "Drone 2 message",
          timestamp: new Date(Date.now() - 4000),
        },
        {
          id: "d1-assistant-1",
          droneId: "drone-1",
          type: "assistant",
          content: "Drone 1 assistant",
          timestamp: new Date(Date.now() - 3000),
        },
        {
          id: "d3-user-1",
          droneId: "drone-3",
          type: "user",
          content: "Drone 3 message",
          timestamp: new Date(Date.now() - 2000),
        },
        {
          id: "d2-assistant-1",
          droneId: "drone-2",
          type: "assistant",
          content: "Drone 2 assistant",
          timestamp: new Date(Date.now() - 1000),
        },
      ];

      for (const item of items) {
        await store.append(item);
      }
    });

    it("should get all history from all drones", async () => {
      const result = await store.getAllHistory();
      expect(result.items).toHaveLength(5);
      expect(result.total).toBe(5);
    });

    it("should filter by droneIds", async () => {
      const result = await store.getAllHistory({ droneIds: ["drone-1", "drone-2"] });
      expect(result.items).toHaveLength(4);
      expect(result.total).toBe(4);
      expect(result.items.every((item) => ["drone-1", "drone-2"].includes(item.droneId))).toBe(
        true
      );
    });

    it("should filter by single droneId", async () => {
      const result = await store.getAllHistory({ droneIds: ["drone-1"] });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.items.every((item) => item.droneId === "drone-1")).toBe(true);
    });

    it("should filter by types", async () => {
      const result = await store.getAllHistory({ types: ["user"] });
      expect(result.items).toHaveLength(3);
      expect(result.total).toBe(3);
      expect(result.items.every((item) => item.type === "user")).toBe(true);
    });

    it("should combine droneIds and types filters", async () => {
      const result = await store.getAllHistory({
        droneIds: ["drone-1"],
        types: ["user"],
      });
      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.items[0]?.id).toBe("d1-user-1");
    });

    it("should apply limit", async () => {
      const result = await store.getAllHistory({ limit: 2 });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(5);
    });

    it("should apply offset", async () => {
      const result = await store.getAllHistory({ offset: 2 });
      expect(result.items).toHaveLength(3);
      expect(result.total).toBe(5);
    });

    it("should apply both limit and offset", async () => {
      const result = await store.getAllHistory({ limit: 2, offset: 1 });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(5);
    });

    it("should handle empty droneIds array as no filter", async () => {
      const result = await store.getAllHistory({ droneIds: [] });
      expect(result.items).toHaveLength(5);
      expect(result.total).toBe(5);
    });
  });

  describe("Sorting order", () => {
    beforeEach(async () => {
      const items: HistoryItem[] = [
        {
          id: "msg-1",
          droneId: "drone-1",
          type: "user",
          content: "First",
          timestamp: new Date(Date.now() - 3000),
        },
        {
          id: "msg-2",
          droneId: "drone-1",
          type: "user",
          content: "Second",
          timestamp: new Date(Date.now() - 2000),
        },
        {
          id: "msg-3",
          droneId: "drone-1",
          type: "user",
          content: "Third",
          timestamp: new Date(Date.now() - 1000),
        },
      ];

      for (const item of items) {
        await store.append(item);
      }
    });

    it("should sort in descending order by default", async () => {
      const result = await store.getAllHistory();
      expect(result.items[0]?.id).toBe("msg-3");
      expect(result.items[1]?.id).toBe("msg-2");
      expect(result.items[2]?.id).toBe("msg-1");
    });

    it("should sort in descending order when specified", async () => {
      const result = await store.getAllHistory({ sortOrder: "desc" });
      expect(result.items[0]?.id).toBe("msg-3");
      expect(result.items[1]?.id).toBe("msg-2");
      expect(result.items[2]?.id).toBe("msg-1");
    });

    it("should sort in ascending order when specified", async () => {
      const result = await store.getAllHistory({ sortOrder: "asc" });
      expect(result.items[0]?.id).toBe("msg-1");
      expect(result.items[1]?.id).toBe("msg-2");
      expect(result.items[2]?.id).toBe("msg-3");
    });
  });

  describe("Edge cases", () => {
    it("should handle empty history", async () => {
      const result = await store.getHistory("non-existent-drone");
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it("should handle offset greater than total items", async () => {
      await store.append({
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Only message",
        timestamp: new Date(),
      });

      const result = await store.getHistory("drone-1", { offset: 10 });
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(1);
    });

    it("should handle very large offset", async () => {
      await store.append({
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Only message",
        timestamp: new Date(),
      });

      const result = await store.getHistory("drone-1", { offset: 999999 });
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(1);
    });

    it("should handle invalid droneId", async () => {
      const result = await store.getHistory("");
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it("should return empty array when no drones match filter", async () => {
      await store.append({
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });

      const result = await store.getAllHistory({ droneIds: ["non-existent"] });
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    it("should return empty array when no types match filter", async () => {
      await store.append({
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });

      const result = await store.getHistory("drone-1", { types: ["tool"] });
      expect(result.items).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe("Multiple drones isolation", () => {
    it("should isolate history between drones", async () => {
      await store.append({
        id: "d1-msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Drone 1",
        timestamp: new Date(),
      });
      await store.append({
        id: "d2-msg-1",
        droneId: "drone-2",
        type: "user",
        content: "Drone 2",
        timestamp: new Date(),
      });

      const result1 = await store.getHistory("drone-1");
      expect(result1.items).toHaveLength(1);
      expect(result1.items[0]?.id).toBe("d1-msg-1");

      const result2 = await store.getHistory("drone-2");
      expect(result2.items).toHaveLength(1);
      expect(result2.items[0]?.id).toBe("d2-msg-1");
    });

    it("should not affect other drones when clearing", async () => {
      await store.append({
        id: "d1-msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Drone 1",
        timestamp: new Date(),
      });
      await store.append({
        id: "d2-msg-1",
        droneId: "drone-2",
        type: "user",
        content: "Drone 2",
        timestamp: new Date(),
      });

      await store.clear("drone-1");

      const result1 = await store.getHistory("drone-1");
      expect(result1.items).toHaveLength(0);

      const result2 = await store.getHistory("drone-2");
      expect(result2.items).toHaveLength(1);
    });

    it("should not affect other drones when deleting", async () => {
      await store.append({
        id: "d1-msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Drone 1",
        timestamp: new Date(),
      });
      await store.append({
        id: "d2-msg-1",
        droneId: "drone-2",
        type: "user",
        content: "Drone 2",
        timestamp: new Date(),
      });

      await store.delete("drone-1");

      expect(store.getDroneIds()).not.toContain("drone-1");
      expect(store.getDroneIds()).toContain("drone-2");

      const result2 = await store.getHistory("drone-2");
      expect(result2.items).toHaveLength(1);
    });
  });

  describe("Utility methods", () => {
    it("should return all drone IDs", async () => {
      await store.append({
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });
      await store.append({
        id: "msg-2",
        droneId: "drone-2",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });
      await store.append({
        id: "msg-3",
        droneId: "drone-3",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });

      const droneIds = store.getDroneIds();
      expect(droneIds).toHaveLength(3);
      expect(droneIds).toContain("drone-1");
      expect(droneIds).toContain("drone-2");
      expect(droneIds).toContain("drone-3");
    });

    it("should return total item count across all drones", async () => {
      await store.append({
        id: "msg-1",
        droneId: "drone-1",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });
      await store.append({
        id: "msg-2",
        droneId: "drone-1",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });
      await store.append({
        id: "msg-3",
        droneId: "drone-2",
        type: "user",
        content: "Message",
        timestamp: new Date(),
      });

      expect(store.getTotalItemCount()).toBe(3);
    });

    it("should return zero count for empty store", () => {
      expect(store.getTotalItemCount()).toBe(0);
    });
  });
});
