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

