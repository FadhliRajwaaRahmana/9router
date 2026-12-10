// HTTP status codes
export const HTTP_STATUS = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  NOT_ACCEPTABLE: 406,
  REQUEST_TIMEOUT: 408,
  RATE_LIMITED: 429,
  SERVER_ERROR: 500,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504
};

// Re-export error config (backward compat)
export { ERROR_TYPES, DEFAULT_ERROR_MESSAGES, BACKOFF_CONFIG, COOLDOWN_MS } from "./errorConfig.js";

// Cache TTLs (seconds)
export const CACHE_TTL = {
  userInfo: 300,    // 5 minutes
  modelAlias: 3600  // 1 hour
};

// Memory management config
export const MEMORY_CONFIG = {
  sessionTtlMs: 2 * 60 * 60 * 1000,
  sessionCleanupIntervalMs: 30 * 60 * 1000,
  dnsCacheTtlMs: 60 * 60 * 1000, // Optimization #7: Increase from 5min to 1 hour
  proxyDispatchersMaxSize: 20,
};

// Parse a positive integer env override, falling back to a default.
function envMs(name, def) {
  const raw = process.env[name];
  if (raw == null || raw === "") return def;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : def;
}

function envUrl(name, def) {
  const raw = process.env[name]?.trim();
  return raw || def;
}

// Positive integer env override (token counts, durations in plain units).
function envPositiveInt(name, def) {
  const raw = process.env[name];
  if (raw == null || raw === "") return def;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : def;
}

// SearXNG endpoint used by the unauthenticated web-search provider.
// Configure this for a separate Docker service or remote SearXNG instance.
export const SEARXNG_URL = envUrl("SEARXNG_URL", "http://localhost:8888/search");

// Inter-chunk stall timeout (once tokens are flowing). Generous headroom so
// slow reasoning models aren't aborted mid-stream. Env: STREAM_STALL_TIMEOUT_MS.
export const STREAM_STALL_TIMEOUT_MS = envMs("STREAM_STALL_TIMEOUT_MS", 360 * 1000);

// Time-to-first-token timeout (prompt prefill). Env: STREAM_FIRST_CHUNK_TIMEOUT_MS.
export const STREAM_FIRST_CHUNK_TIMEOUT_MS = envMs("STREAM_FIRST_CHUNK_TIMEOUT_MS", 200 * 1000);

// Combo empty-content failover: how long a 2xx stream may be held while waiting for its first
// content-bearing frame before committing to that model (fail-open on expiry).
// Env: EMPTY_PEEK_DEADLINE_MS.
export const EMPTY_PEEK_DEADLINE_MS = envMs("EMPTY_PEEK_DEADLINE_MS", 45 * 1000);

// Fetch connect timeout: abort if upstream doesn't return response headers within this duration
export const FETCH_CONNECT_TIMEOUT_MS = envMs("FETCH_CONNECT_TIMEOUT_MS", 60 * 1000);

// MiniMax Code/Mavis gateways can delay response headers until generation has
// finished, so they get their own (overridable) budget.
export const MINIMAX_CODE_RESPONSE_HEADERS_TIMEOUT_MS = envMs(
  "MINIMAX_CODE_RESPONSE_HEADERS_TIMEOUT_MS",
  FETCH_CONNECT_TIMEOUT_MS
);

// Above this budget a connect timeout is treated as "upstream unreachable"
// rather than "upstream slow", so BaseExecutor fails fast instead of retrying.
// A retry only pays off when the window is short enough that a healthy
// upstream could plausibly have been cut off; with a large window (antigravity
// uses 120 s) a timeout at the full budget means no route to the host, and
// retrying just multiplies the stall. Env: NO_RETRY_TIMEOUT_MS.
// Hanya berlaku untuk provider tanpa `noRetryTimeoutMs` sendiri.
//
// Default 60 detik membuat nilai ini SAMA PERSIS dengan FETCH_CONNECT_TIMEOUT_MS
// di atas, sehingga perbandingan `timeoutMs >= noRetryTimeoutMs` di
// executors/base.js selalu benar dan jalur fail-fast "upstream tidak terjangkau"
// menyala untuk SEMUA provider — termasuk yang sebenarnya cuma lambat, yang
// jadi tidak pernah diulang padahal seharusnya boleh.
//
// 90 detik memberi jarak yang jelas: timeout standar kini selalu di bawahnya,
// sementara provider yang memang menyetel timeout besar (mis. antigravity
// 120 detik) tetap melewatinya dan tetap fail-fast seperti yang dirancang.
// Provider yang ingin fail-fast sendiri menyetel `noRetryTimeoutMs` di
// transport-nya, dan nilai itu menang (lihat bai dan meta-code).
//
// Env: NO_RETRY_TIMEOUT_MS.
export const NO_RETRY_TIMEOUT_MS = envMs("NO_RETRY_TIMEOUT_MS", 90 * 1000);

