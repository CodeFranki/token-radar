# Token Radar — radar-2 entry (make.fun token-radar-01)

Reward $1,325 (1st $1,000). Deadline **2026-12-14 18:00 CST**. Free entry.
Repo: https://github.com/CodeFranki/token-radar (public, empty — not pushed yet).

## What changed vs the starter (radar-1)

The starter scored implied value as TVL x 0.25 with growth/maturity tweaks.
This entry learns the multiple from the snapshot itself:

- **Peer-calibrated multiple.** The 119 tokenized protocols (market cap > 0,
  not a CEX) give a market-cap/TVL ratio per category. Ratios are winsorized
  to the 5th/95th percentiles (0.008–5.83), each category median is shrunk
  toward the global median (0.246x) with a prior of 5 protocols.
- **Regression cross-check.** ln(market cap) = 7.788 + 0.472 x ln(TVL),
  R² = 0.14. Base value = 65% peer estimate + 35% regression estimate, then
  x growth multiplier (7-day TVL change, clamped −60%..+120%, half weight)
  x maturity multiplier (0.6 + age/1095 x 0.4).
- **Bear/base/bull + confidence.** Bear/bull from the winsorized ratio
  distribution (25th/75th percentiles, clamped to 0.3x/2.5x). Confidence from
  peer sample size and ratio spread: 16 High, 27 Medium, 155 Low.
- **Value, launch score and farm verdict kept apart.** The launch score
  (0–100, from age, growth, scale) never multiplies the value. The verdict
  (FARM 3 / THIN 56 / SKIP 139) is a cost judgement; no airdrop payout is
  invented — the snapshot documents none.
- **Eligibility = the snapshot's own watchlist rule for every row.**
  Wrapped, staked and bridged products of a token that already trades are
  excluded (WBTC, exchange bridges, liquid-staking receipts), so the board
  is 198 rows, not the starter's 200 — and the top rows are real protocols,
  not wrapped Bitcoin.
- **Dashboard rebuilt as a research terminal:** ranked board with bear–bull
  ranges, confidence and verdict badges; per-protocol detail with valuation
  breakdown, canvas peer scatter (log TVL vs log market cap) and a farm
  workstation; search + category/confidence/verdict filters; a model panel
  with the peer table; and a model-integrity panel that reports the
  validation numbers instead of hiding them.

## Validation (measured on this snapshot, shown in the dashboard)

- Leave-one-out (predict each tokenized protocol's market cap from the
  peer multiple fitted without it): **median absolute error 93.0%**,
  median absolute log error 1.61, Spearman rank correlation **0.37**.
- The peer model ranks; it does not predict a launch price. The error is
  reported in the dashboard because the ratio varies ~700x across protocols.
- Gate checks (verified locally, 2026-12-05): 198 rows, whole 40-slug
  watchlist covered, ranks 1..198, descending implied value, 7 farm steps
  per row (20–600 chars each), board.json 347 KB (< 8 MB), dossier 710 KB
  (< 1.5 MB), dashboard source 34.5 KB (< 64 KB, so the judge reads it whole).
- **Two runs byte-identical** (`diff -r` clean). Dashboard render smoke-tested
  with a DOM stub (board, integrity, model panel, detail dialog all render);
  no browser is available in this environment, so visual rendering was not
  checked here.
- `node --check dashboard/app.js` passes. Dashboard source names no network
  address (no `http` strings; the peer scatter is canvas, not SVG).

## Top 5 rows

1. Steakhouse Financial (Risk Curators) — implied $1,009,621,022, THIN, Low
2. Sentora Curator (Risk Curators) — $969,878,611, FARM, Low
3. Gauntlet (Risk Curators) — $605,189,503, FARM, Low
4. Polymarket International (Prediction Market) — $252,379,052, THIN, Low
5. Veda (Onchain Capital Allocator) — $160,003,179, THIN, Low

## What remains before submission

1. ~~Re-render the 3 screenshots from the new dashboard in a live browser~~ — done 2026-12-06: re-rendered with headless Chromium (Playwright) at 1440x900 — board, Steakhouse Financial detail, FARM-filtered view — and verified visually. Stored as `screenshots/*.png.b64` (base64 text) because the GitHub push route carries text only; `main.ts` decodes them to PNG at build time. Decoded bytes verified identical to the captured PNGs; two runs byte-identical.
2. Push to https://github.com/CodeFranki/token-radar (MIT LICENSE included).
3. Submit via the kit CLI: needs a Solana payout wallet + signed entry
   message (user step), and the transcript bundle from the session that
   built this entry (this code was written in-session; do not copy files in
   from the starter — main.ts, lib/model.ts and the dashboard were written
   fresh here; only vendor/makefun-board.ts is copied byte-for-byte, as the
   kit requires).

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```
