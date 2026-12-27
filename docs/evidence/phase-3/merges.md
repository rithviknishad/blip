# merges evidence

## Output

Written by `scripts/evidence.py`.

<!-- run: make check # after merging 2be -->
### `make check # after merging 2be`

Exit code **0**, 2026-12-26 22:05, on `2f3d953`.

```text
check-repo: 1012 files, no problems
check-packets: 37 packets, no problems
All checks passed!
Ran 261 tests in 16.650s
OK
  104 passed (1.4m)
All checks passed in 88.1s
  2 passed (50.1s)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.2 s


group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.17       0.17        950          10   0.00000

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

<!-- run: make check # after merging 3a and 2a -->
### `make check # after merging 3a and 2a`

Exit code **0**, 2026-12-26 22:24, on `73e541a`.

```text
check-repo: 1040 files, no problems
check-packets: 37 packets, no problems
All checks passed!
Ran 294 tests in 3.682s
OK
  106 passed (1.6m)
All checks passed in 99.9s
  2 passed (1.9m)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.1 s


group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.02       0.02        950          10   0.00000

requests right: 0.0%, pass mark 90%
all right: 0 of 1; spent $0.0000 (limit $0.50)
results: evals/director/results/2026-12-26-fake-fake-text.json
fake provider: the runner works, the score is not judged
.........................
----------------------------------------------------------------------
Ran 25 tests in 0.003s

OK
```
<!-- end -->

<!-- run: make check # after merging 2cd -->
### `make check # after merging 2cd`

Exit code **0**, 2026-12-26 22:36, on `dc8f018`.

```text
check-repo: 1070 files, no problems
check-packets: 37 packets, no problems
All checks passed!
Ran 293 tests in 2.814s
OK
  106 passed (1.7m)
All checks passed in 102.6s
  2 passed (1.5m)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.0 s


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

<!-- run: make check # after merging 3l -->
### `make check # after merging 3l`

Exit code **2**, 2026-12-26 22:38, on `2d2311f`.

```text
check-repo: 1125 files, no problems
check-packets: 37 packets, no problems
All checks passed!
Ran 306 tests in 4.902s
OK
[...]
  ✓   98 [desktop] › tests/journeys/states.spec.ts:45:1 › saved places open while the server is out of reach (3.2s)
  ✓  102 [desktop] › tests/journeys/states.spec.ts:106:3 › I'm here › offers the pin when the phone refuses (2.5s)
  ✓  103 [desktop] › tests/journeys/states.spec.ts:117:3 › I'm here › saves where the phone is (2.1s)
  ✓   95 [desktop] › tests/journeys/settings.spec.ts:5:1 › the look, the AI and signing out (6.8s)
  ✓  106 [desktop] › tests/journeys/states.spec.ts:195:1 › the app opens without any network (2.3s)
  ✓  107 [desktop] › tests/journeys/states.spec.ts:210:1 › a sign-out in one tab empties the other tab too (2.4s)
  ✓  105 [desktop] › tests/journeys/states.spec.ts:146:1 › the saved spot is the one under the pin (3.1s)
  ✓   93 [desktop] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (10.4s)
  ✓  104 [desktop] › tests/journeys/states.spec.ts:136:1 › the smallest phone fits every screen (4.4s)
  ✓  108 [desktop] › tests/journeys/audio.spec.ts:23:1 › sound comes from the microphone until it is closed (2.4s)

  108 passed (1.5m)

All checks passed in 92.0s
make: *** [check] Error 2
```
<!-- end -->

<!-- run: deploy/check-cluster.sh # with agents, voice settings and areas -->
### `deploy/check-cluster.sh # with agents, voice settings and areas`

Exit code **0**, 2026-12-26 22:47, on `1c5553b` and changes that are not committed.

