import { afterEach, describe, expect, it, vi } from "vitest";
import { requestAssistantTopic } from "./assistantClient";
import { getAssistantTopic } from "./assistantKnowledge";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("local assistant worker boundary", () => {
  it("posts only a topic ID, ignores arbitrary replies, and terminates the worker", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const storage = vi.spyOn(Storage.prototype, "setItem");
    const worker = { postMessage: vi.fn(), terminate: vi.fn() };
    const result = requestAssistantTopic("zoom", () => worker);
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({
      topicId: "zoom",
    });
    worker.onmessage({
      data: { topicId: "SENTINEL-PHI", answer: "SENTINEL-PHI" },
    });
    expect(await result).toBe(getAssistantTopic("zoom"));
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
  });

  it("sanitizes invalid topic requests before posting", async () => {
    const worker = { postMessage: vi.fn(), terminate: vi.fn() };
    const result = requestAssistantTopic("Patient SENTINEL-PHI", () => worker);
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({
      topicId: "help",
    });
    worker.onmessage({ data: {} });
    expect(await result).toBe(getAssistantTopic("help"));
  });

  it("uses the same static local help when workers are unavailable", async () => {
    const result = await requestAssistantTopic("tools", () => {
      throw new Error("Worker blocked");
    });
    expect(result).toBe(getAssistantTopic("tools"));
  });

  it("does not leave a stalled worker alive", async () => {
    vi.useFakeTimers();
    const worker = { postMessage: vi.fn(), terminate: vi.fn() };
    const result = requestAssistantTopic("privacy", () => worker);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toBe(getAssistantTopic("privacy"));
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
