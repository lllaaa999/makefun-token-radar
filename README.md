# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/lllaaa999/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/lllaaa999/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Live-comp calibrated pre-token launch radar and offline institutional dashboard built for make.fun's **token-radar-01** competition. Calibrates category MCap/TVL multiples empirically from the snapshot's own priced live-token peers via log-space Empirical-Bayes shrinkage, scores all 40 watchlist protocols plus 138 clean sub-$50M early-radar protocols using TVL, 7-day momentum, pre-token age, and multi-chain footprint, and generates chain-aware 5-step farm playbooks with explicit capital, gas, and time budgets.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=aa909deh&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
