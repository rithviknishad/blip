# 2f-tries evidence

## Output

Written by `scripts/evidence.py`.

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label again " -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label again "`

Exit code **2**, 2026-12-26 23:01, on `0ddc21c` and changes that are not committed.

```text
FAIL ml-stall-week--v1-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-28', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-29', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}]
FAIL ml-ferry-thursday-nine--v0-street: command 0 set_days args: days: item 0: window_end: wanted absent, got '13:00'
FAIL ml-ferry-thursday-nine--v1-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-gallery-saturday--v1-street: commands [], wanted ['update_mission']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: window_start: wanted '16:00', got None
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: title: wanted text containing 'envelope', got 'Exchange the stamps at the post office'
FAIL mix-ferry-friday-nine--v0-street: command 0 set_days args: mission_id: wanted mission 'ferry', got '20000000-0000-4000-8000-000000000003'
FAIL mix-save-here--v0-street: commands ['find_place'], wanted ['save_place']
FAIL mix-delete-place--v1-street: commands [], wanted ['delete_place']
FAIL mix-ferry-done--v0-street: commands [], wanted ['complete']
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
[...]
FAIL mix-chores--v0-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോദ്യങ്ങൾ എല്ലാം കാണും.
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ഷോപ്പ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        25     28   89.3%         7.5%     0.78     1.46     2.85     5.25   0.0277
Malayalam      15     26   57.7%        29.5%     1.38     1.70     3.85     6.29   0.0267
Mixed          17     26   65.4%        30.5%     1.47     2.15     4.00     6.94   0.0270
all            57     80   71.2%        20.7%     1.07     2.15     3.63     6.94   0.0814
cut by a pause, and joined here: 4 of 80: en-ferry-week--v0-street, en-ferry-week--v1-street, mix-parcel-then-gallery--v0-street, mix-parcel-then-gallery--v1-street
right: 71.2%, pass mark 90%; spent $0.0814 (limit $0.15)
results: evals/voice/results/2026-12-26-street-again.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label filter --option filter_background_audio=true" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label filter --option filter_background_audio=true"`

Exit code **2**, 2026-12-26 23:04, on `0ddc21c` and changes that are not committed.

```text
FAIL en-save-here--v1-street: command 0 save_place args: name: wanted text containing 'tea corner', got 'T-Coin'
FAIL en-chores--v1-street: commands [], wanted ['list_missions']
FAIL ml-seeds-before-six--v0-street: commands ['set_days'], wanted ['create_mission']
FAIL ml-seeds-before-six--v1-street: commands ['set_days'], wanted ['create_mission']
FAIL ml-stall-week--v0-street: commands ['create_mission'], wanted ['set_days']
FAIL ml-ferry-thursday-nine--v0-street: command 0 set_days args: days: item 0: window_end: wanted absent, got '13:00'
FAIL ml-ferry-thursday-nine--v1-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-take-me--v0-street: heard nothing (no words came back)
FAIL ml-delete-filter--v0-street: commands ['complete'], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: window_start: wanted '16:00', got None
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: notes is not wanted, got 'Change the emblems.'
FAIL mix-ferry-friday-nine--v0-street: commands [], wanted ['set_days']
[...]
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
     heard: ഇന്ന് ഗാർഡൻ പ്ലോട്ടിന് ആരെക്കുറിച്ചാണ് കിട്ടിയത്?
