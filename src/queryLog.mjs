// Per-request query log: one JSON line to Workers Logs (console.log, short
// retention, field search in the dashboard) plus one Analytics Engine data
// point (90 days, SQL API) for trends: refusal rate, doc gaps, top pages.
//
// Redaction: a question containing a secret (containsSecret) is never logged,
// only its outcome. Email addresses are masked. No IPs or user ids.

import { containsSecret } from "./junk.mjs";

const MAX_QUESTION = 500;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;

export function redactQuestion(question) {
  const q = String(question ?? "");
  if (!q.trim() || containsSecret(q)) return null;
  return q.replace(EMAIL, "[email]").slice(0, MAX_QUESTION);
}

// route: chat | search | mcp:ask | mcp:search | mcp:read | mcp (protocol error)
// outcome: answered | empty | refused | shortcut:<kind> | results | error
export function queryEvent({ route, question, outcome, sources = [], followup = false, request, startedAt, now = Date.now() }) {
  const top = sources.bestRawScore ?? sources[0]?.rerankScore; // bestRawScore: see retrieve()
  return {
    route,
    outcome,
    question: redactQuestion(question),
    followup: Boolean(followup),
    topScore: typeof top === "number" ? Number(top.toFixed(3)) : null,
    sources: sources.slice(0, 3).map((s) => s.path || s.url || s.title).filter(Boolean),
    client: clientOf(request, route),
    country: request?.cf?.country ?? null,
    latencyMs: startedAt ? now - startedAt : null,
  };
}

// Docs-site widget vs standalone UI vs MCP/API: the Origin host is enough.
function clientOf(request, route) {
  if (route.startsWith("mcp")) return "mcp";
  const origin = request?.headers?.get("Origin");
  if (!origin) return "none";
  try { return new URL(origin).host; } catch { return "invalid"; }
}

// Analytics Engine layout. Keep column order stable: SQL reads blob1..N by position.
//   blob1 route, blob2 outcome, blob3 question, blob4 client, blob5 country, blob6 sources (space-joined)
//   double1 topScore (-1 = none), double2 latencyMs (-1 = unknown), double3 followup (0/1)
export function toDataPoint(e) {
  return {
    indexes: [e.route],
    blobs: [e.route, e.outcome, e.question ?? "", e.client ?? "", e.country ?? "", e.sources.join(" ")],
    doubles: [e.topScore ?? -1, e.latencyMs ?? -1, e.followup ? 1 : 0],
  };
}

// Never throws: logging must not break a user request.
export function logQuery(env, event) {
  console.log(JSON.stringify({ msg: "query", ...event }));
  try {
    env?.QUERY_LOG?.writeDataPoint(toDataPoint(event));
  } catch (e) {
    console.warn("analytics write failed", e);
  }
}
