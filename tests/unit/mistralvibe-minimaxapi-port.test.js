// Ported from upstream v0.5.128 (MISTRAL/9router). Covers the two built-in
// providers this fork now ships: Mistral Vibe (vibe_budget CLI identity) and
// Minimax Api (Mavis Anthropic-native gateway).
import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

import mistralvibe from "../../open-sse/providers/registry/mistralvibe.js";
import minimaxapi from "../../open-sse/providers/registry/minimaxapi.js";
import { PROVIDERS, PROVIDER_MODELS } from "../../open-sse/providers/index.js";
import { getCapabilitiesForModel } from "../../open-sse/providers/capabilities.js";
import { getDefaultModel } from "../../open-sse/config/providerModels.js";
import { parseModel, resolveProviderAlias } from "../../open-sse/services/model.js";
import { getExecutor } from "../../open-sse/executors/index.js";
import {
  DEFAULT_MODEL,
  MistralVibeExecutor,
  UPGRADE_ONLY_MODELS,
  VIBE_METADATA,
  VIBE_USER_AGENT,
  buildUpstreamPayload,
  computeRequestAffinity,
  createMistralVibeSSETransform,
  normalizeCompletionResponse,
  normalizeMessages,
  normalizeStreamChunk,
  resolveMistralVibeModel,
  stripAliasPrefix,
} from "../../open-sse/executors/mistralvibe.js";
import {
  DEFAULT_MODEL as MAVIS_DEFAULT_MODEL,
  MinimaxApiExecutor,
  buildMavisHeaders,
  computeMavisSessionId,
  normMiniMax2ApiModel,
} from "../../open-sse/executors/minimaxapi.js";
import { checkFallbackError } from "../../open-sse/services/accountFallback.js";
import {
  DEFAULT_BUDGET_USD,
  EXHAUSTED_PCT_THRESHOLD,
  MistralVibeQuotaStore,
  buildExhaustedLockUpdate,
  buildUsageResponse,
  parseResetCooldownMs,
  parseVibeBudget,
} from "../../open-sse/services/usage/mistralvibe.js";
import { parseQuotaData } from "../../src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js";
import { planBulkAdd } from "../../src/shared/utils/bulkAdd.js";

describe("mistralvibe provider registry & aliases", () => {
  it("registers mistralvibe with only the 7 curated top-tier chat models", () => {
    expect(mistralvibe.id).toBe("mistralvibe");
    expect(mistralvibe.display.name).toBe("Mistral Vibe");
    expect(mistralvibe.category).toBe("freeTier");
    expect(PROVIDERS.mistralvibe.baseUrl).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(PROVIDERS.mistralvibe.validateUrl).toBe("https://api.mistral.ai/v1/models");
    expect(PROVIDERS.mistralvibe.headers["User-Agent"]).toBe(VIBE_USER_AGENT);

    const ids = mistralvibe.models.map((m) => m.id);
    expect(ids).toEqual([
      "mistral-vibe-cli-latest",
      "zai-glm-5-3-flash-vibe",
      "mistral-medium-latest",
      "magistral-medium-latest",
      "mistral-code-latest",
      "codestral-latest",
      "mistral-vibe-cli-fast",
    ]);
    expect(PROVIDER_MODELS.mistralvibe.length).toBe(7);
    expect(getDefaultModel("mistralvibe")).toBe("mistral-vibe-cli-latest");
    for (const excluded of ["ministral-3b-latest", "ministral-8b-latest", "mistral-small-latest", "zai-glm-5-3-flash-vibe-free", ...UPGRADE_ONLY_MODELS]) {
      expect(ids).not.toContain(excluded);
    }
  });

  it("resolves aliases and parses provider/model strings cleanly", () => {
    for (const token of ["mistralvibe", "mv", "mistral-vibe"]) {
      expect(resolveProviderAlias(token)).toBe("mistralvibe");
      expect(getExecutor(token)).toBeInstanceOf(MistralVibeExecutor);
    }

    const parsed = parseModel("mistralvibe/zai-glm-5-3-flash-vibe");
    expect(parsed.provider).toBe("mistralvibe");
    expect(parsed.model).toBe("zai-glm-5-3-flash-vibe");
    expect(parseModel("mv/mistral-code-latest").model).toBe("mistral-code-latest");
  });

  it("exposes accurate capabilities for top-tier reasoning & coding models", () => {
    const vibe = getCapabilitiesForModel("mistralvibe", "mistral-vibe-cli-latest");
    expect(vibe.contextWindow).toBe(262144);
    expect(vibe.vision).toBe(true);
    expect(vibe.reasoning).toBe(true);

    const glm = getCapabilitiesForModel("mistralvibe", "zai-glm-5-3-flash-vibe");
    expect(glm.contextWindow).toBe(262144);
    expect(glm.vision).toBe(true);
    expect(glm.reasoning).toBe(true);

    const codestral = getCapabilitiesForModel("mistralvibe", "codestral-latest");
    expect(codestral.contextWindow).toBe(262144);
    expect(codestral.vision).toBe(false);
    expect(codestral.tools).toBe(true);
  });
});

