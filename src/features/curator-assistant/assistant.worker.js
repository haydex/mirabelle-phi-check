import { answerAssistantRequest } from "./assistantProtocol";

// No tools, network, DOM, exam store, or message history. The only accepted
// input and output is an allowlisted identifier for authored Mirabelle help.
self.onmessage = ({ data }) => {
  self.postMessage(answerAssistantRequest(data));
};
