/* global fetch */
// Takes every email sent to the booking domain and hands it, as it is, to the
// API, which knows whose address it was sent to. Cloudflare has already refused
// mail that fails its sender's SPF, DKIM or DMARC. docs/booking-mail.md has the rest.

/** Answers that will not change when the sender tries again. */
const REFUSED = {
  400: "We couldn't read this email.",
  404: "Nobody at Voyagami has this address. Copy it again from Add bookings in the app.",
  413: "This email is too big. Send the ticket's PDF in a smaller email, or upload it in the app.",
  429: "This address has had too many emails today. Try again tomorrow.",
};

export default {
  async email(message, env) {
    const res = await fetch(
      `${env.API}/v1/inbound/booking-mail?to=${encodeURIComponent(message.to)}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${env.SECRET}`, "Content-Type": "message/rfc822" },
        body: message.raw,
      },
    );
    if (res.ok) return;
    const reason = REFUSED[res.status];
    if (reason) return message.setReject(reason);
    // Anything else is ours to fix. Throwing makes the sender's server try again later.
    throw new Error(`the API answered ${res.status}`);
  },
};
