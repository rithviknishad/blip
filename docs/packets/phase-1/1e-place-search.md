# 1E Search in the place book
Phase 1, wave 2, depends on: 1D
Goal: I type the name of a public place, pick it from a short list, and it is in my place book.

The rest of the place book (list, edit, drop a pin, "I'm here") was built in Phase 0.

## Serves
None, supporting work.

## Read first
1. `frontend/src/components/Place/PlaceSearch.tsx` (the stub)
2. `frontend/src/components/Place/PlaceList.tsx` (copy its structure, rows and loading state)
3. `frontend/src/commands/dispatch.test.ts`, the test that calls `find_place`
4. `frontend/src/components/ui/input.tsx` and `empty-state.tsx`
5. `frontend/public/locale/en/place.json`
6. `docs/design/screens/place-book.html#search` and `#search-none` (open them in a browser)
7. `frontend/tests/journeys/place.spec.ts`

## You own
- `frontend/src/components/Place/PlaceSearch.tsx` and `PlaceSearch.test.tsx`
- `frontend/src/components/Place/PlaceList.tsx`, only the new link in the footer
- `frontend/tests/journeys/place-search.spec.ts`

## Build
1. `PlaceList.tsx`: in `SheetFooter`, before "Add place", a `Link` to `/places/search` with `buttonVariants()` and the text `place:search`.
2. `PlaceSearch.tsx`, inside the sheet that `PlacesLayout` already gives:
   - `SheetHeader` with `place:search` and a way back to `/places`.
   - A `form` with one `Input`, label `place:search_label`, `type="search"`, `enterKeyHint="search"`, focused on arrival, and a submit `Button` with `place:search`. It searches on submit only, never while typing: that is a rule of the services.
   - Search with `dispatch("find_place", { query })`. Under 2 letters, show `place:validation.query_short` below the field and send nothing.
   - While it runs: three skeleton rows, `aria-busy`. The button is disabled.
   - Results: a `ul` of buttons in the style of `PlaceRow`: category tile, name, address, and the distance (`distanceText`) when `positionAtom` has a position. Below the list, "© OpenStreetMap contributors" is `map:credit`.
   - Nothing found: `EmptyState` with `place:search_none` and a link to `/places/new` with `place:pin`. A failure: the same with `place:search_failed`.
   - Offline: `ConnectionNote`, and the button is disabled.
3. A tap on a result calls `dispatch("save_place", { name, category, search_result_id: osm_id })`. When it worked: `toastWithUndo(place:saved)` and go to `/places/$placeId`, replacing the search. When it failed: `toast.error(commandErrorText(error))`. All rows are disabled while saving.

## Acceptance
- [ ] `PlaceSearch.test.tsx`: no request while typing; one letter shows the message; results; nothing found; a failed search; saving sends the category and the search result's ID
- [ ] The journey on both projects: from the list to the search, a search for "gallery", a save, the new place's page, then Undo. `expectAccessible` on the results and on "nothing found"
- [ ] Screenshots at 390 px and 1440 px next to the mockup, in the evidence

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/Place` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test place-search` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Search while typing, a map preview of results, choosing a result by itself, a real request to a search service.

## Evidence
`docs/evidence/phase-1/1e.md`
