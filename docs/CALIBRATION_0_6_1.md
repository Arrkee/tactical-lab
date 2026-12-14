# Calibration 0.6.1

Frozen reference: `tools/reference_0_6_1.html`. Data and protocol: `data/MOMENTS_0_6_1.json`. Executed search: `docs/SEARCH_0_6_1.json`.

Node.js 20+ (no npm dependencies). From repository root:

```sh
node tools/calibrate_0_6_1.mjs --screen=16 --train=64 --validation=128 --workers=4
```

With a nonbaseline winner this is 496 full matches (96 screening, 144 finalist extensions, 256 validation). Change counts for a larger sample; `--sensitivity` adds one-at-a-time parameter perturbations on training seeds. Use a new `--output=...` path for unrelated runs. The checkpoint stores completed matches; rerunning the same command resumes. Candidate selection uses only training seeds; validation compares frozen candidate against baseline. Validation is simulation-seed validation, not real-game external validation.

This session executed 39 search matches (18 screening + 9 extensions + 12 validation), plus a full-match release regression. The Node parallel CLI has been syntax checked, not executed here. The underlying simulation and loss core have been executed. The 2024/25 data have 305 complete cases; 2023/24 has 306. Source and blob hashes are recorded. No raw tracking data acquired. The selected candidate improves the expanded loss mainly through fewer penalties; non-penalty loss worsens. Do not equate aggregate fit with tactical validity.
