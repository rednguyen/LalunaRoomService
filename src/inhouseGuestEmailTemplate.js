// Email sent by job 3 (Inhouse Guest Email) to each checked-in guest.
// Plain text only (no HTML part). Two layouts of the same email:
//   - most guests: separate lines, with "https://lalunahoian.services/tailor" on its own
//     line so mail apps make it clickable
//   - Agoda: a shorter text in one paragraph, because Agoda's messaging joins all lines
//     together, with no address at all: Agoda masks links and addresses, and its rules
//     don't allow sending them, so it points guests to the QR code front desk shows
//     them at check-in instead.
// `guest` has:
//   names      - first names as the API gives them, e.g. "JANE/JOHN"
//   greeting   - the same names for a greeting, e.g. "Jane & John"
//   confirmNum - the reservation number

const SUBJECT = "Discover Hoi An's custom tailoring with Laluna";
const TAILOR_PAGE = "lalunahoian.services/tailor";

export function buildEmail(guest, { clickableLink = true } = {}) {
  if (!clickableLink) {
    // Short version for Agoda, no emoji and no subject: Agoda's chat shows only the message
    // text. No address (since 2026-12-26): Agoda masked the https link, the plain address and
    // "lalunahoian [dot] services/tailor"; front desk shows every guest the QR code at check-in.
    const text =
      `Hi ${guest.greeting}, welcome to Laluna Hoi An! ` +
      "Hoi An is famous for custom tailoring, and you can book Hoi An's best tailors in a minute: " +
      "just scan the QR code our front desk showed you at check-in, or ask us at reception and we'll be happy to help. " +
      "Enjoy your stay! – Laluna Hoi An Riverside Hotel & Spa\n";
    return { subject: "", text };
  }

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
