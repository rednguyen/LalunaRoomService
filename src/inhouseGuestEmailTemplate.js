// Email sent by job 3 (Inhouse Guest Email) to each checked-in guest.
// Plain text only (no HTML part). Two layouts of the same email:
//   - most guests: separate lines, with "https://lalunahoian.services/tailor" on its own
//     line so mail apps make it clickable
//   - Agoda: a shorter text in one paragraph, because Agoda's messaging joins all lines
//     together, with no address at all: Agoda masks links and addresses, and its rules
//     don't allow sending them, so it points guests to the QR code front desk shows
//     them at check-in instead.
//   - Expedia (noHtmlSymbols): the regular layout without "&" and "'", which Expedia's
//     messaging shows as "&amp;" and "&#39;".
// `guest` has:
//   names      - first names as the API gives them, e.g. "JANE/JOHN"
//   greeting   - the same names for a greeting, e.g. "Jane & John"
//   confirmNum - the reservation number

const SUBJECT = "Your own tailor-made outfit in Hoi An";
const TAILOR_PAGE = "lalunahoian.services/tailor";

export function buildEmail(guest, { clickableLink = true, noHtmlSymbols = false } = {}) {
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

  // Short version (2026-12-26), with the QR code front desk shows at check-in as a second way in.
  const text = `Dear ${guest.greeting},

Welcome to Laluna! Hoi An is world-famous for custom tailoring: suits, dresses and more, made just for you in as little as a day.

Book Hoi An's best tailors in a minute:
https://${TAILOR_PAGE}

(Or scan the QR code our front desk showed you at check-in.)

Enjoy your stay!
Laluna Hoi An Riverside Hotel & Spa
`;
  return { subject: SUBJECT, text: noHtmlSymbols ? withoutHtmlSymbols(text) : text };
}

// Expedia's messaging shows plain text as if it were HTML, escaped: guests saw "Ayano &amp;
// Tomoya" and "Hoi An&#39;s" (2026-12-30). So its version has no & or ' at all.
function withoutHtmlSymbols(text) {
  return text
    .replace("Book Hoi An's best tailors", "Book the best tailors in Hoi An")
    .replace(/\s*&\s*/g, " and ")
    .replace(/'/g, "\u2019"); // a name like O'Brien keeps a (curly) apostrophe
}
