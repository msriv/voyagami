# Testing

## What runs where

- **App components and screens:** `pnpm --filter @voyagami/mobile test`. These render real screens with a mocked API (`test-utils/api.tsx`), so every screen has a test for its main flow and its error states.
- **Coverage:** `pnpm --filter @voyagami/mobile test:coverage` prints a summary. There is no percentage gate. Money, entitlements and the write queue must have tests, and review checks that they do.
- **Accessibility sweep:** `__tests__/a11ySweep.test.tsx` fails when a tappable control has no role or name (see `docs/accessibility.md`).
- **Go API:** table-driven unit tests in `services/api`, and the Firestore rules tests on the emulator (the "Firestore rules on the emulator" CI job).
- **API contract:** the server is generated from `api/openapi.yaml` and the app client is generated from the same file, so a change to one without the other fails typecheck.

## Seeing the app as someone else

In Expo Go, **Profile > View as** switches to a test person and back. It signs in as that person for real, so the server enforces their role and plan, and the app is not told to pretend. Your own session waits on the phone.

The dev server (`cmd/api/devplans.go`) makes three trips the first time any test person signs in: "Test trip, no Plus", "Test trip with Plus" and "Test trip with a Trip Pass". The crew editor and the crew viewer are on all three, both on Free, so what opens for them comes from the owner's plan.

- What you change stays, such as a role or a removed person. A trip that has ended gets new dates at the next switch.
- Signing in as someone puts that person back on their plan.
- The list is only in builds that set `EXPO_PUBLIC_TEST_PEOPLE=1`: the Expo Go publish and `pnpm phone`. CI fails if the test people are in a build without it. Never set it for a store build.
- This repository is public, so anyone can sign in as the test people on dev. Never add them to a real trip.
- The "Test people" job of the "Smoke test (dev)" workflow checks on dev that each of them may do what their role and plan say, and no more.

## End-to-end flows (Maestro)

Flows live in `apps/mobile/.maestro/`. They need a dev build on a simulator or phone and the dev API, whose stub SMS provider accepts code `123456`.

```
maestro test apps/mobile/.maestro/sign-in.yaml
```

`sign-in.yaml` is the smoke flow. The flows for create trip, add place, invite, add expense and settle up are still to write, and none of them has run in CI yet: that needs a simulator runner, which is not set up. Until then, run them by hand before a release.
