# 1M Settings
Phase 1, wave 2, depends on: 1J
Goal: one sheet for how the map looks, where my clock is, what the AI may do and has cost, and signing out.

## Serves
| The player expects | In our app |
|---|---|
| The world changes with the hour | Day, sunset and night themes follow the real time |

## Read first
1. `frontend/src/components/Settings/SettingsSheet.tsx` (the stub)
2. `frontend/src/components/Place/PlaceForm.tsx` (how `Segments`, `Select` and labels are used)
3. `frontend/src/atoms/settings.ts` and `frontend/src/atoms/map.ts`
4. `frontend/src/types/user/userApi.ts`, `frontend/src/Utils/request/mutate.ts`, `queries.ts`
5. `frontend/src/lib/router/auth.ts` (`signOut`)
6. `frontend/public/locale/en/settings.json`
7. `docs/design/screens/settings.html` (open every state in a browser)
8. `frontend/src/components/ui/hud-sheet.tsx`

## You own
- `frontend/src/components/Settings/`
- `frontend/tests/journeys/settings.spec.ts`

## Build
`SettingsSheet.tsx`: a `HudSheet` (`settings:title`, `tall`) that closes to `/`. From top to bottom:
1. `look`: `Segments` with `look_auto`, `look_day`, `look_sunset`, `look_night`, bound to `mapThemeSettingAtom`. The map changes at once.
2. `start_flat`: a row with a `Switch`, bound to `startFlatAtom`.
3. `ai`: a row with a `Switch` (`aria-label` `ai_on`), bound to `aiOnAtom`. Below the name: `ai_ready`, `ai_off` or `ai_limit`, a comma, and `ai_spend`.
   - Data: `queries.aiStatus()`, read each time the sheet opens. Money: `Intl.NumberFormat("en", { style: "currency", currency: "USD" })`.
   - `text` decides the word. When the switch is off, the word is `ai_off`. Offline, or after a failure, show nothing below the name.
   - Below the row: `privacy`.
4. `timezone`: `Select` with `Intl.supportedValuesOf("timeZone")`, `_` shown as a space. Add the saved value if the list does not have it. A change is saved with `userApi.updateMe`. This is not a mission or a place, so it does not go through a command. Put the answer into `queries.me()`. When it fails, the old value returns, with `toast.error(common:errors.server)`.
5. A row that links to `/places` (`places`).
6. `sign_out` in the danger colour with `sign_out_all` below it. It asks first, in an `AlertDialog` with the same two texts and `common:actions.cancel`. Then `signOut()` and go to `/login`.
7. `version`: `import.meta.env.VITE_VERSION ?? "dev"`, in small text at the end.

Offline: `ConnectionNote` at the top. The timezone and signing out are disabled. Look, 2D and AI still work, because they live on the device.

## Acceptance
- [ ] `SettingsSheet.test.tsx` on the mock server: each of the four looks sets the atom; both switches; the three AI states and a failure; a timezone that is saved, and one that fails and returns; signing out only after the yes
- [ ] The journey on both projects: change the look and see `data-theme` change; reload and find it kept; sign out and arrive at the sign-in page. `expectAccessible` on the sheet and on the question
- [ ] Every row is at least 48 px high
- [ ] Screenshots of the mockup's three states at 390 px and 1440 px, in the evidence

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/Settings` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test settings` | exit 0 |
| `make check` | exit 0 |

## Out of scope
A language setting (ADR 0018), changing the password, choosing an AI vendor, export, sound (Phase 3).

## Evidence
`docs/evidence/phase-1/1m.md`
