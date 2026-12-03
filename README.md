# Laluna Room Service

Two GitHub Actions jobs for Laluna Hoi An, each with its own workflow, script,
state file and secrets. Both are started by [cron-job.org](https://cron-job.org)
calling GitHub's `workflow_dispatch` API.

| # | Job | Workflow | Script | Schedule (Vietnam time) | Output |
|---|---|---|---|---|---|
| 1 | Daily Review Digest | `.github/workflows/daily-reviews.yml` | `src/index.js` | Daily 11:30 | Posts new Booking.com, Agoda and TripAdvisor reviews straight to a Zalo group (Zalo Bot API) |
| 2 | Negative Transactions | `.github/workflows/negative-transactions.yml` | `src/negativeTransactions.js` | Every 15 minutes | Queues new negative charges from the FinanceSync API in Supabase; the LalunaZaloChatBot sends them to Zalo |

The jobs are kept as separate workflows (not one workflow with a job input) so
each gets only its own secrets, has its own run history in the **Actions** tab,
and can be changed or paused alone.

## Job 1: Daily Review Digest

Fetches Laluna Hoi An's Booking.com, Agoda and TripAdvisor reviews via Apify,
translates them to Vietnamese, and posts any new ones to a Zalo group chat,
every day at 11:30am Vietnam time.

1. `fetchReviews.js` calls the Apify `booking-reviews-scraper` actor, and
   `fetchAgodaReviews.js` calls `fast-agoda-reviews-scraper` (with `cutoffDate`
   set to 11 days before today, Vietnam time), and `fetchTripadvisorReviews.js`
   calls `maxcopell~tripadvisor-reviews` (latest 5 reviews, no date cutoff). Each source is
   posted as its own batch (header + one message per review), in the order
   Agoda → Booking → TripAdvisor. Perfect scores are skipped: 10/10 for Booking
   and Agoda, 5/5 for TripAdvisor (shown as x/5).
2. `processReviews.js` filters out reviews already posted (tracked by id in
   `state/last-run.json`), sorts the new ones newest-first, and formats each
   one as a message (translating the liked/disliked text to Vietnamese via
   `translate.js`).
3. `postToZalo.js` posts a header message, then one message per new review,
   to the configured Zalo group.
4. *(Currently disabled at the hotel owner's request.)* `analyzeReviews.js`
   sends the day's new reviews to Gemini (`gemini-flash-lite-latest`) and
   posts a short Vietnamese summary of strong points and weak points as a
   final message. The module is kept but no longer called from `index.js`.
5. The workflow commits the updated `state/last-run.json` back to the repo
   so the same review is never posted twice.

## Job 2: Negative Transactions

Watches for negative charges (non-payment folio transactions with a negative
amount, e.g. corrections or refunds on a charge) and reports them to Zalo.

```
cron-job.org (every 15 min) ──▶ negative-transactions.yml
                                   │
                                   ├─ GET FinanceSync /api/negative-transaction  (10 most recent)
                                   ├─ drop TransactionIDs already in state/negative-transactions.json
                                   ├─ none new? ──▶ stop: nothing inserted, nothing committed
                                   ├─ insert ONE zalo_queue row (Supabase) with all new ones
                                   └─ commit state/negative-transactions.json
                                                       │
LalunaZaloChatBot (VPS, every minute) ◀────────────────┘
   └─ builds the message (src/forms.js) and sends it to the group in zalo_kinds
```

- **Source:** `GET /api/negative-transaction` on the FinanceSync API (header
  `x-api-key`). It returns the 10 most recent negative charges, newest first.
- **One row per run:** all transactions not queued before go into a single
  `zalo_queue` row, `kind = 'negative-transaction'`, oldest first, inserted
  through the Supabase REST API with the secret key. When there are none,
  nothing is inserted.
- **Row `data`:**
  ```json
  { "transactions": [
    { "postDate": "2026-12-02", "amount": -1250000, "description": "Minibar - 02/12",
      "checkIn": "2026-11-30", "checkOut": "2026-12-03", "folio": 55123, "room": "203" }
  ] }
  ```
  `room` may be null. `TransactionID` is deliberately **not** sent: it is kept
  only in the state file, for tracking.
- **Message:** built by the bot's `negative-transaction` form in
  `LalunaZaloChatBot/src/forms.js`; this job never talks to Zalo:
  ```
  ⚠️ Báo cáo giao dịch âm (1)

  1. 🧾 Folio: 55123 - Phòng: 203
  📝 Nội dung: Minibar - 02/12
  💰 Số tiền: -1.250.000 VND
  📅 Ngày post: 02/12/2026
  🏨 Check in: 30/11/2026 - Check out: 03/12/2026
  ```
- **State:** `state/negative-transactions.json` → `postedIds` (last 100
  TransactionIDs). IDs are saved only after the insert succeeds, so a failed
  insert is retried in full on the next run. The first run queues all 10
  current transactions.
- **Limit:** if more than 10 new ones appear between two runs, the oldest of
  them are never queued. At every 15 minutes this is very unlikely.
- **Overlap:** two runs of this job never overlap (`concurrency` group). Both
  workflows `git pull --rebase` before pushing; they commit different state
  files, so this never conflicts.

Needed outside this repo:

- The `negative-transaction` row in the bot's `zalo_kinds` table (Supabase SQL
  Editor). Without it Supabase rejects the insert and the run fails (state is
  not saved, so the next run retries):
  ```sql
  insert into public.zalo_kinds (kind, recipient, expire_minutes)
  values ('negative-transaction', '<exact Zalo group name>', null);
  ```
- The `negative-transaction` form deployed in LalunaZaloChatBot on the VPS.
- The `/api/negative-transaction` endpoint deployed on the FinanceSync VPS.

## Setup

### GitHub secrets

In the GitHub repo, go to **Settings → Secrets and variables → Actions** and add:

Job 1:

- `APIFY_URL` — the full Apify run-sync-get-dataset-items URL (token included)
- `AGODA_URL` — Apify run-sync-get-dataset-items URL for `knagymate~fast-agoda-reviews-scraper` (token included)
- `TRIPADVISOR_URL` — Apify run-sync-get-dataset-items URL for `maxcopell~tripadvisor-reviews` (token included)
- `ZALO_URL` — the full Zalo bot `sendMessage` URL (token included)
- `ZALO_CHAT_ID` — the target Zalo group chat id
- `GEMINI_API_KEY` — a Gemini API key from [Google AI Studio](https://aistudio.google.com) (free tier)

Job 2:

- `FINANCESYNC_URL` — the FinanceSync API base URL
- `FINANCESYNC_API_KEY` — a key from `API_KEYS` on the FinanceSync VPS; give
  this job its own key so it can be revoked alone
- `SUPABASE_URL` — the LalunaZaloChatBot Supabase project URL
- `SUPABASE_SECRET_KEY` — Supabase **Project Settings → API Keys → Secret key**
  (`sb_secret_…`). It bypasses Row Level Security: secrets and `.env` only

This repo is public: never put real URLs, keys or the VPS address in committed
files. Workflow logs are public too; job 2 logs only TransactionIDs.

### cron-job.org triggers

The workflows have no GitHub-native `schedule:` trigger — GitHub's own cron
scheduler proved unreliable (it never fired on its own across two days of
testing). Instead, one cron-job.org job per workflow calls the
`workflow_dispatch` REST API. cron-job.org supports `Asia/Ho_Chi_Minh` as a
real timezone, so no UTC conversion is needed.

| Job | Title | URL | Schedule |
|---|---|---|---|
| 1 | `Laluna reviews` | `https://api.github.com/repos/rednguyen/LalunaRoomService/actions/workflows/daily-reviews.yml/dispatches` | Daily 11:30 |
| 2 | `Laluna negative-transaction` | `https://api.github.com/repos/rednguyen/LalunaRoomService/actions/workflows/negative-transactions.yml/dispatches` | Every 15 minutes |

Settings shared by both:

| Field | Value |
|---|---|
| Timezone | `Asia/Ho_Chi_Minh` |
| Advanced → Request method | `POST` |
| Advanced → Headers | `Authorization: Bearer <token>`<br>`Accept: application/vnd.github+json`<br>`X-GitHub-Api-Version: 2022-11-28` |
| Advanced → Request body | `{"ref":"main"}` |

- `ref` is required by GitHub and picks the branch to run. No `inputs` are
  needed because each workflow is its own job (the URL picks it).
- `<token>` is a GitHub fine-grained Personal Access Token scoped to this repo
  with **Actions: Read and write** only. Both jobs use the same token. When it
  expires, generate a new one and update the header in both jobs.
- Success = **204 No Content** in cron-job.org's history. `401/403` = bad or
  expired token; `404` = wrong URL or the workflow isn't on `main` yet;
  `422` = bad body.
- Cost: the repo is public, so Actions minutes are free (job 2 is ~2,900
  runs a month). A run with nothing new makes no commit.

You can also trigger either job manually from the **Actions** tab via
**Run workflow**.

## Local testing

```bash
cp .env.example .env   # fill in real values (Node 20.6+)
node --env-file=.env src/index.js                 # job 1
node --env-file=.env src/negativeTransactions.js  # job 2
```

Add `DRY_RUN=1` to print instead of posting/queueing. DRY_RUN never writes
state. Without it, job 1 posts to the real Zalo group and job 2 inserts a real
`zalo_queue` row, which the bot sends within a minute.
