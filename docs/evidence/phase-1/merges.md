# merges evidence

## Output

Written by `scripts/evidence.py`.

<!-- run: make check # after merging 1b -->
### `make check # after merging 1b`

Exit code **0**, 2026-12-26 15:52, on `8ce0970`.

```text
check-repo: 586 files, no problems
check-packets: 24 packets, no problems
All checks passed!
  24 passed (16.6s)
All checks passed in 19.3s
Ran 255 tests in 11.631s
OK
[...]
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Used shuffle seed: 9506812631 (generated)
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (7.4s)

  1 passed (9.7s)
```
<!-- end -->

<!-- run: make check # after merging 1n -->
### `make check # after merging 1n`

Exit code **0**, 2026-12-26 15:52, on `8052d5b`.

```text
check-repo: 599 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 15.092s
OK
  30 passed (21.7s)
[...]
All checks passed in 24.3s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-redis-1 Healthy
 Container blip-blip-3227927078-db-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (7.5s)

  1 passed (9.8s)
```
<!-- end -->

<!-- run: make check # after merging 1q -->
### `make check # after merging 1q`

Exit code **0**, 2026-12-26 15:56, on `a805261`.

```text
check-repo: 611 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 13.520s
OK
  30 passed (20.0s)
[...]
All checks passed in 22.7s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-db-1 Healthy
 Container blip-blip-3227927078-redis-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (7.7s)

  1 passed (9.9s)
```
<!-- end -->

<!-- run: make check # after merging 1f -->
### `make check # after merging 1f`

Exit code **0**, 2026-12-26 16:26, on `066f041`.

```text
check-repo: 622 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 14.931s
OK
  34 passed (25.2s)
[...]
All checks passed in 28.8s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-redis-1 Healthy
 Container blip-blip-3227927078-db-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (7.1s)

  1 passed (9.3s)
```
<!-- end -->

<!-- run: make check # after merging 1m -->
### `make check # after merging 1m`

Exit code **2**, 2026-12-26 16:28, on `391b370`.

```text
check-repo: 629 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 18.149s
OK
  36 passed (26.1s)
All checks passed in 28.8s
  ✘  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (4.2s)
[...]

    ────────────────────────────────────────────────────────────────────────────────────────────────

  1 failed
    [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo ─────────────────
INFO 2026-12-26 10:57:53,818 django.server "GET /health/ HTTP/1.1" 200 16
INFO 2026-12-26 10:57:56,803 django.server "OPTIONS /api/v1/auth/login/ HTTP/1.1" 200 0
INFO 2026-12-26 10:57:56,931 django.server "POST /api/v1/auth/login/ HTTP/1.1" 200 766
INFO 2026-12-26 10:57:57,005 django.server "GET /api/v1/user/me/ HTTP/1.1" 200 82
INFO 2026-12-26 10:57:57,120 django.server "GET /api/v1/place/ HTTP/1.1" 200 24
INFO 2026-12-26 10:57:59,882 django.server "POST /api/v1/place/ HTTP/1.1" 200 364
INFO 2026-12-26 10:57:59,897 django.server "GET /api/v1/place/ HTTP/1.1" 200 388
INFO 2026-12-26 10:57:59,913 django.server "GET /api/v1/mission/ HTTP/1.1" 200 24
make[1]: *** [check-e2e-real] Error 1
make: *** [check] Error 2
```
<!-- end -->

<!-- run: make check # after merging 1m, again, with the fixed colour check -->
### `make check # after merging 1m, again, with the fixed colour check`

Exit code **0**, 2026-12-26 16:31, on `24085fb`.

```text
check-repo: 629 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 19.783s
OK
  36 passed (27.3s)
[...]
All checks passed in 30.1s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-db-1 Healthy
 Container blip-blip-3227927078-redis-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (8.7s)

  1 passed (10.9s)
```
<!-- end -->

The first run after merging 1G failed (exit 2, 38 of 40 journeys passed), and its output was not kept here:

- "A long title is cut": the page of a mission card had no level-one heading. Fixed.
- "A mission from its first save to a roster edit": over its limit of 30 s, on a computer with a load of 36 on 14 cores, because four worktrees ran their browser tests at once. Now one run goes at a time.

<!-- run: make check # after merging 1g, again, one browser run at a time -->
### `make check # after merging 1g, again, one browser run at a time`

Exit code **0**, 2026-12-26 16:43, on `587f5f4`.

