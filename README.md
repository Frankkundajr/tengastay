# TengaStay prototype

Find the room, pay the rent, keep the record. Working prototype for the ZRA x Zamtel Innovation Challenge 2026 (Theme 3, secondary Theme 2).

Evolved from our earlier student housing listings project (UniHouse). New work in this repo: escrow, rent engine, Sunga tax pocket, return service, rental record, trust score, ZRA and Zamtel views, audit log.

## Run
Needs Node 18+. No dependencies.

    npm start        # http://localhost:3000
    npm run reset    # clear saved demo data

## What is real, simulated, proposed
- Built: listings with rules-based trust score, escrow state machine, rent book with confirmed vs self-reported cash, audit log, persistence to `data/db.json`.
- Simulated: Zamtel Kwacha payments (`zamtel` in `engine.js`), ZRA return submission (`zra`), SMS/USSD prompt, PAMO record.
- Proposed: Zamtel as provider, ZRA pre-filled returns, lender sharing with consent.

Tax nil band and rate are placeholders in `config.json`. Sources conflict. Confirm with ZRA before quoting.

## Layout
    server.js   http server and JSON API (POST /api/<action>, GET /api/state)
    engine.js   money rules, payment states, tax pocket, trust score, mock providers
    public/     UI (no build step)

## Next
Supabase for storage, real auth and consent, USSD menu simulator, scikit-learn trust model behind a small API, enquiry assistant (optional).

## V2 upgrade
Responsive dashboard, live summary cards, listing search and budget filters, simulated lender consent, period-scoped rent totals, filing lock, stale prompt invalidation and clearer mock receipts. Engine smoke-tested for deposit, release, failed payment, replay, reversal, filing and consent. Browser rendering has not been tested. This remains a single-property synthetic demo; listing filters do not change the scripted booking. No real authentication, provider callbacks, funds custody, ML, or tax integration. Filed periods are locked; amendments are not implemented. The server binds to localhost. Do not deploy publicly or use real personal data. Stop the server before running npm run reset.

## V3 workspace
Responsive sidebar, hash-based workspace navigation, role-specific headings and collapsible demo tools. Role switching is illustrative, not authentication. Existing single-property engine and mock integrations are unchanged.
