import { getAssistantTopic } from "./assistantKnowledge";
import { createAssistantRequest } from "./assistantProtocol";

function createWorker() {
  return new Worker(new URL("./assistant.worker.js", import.meta.url));
}

// A short-lived, isolated local guide. A browser without workers gets the same
// authored help locally. There is deliberately no model endpoint or API key.
export function requestAssistantTopic(topicId, workerFactory = createWorker) {
  const request = createAssistantRequest(topicId);
  return new Promise((resolve) => {
    let worker;
    let timer;
    const finish = () => {
      clearTimeout(timer);
      worker?.terminate();
      // Never render arbitrary worker output. Select authored content using
      // the original, validated topic identifier instead.
      resolve(getAssistantTopic(request.topicId));
    };
    try {
      worker = workerFactory();
      worker.onmessage = finish;
      worker.onerror = (event) => {
        event.preventDefault();
        finish();
      };
      timer = setTimeout(finish, 2000);
      worker.postMessage(request);
    } catch {
      finish();
    }
  });
}
