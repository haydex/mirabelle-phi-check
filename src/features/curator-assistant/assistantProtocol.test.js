import { describe, expect, it } from "vitest";
import {
  answerAssistantRequest,
  createAssistantRequest,
} from "./assistantProtocol";

describe("assistant's fixed topic protocol", () => {
  it("accepts an exact topic request and nothing else", () => {
    expect(answerAssistantRequest({ topicId: "masking" })).toEqual({
      topicId: "masking",
    });
    for (const request of [
      null,
      undefined,
      "Patient SENTINEL-PHI",
      ["masking"],
      { topicId: "__proto__" },
      { topicId: "constructor" },
      { topicId: "/review/dicom/iec/SENTINEL-PHI" },
      { topicId: { toString: () => "masking" } },
      { topicId: "masking", question: "Patient SENTINEL-PHI" },
      { topicId: "masking", context: { patient: "SENTINEL-PHI" } },
      Object.create({ topicId: "masking" }),
    ]) {
      expect(answerAssistantRequest(request)).toEqual({ topicId: "help" });
    }
  });

  it("cannot carry an unapproved value into the worker", () => {
    expect(createAssistantRequest("zoom")).toEqual({ topicId: "zoom" });
    expect(createAssistantRequest("SENTINEL-PHI")).toEqual({ topicId: "help" });
    expect(
      createAssistantRequest({ topicId: "zoom", patient: "SENTINEL-PHI" }),
    ).toEqual({
      topicId: "help",
    });
  });
});
