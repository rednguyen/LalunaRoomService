# Laluna Review Bot

Daily GitHub Action that fetches Laluna Hoi An's Booking.com, Agoda and TripAdvisor reviews via Apify,
translates them to Vietnamese, and posts any new ones to a Zalo group chat,
every day at 11:30am Vietnam time.

## How it works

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

The workflow has no GitHub-native `schedule:` trigger — GitHub's own cron
scheduler proved unreliable (it never fired on its own across two days of
testing). Instead, a free cron job on [cron-job.org](https://cron-job.org)
calls the `workflow_dispatch` REST API daily at 11:30am Vietnam time
(`Asia/Ho_Chi_Minh`), which cron-job.org supports as a real timezone — no UTC
conversion needed. That request needs a GitHub Personal Access Token
(fine-grained, scoped to this repo, `Actions: Read and write` permission
only) sent as an `Authorization: Bearer` header.

## Setup

In the GitHub repo, go to **Settings → Secrets and variables → Actions** and add:

- `APIFY_URL` — the full Apify run-sync-get-dataset-items URL (token included)
- `AGODA_URL` — Apify run-sync-get-dataset-items URL for `knagymate~fast-agoda-reviews-scraper` (token included)
- `TRIPADVISOR_URL` — Apify run-sync-get-dataset-items URL for `maxcopell~tripadvisor-reviews` (token included)
- `ZALO_URL` — the full Zalo bot `sendMessage` URL (token included)
- `ZALO_CHAT_ID` — the target Zalo group chat id
- `GEMINI_API_KEY` — a Gemini API key from [Google AI Studio](https://aistudio.google.com) (free tier)

Then set up the external trigger on cron-job.org — see "How it works" above
for the request details (URL, method, headers, body).

## Local testing

```bash
cp .env.example .env   # fill in real values
node --env-file=.env src/index.js   # Node 20.6+
```

Add `DRY_RUN=1` to print the messages instead of posting them (state is left
untouched). Or export the env vars manually and run `node src/index.js`.

You can also trigger a run manually anytime from the **Actions** tab via
**Run workflow**.
