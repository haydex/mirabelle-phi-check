/**
 * Opens the assistant on one of its authored topics from elsewhere in the app
 * (the title-bar search). Only a topic id travels, never page content.
 */
export const ASSISTANT_TOPIC_EVENT = "mirabelle:assistant-topic";

export function openAssistantTopic(id) {
  window.dispatchEvent(
    new CustomEvent(ASSISTANT_TOPIC_EVENT, { detail: { id } }),
  );
}
