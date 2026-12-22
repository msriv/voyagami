# Forwarding bookings by email

Everyone gets an address of their own, such as `k7m2qx9d4tab@<our domain>`. They forward a confirmation to it, we read the bookings in it, and it waits in the app (a trip's Bookings, and Add bookings) until they check it and add it to a trip.

## The way of an email

1. Cloudflare Email Routing receives it for our domain. It refuses mail that fails its sender's SPF, DKIM or DMARC, and senders on block lists.
2. The worker (`infra/booking-mail/worker.mjs`) posts the raw email to `POST /v1/inbound/booking-mail?to=<address>` with a bearer secret. It has no other job.
3. The API finds whose address it is, takes the email apart (`internal/mailread`) and gives its words and PDFs to the same reader as an uploaded PDF (`internal/importer`).
4. What was read is kept in `users/{uid}/bookingMail`. The email and its files are not. The person gets a push.
5. The person checks it in the app and adds it with `POST /v1/trips/{tripId}/bookings/from-mail`.

When it is no use trying again, the sender gets the reason in a bounce. When the fault is ours, the worker throws and the sender's mail server tries again by itself.

## Who can do what

Anyone can write to an address, and the From line can say anything. So an email never changes a trip:

- **Whose trip:** an email only reaches the owner of the address. Adding it to a trip is that person's own signed-in request, so the usual rules hold: owners and editors only, and Free trips take five imported bookings.
- **Which trip:** the person picks it by adding it there. The app shows an email first on the trip whose dates it fits, and says so when they don't fit.
- **Forged senders:** the From address is shown on the check screen and trusted for nothing.
- **Guessing:** the name is 60 random bits. There is no `name@` that belongs to a known person.
- **Spam:** an address takes 20 emails a day (`model.BookingMailsPerDay`). A person can get a new address, and the old one stops at once.
- **Big or odd files:** 20 MB an email, three PDFs of up to 4 MB each. Other attachments are ignored, and so are links and pictures.
- **Orders inside an email:** its text is data. The reader can only answer with bookings, each is validated, and the person sees them before anything is saved. The dev smoke test sends an email that tries.
- **The same email twice:** two people can each forward it. The app marks a booking that looks like one the trip already has.

Unchecked emails go after 30 days.

## On dev without a domain

`POST /v1/dev/booking-mail?to=<name>` takes a raw email and needs no secret, only on dev. `infra/scripts/smoke-people-dev.sh` sends a made-up one (`smoke-mail.py`) to the Plus test person and leaves it there to try: Profile, View as, Plus, then the test trip's Bookings. While there is no domain the app shows no address.

## Turning it on for dev

A person:

1. makes a Cloudflare account and buys a domain in it (or moves one there). It should be a domain with no other mail on it, because the worker takes every address without a rule of its own;
2. turns on Email Routing for the domain (Compute, Email Service, Email Routing), which adds its DNS records;
3. makes an API token from the "Edit Cloudflare Workers" template, with Email Routing Rules: Edit added for the domain, and saves it in GitHub as the repository secret `CLOUDFLARE_API_TOKEN`. The account ID goes in the repository variable `CLOUDFLARE_ACCOUNT_ID`.

Then, in the repository:

4. put the domain in `infra/envs/dev/booking-mail.json` and merge;
5. run "Booking mail (dev)". It deploys the worker and prints `secretSha256`;
6. put that in the same file, merge, and run "Deploy API (dev)".

The workflow was written before there was an account to try it on, so expect to look at its first run.

## Not built

- Gmail's automatic forwarding asks to confirm the address with a code by email. We don't show that code, so only forwarding by hand works.
- The ticket PDF is not kept with the booking. Add it under the booking's files.