FAIL mix-chores--v0-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോദ്യങ്ങൾ എല്ലാം കാണും.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        24     28   85.7%         8.0%     1.02     2.07     3.33     5.52   0.0280
Malayalam      16     26   61.5%        28.1%     1.48     2.30     4.33     7.16   0.0274
Mixed          21     26   80.8%        29.3%     1.52     2.76     4.15     7.16   0.0273
all            61     80   76.2%        20.1%     1.26     2.76     3.77     7.16   0.0826
cut by a pause, and joined here: 3 of 80: en-ferry-week--v1-street, mix-parcel-then-gallery--v0-street, mix-ferry-done--v0-street
right: 76.2%, pass mark 90%; spent $0.0826 (limit $0.15)
results: evals/voice/results/2026-12-26-street-filter.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label ml-first --option language_code=ml --option secondary_languages=en" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label ml-first --option language_code=ml --option secondary_languages=en"`

Exit code **2**, 2026-12-26 23:08, on `0ddc21c` and changes that are not committed.

```text
FAIL ml-stall-week--v1-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}]
FAIL ml-ferry-thursday-nine--v0-street: commands [], wanted ['set_days']
FAIL ml-ferry-thursday-nine--v1-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-gallery-saturday--v1-street: commands ['create_mission'], wanted ['update_mission']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-take-me--v0-street: heard nothing (no words came back)
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: notes is not wanted, got 'After school'
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: title: wanted text containing 'envelope', got 'Change the emblems at the post office'
FAIL mix-save-here--v0-street: commands ['find_place'], wanted ['save_place']
FAIL mix-ferry-done--v0-street: commands [], wanted ['complete']
FAIL mix-ferry-done--v1-street: commands [], wanted ['complete']
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
[...]
FAIL mix-chores--v0-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോദ്യങ്ങൾ എല്ലാം കാണും.
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ഷോപ്പ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        23     28   82.1%         8.0%     0.79     1.38     2.87     5.61   0.0276
Malayalam      14     26   53.8%        27.4%     1.38     1.83     3.95     7.82   0.0267
Mixed          18     26   69.2%        29.9%     1.35     2.10     3.70     6.91   0.0272
all            55     80   68.8%        20.1%     1.04     2.10     3.50     7.82   0.0815
cut by a pause, and joined here: 3 of 80: en-ferry-week--v0-street, en-ferry-week--v1-street, mix-parcel-then-gallery--v1-street
right: 68.8%, pass mark 90%; spent $0.0815 (limit $0.15)
results: evals/voice/results/2026-12-26-street-ml-first.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label words --words mission,chores,skip,done,delete,save,directions,off,'this week',after,before" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label words --words mission,chores,skip,done,delete,save,directions,off,'this week',after,before"`

Exit code **2**, 2026-12-26 23:11, on `0ddc21c` and changes that are not committed.

```text
FAIL ml-ferry-thursday-nine--v1-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-gallery-saturday--v1-street: commands ['create_mission'], wanted ['update_mission']
FAIL ml-take-me--v0-street: commands [], wanted ['start_navigation']
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: notes is not wanted, got 'After school.'
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: title: wanted text containing 'envelope', got 'Change the emblems at the post office'
FAIL mix-ferry-friday-nine--v0-street: command 0 set_days args: days: item 0: window_end: none of [null, "00:15"] (wanted absent, got '01:00'; wanted '00:15', got '01:00')
FAIL mix-ferry-week--v0-street: command 0 set_days args: days: wanted 4 items, got [{'date': '2026-12-29', 'cancelled': True}, {'date': '2026-12-30', 'cancelled': True}, {'date': '2027-01-02', 'cancelled': True}]
FAIL mix-save-here--v1-street: command 0 save_place args: name: wanted text containing 'tea corner', got 'Stee Corner'
FAIL mix-delete-place--v1-street: commands [], wanted ['delete_place']
FAIL mix-ferry-done--v0-street: commands ['start_navigation'], wanted ['complete']
FAIL mix-ferry-done--v1-street: heard nothing (no words came back)
FAIL mix-skip-garden--v1-street: commands ['complete'], wanted ['skip']
[...]
     heard: ഇന്ന് ഗാർഡൻ പ്ലോട്ടിന് ആരെക്കെയുണ്ട്? കിറ്റ് ചെയ്തു.