describe("mistralvibe model resolution & upgrade-only guard", () => {
  it("strips alias prefixes and maps public zai-glm-5-3-flash-vibe to upstream id", () => {
    expect(stripAliasPrefix("mv/mv-mistral-code-latest")).toBe("mistral-code-latest");
    expect(stripAliasPrefix("mistralvibe-zai-glm-5-3-flash-vibe")).toBe("zai-glm-5-3-flash-vibe");
    expect(resolveMistralVibeModel("mv-mistral-code-latest")).toEqual({
      model: "mistral-code-latest",
      upgradeOnly: false,
    });
    expect(resolveMistralVibeModel("mistralvibe/zai-glm-5-3-flash-vibe")).toEqual({
      model: "zai-glm-5-3-flash-vibe-free",
      upgradeOnly: false,
    });
    expect(resolveMistralVibeModel("gpt-4o")).toEqual({
      model: DEFAULT_MODEL,
      upgradeOnly: false,
    });
  });

  it("blocks upgrade-only paid models locally with HTTP 400 and zero upstream call", () => {
    const exec = new MistralVibeExecutor();
    for (const blocked of ["mistral-large-4-0", "zai-glm-5-3", "zai-glm-5-3-flash", "deepseek-v4-1-flash-1017"]) {
      expect(resolveMistralVibeModel(blocked).upgradeOnly).toBe(true);
      const localRes = exec.beforeUpstreamFetch({}, { model: blocked, body: {} });
      expect(localRes).toBeInstanceOf(Response);
      expect(localRes.status).toBe(400);
    }
  });

  it("rejects invalid reasoning_effort locally with HTTP 400", async () => {
    const exec = new MistralVibeExecutor();
    const localRes = exec.beforeUpstreamFetch({}, {
      model: "mistral-vibe-cli-latest",
      body: { reasoning_effort: "turbo" },
    });
    expect(localRes).toBeInstanceOf(Response);
    expect(localRes.status).toBe(400);
    const json = await localRes.json();
    expect(json.error.code).toBe("invalid_reasoning_effort");
  });
});

