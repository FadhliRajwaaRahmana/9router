// Bulk-add API-key planner.
//
// Background: the backend upserts apikey connections BY NAME
// (src/lib/db/repos/connectionsRepo.js ~L144: existing = all.find(c =>
// c.authType === "apikey" && c.name === data.name)). A colliding name
// overwrites an existing key instead of inserting a new one. Bulk-add used to
// derive "<base> <lineIndex>" from the paste position, blind to existing
// names, so re-adding keys often silently replaced earlier ones.
//
// This planner gap-fills the smallest free "<base> <n>" against both existing
// connection names and names already assigned earlier in the same batch, so a
// generated name is never reused and the backend always inserts.
//
// ponytail: only numeric-suffix collision is handled. A user who manually
// types an exact existing non-numbered custom name (no index) will still hit
// the backend upsert — but bulk auto-naming always appends " <n>", so this
// path is unreachable from the bulk modal. Upgrade path: a backend
// "skip-if-exists" flag on POST /api/providers if single-add ever needs it.

/**
 * Parse one pipe-separated bulk line into { baseName, exactName?, apiKey, providerSpecificData? }.
 * @param {string} line
 * @param {{isCloudflareAi?: boolean, isMistralVibe?: boolean}} [opts]
 * @returns {{baseName: string, exactName?: boolean, apiKey: string, providerSpecificData?: object}|null}
 */
function parseLine(line, opts = {}) {
  const { isCloudflareAi = false, isMistralVibe = false } = opts;
  const trimmed = line.trim();
  if (!isCloudflareAi && !isMistralVibe && /^LLM\|/i.test(trimmed)) {
    return { baseName: 'LLM', apiKey: trimmed };
  }

  if (isMistralVibe) {
    // Supported formats for Mistral Vibe:
    //   1) apiKey:sessionCookie
    //   2) name|apiKey:sessionCookie
    //   3) name|apiKey|sessionCookie
    //   4) name|apiKey
    //   5) apiKey
    const pipeParts = trimmed.split("|");
    if (pipeParts.length >= 3) {
      const baseName = pipeParts[0].trim();
      const apiKey = pipeParts[1].trim();
      const sessionCookie = pipeParts.slice(2).join("|").trim();
      const psd = {};
      if (baseName.includes("@")) psd.email = baseName;
      if (sessionCookie) psd.sessionCookie = sessionCookie;
      return {
        baseName: baseName || "Key",
        exactName: Boolean(baseName),
        apiKey,
        ...(Object.keys(psd).length ? { providerSpecificData: psd } : {}),
      };
    }

    if (pipeParts.length === 2) {
      const baseName = pipeParts[0].trim();
      const rest = pipeParts[1].trim();
      const colonIdx = rest.indexOf(":");
      const apiKey = colonIdx !== -1 ? rest.slice(0, colonIdx).trim() : rest;
      const sessionCookie = colonIdx !== -1 ? rest.slice(colonIdx + 1).trim() : "";
      const psd = {};
      if (baseName.includes("@")) psd.email = baseName;
      if (sessionCookie) psd.sessionCookie = sessionCookie;
      return {
        baseName: baseName || "Key",
        exactName: Boolean(baseName),
        apiKey,
        ...(Object.keys(psd).length ? { providerSpecificData: psd } : {}),
      };
    }

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx !== -1) {
      const apiKey = trimmed.slice(0, colonIdx).trim();
      const sessionCookie = trimmed.slice(colonIdx + 1).trim();
      return {
        baseName: "Key",
        apiKey,
        ...(sessionCookie ? { providerSpecificData: { sessionCookie } } : {}),
      };
    }

    return { baseName: "Key", apiKey: trimmed };
  }

  const parts = trimmed.split("|");

  if (isCloudflareAi && parts.length >= 3) {
    // name|apiKey|accountId  (apiKey may itself contain pipes)
    const baseName = parts[0].trim();
    const apiKey = parts.slice(1, -1).join("|").trim();
    const accountId = parts[parts.length - 1].trim();
    return {
      baseName: baseName || "Key",
      apiKey,
      providerSpecificData: { accountId },
    };
  }

  if (parts.length >= 2) {
    // name|apiKey  (apiKey may itself contain pipes)
    const baseName = parts[0].trim();
    const apiKey = parts.slice(1).join("|").trim();
    return { baseName: baseName || "Key", apiKey };
  }

  // apiKey only — auto-named "Key N"
  const apiKey = parts[0].trim();
  return { baseName: "Key", apiKey };
}

// Exact names (user typed one) are kept verbatim; generated ones always get
// a numeric suffix so the backend's upsert-by-name never overwrites.
function allocateUniqueName(used, baseName, preferExact = false) {
  const base = (baseName || "Key").trim() || "Key";
  if (preferExact && !used.has(base.toLowerCase())) {
    used.add(base.toLowerCase());
    return base;
  }
  let idx = preferExact ? 2 : 1;
  let name;
  for (;;) {
    name = `${base} ${idx}`;
    if (!used.has(name.toLowerCase())) break;
    idx += 1;
  }
  used.add(name.toLowerCase());
  return name;
}

/**
 * Plan a bulk add: parse lines, assign collision-free "<base> <n>" names.
 *
 * @param {string[]} lines raw paste lines
 * @param {string[]|null|undefined} existingNames connection names already saved
 * @param {{isCloudflareAi?: boolean, isMistralVibe?: boolean}} [opts]
 * @returns {{name: string, apiKey: string, skipped: boolean, providerSpecificData?: object}[]}
 */
export function planBulkAdd(lines, existingNames, opts = {}) {
  const { isCloudflareAi = false, isMistralVibe = false } = opts;

  const safeExisting = Array.isArray(existingNames) ? existingNames : [];
  const used = new Set(safeExisting.map((n) => (typeof n === "string" ? n.toLowerCase() : "")));

  const out = [];
  for (const raw of lines) {
    const line = typeof raw === "string" ? raw.trim() : "";
    if (!line) continue;

    const parsed = parseLine(line, { isCloudflareAi, isMistralVibe });
    if (!parsed || !parsed.apiKey) continue;

    const name = allocateUniqueName(used, parsed.baseName, parsed.exactName === true);

    const entry = { name, apiKey: parsed.apiKey, skipped: false };
    if (parsed.providerSpecificData) entry.providerSpecificData = parsed.providerSpecificData;
    out.push(entry);
  }
  return out;
}