FAIL mix-chores--v0-street: heard nothing (no words came back)
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോയ്സ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        25     28   89.3%         7.1%     0.79     1.30     2.90     5.88   0.0277
Malayalam      15     26   57.7%        30.8%     1.42     1.82     3.83     8.12   0.0264
Mixed          15     26   57.7%        39.1%     1.29     1.78     3.60     6.40   0.0266
all            55     80   68.8%        23.6%     0.91     1.82     3.47     8.12   0.0806
cut by a pause, and joined here: 5 of 80: en-ferry-week--v0-street, en-ferry-week--v1-street, mix-ferry-week--v0-street, mix-parcel-then-gallery--v0-street, mix-parcel-then-gallery--v1-street
right: 68.8%, pass mark 90%; spent $0.0806 (limit $0.15)
results: evals/voice/results/2026-12-26-street-words.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label words-ml --words ഫെറി,സ്റ്റാൾ,ഗാലറി,പാഴ്സൽ,ഗാർഡൻ,മിഷൻ,ചോർസ്,സ്കിപ്പ്,ഡൺ,സേവ്,ഡിലീറ്റ്,ഓഫ്" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label words-ml --words ഫെറി,സ്റ്റാൾ,ഗാലറി,പാഴ്സൽ,ഗാർഡൻ,മിഷൻ,ചോർസ്,സ്കിപ്പ്,ഡൺ,സേവ്,ഡിലീറ്റ്,ഓഫ്"`

Exit code **2**, 2026-12-26 23:14, on `0ddc21c` and changes that are not committed.

```text
FAIL en-save-here--v0-street: command 0 save_place args: name: wanted text containing 'tea corner', got 'T code'
FAIL en-save-here--v1-street: command 0 save_place args: name: wanted text containing 'tea corner', got 'T coin'
FAIL en-chores--v1-street: commands [], wanted ['list_missions']
FAIL ml-seeds-before-six--v0-street: commands ['set_days'], wanted ['create_mission']
FAIL ml-seeds-before-six--v1-street: commands ['set_days'], wanted ['create_mission']
FAIL ml-stall-week--v0-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-28', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-29', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}, {'date': '2027-01-01', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2027-01-02', 'window_start': '10:00', 'window_end': '13:00'}]
FAIL ml-stall-week--v1-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}]
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-parcel-sent--v0-street: commands [], wanted ['complete']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: notes is not wanted, got 'After school.'
FAIL mix-envelopes-after-four--v1-street: commands ['find_place'], wanted ['create_mission']
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
[...]
FAIL mix-chores--v0-street: commands [], wanted ['list_missions']
     heard: എന്റെ ചോദ്യം തന്നെ.
FAIL mix-chores--v1-street: commands [], wanted ['list_missions']
     heard: എന്റെ ഷോപ്സ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        24     28   85.7%        10.2%     0.82     1.75     3.06     6.63   0.0281