describe("mistralvibe request normalization", () => {
  it("injects mandatory Vibe metadata, User-Agent, and stable x-affinity header", () => {
    const exec = new MistralVibeExecutor();
    const payload = exec.transformRequest(
      "mv-mistral-medium-latest",
      {
        messages: [{ role: "user", content: "hello world" }],
        metadata: { user_id: "should-be-replaced" },
      },
      true,
      { apiKey: "mstrl_test_key" }
    );

    expect(payload.model).toBe("mistral-medium-latest");
    expect(payload.metadata).toMatchObject({
      ...VIBE_METADATA,
      call_type: "main_call",
      call_source: "vibe_code",
    });
    expect(payload.metadata.session_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(payload.stream).toBe(true);

    const headers = exec.buildHeaders({ apiKey: "mstrl_test_key" }, true, null, payload.model, payload);
    expect(headers["Authorization"]).toBe("Bearer mstrl_test_key");
    expect(headers["User-Agent"]).toBe(VIBE_USER_AGENT);
    expect(headers["x-affinity"]).toBe(payload.metadata.session_id);
    expect(headers["x-affinity"]).toBe(computeRequestAffinity(payload.messages));
  });

  it("normalizes roles, OpenAI aliases, legacy functions, tool_call_id, and strips forbidden fields", () => {
    const messages = normalizeMessages([
      { role: "developer", content: "System instructions" },
      {
        role: "user",
        content: [
          { type: "input_text", text: "look at this" },
          { type: "input_image", image_url: "https://example.com/a.png" },
        ],
      },
      {
        role: "assistant",
        content: null,
        reasoning_content: "internal thought",
        tool_calls: [
          {
            id: "call_abc_1234567890",
            function: { name: "get_weather", arguments: { city: "Jakarta" } },
          },
        ],
      },
      {
        role: "function",
        tool_call_id: "call_abc_1234567890",
        content: { temp: 31 },
      },
    ]);

    expect(messages[0].role).toBe("system");
    expect(messages[2].reasoning_content).toBeUndefined();
    expect(messages[2].tool_calls[0].id).toMatch(/^[a-f0-9]{9}$/);
    expect(messages[3].role).toBe("tool");
    expect(messages[3].tool_call_id).toBe(messages[2].tool_calls[0].id);

    const body = buildUpstreamPayload(
      {
        messages: [{ role: "user", content: "hi" }],
        max_completion_tokens: 512,
        seed: 42,
        reasoning_effort: "off",
        stream: false,
        stream_options: { include_usage: true },
        functions: [{ name: "ping", parameters: { type: "object", properties: {} } }],
        function_call: { name: "ping" },
      },
      "mistral-vibe-cli-latest",
      false
    );

    expect(body.max_tokens).toBe(512);
    expect(body.random_seed).toBe(42);
    expect(body.reasoning_effort).toBe("none");
    expect(body.stream_options).toBeUndefined();
    expect(body.metadata).toMatchObject(VIBE_METADATA);

    expect(buildUpstreamPayload({ messages: [{ role: "user", content: "hi" }], reasoning_effort: "none" }, "zai-glm-5-3-flash-vibe-free", true).reasoning_effort).toBe("low");
    expect(buildUpstreamPayload({ messages: [{ role: "user", content: "hi" }], reasoning_effort: "medium" }, "zai-glm-5-3-flash-vibe-free", true).reasoning_effort).toBe("high");
    expect(buildUpstreamPayload({ messages: [{ role: "user", content: "hi" }], reasoning_effort: "xhigh" }, "zai-glm-5-3-flash-vibe-free", true).reasoning_effort).toBe("max");
  });

  it("enforces strict Mistral Pydantic allowlist, repairs interrupted tool turns, and strips reasoning_effort on non-reasoning models", () => {
    const msgs = normalizeMessages([
      { role: "system", name: "sys_bad", content: [{ type: "text", text: "Be concise" }], cache_control: { type: "ephemeral" } },
      { role: "user", name: "u_bad", content: "hi", id: "msg_1", providerOptions: {} },
      {
        role: "assistant",
        name: "bot_bad",
        refusal: null,
        annotations: [],
        audio: null,
        content: "",
        tool_calls: [
          { index: 0, id: "call_interrupted_1", type: "function", cache_control: { type: "ephemeral" }, function: { name: "write", arguments: '{"a":1}' } },
        ],
      },
      { role: "user", content: "actually stop" },
      { role: "assistant", content: "Sure, " },
    ]);

    expect(Object.keys(msgs[0]).sort()).toEqual(["content", "role"]);
    expect(msgs[0].content).toBe("Be concise");
    expect(Object.keys(msgs[1]).sort()).toEqual(["content", "role"]);
    expect(Object.keys(msgs[2]).sort()).toEqual(["content", "role", "tool_calls"]);
    expect(Object.keys(msgs[2].tool_calls[0]).sort()).toEqual(["function", "id", "type"]);
    expect(msgs[3].role).toBe("tool");
    expect(msgs[3].tool_call_id).toBe(msgs[2].tool_calls[0].id);
    expect(msgs[3].name).toBe("write");
    expect(msgs[4]).toEqual({ role: "user", content: "actually stop" });
    expect(msgs[5]).toEqual({ role: "assistant", content: "Sure, ", prefix: true });

    const codestral = buildUpstreamPayload(
      { messages: [{ role: "user", content: "hi" }], reasoning_effort: "high", temperature: 9, top_p: 2, max_tokens: 50000 },
      "codestral-latest",
      true,
    );
    expect(codestral.reasoning_effort).toBeUndefined();
    expect(codestral.temperature).toBe(1.5);
    expect(codestral.top_p).toBe(1);

    const mistralCode = buildUpstreamPayload(
      { messages: [{ role: "user", content: "hi" }], reasoning_effort: "low" },
      "mistral-code-latest",
      true,
    );
    expect(mistralCode.reasoning_effort).toBeUndefined();

    const glm = buildUpstreamPayload(
      { messages: [{ role: "user", content: "hi" }], max_tokens: 64000 },
      "zai-glm-5-3-flash-vibe-free",
      true,
    );
    expect(glm.max_tokens).toBe(32000);
    expect(glm.metadata.call_type).toBe("main_call");
  });
});

describe("mistralvibe response & SSE normalization", () => {
  it("splits structured thinking content in non-streaming responses", () => {
    const raw = {
      id: "cmpl-1",
      model: "zai-glm-5-3-flash-vibe-free",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant",
            content: [
              { type: "thinking", thinking: [{ type: "text", text: "step 1. " }, { type: "text", text: "step 2." }] },
              { type: "text", text: "Final answer" },
            ],
            tool_calls: [{ id: "abc123456", function: { name: "search", arguments: { q: "test" } } }],
          },
          finish_reason: "tool_calls",
        },
      ],
    };

    const normalized = normalizeCompletionResponse(raw);
    expect(normalized.model).toBe("zai-glm-5-3-flash-vibe");
    expect(normalized.choices[0].message.content).toBe("Final answer");
    expect(normalized.choices[0].message.reasoning_content).toBe("step 1. step 2.");
    expect(normalized.choices[0].message.tool_calls[0].function.arguments).toBe('{"q":"test"}');
  });

  it("normalizes SSE chunks and handles multi-byte UTF-8 split across chunks", async () => {
    const chunk1 = normalizeStreamChunk({
      id: "cmpl-2",
      choices: [{ index: 0, delta: { content: [{ type: "thinking", thinking: [{ type: "text", text: "hmm" }] }] } }],
    });
    expect(chunk1.choices[0].delta.reasoning_content).toBe("hmm");

    const ssePayload = [
      `data: ${JSON.stringify({ id: "s1", choices: [{ index: 0, delta: { content: [{ type: "thinking", thinking: [{ type: "text", text: "think 🚀" }] }, { type: "text", text: "hi" }] } }] })}\n\n`,
      "data: [DONE]",
    ].join("");

    const bytes = new TextEncoder().encode(ssePayload);
    const rocketIdx = ssePayload.indexOf("🚀");
    const splitPoint = new TextEncoder().encode(ssePayload.slice(0, rocketIdx)).length + 2;

    const source = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, splitPoint));
        controller.enqueue(bytes.slice(splitPoint));
        controller.close();
      },
    });

    const out = await new Response(source.pipeThrough(createMistralVibeSSETransform())).text();
    const lines = out.trim().split("\n\n");
    const parsed = JSON.parse(lines[0].replace(/^data:\s*/, ""));
    expect(parsed.choices[0].delta.reasoning_content).toBe("think 🚀");
    expect(parsed.choices[0].delta.content).toBe("hi");
    expect(lines[1]).toBe("data: [DONE]");
  });

  it("cleans upstream zai-glm-5-3 tool_calls continuation chunks (drops empty name, redundant type, empty delta)", async () => {
    const toolSse = [
      `data: ${JSON.stringify({ id: "t1", choices: [{ index: 0, delta: { tool_calls: [{ id: "chatcmpl-tool-1", type: "function", function: { name: "write", arguments: "" }, index: 0 }], content: [{ type: "thinking", thinking: [{ type: "text", text: "ok" }] }] }, finish_reason: null }] })}`,
      `data: ${JSON.stringify({ id: "t1", choices: [{ index: 0, delta: { index: 0, content: "" }, finish_reason: null, logprobs: null }] })}`,
      `data: ${JSON.stringify({ id: "t1", choices: [{ index: 0, delta: { tool_calls: [{ function: { name: "", arguments: '{"filePath":' }, index: 0 }], index: 0, content: "" }, finish_reason: null, response_error: { format_error: null } }] })}`,
      `data: ${JSON.stringify({ id: "t1", choices: [{ index: 0, delta: { tool_calls: [{ function: { name: "", arguments: '"a.txt"}' }, index: 0 }], index: 0, content: "" }, finish_reason: "tool_calls", logprobs: null }] })}`,
      "data: [DONE]",
    ].join("\n\n") + "\n\n";

    const out = await new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(toolSse));
          c.close();
        },
      }).pipeThrough(createMistralVibeSSETransform()),
    ).text();

    const blocks = out.trim().split("\n\n").map((b) => b.replace(/^data:\s*/, ""));
    expect(blocks).toHaveLength(4);
    const open = JSON.parse(blocks[0]);
    expect(open.choices[0].delta.tool_calls[0]).toEqual({
      index: 0,
      id: "chatcmpl-tool-1",
      type: "function",
      function: { name: "write", arguments: "" },
    });

    const cont = JSON.parse(blocks[1]);
    expect(cont.choices[0].response_error).toBeUndefined();
    expect(cont.choices[0].logprobs).toBeUndefined();
    expect(cont.choices[0].delta.content).toBeUndefined();
    expect(cont.choices[0].delta.tool_calls[0]).toEqual({
      index: 0,
      function: { arguments: '{"filePath":' },
    });
  });
});

