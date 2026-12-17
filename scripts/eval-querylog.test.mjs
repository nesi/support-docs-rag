import { redactQuestion, queryEvent, toDataPoint, logQuery } from "../src/queryLog.mjs";

let fail = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) { console.log(`FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); fail++; }
};

// Redaction. Fake secret built at runtime so this file doesn't trip secret scanners.
check("plain", redactQuestion("how do I use slurm"), "how do I use slurm");
check("secret dropped", redactQuestion("my key: secret_key = " + "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"), null);
check("email masked", redactQuestion("account for jane.doe+x@uni.ac.nz please"), "account for [email] please");
check("empty", redactQuestion("   "), null);
check("truncated", redactQuestion("a".repeat(900)).length, 500);

// Event shape.
const req = { headers: new Map([["Origin", "https://docs.nesi.org.nz"]]), cf: { country: "NZ" } };
const sources = [{ path: "a.md", rerankScore: 0.81234 }, { url: "https://x/b" }, { title: "C" }, { path: "d.md" }];
const e = queryEvent({ route: "chat", question: "q", outcome: "answered", sources, followup: true, request: req, startedAt: 1000, now: 1250 });
check("event", e, { route: "chat", outcome: "answered", question: "q", followup: true, topScore: 0.812, sources: ["a.md", "https://x/b", "C"], client: "docs.nesi.org.nz", country: "NZ", latencyMs: 250 });
check("mcp client", queryEvent({ route: "mcp:ask", outcome: "refused", request: req }).client, "mcp");
check("no origin", queryEvent({ route: "search", outcome: "empty", request: { headers: new Map() } }).client, "none");
const refused = Object.assign([], { bestRawScore: 0.31 });
check("near-miss score on refusal", queryEvent({ route: "chat", outcome: "refused", sources: refused }).topScore, 0.31);
check("no request", queryEvent({ route: "chat", outcome: "error" }).topScore, null);

// Data point: stable column order, -1 for missing numbers.
check("datapoint", toDataPoint(e), { indexes: ["chat"], blobs: ["chat", "answered", "q", "docs.nesi.org.nz", "NZ", "a.md https://x/b C"], doubles: [0.812, 250, 1] });
check("datapoint nulls", toDataPoint(queryEvent({ route: "chat", outcome: "error" })).doubles, [-1, -1, 0]);

// logQuery never throws, writes once, and tolerates a missing binding.
const writes = [];
const origLog = console.log, origWarn = console.warn;
console.log = () => {}; console.warn = () => {};
logQuery({ QUERY_LOG: { writeDataPoint: (p) => writes.push(p) } }, e);
logQuery({}, e);
let threw = false;
try { logQuery({ QUERY_LOG: { writeDataPoint: () => { throw new Error("boom"); } } }, e); } catch { threw = true; }
console.log = origLog; console.warn = origWarn;
check("writes", writes.length, 1);
check("no throw", threw, false);

console.log(fail === 0 ? "querylog OK\n" : `${fail} failures\n`);
process.exit(fail === 0 ? 0 : 1);