Malayalam      17     26   65.4%        27.4%     1.14     2.09     3.73     8.94   0.0265
Mixed          21     26   80.8%        29.9%     1.39     1.81     3.90     6.54   0.0271
all            62     80   77.5%        21.1%     0.98     2.09     3.52     8.94   0.0818
cut by a pause, and joined here: 3 of 80: en-ferry-week--v1-street, mix-parcel-then-gallery--v0-street, mix-parcel-then-gallery--v1-street
right: 77.5%, pass mark 90%; spent $0.0818 (limit $0.15)
results: evals/voice/results/2026-12-26-street-words-ml.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label prompt-now --heard ../evals/voice/results/2026-12-26-street-again.json" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label prompt-now --heard ../evals/voice/results/2026-12-26-street-again.json"`

Exit code **2**, 2026-12-26 23:17, on `0ddc21c` and changes that are not committed.

```text
FAIL ml-ferry-thursday-nine--v0-street: commands [], wanted ['set_days']
FAIL ml-ferry-thursday-nine--v1-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-gallery-saturday--v1-street: commands [], wanted ['update_mission']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: window_start: wanted '16:00', got None
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: title: wanted text containing 'envelope', got 'Change the emblems at the post office'
FAIL mix-ferry-friday-nine--v0-street: command 0 set_days args: days: item 0: window_end: none of [null, "00:15"] (wanted absent, got '01:00'; wanted '00:15', got '01:00')
FAIL mix-ferry-week--v1-street: command 0 set_days args: days: item 3: window_end: wanted absent, got '00:15'
FAIL mix-save-here--v0-street: commands ['find_place'], wanted ['save_place']
FAIL mix-delete-place--v1-street: commands [], wanted ['delete_place']
FAIL mix-ferry-done--v0-street: commands [], wanted ['complete']
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
[...]
FAIL mix-chores--v0-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോദ്യങ്ങൾ എല്ലാം കാണും.
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ഷോപ്പ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        25     28   89.3%         7.5%     0.78     1.46     2.79     6.41   0.0153
Malayalam      15     26   57.7%        29.5%     1.38     1.70     3.92     8.30   0.0160
Mixed          16     26   61.5%        30.5%     1.47     2.15     3.68     7.49   0.0158
all            56     80   70.0%        20.7%     1.07     2.15     3.54     8.30   0.0470
cut by a pause, and joined here: 0 of 80
right: 70.0%, pass mark 90%; spent $0.0470 (limit $0.15)
results: evals/voice/results/2026-12-26-street-prompt-now.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label prompt-new --heard ../evals/voice/results/2026-12-26-street-again.json --prompt ../../2f-prompt.md" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label prompt-new --heard ../evals/voice/results/2026-12-26-street-again.json --prompt ../../2f-prompt.md"`

Exit code **2**, 2026-12-26 23:18, on `0ddc21c` and changes that are not committed.

```text
FAIL ml-seeds-before-six--v1-street: commands ['set_days'], wanted ['create_mission']
FAIL ml-stall-week--v0-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-28', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-29', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}, {'date': '2027-01-01', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2027-01-02', 'window_start': '10:00', 'window_end': '13:00'}]
FAIL ml-stall-week--v1-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-28', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-29', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}]
FAIL ml-ferry-thursday-nine--v0-street: commands [], wanted ['set_days']
FAIL ml-ferry-thursday-nine--v1-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-gallery-saturday--v1-street: commands [], wanted ['update_mission']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: window_start: wanted '16:00', got None
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: title: wanted text containing 'envelope', got 'Exchange the stamps'
FAIL mix-ferry-friday-nine--v0-street: command 0 set_days args: days: item 0: window_end: none of [null, "00:15"] (wanted absent, got '01:00'; wanted '00:15', got '01:00')
FAIL mix-delete-place--v1-street: commands [], wanted ['delete_place']
FAIL mix-ferry-done--v0-street: commands [], wanted ['complete']
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
[...]
FAIL mix-chores--v0-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോദ്യങ്ങൾ എല്ലാം കാണും.
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ഷോപ്പ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        25     28   89.3%         7.5%     0.78     1.46     2.75     6.17   0.0196
Malayalam      16     26   61.5%        29.5%     1.38     1.70     4.00     9.08   0.0175
Mixed          18     26   69.2%        30.5%     1.47     2.15     4.08     6.64   0.0159
all            59     80   73.8%        20.7%     1.07     2.15     3.55     9.08   0.0530
cut by a pause, and joined here: 0 of 80
right: 73.8%, pass mark 90%; spent $0.0530 (limit $0.15)
results: evals/voice/results/2026-12-26-street-prompt-new.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=clean ARGS="--limit 0.15 --label prompt-new-clean --heard ../evals/voice/results/2026-12-26-clean.json --prompt ../../2f-prompt.md" -->
### `make eval-voice provider=live set=clean ARGS="--limit 0.15 --label prompt-new-clean --heard ../evals/voice/results/2026-12-26-clean.json --prompt ../../2f-prompt.md"`

Exit code **0**, 2026-12-26 23:19, on `0ddc21c` and changes that are not committed.

```text
[...]
 Container blip-2f-3866663515-redis-1 Healthy
 Container blip-2f-3866663515-db-1 Healthy
snapshots: 40 phrases -> evals/voice/.build/snapshots.json
recordings: 80 of 80 are there, 0 new, $0.0000. Each one also on a loud street
voice eval: provider live, set clean, 80 recordings of 40 phrases, 4 at a time, 47 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        28     28  100.0%         2.2%     0.85     1.64     2.99     5.95   0.0150
Malayalam      26     26  100.0%         7.5%     0.89     1.82     3.30     4.93   0.0144
Mixed          26     26  100.0%         8.0%     1.08     2.15     3.58     6.51   0.0149
all            80     80  100.0%         5.5%     0.89     2.15     3.24     6.51   0.0443
cut by a pause, and joined here: 0 of 80
right: 100.0%, pass mark 90%; spent $0.0443 (limit $0.15)
results: evals/voice/results/2026-12-26-clean-prompt-new-clean.json
```
<!-- end -->

