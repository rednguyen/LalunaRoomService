# Laluna Room Service

Three GitHub Actions jobs for Laluna Hoi An, each with its own workflow, script,
state file and secrets. All are started by [cron-job.org](https://cron-job.org)
calling GitHub's `workflow_dispatch` API.

| # | Job | Workflow | Script | Schedule (Vietnam time) | Output |
|---|---|---|---|---|---|
| 1 | Daily Review Digest | `.github/workflows/daily-reviews.yml` | `src/index.js` | Daily 11:30 | Posts new Booking.com, Agoda and TripAdvisor reviews straight to a Zalo group (Zalo Bot API) |
| 2 | Negative Transactions | `.github/workflows/negative-transactions.yml` | `src/negativeTransactions.js` | Every 2 hours | Queues new negative charges from the FinanceSync API in Supabase; the LalunaZaloChatBot sends them to Zalo |
| 3 | Inhouse Guest Email | `.github/workflows/inhouse-guest-email.yml` | `src/inhouseGuestEmail.js` | Every hour | Emails each checked-in guest once per reservation, from Gmail (booking-site relay addresses) or Resend (everyone else) |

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
   calls `maxcopell~tripadvisor-reviews` (latest 10 reviews, no date cutoff). Each source is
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
6. Last, it always posts a summary of the day's new Booking and Agoda reviews
   by score (`formatDailySummary` in `processReviews.js`), perfect scores
   included even though they aren't posted one by one. The 10-star line is
   always shown, as `chưa xin được reviews` when there were none, so staff see
   every day whether they got top-score reviews:
   ```
   📊 Tổng kết review ngày 15/12/2026:

   🏨 Booking:
   🌟 10 stars: 2 reviews
   ⭐ 9 stars: 1 review

   🏨 Agoda:
   ⚠️ 10 stars: chưa xin được reviews
   ⭐ 9 stars: 1 review
   ```
   It's posted even when there are no new reviews. If a site failed to fetch,
   its section says `❌ Không lấy được reviews hôm nay (lỗi)` instead.
7. *(Currently turned off: `POST_UNANSWERED_REVIEWS = false` in `index.js`.)*
   Last, it posts one message listing, for Booking, Agoda and TripAdvisor in
   that order, the reviews from that run's fetch (the 10 most recent,
   already-posted ones included; Agoda only goes back 11 days) that have no
   hotel reply yet (`formatUnansweredReviews` in `processReviews.js`), newest
   first. The hotel's reply comes from `propertyResponse` (Booking),
   `responseText` (Agoda) and `ownerResponse` (TripAdvisor), copied to
   `responseFromHotel`; blank counts as no reply. Agoda and TripAdvisor
   fetch 10 but still post only the newest 5 one by one (`postLimit`).
   ```
   💬 Reviews chưa được trả lời:

   🏨 Booking:
   1. ⭐ 6/10 - Phòng ồn
      👤 John - Australia | 📅 20/12/2026

   🏨 Agoda:
   ✅ Tất cả 5 reviews gần nhất đã được trả lời

   🏨 TripAdvisor:
   ❌ Không lấy được reviews hôm nay (lỗi)
   ```
   It's posted every day. A site that failed to fetch gets the `❌` line.

## Job 2: Negative Transactions

Watches for negative charges (non-payment folio transactions with a negative
amount, e.g. corrections or refunds on a charge) and reports them to Zalo.

```
cron-job.org (every 2 h) ────▶ negative-transactions.yml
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
  `zalo_queue` row, `kind = 'negative-transaction'`, newest first, inserted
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
  them are never queued. Runs are 2 hours apart, so a busy stretch (e.g. many
  corrections at night audit) could go over 10; if that becomes a problem,
  run the job more often or raise the API's `TOP 10`.
- **Overlap:** two runs of this job never overlap (`concurrency` group). All
  three workflows commit different state files at the top of the hour, so two
  can push at the same moment; each retries `git pull --rebase` + `git push`
  up to 5 times, which never conflicts. (Before 2026-12-16 there was no retry:
  on 2026-12-13 a rejected push lost Job 3's state and guests were emailed
  twice.)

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

## Job 3: Inhouse Guest Email

Emails every checked-in guest staying tonight, once per reservation and email
address.

```
cron-job.org (every hour) ──▶ inhouse-guest-email.yml
                                 │
                                 ├─ GET FinanceSync /api/inhouse-guest-email
                                 ├─ drop rows whose hash is in state/inhouse-guest-email.json
                                 ├─ for each new row:
                                 │    booking-site relay address ──▶ Gmail SMTP (hoianlaluna@gmail.com)
                                 │    any other address          ──▶ Resend (support@lalunahoian.services)
                                 │    sent? save its hash right away
                                 └─ commit state/inhouse-guest-email.json