```text
check-repo: 691 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 16.845s
OK
  40 passed (29.1s)
[...]
All checks passed in 31.9s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-db-1 Healthy
 Container blip-blip-3227927078-redis-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (8.9s)

  1 passed (11.2s)
```
<!-- end -->

<!-- run: make check # after merging 1k -->
### `make check # after merging 1k`

Exit code **0**, 2026-12-26 16:48, on `b70c4eb`.

```text
check-repo: 714 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 21.228s
OK
  56 passed (36.9s)
[...]
All checks passed in 39.8s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-redis-1 Healthy
 Container blip-blip-3227927078-db-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (8.4s)

  1 passed (10.7s)
```
<!-- end -->

<!-- run: make check # after merging 1p -->
### `make check # after merging 1p`

Exit code **0**, 2026-12-26 16:50, on `c4d1031`.

```text
check-repo: 726 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 23.696s
OK
  73 passed (46.2s)
[...]
All checks passed in 49.5s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-db-1 Healthy
 Container blip-blip-3227927078-redis-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (9.4s)

  1 passed (11.6s)
```
<!-- end -->

<!-- run: make check # after merging 1e -->
### `make check # after merging 1e`

Exit code **2**, 2026-12-26 16:53, on `a5a4efa`.

```text
check-repo: 737 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 21.981s
OK
FAIL e2e 48.7s
  ✘  32 [iphone] › tests/journeys/states.spec.ts:42:1 › saved places open while the server is out of reach (3.9s)
    Error: expect(locator).toBeVisible() failed
[...]
    attachment #2: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/states-saved-places-open-while-the-server-is-out-of-reach-iphone/trace.zip
    Usage:

        npx playwright show-trace test-results/states-saved-places-open-while-the-server-is-out-of-reach-iphone/trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

  1 failed
    [iphone] › tests/journeys/states.spec.ts:42:1 › saved places open while the server is out of reach
  74 passed (47.9s)

Checks failed in 51.0s
make[1]: *** [check-frontend] Error 1
make: *** [check] Error 2
```
<!-- end -->

<!-- run: make check # after merging cb -->
### `make check # after merging cb`

Exit code **0**, 2026-12-26 16:57, on `addd4f9`.

```text
check-repo: 738 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 23.832s
OK
  79 passed (49.4s)
All checks passed in 52.6s
[...]
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-db-1 Healthy
 Container blip-blip-3227927078-redis-1 Healthy
Created player.
Waiting for another browser run to finish.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (8.5s)

  1 passed (11.6s)
```
<!-- end -->

<!-- run: make check # after the tidying of the merged app -->
### `make check # after the tidying of the merged app`

Exit code **0**, 2026-12-26 17:02, on `1364c8d`.

```text
check-repo: 738 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 22.799s
OK
  81 passed (52.3s)
All checks passed in 56.1s
[...]
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-redis-1 Healthy
 Container blip-blip-3227927078-db-1 Healthy
Created player.
Waiting for another browser run to finish.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (9.0s)

  1 passed (14.2s)
```
<!-- end -->

<!-- run: make check # after merging 1h -->
### `make check # after merging 1h`

Exit code **0**, 2026-12-26 17:14, on `7046c7d`.

```text
check-repo: 766 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 17.452s
OK
  83 passed (45.8s)
[...]
All checks passed in 48.7s
scripts/check-e2e-real.sh
 Container blip-blip-3227927078-redis-1 Running
 Container blip-blip-3227927078-db-1 Running
 Container blip-blip-3227927078-db-1 Waiting
 Container blip-blip-3227927078-redis-1 Waiting
 Container blip-blip-3227927078-db-1 Healthy
 Container blip-blip-3227927078-redis-1 Healthy
Created player.

Running 1 test using 1 worker

  ✓  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (8.6s)

  1 passed (10.9s)
```
<!-- end -->

<!-- run: make check # after merging 1r -->
### `make check # after merging 1r`

Exit code **0**, 2026-12-26 17:16, on `67c63eb`.

```text
check-repo: 776 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 18.409s
OK
  83 passed (44.7s)
All checks passed in 47.3s
  1 passed (10.9s)
[...]

FAIL command/new-stamps run 1: commands [], wanted ['create_mission']

group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.01       0.01        880          10   0.00000

requests right: 0.0%, pass mark 90%
all right: 0 of 1; spent $0.0000 (limit $0.50)
results: evals/director/results/2026-12-26-fake-fake-text.json
fake provider: the runner works, the score is not judged
.........................
----------------------------------------------------------------------
Ran 25 tests in 0.001s

OK
```
<!-- end -->