```text
[...]
PASS deploy/blip-redis is ready
PASS deploy/blip-api is ready
PASS deploy/blip-web is ready
PASS deploy/blip-mcp is ready
PASS deploy/blip-maps is ready
PASS the page answers through the ingress
PASS the owner signs in through the ingress
PASS an agent with a key finds the tools at /mcp
PASS the world and one area are cut, and answer in pieces
PASS a provider's key in the secret reaches the API
PASS a stranger in the namespace reaches the page, but not the database or the cache
PASS the page's own port gives no map
PASS the first backup: 68235 bytes, copied to remote:blip-backups
PASS after the switch the API runs on the restored database, and no setting changed
Failed: 0.
```
<!-- end -->

<!-- run: make check # after merging 3l and 3i -->
### `make check # after merging 3l and 3i`

Exit code **0**, 2026-12-26 22:59, on `0ee5ac0`.

```text
OK  Finished "Buy paint". "Paint the door" was locked and is available
OK  Undone: finishing "Buy paint" (by agent). "Paint the door" is locked again
OK  the same call twice at the same moment added one mission
OK  Saved "Noodles". The API has its position, and the agent never saw it
OK  without confirm: Nothing was deleted. Ask the person whether to delete "Noodles", and after a clear yes send confirm: true.
OK  Deleted "Noodles". Undone: deleting "Noodles" (by agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 20 answers
OK  no key in the logs of the API and of the MCP server
  108 passed (2.5m)
All checks passed in 153.0s
  2 passed (1.4m)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.0 s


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

<!-- run: make check # after merging 3h and the fixes of 3l -->
### `make check # after merging 3h and the fixes of 3l`

Exit code **0**, 2026-12-26 23:19, on `08f7c91`.

```text
OK  Undone: finishing "Buy paint" (by an agent). "Paint the door" is locked again
OK  the same call twice at the same moment added one mission
OK  Saved "Noodles". The API has its position, and the agent never saw it
OK  the key alone, without the MCP server, gets no position either
OK  without confirm: Nothing was deleted. Ask the person whether to delete "Noodles", and after a clear yes send confirm: true.
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 24 answers
OK  no key in the logs of the API and of the MCP server
  128 passed (2.8m)
All checks passed in 172.5s
  2 passed (2.6m)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.0 s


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

<!-- run: make check # after merging the look and 2g -->
### `make check # after merging the look and 2g`

Exit code **0**, 2026-12-26 23:34, on `c0d8da1`.

```text
OK  Undone: finishing "Buy paint" (by an agent). "Paint the door" is locked again
OK  the same call twice at the same moment added one mission
OK  Saved "Noodles". The API has its position, and the agent never saw it
OK  the key alone, without the MCP server, gets no position either
OK  without confirm: Nothing was deleted. Ask the person whether to delete "Noodles", and after a clear yes send confirm: true.
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 24 answers
OK  no key in the logs of the API and of the MCP server
  144 passed (1.8m)
All checks passed in 112.1s
  2 passed (5.4m)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.0 s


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

<!-- run: make check # after merging 3c and 3d -->
### `make check # after merging 3c and 3d`

Exit code **0**, 2026-12-27 01:37, on `d8ce278` and changes that are not committed.

```text
OK  Undone: finishing "Buy paint" (by an agent). "Paint the door" is locked again
OK  the same call twice at the same moment added one mission
OK  Saved "Noodles". The API has its position, and the agent never saw it
OK  the key alone, without the MCP server, gets no position either
OK  without confirm: Nothing was deleted. Ask the person whether to delete "Noodles", and after a clear yes send confirm: true.
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 24 answers
OK  no key in the logs of the API and of the MCP server
  158 passed (2.1m)
All checks passed in 126.6s
  2 passed (33.8s)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.0 s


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

<!-- run: make check -->
### `make check`

Exit code **0**, 2026-12-27 06:06, on `d8ce278` and changes that are not committed.

```text
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 28 answers
OK  the plan of alerts has the mission of the agent, at its new time
OK  no key in the logs of the API and of the MCP server
  ✓    7 [iphone] › tests/journeys/area.spec.ts:193:1 › a failed area says why, and works on the second try (17.7s)
  ✓  116 [desktop] › tests/journeys/area.spec.ts:193:1 › a failed area says why, and works on the second try (15.2s)
  220 passed (3.1m)
