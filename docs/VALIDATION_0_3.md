# Validation log — 0.3 Alpha (2026-12-14)

## Status
Uncalibrated agent-based prototype. Aggregate benchmarking is not estimation or external validation. All player abilities are synthetic. Version 0.3 final code commit: c5e1850ad3f98e21c30963f4ec9d935ecf666eb3.

## Benchmark sources
- Bundesliga 2024/25: 959 goals in 306 matches, https://www.bundesliga.com/en/bundesliga/news/trends-season-2024-2025-goals-galore-super-subs-harry-kane-32336
- Club shot totals, https://www.bundesliga.com/en/bundesliga/stats/clubs/shots/2024-2025 : 632,499,482,471,464,429,429,424,423,419,411,410,403,400,400,395,375,365.
- Club season distance totals (km), https://www.bundesliga.com/en/bundesliga/stats/clubs/distance/2024-2025 : 4091.3,4086.8,4056.2,4050.3,4043.1,4022.3,4017.2,3996,3968.3,3964.9,3963.5,3943.7,3931.9,3929.8,3922.2,3910.9,3895.5,3834.1.
- Open-play pass completion across clubs: 77.3–90.6%, https://www.bundesliga.com/en/bundesliga/stats/clubs/passes/2024-2025 (not identical to simulator's all-pass definition).
- Bassek et al. (2025), Scientific Data 12:195, https://doi.org/10.1038/s41597-025-04505-y. DFL 7 matches, 25 Hz tracking and aligned events, CC BY 4.0, https://doi.org/10.6084/m9.figshare.28196177.v1. Raw download was not completed: local runtime could not resolve the data host. No parameter fit from trajectories has been performed.
- Offside: https://www.theifab.com/laws/latest/offside/ . Model uses player center coordinates and involvement by reception; no interference-only offences, deliberate deflections or full restart semantics.

## Results
Balanced opponents, default tactics, same seeds 42–46. Distances rounded to km per team. 0.3 parameters revised after observing this set; not a held-out test.
| seed | 0.2 score | 0.3 score | 0.3 shots H/A | 0.3 distance H/A km | 0.3 passes H/A | 0.3 completed H/A |
|---|---|---|---|---|---|---|
|42|3–6|0–1|1/7|118/118|602/581|437/421|
|43|4–6|1–1|4/4|119/117|555/637|386/463|
|44|1–7|0–3|7/6|117/115|544/605|394/448|
|45|1–3|2–1|6/2|117/116|558/611|404/453|
|46|3–6|0–1|2/5|118/117|578/604|425/437|

| Metric | 0.2 | 0.3 | Bundesliga aggregate |
|---|---:|---:|---:|
| Goals/match | 8 | 2 | 3.134 |
| Shots/match | 33.6 | 8.8 | 25.592 |
| Distance/team/match (km) | 129 approx. | 117.2 rounded | 117.039 |
| Goals/shots | 23.8% | 22.7% | 12.25% approximate (league goals include own goals) |
| Pass completion | — | 72.65% | 77.3–90.6% club open-play rates |
| Stoppages (seconds) | — | 58.2 | not measured |

Additional untuned seeds 701–703: scores 0–2,1–0,1–4; shots 9,7,10; mean goals 2.67; mean shots 8.67; team distance ~116.4 km. Small sample, fixed fictional rosters, not external validity.

## Tests
Final code: JavaScript syntax; five 90-minute runs and player/team stat consistency; 3 additional seed runs; same-seed determinism at 120 seconds; changed tactics produce changed outcomes. Before final minor parameter changes, mock-DOM startup/editor/step test and offside positioning unit check passed. A real iPhone test for 0.3 is pending.

## Known issues and next tasks
1. Shot volume too low; finishing conversion too high. Need realistic progression, shot selection, physical blocking and keeper reactions. Do not tune goal average alone.
2. Excess passing, low completion, limited stoppages; model lacks fouls, penalties, cards, substitutions, full set plays and added time.
3. Perception applies to on-ball pass choice; off-ball agents still use global state. No occlusion, fully estimated prediction errors, visual field estimation, or communication.
4. Distance can match aggregate while speed distribution, high-intensity efforts and dead-ball movement do not. Stoppages currently freeze players.
5. Acquire DFL tracking/events; compare same definitions of active time, speed, acceleration, shot geometry and pass outcomes. Fit parameters only on training matches, validate on separate matches. Use further independent match sources.
6. No evidence yet that simulated tactical interventions transfer to real football.
