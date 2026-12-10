// OpenAI-compatible error types mapping (client-facing)
export const ERROR_TYPES = {
  400: { type: "invalid_request_error", code: "bad_request" },
  401: { type: "authentication_error", code: "invalid_api_key" },
  402: { type: "billing_error", code: "payment_required" },
  403: { type: "permission_error", code: "insufficient_quota" },
  404: { type: "invalid_request_error", code: "model_not_found" },
  406: { type: "invalid_request_error", code: "model_not_supported" },
  429: { type: "rate_limit_error", code: "rate_limit_exceeded" },
  500: { type: "server_error", code: "internal_server_error" },
  502: { type: "server_error", code: "bad_gateway" },
  503: { type: "server_error", code: "service_unavailable" },
  504: { type: "server_error", code: "gateway_timeout" }
};

// Default error messages per status code (client-facing)
export const DEFAULT_ERROR_MESSAGES = {
  400: "Bad request",
  401: "Invalid API key provided",
  402: "Payment required",
  403: "You exceeded your current quota",
  404: "Model not found",
  406: "Model not supported",
  429: "Rate limit exceeded",
  500: "Internal server error",
  502: "Bad gateway - upstream provider error",
  503: "Service temporarily unavailable",
  504: "Gateway timeout"
};

// Exponential backoff config for rate limits (burst cooldown)
// Capped at 30s so multi-account pools never get completely starved for minutes.
export const BACKOFF_CONFIG = {
  base: 2000,
  max: 30 * 1000,
  maxLevel: 5
};

// Default cooldown for transient/unknown errors
export const TRANSIENT_COOLDOWN_MS = 30 * 1000;

// Cap for provider-reported rate limit cooldown (e.g. codex resets_at can be 5-6h).
//
// Raised from 30 min. Google's Cloud Code 429 body carries an exact reset
// moment — `quotaResetTimeStamp` — and a weekly free-tier quota commonly resets
// DAYS out ("Resets in 149h50m20s"). Truncating that to 30 min made the router
// re-probe a dead account every half hour for the rest of the week: every probe
// is a full upstream round trip (~16s) plus a fallback hop.
//
// 7 days is chosen to cover a weekly quota window with slack; anything longer
// is treated as a malformed value rather than a real reset.
export const MAX_RATE_LIMIT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

// Antigravity lock ceiling. Kept separate because its reset is genuinely long
// (weekly pool) and the 429 is per MODEL — locking one model leaves the
// account's other pools usable, so a long lock costs far less than re-probing.
export const MAX_ANTIGRAVITY_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

// Cooldown durations (ms)
const COOLDOWN = {
  long: 2 * 60 * 1000,
  short: 5 * 1000,
};

// CodeBuddy channel-check lock. Short on purpose: the failure is a per-call
// gateway verdict that clears as soon as the identity headers repair it, and
// the connection may still serve its other models. See ERROR_RULES below.
const CODEBUDDY_LOCK_MS = 15 * 1000;

// CodeBuddy account-restriction lock (code 11140 "unusual activity"). LONG on
// purpose, and the opposite intent from the channel lock above: a restricted
// account that keeps getting probed every 15s looks exactly like the "unusual
// activity" that triggered the restriction, so hammering it deepens the ban.
// Park it for 24h; other accounts on the same provider still serve traffic.
const CODEBUDDY_RESTRICTED_MS = 24 * 60 * 60 * 1000;

// Token Harbor server-busy throttle. The upstream answers 429 `server_busy`
// ("under heavy load ... slowed down for a few minutes") AND sends
// `Retry-After: 60` on every such response. Before this rule the body matched
// no text rule — it says "rate_limit_error" with an underscore while the rule
// below looks for "rate limit" with a space — so it fell through to the bare
// `status: 429` rule and parked the account for the 2 s backoff base, far
// short of the minute the server asks for. Requests arrive about every 15 s,
// so the account was re-probed several times before it could recover.
// 60 s matches the Retry-After the server already sends; it is a literal
// cooldownMs (no `backoff`), so BACKOFF_CONFIG.max does not cap it.
const TOKENHARBOR_BUSY_MS = 60 * 1000;

/**
 * Unified error classification rules.
 * Checked top-to-bottom: text rules first (by order), then status rules.
 * Each rule: { text?, status?, cooldownMs?, backoff? }
 *   - text: substring match (case-insensitive) on error message
 *   - status: HTTP status code match
 *   - cooldownMs: fixed cooldown duration
 *   - backoff: true = use exponential backoff (rate limit)
 */
