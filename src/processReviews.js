import { translateToVietnamese } from "./translate.js";

export function selectNewReviews(reviews, postedIds) {
  const seen = new Set(postedIds);
  return reviews
    .filter((r) => r.id && !seen.has(r.id))
    .sort((a, b) => new Date(b.reviewDate) - new Date(a.reviewDate));
}

function formatVietnamDate(date) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(date);
}

// Booking and Agoda score out of 10; TripAdvisor sets maxRating: 5.
function maxRating(review) {
  return review.maxRating ?? 10;
}

export function isPerfectScore(review) {
  return review.rating === maxRating(review);
}

export function todayVietnamDate() {
  return formatVietnamDate(new Date());
}

// End-of-run count of the day's new reviews per score, e.g.
//   📊 Tổng kết review ngày 15/12/2026:
//   🏨 Booking:
//   🌟 10 stars: 2 reviews
//   ⭐ 9 stars: 1 review
//
//   🏨 Agoda:
//   ⚠️ 10 stars: chưa xin được reviews
// The top score (10) is always listed, so staff see when no top-score review came in.
// `results` is [{ name, reviews }] (reviews = the run's new reviews, perfect scores
// included), or [{ name, error: true }] when that source failed to fetch.
const TOP_SCORE = 10;

function reviewCount(n) {
  return `${n} review${n === 1 ? "" : "s"}`;
}

function formatSourceSummary({ name, reviews, error }) {
  if (error) return `🏨 ${name}:\n❌ Không lấy được reviews hôm nay (lỗi)`;
  const counts = new Map();
  for (const r of reviews) {
    const score = Number(r.rating);
    if (!Number.isFinite(score)) continue;
    counts.set(score, (counts.get(score) ?? 0) + 1);
  }
  const lines = [`🏨 ${name}:`];
  if (!counts.has(TOP_SCORE)) lines.push(`⚠️ ${TOP_SCORE} stars: chưa xin được reviews`);
  for (const [score, n] of [...counts].sort((a, b) => b[0] - a[0])) {
    lines.push(`${score === TOP_SCORE ? "🌟" : "⭐"} ${score} stars: ${reviewCount(n)}`);
  }
  return lines.join("\n");
}

export function formatDailySummary(results) {
  return `📊 Tổng kết review ngày ${todayVietnamDate()}:\n\n${results.map(formatSourceSummary).join("\n\n")}`;
}

// A review counts as answered when `responseFromHotel` holds non-blank text.
export function hasHotelResponse(review) {
  const response = review.responseFromHotel;
  return typeof response === "string" ? response.trim() !== "" : Boolean(response);
}

// One daily message listing, per source, the fetched reviews the hotel hasn't
// replied to yet, newest first, e.g.
//   💬 Reviews chưa được trả lời:
//
//   🏨 Booking:
//   1. ⭐ 6/10 - Phòng ồn
//      👤 John - Australia | 📅 20/12/2026
//
//   🏨 Agoda:
//   ✅ Tất cả 5 reviews gần nhất đã được trả lời
// `results` is [{ name, fetched }] (fetched = every review fetched this run,
// already-posted ones included), or [{ name, error: true }] when that source failed.
function formatUnansweredSource({ name, fetched, error }) {
  if (error) return `🏨 ${name}:\n❌ Không lấy được reviews hôm nay (lỗi)`;
  const unanswered = fetched
    .filter((r) => !hasHotelResponse(r))
    .sort((a, b) => new Date(b.reviewDate) - new Date(a.reviewDate));
  if (unanswered.length === 0) {
    return `🏨 ${name}:\n✅ Tất cả ${reviewCount(fetched.length)} gần nhất đã được trả lời`;
  }
  const items = unanswered.map((r, i) => {
    const who = `${r.userName}${r.userLocation ? ` - ${r.userLocation}` : ""}`;
    return `${i + 1}. ⭐ ${r.rating}/${maxRating(r)} - ${r.reviewTitle}\n   👤 ${who} | 📅 ${formatVietnamDate(new Date(r.reviewDate))}`;
  });
  return `🏨 ${name}:\n${items.join("\n")}`;
}

export function formatUnansweredReviews(results) {
  return `💬 Reviews chưa được trả lời:\n\n${results.map(formatUnansweredSource).join("\n\n")}`;
}

export async function formatReviewMessage(review) {
  const lines = [];
  lines.push(`⭐ ${review.rating}/${maxRating(review)} - ${review.reviewTitle}`);
  lines.push(`👤 ${review.userName}${review.userLocation ? ` - ${review.userLocation}` : ""}`);
  lines.push(`📅 Ngày: ${formatVietnamDate(new Date(review.reviewDate))}`);
  lines.push("--------------------------------------");
  if (review.commentsText) {
    const comments = await translateToVietnamese(review.commentsText);
    lines.push(comments);
  }
  if (review.likedText) {
    const liked = await translateToVietnamese(review.likedText);
    lines.push(`👍 Good:\n${liked}`);
  }
  if (review.dislikedText) {
    const disliked = await translateToVietnamese(review.dislikedText);
    lines.push(`👎 Bad:\n${disliked}`);
  }

  return lines.join("\n");
}

