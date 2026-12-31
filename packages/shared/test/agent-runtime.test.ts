import { describe, expect, it } from "bun:test";
import { agentRuntimeSettings, QUEUE_NAMES } from "../src/agent.js";

describe("agent queue isolation", () => {
  it("keeps live and mocked workers on separate queues even with an identical base name", () => {
    for (const name of [QUEUE_NAMES.AGENT_RUNS, "integration-suite"]) {
      const env = { NODE_ENV: "test", AGENT_RUNS_QUEUE_NAME: name };
      const live = agentRuntimeSettings({ ...env, LLM_MODE: "openai" });
      const mock = agentRuntimeSettings({ ...env, LLM_MODE: "mock" });
      expect(live.agentRunsQueueName).toBe(name);
      expect(mock.agentRunsQueueName).not.toBe(live.agentRunsQueueName);
    }
  });

  it("rejects mock workers outside tests", () => {
    expect(() =>
      agentRuntimeSettings({
        NODE_ENV: "production",
        LLM_MODE: "mock",
        AGENT_RUNS_QUEUE_NAME: QUEUE_NAMES.AGENT_RUNS,
      }),
    ).toThrow("NODE_ENV=test");
  });
});
