# Micro validation — 0.7

Data source: Metrica Sports, [Sample Data](https://github.com/metrica-sports/sample-data), two anonymized synchronized tracking/event games, 25 Hz, 105 × 68 m. The data provider requests public acknowledgment. We publish derived features and summaries, not the raw tracking CSVs.

## Design
Predefined frames 2501, 25001, 50001, 75001, 100001, 125001; each 3000 consecutive frames. Use game 1 for estimation (86 choices) and game 2 for evaluation (142). Tracking CSV data begin on line 4; extract frame f at line f+3. Use header rows 1–3. Pass start frame links tracking, with observed passer/event-origin discrepancy <=3m, 11 tracked players per team, at least two candidates, 3–45m predicted target distance. See `tools/tracking_core_0_7.js`. Motion sampled at 0.4s; no assumption of independent observations. Direction inferred from first listed tracked player (goalkeeper) per window and checked opposite across teams. Blob identifiers and all window audit counts are recorded in the JSON report.

## Estimate
Ridge conditional logit, mean negative log likelihood plus 0.05/2 times squared coefficient norm, trained only on game 1. Baseline is a matched-feature approximation of the heuristic, temperature chosen only on game 1. The learned score is divided by training temperature and integrated with tactical/perception adjustments and existing noisy argmax; it is not a literal draw from the fitted logit probabilities.

Run from repository root (Node 20+, no dependencies):
```sh
node tools/fit_choice_0_7.mjs
```
This reads the derived feature sets and reproduces coefficients and evaluation. Underlying fit executed and reproduced in current session; the standalone CLI was syntax checked.

## Release
The original score remains default. Select the experimental empirical pass evaluation checkbox, then start a new match. Both teams use the same selected model. Batch comparisons use the selected model for both tactical alternatives. Export records the model setting. The separate 0.6.1 HTML remains available. The experiment is not a calibrated model of pass completion, action choice, or tactical intervention effects.

Movement comparison: same six time windows for three simulated matches per model, 0.4-second finite differences; excludes implausible displacements. Movement distributions and acceleration are diagnostics, not estimates of maximum physical capacity. No raw DFL tracking acquired. 
