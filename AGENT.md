# AGENT.md — Northstar Equities Week One

Entry for make.fun `predicted-stocks-week-01` (live US equities paper race on predicted.gg, five NYSE sessions Dec 23–30 2026; this entry joined Dec 29 with two sessions left).

- Sandbox `main.ts` is offline/secret-free; it only validates and copies `PREDICTED.json` to `/output`.
- Live trading: `node/bot.mjs` with `CT_API_KEY` + `RACE_COMMIT8` in env. Never commit keys.
- Bind: `node/bind.mjs` places the resting BTC-USD limit carrying the `mf1:` nonce and writes `PREDICTED.json`.
- Every race order: `asset_class: "stock"`, `client_order_id: "mf1.<commit8>.<n>"`, monotonic `n`.
- Gates: agent created >= 2026-12-23T02:00:00Z, pre-window fills 0, out-of-class fills 0,
  >= 10 window stock fills, >= 80% tagged orders, custom display name + avatar kept through deadline.
- Objective: MPPM(gamma=10) > 0 with minimal drawdown. Three flat splits are already banked,
  so gross is ~8% (not the previous race's ~3%) across seven names, per-name cap 2%,
  three-tranche entries, drawdown brake, no leverage/shorts. `FLATTEN=1` harvests at the end.
