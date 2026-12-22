const MAX_RATING = 5;

const APIFY_RUN_INPUT = {
  disableMachineTranslations: false,
  maxItemsPerQuery: 10,
  reviewRatings: ["ALL_REVIEW_RATINGS"],
  reviewsLanguages: ["ALL_REVIEW_LANGUAGES"],
  scrapeReviewerInfo: true,
  startUrls: [
    {
      url: "https://www.tripadvisor.com/Hotel_Review-g298082-d13921547-Reviews-Laluna_Hoi_An_Riverside_Hotel_Spa-Hoi_An_Quang_Nam_Province.html"
    }
  ]
};

// Map TripAdvisor's fields onto the same shape as Booking reviews, so dedupe
// and formatting can treat every source the same way.
function normalize(review) {
  return {
    id: `tripadvisor-${review.id}`,
    rating: review.rating,
    maxRating: MAX_RATING,
    reviewTitle: review.title,
    // `name` is often null on TripAdvisor; the username is always present.
    userName: review.user?.name ?? review.user?.username,
    userLocation: review.user?.userLocation?.name,
    reviewDate: review.publishedDate,
    commentsText: review.text,
    // TripAdvisor's owner reply: an object ({ text, ... }) or null. Only set when
    // the raw review has the field, so a renamed field shows up as a warning.
    ...("ownerResponse" in review && { responseFromHotel: review.ownerResponse?.text ?? review.ownerResponse })
  };
}

export async function fetchTripadvisorReviews() {
  const url = process.env.TRIPADVISOR_URL;
  if (!url) throw new Error("Missing TRIPADVISOR_URL environment variable");

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(APIFY_RUN_INPUT)
  });

  if (!res.ok) {
    throw new Error(`Apify (TripAdvisor) request failed: ${res.status} ${res.statusText} - ${await res.text()}`);
  }

  const reviews = await res.json();
  if (!Array.isArray(reviews)) {
    throw new Error("Unexpected Apify (TripAdvisor) response shape: expected an array of reviews");
  }

  const valid = reviews.filter((r) => r.id);
  if (valid.length > 0 && !valid.some((r) => "ownerResponse" in r)) {
    console.warn(`[TripAdvisor] No ownerResponse field found. Raw fields: ${Object.keys(valid[0]).join(", ")}`);
  }
  return valid.map(normalize);
}