describe("mistralvibe error classification & quota tracker", () => {
  it("parks account for 1 hour account-wide on HTTP 402 and does not penalize 400/422", () => {
    const budget = checkFallbackError(402, "billing_no_api_budget_configured", 0, "mistralvibe");
    expect(budget.shouldFallback).toBe(true);
    expect(budget.accountScoped).toBe(true);
    expect(budget.cooldownMs).toBe(60 * 60 * 1000);

    expect(checkFallbackError(400, "invalid request", 0, "mistralvibe").shouldFallback).toBe(false);
    expect(checkFallbackError(422, "unprocessable entity", 0, "mistralvibe").shouldFallback).toBe(false);
  });

  it("tracks quota, triggers auto-sync, proactively parks >= 99.5%, and parses bulk paste", async () => {
    expect(mistralvibe.features).toEqual({ usage: true, usageApikey: true });
    expect(parseResetCooldownMs(null)).toBe(3_600_000);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mv-quota-test-"));
    const storePath = path.join(tmpDir, "quota.json");
    const parked = [];

    try {
      const store = new MistralVibeQuotaStore({
        storePath,
        syncEvery: 3,
        minSyncIntervalMs: 0,
        flushIntervalMs: 10,
        fetchBudget: async (cookie) => ({
          ok: true,
          status: 200,
          parsed: parseVibeBudget({
            initial_budget: 10,
            usage_percentage: cookie === "sess-full" ? 99.7 : 1.5,
            currency: "USD",
            reset_at: "2027-01-01T00:00:00Z",
          }),
        }),
      });

      const r1 = store.recordUsage({ accountKey: "a@test.local", model: "zai-glm-5-3-flash-vibe", usage: { prompt_tokens: 10000, completion_tokens: 2000, total_tokens: 12000 } });
      expect(r1.shouldSync).toBe(true);
      expect(r1.record.used_usd).toBeGreaterThan(0);
      expect(r1.record.remaining_usd).toBeLessThan(DEFAULT_BUDGET_USD);
      await store.flush({ force: true });

      fs.writeFileSync(
        storePath,
        JSON.stringify({
          legacy: {
            initial_budget: 10,
            usage_percentage: null,
            used_usd: 0,
            remaining_usd: 10,
            synced_at: null,
            requests: 5,
            prompt_tokens: 50000,
            completion_tokens: 10000,
            total_tokens: 60000,
          },
        }),
      );
      const future = new Date(Date.now() + 2000);
      fs.utimesSync(storePath, future, future);
      const reloaded = store.getRecord("legacy");
      expect(reloaded.used_usd).toBeGreaterThan(0);
      expect(reloaded.remaining_usd).toBeLessThan(10);

      const s1 = await store.syncOne({ accountKey: "a@test.local", sessionCookie: "sess-a" });
      expect(s1.record.used_usd).toBe(0.15);
      expect(s1.record.remaining_usd).toBe(9.85);

      const sFull = await store.syncOne({
        accountKey: "b@test.local",
        sessionCookie: "sess-full",
        onExhausted: (info) => parked.push(info),
      });
      expect(sFull.exhausted).toBe(true);
      expect(parked).toHaveLength(1);
      expect(parked[0].reason).toContain(String(EXHAUSTED_PCT_THRESHOLD));

      const r402 = store.recordUsage({ accountKey: "c@test.local", exhausted: true });
      expect(r402.record.used_usd).toBe(DEFAULT_BUDGET_USD);
      expect(r402.record.remaining_usd).toBe(0);

      const card = buildUsageResponse(s1.record, { liveSynced: true });
      expect(card.plan).toBe("Mistral Vibe");
      expect(card.quotas["Vibe Budget ($10/mo)"].remainingPercentage).toBe(98.5);

      const parsedRows = parseQuotaData("mistralvibe", card);
      expect(parsedRows).toHaveLength(1);
      const budgetRow = parsedRows[0];
      expect(budgetRow.name).toBe("Vibe Budget ($10/mo)");
      expect(budgetRow.remainingPercentage).toBe(98.5);
      expect(budgetRow.unit).toBe("USD");
      expect(budgetRow.unlimited).toBe(false);

      const pasted = planBulkAdd(
        ["mstrl_abc:ory_session_1=xyz", "u@test.local|mstrl_def:ory_session_2=uvw", "mstrl_plain"],
        ["Key 1"],
        { isMistralVibe: true },
      );
      expect(pasted).toHaveLength(3);
      expect(pasted[0]).toMatchObject({
        name: "Key 2",
        apiKey: "mstrl_abc",
        providerSpecificData: { sessionCookie: "ory_session_1=xyz" },
      });
      expect(pasted[1]).toMatchObject({
        name: "u@test.local",
        apiKey: "mstrl_def",
        providerSpecificData: { email: "u@test.local", sessionCookie: "ory_session_2=uvw" },
      });
      expect(pasted[2]).toMatchObject({ name: "Key 3", apiKey: "mstrl_plain" });

      const lockPatch = buildExhaustedLockUpdate(3_600_000, "vibe_budget_99.5%");
      expect(lockPatch.testStatus).toBe("unavailable");
      expect(typeof lockPatch.modelLock___all).toBe("string");
      expect(typeof lockPatch.rateLimitedUntil).toBe("string");
      expect(Date.parse(lockPatch.modelLock___all)).toBeGreaterThan(Date.now());
      expect(lockPatch.errorCode).toBe(402);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("minimaxapi provider", () => {
  it("registers the Mavis transport and normalizes model aliases", () => {
    expect(minimaxapi.id).toBe("minimaxapi");
    expect(PROVIDERS.minimaxapi.baseUrl).toBe("https://agent.minimax.io/mavis/api/v1/llm/v1/messages");
    expect(PROVIDERS.minimaxapi.format).toBe("claude");
    expect(PROVIDERS.minimaxapi.headers["X-Mavis-Agent-Id"]).toBe("main");
    expect(getExecutor("minimaxapi")).toBeInstanceOf(MinimaxApiExecutor);
    expect(getExecutor("mma")).toBeInstanceOf(MinimaxApiExecutor);

    expect(normMiniMax2ApiModel("m4")).toBe("MiniMax-M3");
    expect(normMiniMax2ApiModel("m3")).toBe("MiniMax-M3");
    expect(normMiniMax2ApiModel("m3.1-flash")).toBe("MiniMax-M3.1-Flash");
    expect(normMiniMax2ApiModel("mv/MiniMax-M3")).toBe("MiniMax-M3");
    expect(normMiniMax2ApiModel("unknown-model")).toBe(MAVIS_DEFAULT_MODEL);
  });

  it("builds Mavis headers and a stable per-connection session id", () => {
    const headers = buildMavisHeaders("jwt-token", true, null);
    expect(headers.Authorization).toBe("Bearer jwt-token");
    expect(headers["x-api-key"]).toBe("sk-xxx");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(headers.Accept).toBe("text/event-stream");
    expect(headers["X-Mavis-Session-Id"]).toMatch(/^[0-9a-f-]{36}$/i);

    const body = { messages: [{ role: "user", content: "hello" }] };
    const a = computeMavisSessionId(body, { connectionId: "conn-1" });
    const b = computeMavisSessionId(body, { connectionId: "conn-1" });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(computeMavisSessionId(body, { connectionId: "conn-2" })).not.toBe(a);
  });

  it("transforms OpenAI-ish bodies into the native Anthropic shape", () => {
    const exec = new MinimaxApiExecutor();
    const out = exec.transformRequest("m3.1-flash", {
      messages: [{ role: "user", content: "hi" }],
      max_completion_tokens: 64000,
      temperature: 0,
      top_p: 2,
      reasoning_effort: "none",
      stream_options: { include_usage: true },
    }, true);

    expect(out.model).toBe("MiniMax-M3.1-Flash");
    expect(out.max_tokens).toBe(64000);
    expect(out.temperature).toBeUndefined();
    expect(out.top_p).toBe(1);
    expect(out.stream_options).toBeUndefined();
    expect(out.reasoning_effort).toBeUndefined();
    // M3.1-Flash cannot disable thinking: disabled maps to adaptive low.
    expect(out.thinking).toEqual({ type: "adaptive" });
    expect(out.output_config).toEqual({ effort: "low" });

    const m3 = exec.transformRequest("m3", { messages: [{ role: "user", content: "hi" }] }, false);
    expect(m3.model).toBe("MiniMax-M3");
    expect(m3.max_tokens).toBe(4096);
    expect(m3.thinking).toEqual({ type: "adaptive" });
  });

  it("declares claude-adaptive thinking levels and account-scoped cooldowns", () => {
    const flash = getCapabilitiesForModel("minimaxapi", "MiniMax-M3.1-Flash");
    expect(flash.thinkingFormat).toBe("claude-adaptive");
    expect(flash.thinkingCanDisable).toBe(false);
    expect(flash.contextWindow).toBe(512000);

    const fallback = checkFallbackError(401, "unauthorized", 0, "minimaxapi");
    expect(fallback.accountScoped).toBe(true);
    expect(fallback.cooldownMs).toBe(15 * 60 * 1000);
  });
});
