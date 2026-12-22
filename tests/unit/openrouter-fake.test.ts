import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseAllowlist,
  resetOpenRouterTestState,
  streamOpenRouterChat,
} from "../../src/features/ai/openrouter";
import type { AiContextDocument } from "../../src/features/ai/types";
import {
  createFakeOpenRouter,
  type FakeOpenRouterState,
} from "../fake-openrouter";

const context = (): AiContextDocument => ({
  scope: {
    finance: false,
    goalIds: [],
    goalMode: "none",
    month: null,
    monthCount: 1,
    monthMode: "none",
    taskSummary: false,
  },
  asOf: {
    timezone: "Asia/Karachi",
    localDate: "2026-11-22",
    generatedAt: "2026-11-22T00:00:00.000Z",
  },
  truncated: false,
  truncationNote: null,
  unavailableGoalIds: [],
  goals: null,
  review: null,
  tasks: null,
});

describe("fake OpenRouter", () => {
  beforeEach(() => {
    resetOpenRouterTestState();
    process.env.OPENROUTER_API_KEY = "test-key";
    process.env.OPENROUTER_FREE_MODELS = "paid-ish,free-a,free-b";
    process.env.APP_ORIGIN = "http://127.0.0.1:3000";
  });

  afterEach(() => {
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_FREE_MODELS;
  });

  it("skips allowlist ids that are not free on models list", async () => {
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "free-a",
          pricing: { prompt: "0", completion: "0", request: "0" },
        },
      ],
      responses: new Map([
        [
          "free-a",
          {
            status: 200,
            stream: [
              'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n',
              "data: [DONE]\n\n",
            ],
          },
        ],
      ]),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      deps,
    );
    expect(result.ok).toBe(true);
    expect(parseAllowlist()).toEqual(["paid-ish", "free-a", "free-b"]);
    const bodies = state.calls.filter((c) => c.url.includes("completions"));
    expect(bodies[0]?.body).toMatchObject({ model: "free-a" });
  });

  it("tries next model on 402 before any delta", async () => {
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "free-a",
          pricing: { prompt: "0", completion: "0", request: "0" },
        },
        {
          id: "free-b",
          pricing: { prompt: "0", completion: "0", request: "0" },
        },
      ],
      responses: new Map([
        ["free-a", { status: 402, body: "payment required" }],
        [
          "free-b",
          {
            status: 200,
            stream: [
              'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
              "data: [DONE]\n\n",
            ],
          },
        ],
      ]),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      deps,
    );
    expect(result.ok).toBe(true);
    const models = state.calls
      .filter((c) => c.url.includes("completions"))
      .map((c) => (c.body as { model: string }).model);
    expect(models).toEqual(["free-a", "free-b"]);
  });

  it("accepts openrouter/free when pricing.request is absent", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "openrouter/free",
          pricing: { prompt: "0", completion: "0" },
        },
      ],
      responses: new Map([
        [
          "openrouter/free",
          {
            status: 200,
            stream: [
              'data: {"model":"baidu/free:free","choices":[{"delta":{"content":"ok"}}]}\n\n',
              "data: [DONE]\n\n",
            ],
          },
        ],
      ]),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    let model = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: (id) => {
          model = id;
        },
      },
      { ...deps, retryDelayMs: 0 },
    );
    expect(result.ok).toBe(true);
    expect(model).toBe("baidu/free:free");
    if (result.ok) expect(result.modelId).toBe("baidu/free:free");
    const body = state.calls.find((c) => c.url.includes("completions"))
      ?.body as
      | {
          max_tokens?: number;
          reasoning?: Record<string, unknown>;
          provider?: Record<string, unknown>;
        }
      | undefined;
    expect(body?.provider).toEqual({
      allow_fallbacks: true,
      data_collection: "deny",
    });
    expect(body?.reasoning).toEqual({ effort: "minimal" });
    expect(body?.max_tokens).toBe(4096);
  });

  it("falls back to the next allowlisted free model after a router 429", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free,baidu/free:free";
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "openrouter/free",
          pricing: { prompt: "0", completion: "0" },
        },
        {
          id: "baidu/free:free",
          pricing: { prompt: "0", completion: "0" },
          architecture: {
            input_modalities: ["text"],
            output_modalities: ["text"],
          },
          created: 2,
        },
        {
          id: "paid/model",
          pricing: { prompt: "0.1", completion: "0.2", request: "0" },
          created: 3,
        },
      ],
      responses: new Map([
        ["openrouter/free", { status: 429, body: "busy" }],
        [
          "baidu/free:free",
          {
            status: 200,
            stream: [
              'data: {"choices":[{"delta":{"content":"saved"}}]}\n\n',
              "data: [DONE]\n\n",
            ],
          },
        ],
      ]),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      { ...deps, retryDelayMs: 0, sleepFn: async () => {} },
    );
    expect(result.ok).toBe(true);
    const models = state.calls
      .filter((c) => c.url.includes("completions"))
      .map((c) => (c.body as { model: string }).model);
    expect(models).toEqual(["openrouter/free", "baidu/free:free"]);
    expect(models).not.toContain("paid/model");
  });

  it("does not append free models outside the allowlist", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "openrouter/free",
          pricing: { prompt: "0", completion: "0" },
        },
        {
          id: "baidu/free:free",
          pricing: { prompt: "0", completion: "0" },
        },
      ],
      responses: new Map([
        ["openrouter/free", { status: 429, body: "busy" }],
        [
          "baidu/free:free",
          {
            status: 200,
            stream: [
              'data: {"choices":[{"delta":{"content":"saved"}}]}\n\n',
              "data: [DONE]\n\n",
            ],
          },
        ],
      ]),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      { ...deps, retryDelayMs: 0, sleepFn: async () => {} },
    );
    expect(result).toEqual({ ok: false, code: "provider_rate_limited" });
    const models = state.calls
      .filter((c) => c.url.includes("completions"))
      .map((c) => (c.body as { model: string }).model);
    expect(models.length).toBe(8);
    expect(models.every((id) => id === "openrouter/free")).toBe(true);
  });

  it("returns free_model_unavailable when no allowlist id is free", async () => {
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "paid-ish",
          pricing: { prompt: "1", completion: "1", request: "1" },
        },
      ],
      responses: new Map(),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      deps,
    );
    expect(result).toEqual({ ok: false, code: "free_model_unavailable" });
    expect(state.calls.filter((c) => c.url.includes("completions"))).toHaveLength(0);
  });

  it("returns misconfigured without network when API key is missing", async () => {
    delete process.env.OPENROUTER_API_KEY;
    const state: FakeOpenRouterState = {
      models: [],
      responses: new Map(),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      deps,
    );
    expect(result).toEqual({ ok: false, code: "misconfigured" });
    expect(state.calls).toHaveLength(0);
  });

  it("retries the same model when a stream has reasoning but no text", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    let completions = 0;
    const encoder = new TextEncoder();
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/models")) {
        return new Response(
          JSON.stringify({
            data: [
              { id: "openrouter/free", pricing: { prompt: "0", completion: "0" } },
            ],
          }),
          { status: 200 },
        );
      }
      completions += 1;
      const lines =
        completions === 1
          ? [
              'data: {"model":"slow/reasoner:free","choices":[{"delta":{"reasoning":"thinking"}}]}\n\n',
              "data: [DONE]\n\n",
            ]
          : [
              'data: {"model":"fast/model:free","choices":[{"delta":{"content":"Here are three priorities"}}]}\n\n',
              "data: [DONE]\n\n",
            ];
      const stream = new ReadableStream({
        start(controller) {
          for (const line of lines) controller.enqueue(encoder.encode(line));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as typeof fetch;
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "Help me plan my day" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      { fetchFn, now: () => Date.now(), retryDelayMs: 0, sleepFn: async () => {} },
    );
    expect(completions).toBe(2);
    expect(text).toBe("Here are three priorities");
    expect(result).toEqual({ ok: true, modelId: "fast/model:free" });
  });

  it("starts a parallel attempt when the first sends no text and uses the first reply", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    let completions = 0;
    const encoder = new TextEncoder();
    const fetchFn = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/models")) {
        return new Response(
          JSON.stringify({
            data: [
              { id: "openrouter/free", pricing: { prompt: "0", completion: "0" } },
            ],
          }),
          { status: 200 },
        );
      }
      completions += 1;
      if (completions === 1) {
        const stalled = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'data: {"model":"slow/reasoner:free","choices":[{"delta":{"reasoning":"thinking"}}]}\n\n',
              ),
            );
            init?.signal?.addEventListener("abort", () => {
              controller.error(new Error("aborted"));
            });
          },
        });
        return new Response(stalled, { status: 200 });
      }
      const fast = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"model":"fast/model:free","choices":[{"delta":{"content":"Start with the mandatory tasks."}}]}\n\n',
            ),
          );
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(fast, { status: 200 });
    }) as typeof fetch;
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "Help me plan my day" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      {
        fetchFn,
        now: () => Date.now(),
        hedgeDelayMs: 10,
        retryDelayMs: 0,
        sleepFn: async () => {},
      },
    );
    expect(completions).toBe(2);
    expect(text).toBe("Start with the mandatory tasks.");
    expect(result).toEqual({ ok: true, modelId: "fast/model:free" });
  });

  it("does not call a second model after a delta was forwarded", async () => {
    const state: FakeOpenRouterState = {
      models: [
        {
          id: "free-a",
          pricing: { prompt: "0", completion: "0", request: "0" },
        },
        {
          id: "free-b",
          pricing: { prompt: "0", completion: "0", request: "0" },
        },
      ],
      responses: new Map([
        [
          "free-a",
          {
            status: 200,
            stream: [
              'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
            ],
          },
        ],
      ]),
      calls: [],
      forwardedDelta: false,
    };
    const deps = createFakeOpenRouter(state);
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      deps,
    );
    expect(text).toBe("partial");
    expect(result.ok).toBe(true);
    const models = state.calls
      .filter((c) => c.url.includes("completions"))
      .map((c) => (c.body as { model: string }).model);
    expect(models).toEqual(["free-a"]);
  });

  function sequenceFetch(steps: Array<{ status: number; body?: string } | { text: string; model?: string }>) {
    const encoder = new TextEncoder();
    let completions = 0;
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/models")) {
        return new Response(
          JSON.stringify({
            data: [
              { id: "openrouter/free", pricing: { prompt: "0", completion: "0" } },
            ],
          }),
          { status: 200 },
        );
      }
      const step = steps[Math.min(completions, steps.length - 1)];
      completions += 1;
      if (!step || !("text" in step)) {
        return new Response(step && "body" in step ? step.body ?? "" : "", {
          status: step && "status" in step ? step.status : 500,
        });
      }
      const line = `data: ${JSON.stringify({
        ...(step.model ? { model: step.model } : {}),
        choices: [{ delta: { content: step.text } }],
      })}\n\n`;
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(line));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as typeof fetch;
    return { fetchFn, calls: () => completions };
  }

  it("retries openrouter/free after an upstream 429 and uses the next reply", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const fake = sequenceFetch([
      { status: 429, body: "upstream rate limit" },
      { text: "Here is your plan.", model: "fast/model:free" },
    ]);
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "Help me plan my day" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      { fetchFn: fake.fetchFn, now: () => Date.now() },
    );
    expect(fake.calls()).toBe(2);
    expect(text).toBe("Here is your plan.");
    expect(result).toEqual({ ok: true, modelId: "fast/model:free" });
  });

  it("retries openrouter/free after a privacy 404 and uses the next reply", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const fake = sequenceFetch([
      { status: 404, body: "no allowed providers" },
      { text: "Try these three tasks first.", model: "fast/model:free" },
    ]);
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "Help me plan my day" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      { fetchFn: fake.fetchFn, now: () => Date.now() },
    );
    expect(fake.calls()).toBe(2);
    expect(text).toBe("Try these three tasks first.");
    expect(result).toEqual({ ok: true, modelId: "fast/model:free" });
  });

  it("keeps hedging past four silent attempts and uses the first reply", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    let completions = 0;
    const encoder = new TextEncoder();
    const fetchFn = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/models")) {
        return new Response(
          JSON.stringify({
            data: [
              { id: "openrouter/free", pricing: { prompt: "0", completion: "0" } },
            ],
          }),
          { status: 200 },
        );
      }
      completions += 1;
      if (completions <= 4) {
        const stalled = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'data: {"model":"slow/reasoner:free","choices":[{"delta":{"reasoning":"thinking"}}]}\n\n',
              ),
            );
            init?.signal?.addEventListener("abort", () => {
              controller.error(new Error("aborted"));
            });
          },
        });
        return new Response(stalled, { status: 200 });
      }
      const fast = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"model":"fast/model:free","choices":[{"delta":{"content":"Start with the mandatory tasks."}}]}\n\n',
            ),
          );
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });
      return new Response(fast, { status: 200 });
    }) as typeof fetch;
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "Help me plan my day" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      { fetchFn, now: () => Date.now(), hedgeDelayMs: 10 },
    );
    expect(completions).toBe(5);
    expect(text).toBe("Start with the mandatory tasks.");
    expect(result).toEqual({ ok: true, modelId: "fast/model:free" });
  });

  it("returns no_qualifying_route when every attempt is a privacy 404", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const fake = sequenceFetch([{ status: 404, body: "no allowed providers" }]);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      { fetchFn: fake.fetchFn, now: () => Date.now() },
    );
    expect(fake.calls()).toBe(8);
    expect(result).toEqual({ ok: false, code: "no_qualifying_route" });
  });

  it("returns free_model_unavailable when failures mix 404 and 402", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const fake = sequenceFetch([
      { status: 404, body: "no allowed providers" },
      { status: 402, body: "payment required" },
    ]);
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "hello" }],
        onDelta: () => {},
        onModel: () => {},
      },
      { fetchFn: fake.fetchFn, now: () => Date.now() },
    );
    expect(fake.calls()).toBe(8);
    expect(result).toEqual({ ok: false, code: "free_model_unavailable" });
  });

  it("waits for the free-tier minute reset after an account 429", async () => {
    process.env.OPENROUTER_FREE_MODELS = "openrouter/free";
    const resetAt = Date.now() + 120;
    const body = JSON.stringify({
      error: {
        message: "Rate limit exceeded: free-models-per-min. ",
        code: 429,
        metadata: {
          headers: { "X-RateLimit-Reset": String(resetAt) },
          limit_source: "openrouter_free_tier_per_minute",
        },
      },
    });
    const fake = sequenceFetch([
      { status: 429, body },
      { status: 429, body },
      { text: "Back after the reset.", model: "fast/model:free" },
    ]);
    let text = "";
    const result = await streamOpenRouterChat(
      {
        context: context(),
        userMessages: [{ role: "user", content: "Help me plan my day" }],
        onDelta: (d) => {
          text += d;
        },
        onModel: () => {},
      },
      { fetchFn: fake.fetchFn, now: () => Date.now() },
    );
    // The two account 429s waited for the reset and did not spend attempts.
    expect(result).toEqual({ ok: true, modelId: "fast/model:free" });
    expect(text).toBe("Back after the reset.");
    expect(fake.calls()).toBe(3);
    expect(Date.now()).toBeGreaterThanOrEqual(resetAt);
  });
});