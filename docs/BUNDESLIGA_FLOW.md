# Bundesliga match flow

The empirical comparison uses the 25 Hz synchronized DFL tracking and events from two first-division matches in the IDSSE release. Bassek, Rein, Weber and Memmert (2025), *Scientific Data*, 12, 195. The DFL provided the source data under CC BY 4.0. [Paper](https://doi.org/10.1038/s41597-025-04505-y) · [Data](https://doi.org/10.6084/m9.figshare.28196177) · [XML manifest](../data/inventory/DFL_IDSSE_MANIFEST.json)

## Measurement

- Restart event counts use the explicit DFL tags. Complete dead-ball intervals of at least one second are paired one-to-one with the nearest restart execution event within 1.5 seconds of the resumption of play. Period-edge intervals and unpaired intervals are retained separately. Free kicks with an offside event around the stoppage are labeled as offside when linked. Durations by type use only the linked intervals. The raw counts and durations therefore answer different questions.
- Simulation restart counts use completed intervals of at least one physical second, excluding period-opening kickoffs. Throw-ins, goal kicks and corners can be compared directly as approximate counts per full match. The DFL matches include added time.
- Player speed is displacement over consecutive, nonoverlapping 0.4-second windows wholly inside one phase. Goalkeepers are excluded. The first five seconds of a direct possession change count as regain for the winning team and loss for the other. The remaining known possessions are attack and defend. A speed increase from at most 1.0 m/s to at least 1.5 m/s across adjacent windows in the same phase counts as one launch. The simulator retains team possession in flight until a player from the other team controls the ball or play stops. The DFL label follows the tracking provider's possession assignment, so the exact transition boundary can differ.
- The pass-gap distribution measures elapsed physical seconds between consecutive same-team open-play passes in the same uninterrupted possession, excluding crosses. DFL passes that disagree with the tracking possession label at the closest frame are excluded from that calculation. The per-match median is averaged across matches. This measures a team pass sequence, which includes ball flight and player movement.

## Reproduce

From the repository root with Python/NumPy and Node 20+:

```sh
python tools/extract_dfl_flow.py XML_DIRECTORY
node tools/diagnose_match_flow.mjs flow-baseline.json 20280901 24
node tools/diagnose_match_flow.mjs flow-screen.json 20280901 12 baseline,quick-release,transition-run,deflection,clearance
```

[DFL aggregates](../data/BUNDESLIGA_FLOW.json)

## Findings

| Diagnostic | DFL two matches | Current model, 24 seeds |
|---|---:|---:|
| Throw-ins per match | 46–52 | 0.04 |
| Goal kicks per match | 14–16 | 4.71 |
| Corners per match | 7–10 | 0.00 |
| Attack speed P90 (m/s) | 4.17 | 2.44 |
| Defend speed P90 (m/s) | 4.59 | 2.45 |
| Regain speed P90 (m/s) | 4.45 | 2.52 |
| Loss speed P90 (m/s) | 4.77 | 3.99 |
| Regain launches per player-minute | 1.27 | 3.56 |
| Median open-play pass gap (seconds) | 2.55 | 4.19 |

The model generated one throw-in in 24 matches. The missing boundary restarts are concentrated in throw-ins, goal kicks and corners. DFL event counts include all labeled restarts, while the simulator counts completed intervals of at least one second. On regain, speed towards the top of the distribution is lower and speed threshold crossings are more frequent. The comparison is compatible with repeated short accelerations, and does not measure acceleration duration directly.

In the 12-seed screen, the shorter-decision candidate reduced the pass gap from 4.18 s to 3.90 s while goals fell from 3.42 to 0.75 per match. The transition-speed candidate brought regain speed P90 from 2.52 m/s to 4.54 m/s, while shots fell from 25.42 to 17.17. The deflection candidate introduced 0.83 corners per match and increased fouls from 18.92 to 26.17. The clearance candidate was carried forward because the targeted restart frequency rose without an equivalent deterioration in the full-match scoring statistics.

## Clearance preview

The optional setting attempts a clearance when a player within 38 m of their own goal line is close to the touchline and perceives an opponent within 3.2 m. The existing kick and boundary rules resolve what happens. The setting is off on launch and is read when a new match starts. Exports record its value. This experiment reproduces the selected clearance rule used in the holdout runs.

| 32 independent seeds | Setting off | Setting on |
|---|---:|---:|
| Throw-ins per match | 0.06 | 4.94 |
| Goals per match | 2.81 | 3.22 |
| Shots per match | 23.59 | 24.72 |
| Fouls per match | 18.72 | 17.84 |
| Team distance per match (km) | 112.44 | 113.95 |
| In-play time (minutes) | 81.44 | 82.39 |

The change reduces the restart frequency gap for throw-ins. Open-play pass gaps and the speed on regain remain far from the two-match references. In-play time is still roughly 82 minutes. The test only supports trying this rule as an option.

For a replay review, open index.html in a browser and select the 10-minute physical duration, balanced opponent and seed 44. Start a new match with the clearance setting on. Around 06:12 on the match clock, the opponent's number 7 clears the ball under pressure. Around 06:30, the ball leaves for a home throw-in. Start a second new match with the same setup and the clearance setting off for comparison.

```sh
node tools/diagnose_match_flow.mjs flow-validation.json 20281001 32 baseline,clearance
```

[Machine-readable simulation results](./BUNDESLIGA_FLOW_RESULTS.json)
