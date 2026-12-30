// Job 3: email each checked-in guest staying tonight, once per reservation and
// email, using the FinanceSync API (GET /api/inhouse-guest-email). The API
// returns one row per ConfirmNum and email, with the guests' first names in
// Name ("JANE/JOHN").
//
// Sender:
//   - Booking.com, Agoda and Expedia relay addresses (OTA_DOMAINS below) are
//     sent from the hotel's Gmail account over SMTP, with an App Password.
//   - Every other address is sent from support@lalunahoian.services via Resend.
//   - Agoda addresses (NO_LINK_DOMAINS) get a short version with no address at
//     all, pointing to the QR code shown at check-in (Agoda hides links).
//   - Addresses in SKIP_DOMAINS (none at the moment) are not emailed, only
//     recorded in the state file as done.
//
// Rows already emailed are tracked in state/inhouse-guest-email.json as
// SHA-256 hashes of "ConfirmNum|email" followed by the kind of guest
// ("<hash>|agoda"), never as readable emails: the repo and its Actions logs are
// public. For the same reason this script never logs an email address, a domain
// or a name, only hash prefixes, kinds and counts.

import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import { buildEmail } from "./inhouseGuestEmailTemplate.js";

// DRY_RUN=1 prints what would be sent (masked) and sends nothing.
// TEST_TO=<address> sends every email to that address instead of the guest.
// Neither writes state.
const DRY_RUN = Boolean(process.env.DRY_RUN);
const TEST_TO = process.env.TEST_TO?.trim() || null;
const STATE_PATH = new URL("../state/inhouse-guest-email.json", import.meta.url);
// About 20 rows a day, so this covers well over a year of stays.
const MAX_TRACKED_KEYS = 10_000;

const GMAIL_USER = process.env.GMAIL_USER || "hoianlaluna@gmail.com";
const SENDER_NAME = "Laluna Hoi An Riverside Hotel & Spa";
const RESEND_FROM = process.env.RESEND_FROM || `"${SENDER_NAME}" <support@lalunahoian.services>`;

// Relay addresses of the booking sites, checked against real guest data on
// 2026-12-11 (e.g. name.123456@guest.booking.com).
const OTA_DOMAINS = ["guest.booking.com", "agoda-messaging.com", "m.expediapartnercentral.com"];

// Get the short version with no address: Agoda's messaging hid the https link (seen
// 2026-12-12), the plain address and the "[dot]" spelling. Booking.com shows the link
// (checked), and so does Expedia (seen 2026-12-30).
const NO_LINK_DOMAINS = ["agoda-messaging.com"];

// Get the text without "&" and "'": Expedia's messaging showed them as "&amp;" and "&#39;"
// (seen 2026-12-30).
const NO_HTML_SYMBOL_DOMAINS = ["m.expediapartnercentral.com"];

// Not emailed at all, only recorded in the state file as done. Agoda was here from
// 2026-12-12 to 2026-12-16; the Agoda guests skipped then stay recorded as done.
const SKIP_DOMAINS = [];

function domainMatches(email, domains) {
  const domain = email.split("@").pop().toLowerCase();
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}

function isOtaEmail(email) {
  return domainMatches(email, OTA_DOMAINS);
}

// The kind of guest, saved next to each hash in the state file. Only these four
// words, never the domain itself: a guest's own domain (e.g. a company's) could hint
// who they are, and the repo is public.
const GUEST_KINDS = [
  ["booking", "guest.booking.com"],
  ["agoda", "agoda-messaging.com"],
  ["expedia", "m.expediapartnercentral.com"],
];

function guestKind(email) {
  return GUEST_KINDS.find(([, domain]) => domainMatches(email, [domain]))?.[0] ?? "direct";
}

// Now in Vietnam time as "dd/mm/yyyy HH:mm", e.g. "17/12/2026 16:30".
function vietnamNow() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date()).map((x) => [x.type, x.value])
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

// State entries are "<hash>|<kind>|<sent at, Vietnam time>"; entries saved before
// 2026-12-17 are a bare hash.
function stateEntry(key, email) {
  return `${key}|${guestKind(email)}|${vietnamNow()}`;
}

function hashOf(entry) {
  return String(entry).split("|")[0];
}

function keyFor(row) {
  const raw = `${String(row.ConfirmNum).trim()}|${String(row.Email).trim().toLowerCase()}`;
  return createHash("sha256").update(raw).digest("hex");
}

// "JANE/JOHN" -> "Jane & John"; "ANNA/JANE/JOHN" -> "Anna, Jane & John".
function greetingFor(names) {
  const list = String(names || "")
    .split("/")
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => n.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase()));
  if (list.length === 0) return "Guest";
  if (list.length === 1) return list[0];
  return `${list.slice(0, -1).join(", ")} & ${list.at(-1)}`;
}

