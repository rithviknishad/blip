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