```

- **Source:** `GET /api/inhouse-guest-email` (header `x-api-key`). One row per
  reservation (`ConfirmNum`) and email, for folios that are checked in and
  depart after today: `{ "ConfirmNum": 98765, "Name": "JANE/JOHN", "Email": "…" }`.
  The API already leaves out folios without an email and Agoda's supplier
  address `cs_suppliers@agoda.com`.
- **Sender:** addresses at `guest.booking.com`, `agoda-messaging.com` and
  `m.expediapartnercentral.com` (`OTA_DOMAINS` in the script, checked against
  real guest data) go out from Gmail with an App Password; the booking sites
  forward them to the guest. Every other address goes out from
  `support@lalunahoian.services` through the Resend API.
- **Agoda guests get no address, only a pointer to the check-in QR code:**
  Agoda's messaging masks addresses ("Đường liên kết … đã được Agoda che lại"):
  the `https://` link (2026-12-12), the plain `lalunahoian.services/tailor`
  (2026-12-16) and `lalunahoian [dot] services/tailor` too. Its partner rules
  don't allow sending outside links, so since 2026-12-26 addresses at
  `agoda-messaging.com` (`NO_LINK_DOMAINS` in the script) get a short version
  with no address, pointing to the QR code front desk shows every guest at
  check-in. Booking.com shows the link. Agoda joins all lines into one
  paragraph, so their version is a single paragraph:
  > Hi Jane & John, welcome to Laluna Hoi An! Hoi An is famous for custom
  > tailoring, and you can book Hoi An's best tailors in a minute: just scan
  > the QR code our front desk showed you at check-in, or ask us at reception
  > and we'll be happy to help. Enjoy your stay! – Laluna Hoi An Riverside Hotel & Spa

  The Agoda version has no subject (no `Subject:` header at all), since
  Agoda's chat shows only the message text. The log shows
  `via gmail (no link)`. From 2026-12-12 to 2026-12-16 Agoda guests were
  skipped instead; those stay recorded as done and are not emailed later.
  `SKIP_DOMAINS` (empty now) still exists to skip a channel entirely.
- **Template:** `src/inhouseGuestEmailTemplate.js` builds the subject
  ("✂️ Your own tailor-made outfit in Hoi An") and the plain-text body (no
  HTML): a short welcome, the tailor page and a pointer to the QR code front
  desk shows at check-in. The tailor page is
  `https://lalunahoian.services/tailor` (written out in full so mail apps make
  it clickable), or, for Agoda, a pointer to the check-in QR code. It gets `names`
  ("JANE/JOHN"), `greeting` ("Jane & John", used after "Dear") and
  `confirmNum`.
- **State:** `state/inhouse-guest-email.json` → `sentKeys`, SHA-256 hashes of
  `ConfirmNum|email` (email trimmed and lower-cased), the last 10,000. Hashes,
  never readable emails, because this repo is public. A guest who books again
  later has a new `ConfirmNum`, so they get the email again.

  Since 2026-12-17 each entry also has the kind of guest and when it was sent
  (Vietnam time), e.g. `<hash>|agoda|17/12/2026 16:30`. The kind is `booking`,
  `agoda`, `expedia` (the booking sites' relay addresses) or `direct` (any
  other address, e.g. one front desk typed in). Only the kind is saved, never
  the domain, because a guest's own domain could hint who they are. Older
  entries are a bare hash. A guest skipped through `SKIP_DOMAINS` gets the time
  they were recorded. The log shows the kind too, e.g.
  `Sent 3f2a9c1b7d40 agoda via gmail (no link)`.
- **Saved per email:** each hash is saved right after its email is sent, so a
  crash mid-run never resends. A failed email isn't saved, so the next run
  retries it, and the run is marked failed.