export const ERROR_RULES = [
  // --- Text-based rules (checked first, order = priority) ---
  { provider: "codex", text: "model is not supported when using codex with a chatgpt account", cooldownMs: MAX_RATE_LIMIT_COOLDOWN_MS },
  { text: "no credentials",           cooldownMs: COOLDOWN.long },
  { text: "request not allowed",      cooldownMs: COOLDOWN.short },
  { text: "improperly formed request", cooldownMs: COOLDOWN.long },

  // Token Harbor server-busy. MUST sit above the generic rate-limit wording
  // below: it is a server-load verdict with a stated one-minute horizon, not
  // the per-account "rate limit reached ... next request in 42 s" case, and
  // the bare 2 s backoff it used to get was an order of magnitude too short.
  // A literal cooldownMs (not `backoff`) so the 30 s BACKOFF_CONFIG.max does
  // not silently cap it; see TOKENHARBOR_BUSY_MS.
  { provider: "tokenharbor", text: "server_busy",      cooldownMs: TOKENHARBOR_BUSY_MS },
  { provider: "tokenharbor", text: "under heavy load", cooldownMs: TOKENHARBOR_BUSY_MS },

  { text: "rate limit",               backoff: true },
  { text: "too many requests",        backoff: true },
  { text: "quota exceeded",           backoff: true },
  { text: "capacity",                 backoff: true },
  { text: "overloaded",               backoff: true },

  // CodeBuddy account restriction (HTTP 403, code 11140 "unusual activity").
  // MUST come before the generic "request illegal" rules below: the 11140
  // body also contains the phrase "request illegal" (msg field), so without
  // these specific rules a restricted account would fall into the 15s channel
  // lock and get hammered every 15s across every model — the exact pattern
  // that deepens the restriction instead of letting it lapse.
  { provider: "codebuddy-intl", text: "11140", cooldownMs: CODEBUDDY_RESTRICTED_MS },
  { provider: "codebuddy-intl", text: "unusual activity", cooldownMs: CODEBUDDY_RESTRICTED_MS },
  { provider: "codebuddy-intl", text: "restricted", cooldownMs: CODEBUDDY_RESTRICTED_MS },
  { provider: "codebuddy-cn", text: "11140", cooldownMs: CODEBUDDY_RESTRICTED_MS },
  { provider: "codebuddy-cn", text: "unusual activity", cooldownMs: CODEBUDDY_RESTRICTED_MS },
  { provider: "codebuddy-cn", text: "限制使用", cooldownMs: CODEBUDDY_RESTRICTED_MS },

  // CodeBuddy channel check (HTTP 400, code 11128 "request illegal"). The
  // gateway refuses calls it can't attribute to an official client, so this
  // reads like a client-side 400 — but it is scoped to ONE connection, not to
  // the request body. Without a rule it fell through to the generic
  // "4xx = client's fault, do not fall back" branch below, so a combo stopped
  // dead on that model instead of advancing (upstream #5024). Backoff is
  // deliberately short and NOT exponential: a stale credential or a rotated
  // channel check must not park a whole provider for minutes.
  { provider: "codebuddy-intl", text: "request illegal", cooldownMs: CODEBUDDY_LOCK_MS },
  { provider: "codebuddy-intl", text: "channel verification", cooldownMs: CODEBUDDY_LOCK_MS },
  { provider: "codebuddy-intl", text: "not sent from an official client", cooldownMs: CODEBUDDY_LOCK_MS },
  { provider: "codebuddy-cn", text: "请求非法", cooldownMs: CODEBUDDY_LOCK_MS },
  { provider: "codebuddy-cn", text: "request illegal", cooldownMs: CODEBUDDY_LOCK_MS },

  // Mistral Vibe: account-scoped cooldowns prevent hammering dead/exhausted/rate-limited keys.
  { provider: "mistralvibe", status: 401, cooldownMs: 30 * 60 * 1000, accountScoped: true },
  { provider: "mistralvibe", status: 402, cooldownMs: 60 * 60 * 1000, accountScoped: true },
  { provider: "mistralvibe", status: 403, cooldownMs: 30 * 60 * 1000, accountScoped: true },
  { provider: "mistralvibe", status: 429, backoff: true, accountScoped: true },
  // Minimax Api: account-scoped cooldowns prevent hammering empty/revoked/rate-limited JWT accounts.
  { provider: "minimaxapi", status: 401, cooldownMs: 15 * 60 * 1000, accountScoped: true },
  { provider: "minimaxapi", status: 402, cooldownMs: 30 * 60 * 1000, accountScoped: true },
  { provider: "minimaxapi", status: 403, cooldownMs: 30 * 60 * 1000, accountScoped: true },
  { provider: "minimaxapi", status: 429, backoff: true, accountScoped: true },

  // --- Status-based rules (fallback when text doesn't match) ---
  { status: 401, cooldownMs: COOLDOWN.long },
  { status: 402, cooldownMs: COOLDOWN.long },
  { status: 403, cooldownMs: COOLDOWN.long },
  { status: 404, cooldownMs: COOLDOWN.long },
  { status: 429, backoff: true },
];

// Backward compat: COOLDOWN_MS object (used by index.js re-export)
export const COOLDOWN_MS = {
  unauthorized: COOLDOWN.long,
  paymentRequired: COOLDOWN.long,
  notFound: COOLDOWN.long,
  transient: TRANSIENT_COOLDOWN_MS,
  requestNotAllowed: COOLDOWN.short,
};