All checks passed in 191.7s
  3 passed (20.7s)
Ran 31 tests in 0.001s
OK
[...]
voice eval: provider fake, set clean, 2 recordings of 1 phrases, 4 at a time, 0 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
Mixed           0      2    0.0%         0.0%     0.00     0.00     0.00     0.00   0.0000
all             0      2    0.0%         0.0%     0.00     0.00     0.00     0.00   0.0000
cut by a pause, and joined here: 0 of 2
right: 0.0%, pass mark 90%; spent $0.0000 (limit $0.50)
results: evals/voice/results/2026-12-27-fake.json
fake provider: the runner works, the score is not judged
...........
----------------------------------------------------------------------
Ran 11 tests in 0.123s

OK
```
<!-- end -->

<!-- run: deploy/check.sh -->
### `deploy/check.sh`

Exit code **0**, 2026-12-27 05:58, on `d8ce278` and changes that are not committed.

```text
[...]
PASS two addresses: the page leaves the sign-in screen
PASS two addresses: shows the map
PASS two addresses: no Content-Security-Policy violation
PASS two addresses: no error in the console
PASS an API container with a new address is found without a restart
PASS maps stops when it is told to
PASS alerts stops when it is told to
PASS the logs name the path of a search, but not its words or position
PASS the logs say that an area was cut, but not which
PASS the logs say that an alert was sent, but not its title, its time or the address
PASS a backup is made, encrypted, and copied
PASS the backup restores into an empty database with the same rows in every table
PASS kubeconform -strict accepts the Kubernetes files (Valid: 20)
PASS every Kubernetes object is in the namespace blip
Checks passed: 27. Failed: 0.
```
<!-- end -->

<!-- run: deploy/check-cluster.sh -->
### `deploy/check-cluster.sh`

Exit code **0**, 2026-12-27 05:52, on `d8ce278` and changes that are not committed.

```text
[...]
PASS deploy/blip-web is ready
PASS deploy/blip-mcp is ready
PASS deploy/blip-maps is ready
PASS deploy/blip-alerts is ready
PASS the page answers through the ingress
PASS the owner signs in through the ingress
PASS an agent with a key finds the tools at /mcp
PASS the world and one area are cut, and answer in pieces
PASS an alert is sent, and the log does not say where to
PASS a provider's key in the secret reaches the API
PASS a stranger in the namespace reaches the page, but not the database or the cache
PASS the page's own port gives no map
PASS the first backup: 80011 bytes, copied to remote:blip-backups
PASS after the switch the API runs on the restored database, and no setting changed
Failed: 0.
```
<!-- end -->

<!-- run: make check-live -->
### `make check-live`

Exit code **0**, 2026-12-27 05:57, on `d8ce278` and changes that are not committed.

```text
[...]
         Catch the ferry starts at 6:40 AM at the harbour ferry jetty, about 1 km away. Head there now.
2.6 s  "നാളെ രാവിലെ പത്തു മണിക്ക് പോസ്റ്റ് ഓഫീസിൽ നിന്ന് സ്റ്റാമ്പ് വാങ്ങണം"
         Buying stamps at the old town post office tomorrow from 10 AM.
2.7 s  "Drop the ladder at my uncle's"
         Where is your uncle's?
1.7 s  "Delete the viewpoint mission"
         Delete "Find the harbour viewpoint"?

You can undo this from the notice that follows.

Delete
Keep it
  ✓  1 [real] › tests/journeys/live.spec.ts:46:1 › a day with the real AI (23.1s)

  1 passed (25.4s)
```
<!-- end -->
