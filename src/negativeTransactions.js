// Job 2: queue new negative charges (corrections/refunds on a charge) from the
// FinanceSync API (GET /api/negative-transaction) as Zalo messages.
//
// All new transactions of a run go into ONE row in the LalunaZaloChatBot
// Supabase table `zalo_queue` (kind "negative-transaction",
// data = { transactions: [...] }), so the bot sends them as one message to the
// Zalo group set for that kind in `zalo_kinds`.
//
// The API returns the 10 most recent ones; transactions already queued are
// tracked by TransactionID in state/negative-transactions.json, which the
// workflow commits back to the repo after the run.

import { readFile, writeFile } from "node:fs/promises";

// DRY_RUN=1 prints the rows instead of queueing them and leaves state untouched.
const DRY_RUN = Boolean(process.env.DRY_RUN);
const STATE_PATH = new URL("../state/negative-transactions.json", import.meta.url);
const MAX_TRACKED_IDS = 100;
const QUEUE_KIND = "negative-transaction";

async function fetchNegativeTransactions() {
  const base = process.env.FINANCESYNC_URL;
  const key = process.env.FINANCESYNC_API_KEY;
  if (!base) throw new Error("Missing FINANCESYNC_URL environment variable");
  if (!key) throw new Error("Missing FINANCESYNC_API_KEY environment variable");

  const res = await fetch(`${base.replace(/\/+$/, "")}/api/negative-transaction`, {
    headers: { "x-api-key": key },
    signal: AbortSignal.timeout(60_000)
  });
  if (!res.ok) {
    throw new Error(`FinanceSync request failed: ${res.status} ${res.statusText} - ${await res.text()}`);
  }
  const body = await res.json();
  return body.rows;
}

// Same as laluna-tailor's lib/zaloQueue.ts: the secret key bypasses Row Level
// Security, so it lives only in .env / GitHub secrets.
async function insertQueueRow(data) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY environment variable");

  const headers = { apikey: key, "Content-Type": "application/json", Prefer: "return=minimal" };
  // Legacy service_role keys are JWTs and must also go in Authorization; new sb_secret_ keys must not.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;

  const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/zalo_queue`, {
    method: "POST",
    headers,
    body: JSON.stringify({ kind: QUEUE_KIND, data }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase insert into zalo_queue returned ${res.status}: ${text.slice(0, 300)}`);
  }
}

async function loadState() {
  try {
    const parsed = JSON.parse(await readFile(STATE_PATH, "utf-8"));
    return { postedIds: Array.isArray(parsed.postedIds) ? parsed.postedIds : [] };
  } catch (err) {
    if (err.code === "ENOENT") return { postedIds: [] };
    throw err;
  }
}

async function saveState(state) {
  if (DRY_RUN) return;
  const trimmed = {
    postedIds: state.postedIds.slice(-MAX_TRACKED_IDS),
    lastRunAt: new Date().toISOString()
  };
  await writeFile(STATE_PATH, JSON.stringify(trimmed, null, 2) + "\n", "utf-8");
}

// One entry of data.transactions, as the bot's negative-transaction form reads it
// (LalunaZaloChatBot src/forms.js). TransactionID is deliberately left out: it's
// only used here, in the state file.
function toQueueItem(t) {
  return {
    postDate: t["Ngày Post"],
    amount: t["Đã Post"],
    description: t["Nội Dung Diễn Dãi"],
    checkIn: t["Check in"],
    checkOut: t["Check out"],
    folio: t["Folio"],
    room: t["Room"] == null ? null : String(t["Room"]).trim()
  };
}

async function main() {
  const rows = await fetchNegativeTransactions();
  const state = await loadState();
  const done = new Set(state.postedIds);
  // API is newest first; queue oldest first so the chat reads in order.
  const newRows = rows.filter((t) => !done.has(String(t.TransactionID))).reverse();

  if (newRows.length === 0) {
    console.log("No new negative transactions since last run.");
    return;
  }

  const ids = newRows.map((t) => String(t.TransactionID));
  const data = { transactions: newRows.map(toQueueItem) };

  if (DRY_RUN) {
    console.log(`[DRY RUN] would queue 1 row with transactions ${ids.join(", ")}:`);
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  await insertQueueRow(data);
  state.postedIds.push(...ids);
  await saveState(state);
  console.log(`Queued 1 row with ${ids.length} transaction(s): ${ids.join(", ")}.`);
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exitCode = 1;
});