<!-- run: make eval-voice provider=live set=clean ARGS="--limit 0.15 --label order-now --heard ../evals/voice/results/2026-12-26-clean.json --only mix-save-here,mix-skip-garden --repeat 10" -->
### `make eval-voice provider=live set=clean ARGS="--limit 0.15 --label order-now --heard ../evals/voice/results/2026-12-26-clean.json --only mix-save-here,mix-skip-garden --repeat 10"`

Exit code **0**, 2026-12-26 23:20, on `0ddc21c` and changes that are not committed.

```text
[...]
 Container blip-2f-3866663515-db-1 Waiting
 Container blip-2f-3866663515-redis-1 Waiting
 Container blip-2f-3866663515-redis-1 Healthy
 Container blip-2f-3866663515-db-1 Healthy
snapshots: 40 phrases -> evals/voice/.build/snapshots.json
recordings: 80 of 80 are there, 0 new, $0.0000. Each one also on a loud street
voice eval: provider live, set clean, 40 recordings of 2 phrases, 4 at a time, 24 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
Mixed          40     40  100.0%         3.8%     0.95     1.79     3.52     5.07   0.0213
all            40     40  100.0%         3.8%     0.95     1.79     3.52     5.07   0.0213
cut by a pause, and joined here: 0 of 40
right: 100.0%, pass mark 90%; spent $0.0213 (limit $0.15)
results: evals/voice/results/2026-12-26-clean-order-now.json
```
<!-- end -->

<!-- run: make eval-voice provider=live set=clean ARGS="--limit 0.15 --label order-new --heard ../evals/voice/results/2026-12-26-clean.json --only mix-save-here,mix-skip-garden --repeat 10 --prompt ../../2f-prompt.md" -->
### `make eval-voice provider=live set=clean ARGS="--limit 0.15 --label order-new --heard ../evals/voice/results/2026-12-26-clean.json --only mix-save-here,mix-skip-garden --repeat 10 --prompt ../../2f-prompt.md"`

Exit code **0**, 2026-12-26 23:21, on `0ddc21c` and changes that are not committed.

```text
[...]
 Container blip-2f-3866663515-db-1 Waiting
 Container blip-2f-3866663515-redis-1 Waiting
 Container blip-2f-3866663515-db-1 Healthy
 Container blip-2f-3866663515-redis-1 Healthy
snapshots: 40 phrases -> evals/voice/.build/snapshots.json
recordings: 80 of 80 are there, 0 new, $0.0000. Each one also on a loud street
voice eval: provider live, set clean, 40 recordings of 2 phrases, 4 at a time, 23 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
Mixed          40     40  100.0%         3.8%     0.95     1.79     3.33     4.77   0.0217
all            40     40  100.0%         3.8%     0.95     1.79     3.33     4.77   0.0217
cut by a pause, and joined here: 0 of 40
right: 100.0%, pass mark 90%; spent $0.0217 (limit $0.15)
results: evals/voice/results/2026-12-26-clean-order-new.json
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label 10db --street-db 10" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label 10db --street-db 10"`

Exit code **0**, 2026-12-26 23:24, on `0ddc21c` and changes that are not committed.

```text
FAIL en-skip-stall--v0-street: commands [], wanted ['skip']
FAIL en-save-here--v0-street: command 0 save_place args: name: wanted text containing 'tea corner', got 'T Coe'
FAIL en-chores--v1-street: commands [], wanted ['list_missions']
FAIL ml-ferry-thursday-nine--v0-street: commands ['create_mission'], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
[...]
     heard: ബുധനാഴ്ച വെറിയില്ല.
FAIL mix-chores--v0-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോയ്സെല്ലാം കാണി.
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ ചോര എല്ലാം കാണിക്കെ.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        25     28   89.3%         1.8%     0.81     1.73     3.05     5.59   0.0278
Malayalam      24     26   92.3%        10.3%     1.06     1.84     3.30     5.56   0.0259
Mixed          24     26   92.3%        16.1%     1.17     1.86     3.33     6.78   0.0266
all            73     80   91.2%         8.6%     0.91     1.86     3.27     6.78   0.0803
cut by a pause, and joined here: 4 of 80: en-ferry-week--v0-street, en-ferry-week--v1-street, mix-parcel-then-gallery--v0-street, mix-skip-garden--v0-street
right: 91.2%, pass mark 90%; spent $0.0803 (limit $0.15)
results: evals/voice/results/2026-12-26-street-10db.json
```
<!-- end -->

