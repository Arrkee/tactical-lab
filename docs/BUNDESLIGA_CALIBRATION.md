# Bundesliga calibration

The benchmark covers 306 Bundesliga matches, 18 clubs and 284 players with at least 900 minutes in 2025/26. It also uses the two synchronized first-division tracking matches in the 2022/23 IDSSE release. URLs, weights and scales are in [the benchmark](../data/BUNDESLIGA_BENCHMARK.json). The tracking files and checksums are listed in [the IDSSE manifest](../data/inventory/DFL_IDSSE_MANIFEST.json). Tracking data are provided by the DFL under CC BY 4.0, Bassek, Rein, Weber and Memmert (2025), *Scientific Data*, 12, 195.

## Measurement

Each simulation uses 5,400 physical seconds with default tactics and coordination, and the standard pass-choice model. Per-match goals, shots, fouls and mean distance per team use the final game counters. The distribution of player shots per 90 comes from each lineup slot’s mean across the simulated matches. The Bundesliga distribution uses season-long per-90 rates from Understat. The simulator always uses the same two 11-player lineups and has no substitutions. This limits the comparison of individual distributions, and DFL and Understat count shots differently.

Position sampling uses nonoverlapping 0.4-second windows wholly in play. Field players contribute horizontal displacement divided by 0.4 seconds. The match summaries use the same quantile convention for both sources, and the target is the unweighted mean of the two match quantiles. The P99, number of passes in open play and in-play time are reported as diagnostics. Walking and repositioning during restarts remain outside the simulated distance calculation whenever the engine freezes player movement.

The loss is the sum of the weighted squared differences between simulated and observed statistics, divided by the square of each metric’s listed scale. The assigned weights sum to one. The candidate search holds the tactical settings fixed and changes a small set of movement, foul and shooting parameters. This fit measures aggregate outputs and provides no estimate of real tactical effects. The tracking benchmarks come from two matches on a single matchday, and validation uses independent simulator seeds with the same empirical targets.

## Reproduce

From the repository root with Node 20+:

```sh
node tools/calibrate_bundesliga.mjs --screen=8 --train=20 --validation=28 --output=bundesliga-calibration-result.json
```

All eight settings are screened on eight common seeds. The baseline and two lowest-loss alternatives are extended to 20 training seeds. The winner and baseline are then run on 28 common seeds held out from selection. The CLI specifies the pre-calibration coefficients explicitly.

With Python and NumPy, download the six XML files for J03WMX and J03WN1 listed in the manifest, check SHA-256, then run:

```sh
python tools/extract_dfl_tracking.py XML_DIRECTORY OUTPUT_DIRECTORY
```

## Results

| Validation metric | Target | Current engine | Selected movement candidate |
|---|---:|---:|---:|
| Goals per match | 3.24 | 3.25 | 2.00 |
| Shots per match | 26.13 | 24.93 | 25.32 |
| Fouls per match | 19.84 | 18.00 | 23.61 |
| Distance per team (km) | 118.41 | 114.91 | 128.16 |
| In-play field-player speed P50 (m/s) | 2.17 | 2.24 | 2.62 |
| In-play field-player speed P90 (m/s) | 4.49 | 2.66 | 4.06 |
| In-play field-player speed P95 (m/s) | 5.29 | 4.69 | 5.38 |
| Weighted squared loss | | 0.09306 | 0.09486 |

The movement candidate was selected on training seeds. The held-out 90th and 95th percentiles moved towards the observed values, while goals, fouls, distance and median speed moved away. The engine retains the existing defaults.

### Stoppage diagnostic

The DFL matches contain 103 and 105 stoppages lasting at least one second. In play accounted for 58.5% and 48.3% of the respective gross match times. For this sensitivity run the loss includes the mean of those shares, expressed as approximately 48 minutes of a 90-minute match, with a weight of 0.10. Other weights are multiplied by 0.90. Independent seed ranges were used for this run.

```sh
node tools/calibrate_bundesliga.mjs --stoppages --screen=6 --train=16 --validation=20 --output=bundesliga-stoppages-result.json
```

| Validation metric | Target | Current engine | Longer-wait candidate |
|---|---:|---:|---:|
| In-play time (minutes per 90) | 48.1 | 83.6 | 65.6 |
| Stoppages per match (diagnostic) | 103–105 | 25.75 | 25.05 |
| Shots per match | 26.13 | 24.35 | 20.90 |
| Goals per match | 3.24 | 3.20 | 1.80 |
| Weighted squared loss | | 0.13509 | 0.10230 |

The diagnostic lengthens waits after existing stoppages by four, alongside changes to movement and the foul coefficient. Even with the extra wait time, the count barely moves and shot and goal production falls. Simulation stoppages are transitions out of play, including the halftime restart, and do not have a one-second minimum. The comparison points to too few stoppage events as well as insufficient dead time. The diagnostics use the same two DFL matches as the movement benchmark, so the exact league-average gap is unmeasured.

[Machine-readable results](./BUNDESLIGA_CALIBRATION_RESULTS.json)
