/* global Response */
import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "./worker.mjs";

const env = { API: "https://api.example", SECRET: "s" };

async function send(status) {
  const out = {};
  globalThis.fetch = async (url, init) => {
    Object.assign(out, { url, ...init });
    return new Response(null, { status });
  };
  await worker.email(
    { to: "k7m2+x@mail.example", raw: "raw email", setReject: (r) => (out.rejected = r) },
    env,
  );
  return out;
}

test("hands the email to the API", async () => {
  const got = await send(204);
  assert.equal(got.url, "https://api.example/v1/inbound/booking-mail?to=k7m2%2Bx%40mail.example");
  assert.equal(got.headers.Authorization, "Bearer s");
  assert.equal(got.body, "raw email");
  assert.equal(got.rejected, undefined);
});

test("tells the sender when it is no use trying again", async () => {
  for (const status of [400, 404, 413, 429]) assert.ok((await send(status)).rejected, `${status}`);
});

test("lets the sender's server try again when it is our fault", async () => {
  for (const status of [401, 500, 503]) await assert.rejects(send(status), /answered/);
});