<!-- run: make eval-voice provider=live set=street ARGS="--limit 0.15 --label both --option filter_background_audio=true --words ഫെറി,സ്റ്റാൾ,ഗാലറി,പാഴ്സൽ,ഗാർഡൻ,മിഷൻ,ചോർസ്,സ്കിപ്പ്,ഡൺ,സേവ്,ഡിലീറ്റ്,ഓഫ്" -->
### `make eval-voice provider=live set=street ARGS="--limit 0.15 --label both --option filter_background_audio=true --words ഫെറി,സ്റ്റാൾ,ഗാലറി,പാഴ്സൽ,ഗാർഡൻ,മിഷൻ,ചോർസ്,സ്കിപ്പ്,ഡൺ,സേവ്,ഡിലീറ്റ്,ഓഫ്"`

Exit code **2**, 2026-12-26 23:28, on `0ddc21c` and changes that are not committed.

```text
FAIL en-save-here--v1-street: command 0 save_place args: name: wanted text containing 'tea corner', got 'T coin'
FAIL ml-seeds-before-six--v1-street: commands ['set_days'], wanted ['create_mission']
FAIL ml-stall-week--v0-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-31', 'window_start': '10:00', 'window_end': '13:00'}]
FAIL ml-stall-week--v1-street: command 0 set_days args: days: wanted 3 items, got [{'date': '2026-12-30', 'window_start': '10:00', 'window_end': '13:00'}, {'date': '2026-12-31', 'cancelled': True}]
FAIL ml-no-ferry-wednesday--v0-street: commands [], wanted ['set_days']
FAIL ml-no-ferry-wednesday--v1-street: commands [], wanted ['set_days']
FAIL ml-parcel-sent--v0-street: commands [], wanted ['complete']
FAIL ml-parcel-sent--v1-street: commands [], wanted ['complete']
FAIL ml-delete-filter--v0-street: commands [], wanted ['delete_mission']
FAIL mix-envelopes-after-four--v0-street: command 0 create_mission args: notes is not wanted, got 'After school.'
FAIL mix-envelopes-after-four--v1-street: command 0 create_mission args: title: wanted text containing 'envelope', got 'Exchange the stamps at the post office'
FAIL mix-ferry-week--v0-street: command 0 set_days args: days: item 2: window_start: wanted '14:00', got '02:00'
FAIL mix-parcel-then-gallery--v0-street: commands ['complete'], wanted ['update_mission']
FAIL mix-save-here--v0-street: commands ['find_place'], wanted ['save_place']
FAIL mix-skip-garden--v1-street: commands [], wanted ['skip']
[...]
FAIL mix-chores--v0-street: commands [], wanted ['list_missions']
     heard: എന്റെ ചോദ്യം താങ്കൾ.
FAIL mix-chores--v1-street: command 0 list_missions args: kind: wanted 'chore', got None
     heard: എന്റെ സ്ക്വയേഴ്സ് എല്ലാം കാണിക്ക്.

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        24     28   85.7%        11.5%     1.04     2.09     3.21     7.00   0.0279
Malayalam      18     26   69.2%        24.0%     1.34     3.07     3.87     7.07   0.0265
Mixed          18     26   69.2%        29.3%     1.69     3.02     4.25     7.66   0.0276
all            60     80   75.0%        20.5%     1.27     3.07     3.66     7.66   0.0820
cut by a pause, and joined here: 3 of 80: en-ferry-week--v1-street, mix-parcel-then-gallery--v0-street, mix-take-me--v0-street
right: 75.0%, pass mark 90%; spent $0.0820 (limit $0.15)
results: evals/voice/results/2026-12-26-street-both.json
make: *** [eval-voice] Error 1
```
<!-- end -->