// Gemini native TTS fetch timeout: abort if Google does not return response headers in time.
export const GEMINI_NATIVE_TTS_FETCH_TIMEOUT_MS = envMs("GEMINI_NATIVE_TTS_FETCH_TIMEOUT_MS", 45 * 1000);

// Default token limits
export const DEFAULT_MAX_TOKENS = 64000;
export const DEFAULT_MIN_TOKENS = 32000;

export const TOKEN_SAVER_HEADER = "x-9router-token-saver";

// ─── Reasoning-model token floor (openai-compatible upstreams) ───────────
// Reasoning models spend the whole completion budget on hidden thinking and
// then emit nothing. Measured live against api.river.ai (2026-10-25):
//   max_tokens 300 → completion 300, reasoning 300, content 0, finish=length
// The client sees a truncated turn and reports "[Tool use interrupted]" when
// the budget ran out before the tool call could be emitted.
//
// Matched by upstream HOST rather than provider id: these are user-created
// `openai-compatible-<uuid>` nodes whose ids differ per installation.
export const REASONING_TOKEN_FLOOR = envPositiveInt("REASONING_TOKEN_FLOOR", 4096);
export const REASONING_FLOOR_HOSTS = new Set([
  "api.river.ai",
]);

// ─── Meta max-effort token floor ───────────────────────────────────────────
// Muse Spark with reasoning_effort=max burns the whole budget on hidden
// reasoning, then returns an empty turn (finish stop, content ""). Measured
// live 2026-10-28 via 9router: a trivial "2+2=?" consumed 385 reasoning tokens;
// a 5-paragraph essay with max_tokens 2048 returned 1 event + empty content
// while xhigh on the same prompt returned 2102 chars. The failure is NOT
// deterministic — the same max/2048 combo succeeded on a second prompt — so
// the floor must be generous, not exact.
// Env: META_MAX_EFFORT_FLOOR.
export const META_MAX_EFFORT_FLOOR = envPositiveInt("META_MAX_EFFORT_FLOOR", 8192);
// Providers whose reasoning runs on Meta's Responses API.
export const META_EFFORT_PROVIDERS = new Set([
  "muse",
]);

// ─── Tool-name length ceiling per provider ───────────────────────────────
// Some upstreams reject a request outright when a tool name is too long:
//   Meta (muse) → HTTP 400 `name must be at most 64 characters, got 74`
// Measured 2026-10-27 with the MCP aiven tool
// `mcp__aiven__aiven_vcs_integration_repository_container_manifest_files_list`
// (74 chars). CodeBuddy accepts the same name, so the limit is per-upstream.
//
// Clients build MCP tool names as `mcp__<server>__<tool>`, so a single long
// server tool name makes the WHOLE request fail — every model on that provider
// becomes unusable, not just the one tool. Names are shortened on the way out
// and restored on the way back (toolNameMap), so the client still sees its own
// spelling.
export const TOOL_NAME_MAX_BY_PROVIDER = {
  muse: 64,
};

// Retry config for 429 responses (legacy - kept for backward compatibility)
export const RETRY_CONFIG = {
  maxAttempts: 2,
  delayMs: 2000
};

// Default retry config by status code: { attempts, delayMs }
// Backward compat: if value is a number, treated as attempts with RETRY_CONFIG.delayMs
export const DEFAULT_RETRY_CONFIG = {
  429: { attempts: 0, delayMs: 0 },
  502: { attempts: 3, delayMs: 3000 },
  503: { attempts: 3, delayMs: 2000 },
  504: { attempts: 2, delayMs: 3000 }
};

// Normalize a retry entry to { attempts, delayMs }
export function resolveRetryEntry(entry) {
  if (entry == null) return { attempts: 0, delayMs: RETRY_CONFIG.delayMs };
  if (typeof entry === "number") return { attempts: entry, delayMs: RETRY_CONFIG.delayMs };
  return {
    attempts: entry.attempts || 0,
    delayMs: entry.delayMs != null ? entry.delayMs : RETRY_CONFIG.delayMs
  };
}

// Requests containing these texts will bypass provider
export const SKIP_PATTERNS = [
  "Please write a 5-10 word title for the following conversation:"
];
