import { getAssistantTopic } from "./assistantKnowledge";

// This is the entire agent input contract. Free text belongs only to the local
// intent matcher; neither it nor application context is accepted here.
export function createAssistantRequest(topicId) {
  return { topicId: getAssistantTopic(topicId).id };
}

export function answerAssistantRequest(request) {
  if (
    !request ||
    typeof request !== "object" ||
    Array.isArray(request) ||
    Object.keys(request).length !== 1 ||
    !Object.hasOwn(request, "topicId") ||
    typeof request.topicId !== "string"
  ) {
    return { topicId: "help" };
  }
  return createAssistantRequest(request.topicId);
}
