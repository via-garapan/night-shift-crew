import { ChatCompletionsCompatibleProvider, EchoModelProvider } from "@future-agi/omega-core";

export function getModelProvider() {
  if (process.env.OMEGA_OFFLINE === "1") {
    return new EchoModelProvider();
  }
  return new ChatCompletionsCompatibleProvider({
    id: "night-model",
    baseUrl: process.env.OMEGA_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: process.env.OMEGA_API_KEY ?? process.env.GEMINI_API_KEY ?? "dummy",
    model: process.env.OMEGA_MODEL ?? "gemini-3.5-flash-lite"
  });
}

export const scoutSpec = {
  id: "scout",
  name: "Scout Agent",
  instructions: "You are the Scout agent. Analyze the provided evidence from the target repo. Produce a JSON list of prioritized findings, explicitly marking each safe or unsafe to auto-fix. Output clear summary.",
  model: process.env.OMEGA_OFFLINE === "1" ? "echo" : "night-model",
  tools: []
};

export const reviewerSpec = {
  id: "reviewer",
  name: "Reviewer Agent",
  instructions: "You are the Reviewer agent. Review the Scout's findings and original evidence. Reject anything unsafe or unsupported by evidence, and draft the morning report section (what was found, what was fixed, what needs a human). Be honest and concise.",
  model: process.env.OMEGA_OFFLINE === "1" ? "echo" : "night-model",
  tools: []
};
