import { fetchReviews } from "./fetchReviews.js";
import { fetchAgodaReviews } from "./fetchAgodaReviews.js";
import { fetchTripadvisorReviews } from "./fetchTripadvisorReviews.js";
import { loadState, saveState } from "./state.js";
import { selectNewReviews, formatReviewMessage, todayVietnamDate, isPerfectScore, formatDailySummary } from "./processReviews.js";
import { postToZalo } from "./postToZalo.js";

// DRY_RUN=1 prints messages instead of posting them and leaves state untouched.
const DRY_RUN = Boolean(process.env.DRY_RUN);

// Processed one at a time, in this order: each source is fully fetched and
// posted before the next one is fetched.
const SOURCES = [
  { name: "Agoda", fetch: fetchAgodaReviews },
  { name: "Booking", fetch: fetchReviews },
  { name: "TripAdvisor", fetch: fetchTripadvisorReviews }
];

// Sources counted in the end-of-run summary, in this order.
const SUMMARY_SOURCES = ["Booking", "Agoda"];

async function send(text) {
  if (DRY_RUN) {
    console.log(`\n[DRY RUN] would post:\n${text}\n`);
    return;
  }
  await postToZalo(text);
}

async function persist(state) {
  if (!DRY_RUN) await saveState(state);
}

// Returns the run's new reviews (perfect scores included) for the summary.
async function processSource(source, state) {
  const reviews = await source.fetch();
  const newReviews = selectNewReviews(reviews, state.postedIds);

  if (newReviews.length === 0) {
    console.log(`[${source.name}] No new reviews since last run.`);
    return newReviews;
  }

  const hasReviewsToPost = newReviews.some((r) => !isPerfectScore(r));
  if (hasReviewsToPost) {
    await send(`🏨 ${source.name} Reviews ngày ${todayVietnamDate()}:`);
  }

  for (const review of newReviews) {
    if (isPerfectScore(review)) {
      state.postedIds.push(review.id);
      await persist(state);
      console.log(`[${source.name}] Skipped review ${review.id} (perfect score, not posted).`);
      continue;
    }
    await send(await formatReviewMessage(review));
    state.postedIds.push(review.id);
    await persist(state);
    console.log(`[${source.name}] ${DRY_RUN ? "Would post" : "Posted"} review ${review.id} to Zalo.`);
  }

  // AI strong/weak-points summary disabled at the hotel owner's request.
  // analyzeReviews.js is kept so it can be re-enabled later.
  return newReviews;
}

async function main() {
  const state = await loadState();
  const results = {};

  // One source failing (e.g. an Apify outage) shouldn't stop the others from posting.
  for (const source of SOURCES) {
    try {
      results[source.name] = { name: source.name, reviews: await processSource(source, state) };
    } catch (err) {
      results[source.name] = { name: source.name, error: true };
      console.error(`[${source.name}] Failed: ${err.stack || err.message}`);
      process.exitCode = 1;
    }
  }

  // Always posted, even with no new reviews, so staff see every day whether any
  // 10-star reviews came in.
  try {
    await send(formatDailySummary(SUMMARY_SOURCES.map((name) => results[name])));
    console.log("Posted the daily summary.");
  } catch (err) {
    console.error(`Daily summary failed: ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
