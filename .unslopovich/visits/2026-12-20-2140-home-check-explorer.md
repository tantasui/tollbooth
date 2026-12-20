Dr. Unslopovich's diagnosis
Verdict: A precise instrument dressed as a starter template, and its front page still says the data is fake.
Stack: Next.js 16 app router, plain CSS (apps/web/app/globals.css), web only, light and dark via prefers-color-scheme
Reviewed: /, /check with a report (Stellar x402 demo), /explorer (mainnet), from the running site (tollbooth.brimble.app) at 1280 and 375 wide, light, and explorer in dark. Top tasks: check an endpoint and read the result; see which agent payments happened on chain.
Score: 15/24 Admitted  Task path 3 · Truth 2 · Native fit 3 · States 3 · Access ~3 · Specificity 1
Performance: Not profiled. Static lead: the explorer renders every payment row and a "why" disclosure for each (79 on mainnet, fine at this size).

Critical
- app/page.tsx:21-24 The home page says both pages "render synthetic sample data". They show real checks and recorded real payments. Judges read this first. -> Replace with a true one-line status, or remove.

Noticeable
- check/Report.tsx + globals.css .check-card A 20-check report is 20 bordered cards with a 3px coloured left stripe, three across. It reads as a wall; the failures that matter look like the passes. -> One ruled list: status, title, detail, check id on one line each; fail and warn first and full; passes compact.
- explorer/page.tsx:33 Medium confidence uses the warn colour, so every mainnet payment looks like a problem. -> A neutral confidence scale with the word (low / medium / high), not status colours.
- app/page.tsx Home is a title and two generic link cards; the top task (paste a URL) is a click away. -> Lead with the URL field and the real finding (79 mainnet payments), link to both tools.
- explorer/page.tsx Four stat cards and a "Payments per day" chart over nine mostly empty months. -> Numbers as one typeset line; weekly or monthly bars.
- explorer/page.tsx:80-90 Coverage notice at the top is ledger ranges in a side-stripe box. -> One plain sentence, ledger ranges behind a disclosure.
- explorer/page.tsx "Why we think this is x402" repeated on all 79 rows. -> One expandable row per payment.
- globals.css:89 Chart columns remove the focus outline; the replacement is a 50% grid tint. -> A visible :focus-visible ring.
- 375 wide: the report URL breaks mid-word and the pass/warn/fail line wraps beside the score. -> Stack the score under the URL on narrow screens.

Minor
- Uppercase tracked group headings (h3.group), hover border on cards, indigo accent with no meaning, plain bold wordmark.

Ask first
- Typeface: a signage face (Overpass, an open face derived from US Highway Gothic) and Overpass Mono via next/font. Changes the visual identity; fetched at build time, no new npm package.
- "Pay on testnet" sits on its own row under the URL field; moving it next to Check changes a frequently used control.

Worth keeping
- Plain, exact copy ("Check reads the 402 challenge and never pays"), honest coverage and confidence notes.
- Real links and buttons, filters and reports in the URL, shareable report links, tabular numbers.
- A real dark palette, not an inversion.

Not checked
- Performance (not profiled), screen reader pass, 200% zoom, explorer and home at 375 in detail, the methodology page, keyboard walk of every control.

---

After the treatment (same day, local build, 375 / 640 / 1280 wide, light and dark)
Score: 21/24 Discharged  Task path 2 -> 4 · Truth 2 -> 4 · Native fit 3 -> 4 · States 3 -> 3 · Access ~3 -> ~3 · Specificity 1 -> 3

Changed
- Tokens: warm paper and ink, status colours only for pass / warn / fail; Overpass and Overpass Mono served from the app (OFL).
- Home: the false "synthetic sample data" notice is gone; the URL field leads; the mainnet sentence is computed from the explorer snapshot.
- Tester: Check and Pay on testnet share one field; the report is a slip with the score on top, a perforation, then one ruled line per check.
- Explorer: segmented filters, one-line source note with "What was read" behind a disclosure, headline numbers as one typeset row, per-week bars for long ranges, confidence as word plus marks, rows stack on phones.
- Focus: chart columns show a ring on keyboard focus; skip link; nav marks the current page.

Self-check
1. Cover the logo: the slip, the sign plate and the highway face are this product's; not a generic dashboard.
2. Neighbour test: the receipt slip is the decision another tool would not make.
3. Containers: down. 20 cards to 1 slip, 4 stat cards to one row, the chart card and two-card home are gone.
4. Colours: ink and paper, plus pass / warn / fail. Nothing else is coloured.
5. Dots and badges: none left; confidence marks always sit beside the word.
6. Task: the URL field is on the home page and the tester; Pay sits next to Check; Tab order is field, Check, Pay.
7. Detector: one hit, tracked-caps-label on the wordmark; waived, it is the sign plate.
8. Fresh look: not run (no sub-agent was requested).
9. Not checked: performance (not profiled), screen reader, Safari and Firefox, a real phone.

Waived
- tracked-caps-label on .brand: the wordmark is a sign plate, the product's signature.