async function fetchGuests() {
  const base = process.env.FINANCESYNC_URL;
  const key = process.env.FINANCESYNC_API_KEY;
  if (!base) throw new Error("Missing FINANCESYNC_URL environment variable");
  if (!key) throw new Error("Missing FINANCESYNC_API_KEY environment variable");

  const res = await fetch(`${base.replace(/\/+$/, "")}/api/inhouse-guest-email`, {
    headers: { "x-api-key": key },
    signal: AbortSignal.timeout(60_000)
  });
  if (!res.ok) {
    throw new Error(`FinanceSync request failed: ${res.status} ${res.statusText} - ${await res.text()}`);
  }
  const body = await res.json();
  return body.rows;
}

let gmailTransport = null;
function gmail() {
  if (!gmailTransport) {
    const pass = process.env.GMAIL_APP_PASSWORD;
    if (!pass) throw new Error("Missing GMAIL_APP_PASSWORD environment variable");
    gmailTransport = nodemailer.createTransport({
      service: "gmail",
      auth: { user: GMAIL_USER, pass: pass.replace(/\s+/g, "") }
    });
  }
  return gmailTransport;
}

async function sendViaGmail(to, email) {
  await gmail().sendMail({
    from: { name: SENDER_NAME, address: GMAIL_USER },
    to,
    subject: email.subject,
    text: email.text
  });
}

async function sendViaResend(to, email) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Missing RESEND_API_KEY environment variable");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: RESEND_FROM, to: [to], subject: email.subject, text: email.text }),
    signal: AbortSignal.timeout(30_000)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Resend returned ${res.status}: ${text.slice(0, 300)}`);
  }
}

async function loadState() {
  try {
    const parsed = JSON.parse(await readFile(STATE_PATH, "utf-8"));
    return { sentKeys: Array.isArray(parsed.sentKeys) ? parsed.sentKeys : [] };
  } catch (err) {
    if (err.code === "ENOENT") return { sentKeys: [] };
    throw err;
  }
}

async function saveState(state) {
  const trimmed = {
    sentKeys: state.sentKeys.slice(-MAX_TRACKED_KEYS),
    lastRunAt: new Date().toISOString()
  };
  await writeFile(STATE_PATH, JSON.stringify(trimmed, null, 2) + "\n", "utf-8");
}

async function main() {
  const rows = await fetchGuests();
  const state = await loadState();
  const done = new Set(state.sentKeys.map(hashOf));
  const newRows = rows
    .filter((r) => r.Email && String(r.Email).includes("@"))
    .filter((r) => !done.has(keyFor(r)));

  if (newRows.length === 0) {
    console.log(`No new guests to email (${rows.length} row(s) from the API, all sent before).`);
    return;
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of newRows) {
    const key = keyFor(row);
    const to = String(row.Email).trim();

    if (domainMatches(to, SKIP_DOMAINS)) {
      skipped++;
      console.log(`${DRY_RUN ? "[DRY RUN] would skip" : "Skipped"} ${key.slice(0, 12)} (not emailed, recorded as done)`);
      if (!DRY_RUN && !TEST_TO) {
        state.sentKeys.push(stateEntry(key, to));
        await saveState(state);
      }
      continue;
    }

    const via = isOtaEmail(to) ? "gmail" : "resend";
    const clickableLink = !domainMatches(to, NO_LINK_DOMAINS);
    const email = buildEmail(
      { names: row.Name, greeting: greetingFor(row.Name), confirmNum: row.ConfirmNum },
      { clickableLink, noHtmlSymbols: domainMatches(to, NO_HTML_SYMBOL_DOMAINS) }
    );
    const label = `${key.slice(0, 12)} ${guestKind(to)} via ${via}${clickableLink ? "" : " (no link)"}`;

    if (DRY_RUN) {
      console.log(`[DRY RUN] would send "${email.subject}" (${label})`);
      continue;
    }

    try {
      if (via === "gmail") await sendViaGmail(TEST_TO || to, email);
      else await sendViaResend(TEST_TO || to, email);
      sent++;
      console.log(`Sent ${label}${TEST_TO ? " (to TEST_TO)" : ""}`);
      // Saved after every send, so a crash later in the run never resends this one.
      if (!TEST_TO) {
        state.sentKeys.push(stateEntry(key, to));
        await saveState(state);
      }
    } catch (err) {
      failed++;
      // The error text can quote the address, so only its first line is logged.
      console.error(`Failed ${label}: ${String(err.message).split("\n")[0].replace(/[^\s@<>"']+@[^\s@<>"']+/g, "<address>")}`);
    }
  }

  gmailTransport?.close();
  if (!DRY_RUN) {
    console.log(`Done: ${sent} sent, ${failed} failed, ${skipped} skipped, ${rows.length - newRows.length} done before.`);
  }
  // Failed rows aren't saved, so the next run retries them.
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exitCode = 1;
});