- **Logs:** the workflow log is public, so the script logs only the first 12
  characters of each hash, the sender (`gmail`/`resend`) and counts, never an
  address or a name.
- **First run:** emails every guest currently checked in and staying tonight.
- **Limits:** Gmail allows about 500 emails a day from a normal account;
  Resend's free plan allows 100 a day. At ~20 guests a day neither is close.

Needed outside this repo:

- 2-Step Verification and an App Password on `hoianlaluna@gmail.com`
  (myaccount.google.com/apppasswords). Changing the Google password cancels it.
- The domain `lalunahoian.services` verified in Resend (**Domains**), or Resend
  refuses to send from `support@`.
- The `/api/inhouse-guest-email` endpoint deployed on the FinanceSync VPS.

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

Job 3:

- `FINANCESYNC_URL`, `FINANCESYNC_API_KEY` — same as job 2 (shared secrets)
- `GMAIL_APP_PASSWORD` — the 16-letter App Password of `hoianlaluna@gmail.com`
- `RESEND_API_KEY` — a Resend API key with sending access

This repo is public: never put real URLs, keys or the VPS address in committed
files. Workflow logs are public too; job 2 logs only TransactionIDs, and job 3
only hash prefixes and counts.

### cron-job.org triggers

The workflows have no GitHub-native `schedule:` trigger — GitHub's own cron
scheduler proved unreliable (it never fired on its own across two days of
testing). Instead, one cron-job.org job per workflow calls the
`workflow_dispatch` REST API. cron-job.org supports `Asia/Ho_Chi_Minh` as a
real timezone, so no UTC conversion is needed.

| Job | Title | URL | Schedule |
|---|---|---|---|
| 1 | `Laluna reviews` | `https://api.github.com/repos/rednguyen/LalunaRoomService/actions/workflows/daily-reviews.yml/dispatches` | Daily 11:30 |
| 2 | `Laluna negative-transaction` | `https://api.github.com/repos/rednguyen/LalunaRoomService/actions/workflows/negative-transactions.yml/dispatches` | Every 2 hours |
| 3 | `Laluna inhouse-guest-email` | `https://api.github.com/repos/rednguyen/LalunaRoomService/actions/workflows/inhouse-guest-email.yml/dispatches` | Every hour |

Settings shared by all:

| Field | Value |
|---|---|
| Timezone | `Asia/Ho_Chi_Minh` |
| Advanced → Request method | `POST` |
| Advanced → Headers | `Authorization: Bearer <token>`<br>`Accept: application/vnd.github+json`<br>`X-GitHub-Api-Version: 2022-11-28` |
| Advanced → Request body | `{"ref":"main"}` |

- `ref` is required by GitHub and picks the branch to run. No `inputs` are
  needed because each workflow is its own job (the URL picks it).
- `<token>` is a GitHub fine-grained Personal Access Token scoped to this repo
  with **Actions: Read and write** only. All jobs use the same token. When it
  expires, generate a new one and update the header in every job.
- Success = **204 No Content** in cron-job.org's history. `401/403` = bad or
  expired token; `404` = wrong URL or the workflow isn't on `main` yet;
  `422` = bad body.
- Cost: the repo is public, so Actions minutes are free (job 2 is ~360 and
  job 3 ~720 runs a month). A run with nothing new makes no commit.

You can also trigger any job manually from the **Actions** tab via
**Run workflow**.

## Local testing

```bash
cp .env.example .env   # fill in real values (Node 20.6+)
npm install            # job 3 needs nodemailer
node --env-file=.env src/index.js                 # job 1
node --env-file=.env src/negativeTransactions.js  # job 2
node --env-file=.env src/inhouseGuestEmail.js     # job 3
```

Add `DRY_RUN=1` to print instead of posting/queueing/sending. DRY_RUN never
writes state. Without it, job 1 posts to the real Zalo group, job 2 inserts a
real `zalo_queue` row, which the bot sends within a minute, and job 3 emails
real guests.

For job 3, `TEST_TO=you@example.com` sends every email to that address instead
of the guest, through the same sender (Gmail or Resend) the guest would get,
and writes no state. Use it to check a new template.