<!-- run: make eval-voice provider=live set=clean ARGS="--limit 0.15 --label both-clean --option filter_background_audio=true --words ഫെറി,സ്റ്റാൾ,ഗാലറി,പാഴ്സൽ,ഗാർഡൻ,മിഷൻ,ചോർസ്,സ്കിപ്പ്,ഡൺ,സേവ്,ഡിലീറ്റ്,ഓഫ്" -->
### `make eval-voice provider=live set=clean ARGS="--limit 0.15 --label both-clean --option filter_background_audio=true --words ഫെറി,സ്റ്റാൾ,ഗാലറി,പാഴ്സൽ,ഗാർഡൻ,മിഷൻ,ചോർസ്,സ്കിപ്പ്,ഡൺ,സേവ്,ഡിലീറ്റ്,ഓഫ്"`

Exit code **0**, 2026-12-26 23:31, on `0ddc21c` and changes that are not committed.

```text
[...]
 Container blip-2f-3866663515-redis-1 Healthy
 Container blip-2f-3866663515-db-1 Healthy
snapshots: 40 phrases -> evals/voice/.build/snapshots.json
recordings: 80 of 80 are there, 0 new, $0.0000. Each one also on a loud street
voice eval: provider live, set clean, 80 recordings of 40 phrases, 4 at a time, 184 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English        28     28  100.0%         5.8%     1.02     1.79     3.21     6.56   0.0278
Malayalam      26     26  100.0%         7.5%     0.96     1.67     3.42     4.62   0.0256
Mixed          26     26  100.0%         8.0%     1.23     2.42     4.23     7.54   0.0276
all            80     80  100.0%         7.0%     1.04     2.42     3.52     7.54   0.0810
cut by a pause, and joined here: 0 of 80
right: 100.0%, pass mark 90%; spent $0.0810 (limit $0.15)
results: evals/voice/results/2026-12-26-clean-both-clean.json
```
<!-- end -->

<!-- run: make eval-voice provider=live set=clean ARGS="--limit 0.15 --label pause-700 --option end_of_turn_silence_ms=700 --only en-ferry-week,en-three-at-once,en-dentist-friday,ml-stall-week,ml-skip-stall,ml-take-that-back,mix-ferry-week,mix-parcel-then-gallery,mix-ferry-done,mix-skip-garden,mix-take-me,mix-what-now-hour" -->
### `make eval-voice provider=live set=clean ARGS="--limit 0.15 --label pause-700 --option end_of_turn_silence_ms=700 --only en-ferry-week,en-three-at-once,en-dentist-friday,ml-stall-week,ml-skip-stall,ml-take-that-back,mix-ferry-week,mix-parcel-then-gallery,mix-ferry-done,mix-skip-garden,mix-take-me,mix-what-now-hour"`

Exit code **0**, 2026-12-26 23:33, on `0ddc21c` and changes that are not committed.

```text
[...]
 Container blip-2f-3866663515-db-1 Healthy
 Container blip-2f-3866663515-redis-1 Healthy
snapshots: 40 phrases -> evals/voice/.build/snapshots.json
recordings: 80 of 80 are there, 0 new, $0.0000. Each one also on a loud street
voice eval: provider live, set clean, 24 recordings of 12 phrases, 4 at a time, 68 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English         6      6  100.0%         5.4%     1.17     1.78     5.46     6.46   0.0083
Malayalam       6      6  100.0%         0.0%     1.10     2.03     3.19     6.01   0.0066
Mixed          12     12  100.0%        10.7%     1.15     2.01     3.16     6.06   0.0125
all            24     24  100.0%         6.4%     1.15     2.03     3.95     6.46   0.0275
cut by a pause, and joined here: 0 of 24
right: 100.0%, pass mark 90%; spent $0.0275 (limit $0.15)
results: evals/voice/results/2026-12-26-clean-pause-700.json
```
<!-- end -->
