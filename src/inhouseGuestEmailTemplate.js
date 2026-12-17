// Email sent by job 3 (Inhouse Guest Email) to each checked-in guest.
// Plain text only (no HTML part). Two layouts of the same email:
//   - most guests: separate lines, with "https://lalunahoian.services/tailor" on its own
//     line so mail apps make it clickable
//   - Agoda: a shorter text in one paragraph, because Agoda's messaging joins all lines
//     together, and the address written as "lalunahoian [dot] services/tailor", because
//     Agoda masked both the https link and the plain address. The address is followed by
//     a note in brackets, not a full stop, so it doesn't run into the next sentence.
// `guest` has:
//   names      - first names as the API gives them, e.g. "JANE/JOHN"
//   greeting   - the same names for a greeting, e.g. "Jane & John"
//   confirmNum - the reservation number

const SUBJECT = "Discover Hoi An's custom tailoring with Laluna";
const TAILOR_PAGE = "lalunahoian.services/tailor";
// Written so Agoda doesn't recognize it as an address (it masked both the https link and
// the plain "lalunahoian.services/tailor").
const AGODA_TAILOR_PAGE = "lalunahoian [dot] services/tailor";

export function buildEmail(guest, { clickableLink = true } = {}) {
  if (!clickableLink) {
    // Short version for Agoda (chosen 2026-12-16), no emoji and no subject: Agoda's chat
    // shows only the message text.
    // Agoda masked "lalunahoian.services/tailor" too (seen 2026-12-16), so the dot is
    // written as [dot]; the note in brackets tells the guest how to type it.
    const text =
      `Hi ${guest.greeting}, welcome to Laluna Hoi An! ` +
      "Hoi An is famous for custom tailoring, and you can book Hoi An's best tailors in a minute " +
      `at ${AGODA_TAILOR_PAGE} (type it into your browser with "." in place of [dot] and no spaces). ` +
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