<!-- run: make check # after merging 1l -->
### `make check # after merging 1l`

Exit code **2**, 2026-12-26 17:21, on `b133421`.

```text
check-repo: 784 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 19.213s
OK
FAIL e2e 50.1s
  ✘  70 [desktop] › tests/journeys/mission.spec.ts:10:1 › a mission from the list to undo (5.5s)
    Error: expect(locator).toBeVisible() failed
[...]
    attachment #2: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/mission-a-mission-from-the-list-to-undo-desktop/trace.zip
    Usage:

        npx playwright show-trace test-results/mission-a-mission-from-the-list-to-undo-desktop/trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

  1 failed
    [desktop] › tests/journeys/mission.spec.ts:10:1 › a mission from the list to undo ──────────────
  88 passed (49.3s)

Checks failed in 52.1s
make[1]: *** [check-frontend] Error 1
make: *** [check] Error 2
```
<!-- end -->

<!-- run: make check # after merging 1l, again, with the fixed sign-in helper -->
### `make check # after merging 1l, again, with the fixed sign-in helper`

Exit code **0**, 2026-12-26 17:35, on `72b0232`.

```text
check-repo: 784 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 18.633s
OK
  89 passed (48.3s)
All checks passed in 51.0s
  1 passed (13.0s)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.1 s


group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.01       0.01        880          10   0.00000

requests right: 0.0%, pass mark 90%
all right: 0 of 1; spent $0.0000 (limit $0.50)
results: evals/director/results/2026-12-26-fake-fake-text.json
fake provider: the runner works, the score is not judged
.........................
----------------------------------------------------------------------
Ran 25 tests in 0.001s

OK
```
<!-- end -->

<!-- run: make check # after merging fx -->
### `make check # after merging fx`

Exit code **0**, 2026-12-26 17:46, on `dfb9cb7`.

```text
check-repo: 787 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 255 tests in 9.490s
OK
  90 passed (55.9s)
All checks passed in 60.2s
  1 passed (29.8s)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.1 s


group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.01       0.01        950          10   0.00000

requests right: 0.0%, pass mark 90%
all right: 0 of 1; spent $0.0000 (limit $0.50)
results: evals/director/results/2026-12-26-fake-fake-text.json
fake provider: the runner works, the score is not judged
.........................
----------------------------------------------------------------------
Ran 25 tests in 0.001s

OK
```
<!-- end -->

<!-- run: make check # after merging 1ia -->
### `make check # after merging 1ia`

Exit code **2**, 2026-12-26 18:29, on `d183798`.

```text
check-repo: 945 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 261 tests in 18.029s
OK
FAIL e2e 54.3s
  ✘   84 [desktop] › tests/journeys/offline.spec.ts:15:1 › offline: the map, the missions and the plain line stay, and writes wait (7.9s)
[...]
    attachment #2: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results/offline-offline-the-map-th-96b94-n-line-stay-and-writes-wait-desktop/trace.zip
    Usage:

        npx playwright show-trace test-results/offline-offline-the-map-th-96b94-n-line-stay-and-writes-wait-desktop/trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

  1 failed
    [desktop] › tests/journeys/offline.spec.ts:15:1 › offline: the map, the missions and the plain line stay, and writes wait
  99 passed (53.3s)

Checks failed in 56.3s
make[1]: *** [check-frontend] Error 1
make: *** [check] Error 2
```
<!-- end -->

<!-- run: make check # the end of Phase 1 -->
### `make check # the end of Phase 1`

Exit code **0**, 2026-12-26 18:41, on `f538ddf`.

```text
check-repo: 946 files, no problems
check-packets: 24 packets, no problems
All checks passed!
Ran 261 tests in 23.882s
OK
  102 passed (1.1m)
All checks passed in 70.5s
  2 passed (20.4s)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.1 s


group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.01       0.01        950          10   0.00000

requests right: 0.0%, pass mark 90%
all right: 0 of 1; spent $0.0000 (limit $0.50)
results: evals/director/results/2026-12-26-fake-fake-text.json
fake provider: the runner works, the score is not judged
.........................
----------------------------------------------------------------------
Ran 25 tests in 0.001s

OK
```
<!-- end -->
