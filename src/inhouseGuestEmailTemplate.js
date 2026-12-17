// Email sent by job 3 (Inhouse Guest Email) to each checked-in guest, Agoda guests
// included. Plain text only (no HTML part), with "https://lalunahoian.services/tailor"
// on its own line so mail apps make it clickable.
//
// From 2026-12-12 to 2026-12-16 Agoda relay addresses got a short, link-free version,
// because Agoda's messaging masked the link. That version was dropped on 2026-12-17:
// front desk now asks Agoda guests for their own email and replaces the relay address.
//
// `guest` has:
//   names      - first names as the API gives them, e.g. "JANE/JOHN"
//   greeting   - the same names for a greeting, e.g. "Jane & John"
//   confirmNum - the reservation number

const SUBJECT = "Discover Hoi An's custom tailoring with Laluna";
const TAILOR_PAGE = "lalunahoian.services/tailor";

export function buildEmail(guest) {
  const text = `Dear ${guest.greeting},

Thank you for choosing Laluna Hoi An Riverside Hotel & Spa for your stay!

As you may know, Hoi An is famous for its custom tailoring. To make your experience even more convenient, you can explore and book appointments directly with some of the town’s finest tailor shops through our dedicated link:

https://${TAILOR_PAGE}

We hope you enjoy discovering Hoi An’s unique tailoring experience!

Best regards,
Laluna Hoi An Riverside Hotel & Spa
`;
  return { subject: SUBJECT, text };
}
