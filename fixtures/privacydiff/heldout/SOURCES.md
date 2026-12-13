# Held-out privacy-notice sentences: sources

All notices fetched on **2026-12-13** with a plain HTML GET
(`curl -sL -A "Mozilla/5.0 (compatible; research)"`), tags stripped by a small script. The owner approved
quoting these published notices verbatim for this test set.

| Slot | Company | URL | Rows |
|---|---|---|---|
| Fitness / wearable | Strava | https://www.strava.com/legal/privacy | 17 |
| Health / telehealth | Teladoc Health | https://www.teladochealth.com/legal/privacy-policy (requested as https://www.teladoc.com/privacy-policy/) | 16 |
| Kids / edtech | ClassDojo (Children's and Teen's Privacy Policy) | https://www.classdojo.com/child-privacy/ | 17 |
| Large retailer, CCPA categories | Target | https://www.target.com/c/target-privacy-policy/-/N-4sr7p | 17 |
| Fintech / payments (incl. GLBA YES/NO table) | Venmo | https://venmo.com/legal/us-privacy-policy | 17 |
| Dating / social | Bumble | https://bumble.com/en/privacy | 16 |
| Ride-share (location) | Lyft | https://www.lyft.com/privacy | 17 |
| B2B SaaS | Slack | https://slack.com/trust/privacy/privacy-policy | 16 |
| News / media (cookies, ads) | The New York Times Company | https://help.nytimes.com/hc/en-us/articles/10940941449492-The-New-York-Times-Company-Privacy-Policy | 17 |
| EU-centred (GDPR) | Spotify (Spotify AB, Sweden; Ireland edition) | https://www.spotify.com/ie/legal/privacy-policy/ | 16 |

Total: 166 sentences.

Slots that blocked curl and were replaced: Hims & Hers and GoodRx (Cloudflare challenge) → Teladoc;
The Guardian (403) → NYT; NPR (stub) not used; Best Buy (no response) → Target. ClassDojo's general
policy defers children's data to its child policy, so the child policy is the source.

## Selection rules

About 15 sentences per notice, verbatim, over-sampling the hard cases: negations, qualified negations
("full card number"), conditionals ("if you choose", "unless"), hedges ("may collect"), umbrella lines
("personal information", "Identifiers such as…"), CCPA category rows (kept as one row of text; Venmo's GLBA
rows keep their YES/NO columns joined with ` | `), do-not-sell/share lines, Do Not Track lines, children's
lines, sensitive categories (health, precise location, biometrics, race, religion, sexual orientation,
government ID), and plain sentences that are not about collection (rights, contact, retention, legal basis).

Verbatim notes: whitespace is collapsed; Lyft's page hard-wraps lines mid-sentence, so its sentences are
rejoined with single spaces; list items and table cells are kept as their own "sentence" without the
heading, exactly as a sentence-level reader would see them (the heading's effect is recorded in `note`/`why`).

## Labels

Each row has `about_collection`, `claims` ({category from `categories.tsv`, polarity, note}), `difficulty`,
`why` for hard rows, and `ambiguous: true` where a careful reader could defensibly label it differently
(best reading given). Polarities: collects, collects_maybe, collects_if, not_collected, not_collected_part.

**The labels were written before any reader was run on them, by an agent that never saw the reader code**
(nothing under `packages/` or `fixtures/privacydiff/` was opened other than `heldout/categories.tsv`).
