// Email sent by job 3 (Inhouse Guest Email) to each checked-in guest.
// Plain text only (no HTML part).
// `guest` has:
//   names      - first names as the API gives them, e.g. "JANE/JOHN"
//   greeting   - the same names for a greeting, e.g. "Jane & John"
//   confirmNum - the reservation number

export function buildEmail(guest) {
  const subject = "Discover Hoi An's custom tailoring with Laluna";
  const text = `Dear ${guest.greeting},

Thank you for choosing Laluna Hoi An Riverside Hotel & Spa for your stay!

As you may know, Hoi An is famous for its custom tailoring. To make your experience even more convenient, you can explore and book appointments directly with some of the town’s finest tailor shops through our dedicated link:

https://lalunahoian.services/tailor

We hope you enjoy discovering Hoi An’s unique tailoring experience!

Best regards,
Laluna Hoi An Riverside Hotel & Spa
`;
  return { subject, text };
}
