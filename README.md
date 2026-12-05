# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lllaaa999/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lllaaa999/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Dual-validated pre-token launch radar and offline editorial dashboard built for make.fun's **token-radar-01** competition. Accounts for all **758/758** DefiLlama snapshot protocols in four disjoint lanes (40 strict watchlist + 138 clean early-radar + 416 live peers + 164 explicitly excluded CEX/bridge/LST/wrapper/parent-protocol records, zero leaks), fits Huber-Ridge log-log valuation (`×3.13` blind 5-fold CV vs starter `×5.11` [−39%]; `×2.63` walk-forward vs starter `×5.29` [−50%]) and L2 Newton-IRLS peer token odds (`0.212/0.194` Brier, `0.71` AUC) keeping only terms that pass both held-out tests — with executable in-browser dual-holdout verification directly in `dashboard/app.js`. Plots every protocol beside its 118 held-out live peers with an odds step-down arrow, costed net waterfall, breakeven capital, and protocol-tailored 8-step farm playbook, plus live-recomputing `GO / WATCH / WAIT / SKIP` sliders, side-by-side Protocol Compare, and offline RFC-4180 CSV export.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=aa909deh&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
