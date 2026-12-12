# Atlas — Ideas Repository

Nothing here is locked in. Ideas move to "Built" once they ship.

## Built in v0.1
- Replay engine on transformed real data: hidden ticker and dates, prices rescaled, intrabar tick path so candles form live
- Two modes: 1 year of daily bars, 5 days of 5-minute bars (each with a warm-up period)
- Indicators that update as candles form: SMA 8/25/50, Bollinger 20/2, MACD 12/26/9, volume
- Warm-up phase: briefing (market regime, sector strength, trend), drawing levels and swing marks, committing to a bias
- Wire headlines pinned to the bars where the real data made outsized moves, plus noise items and occasional wild ones
- Context panels: the stock, its sector ETF and the broad market, all hidden, as % change
- Paper trading: long/short, ATR-based stops and targets, 1% risk sizing, breakeven/trail/tighten/loosen, fees and slippage
- Required reason tags, checked against objective chart rules (✓/✗)
- Debrief: identity reveal, return vs buy & hold, drawdown, per-reason scorecard
- Skill scoring (Trend Reading, Setup Accuracy, Entry Timing, Risk Control, Patience), moving-average ratings, ranks
- Adaptive lessons: weakest skill picks the lesson; tier steps up when you improve and back down when you don't
- Today's Market snapshot from the last data refresh

## Built in v0.2
- Guided tutorial on first open: a scripted practice round on a real breakout (XOM, Dec 2021), coach marks on the real controls, a free-play finish, then a win/loss message with a famous quote. Skippable, replayable from the ? button
- Placement round: the first real round after the tutorial sets starting ratings
- Interactive news: headlines pause the game for a 10-second call (long / short / stay out, or hold / close), graded on what price did over the next bars
- Event calendar: earnings land on each quarter's biggest real gap, macro releases on the market's biggest real moves (plus one quiet non-event); listed in a dropdown and pinned on the progress strip, with a heads-up the bar before
- New skill: News Judgment, with two lessons
- Reasons: Breakout / Breakdown (replaces Squeeze breakout) and Liquidity zone (high-volume areas + stop clusters), with an optional Liquidity zones overlay
- Lesson objectives run live in the simulator; passing one twice levels up the lesson, and mastered skills hand off to the next weakest
- Trend line drawing tool; months and days on the daily axis (year still hidden), weekdays on intraday

## Built in v0.3 · War Room
- First version: fictional world, four crises over real prices of real episodes (2018 trade war, 2022 invasion of Ukraine, Oct 2023 Middle East, 2025 tariff shock), a six-market long/short basket, dispatches written from the real moves

## Built in v0.4–v0.6 · War Room
- Real Natural Earth coastlines merged into wry fictional nations (The United Debts, Supplychina, The Bleak Federation…), border states, front lines, shipping lanes that get cut, resource icons, hover lines
- Zoom and pan, the camera flies to big news, read dots fade out
- Race line vs the World Index, rotation heatmap, playbooks, first-visit briefing
- Thesis tags checked against the data, timed desk calls, five War Room skills with lessons and objectives
- After-action review: you vs holding vs a panic seller, guided summary, real timeline, reflection note
- Ops console: news wire, escalation ladder, clickable timeline; sober case-file crisis names

## War Room: endless crises (the long-term goal)
Every War Room game should feel new while teaching the same core ideas. Two routes, not exclusive:
- **Many hand-built crises**: add more real episodes (needs longer history for some: 2003 Iraq, 2014 Crimea, 2020 oil price war, 2020 COVID crash). Name them plainly, like a desk would: "The Northern Energy Crisis", "The Strait Closure", "The Chip Export Standoff"
- **Truly random crises**: scan the 10-year data for real stress windows (drawdowns, volatility spikes, energy or gold surges), start at a random point, randomly cast which nations play which roles, and generate the title and story from templates (region + type)
- Either way the skills, theses, desk calls and lessons stay the same, so the lessons repeat while the story changes

## War Room ideas
- Rank lock (e.g. Navigator) once testing is done
- Circuit-breaker halts, sanctions that freeze a position, a flashpoint calendar, optional sound
- Front-line camera (frame both nations when a conflict starts), minimap when zoomed, labels by zoom level
- More instruments (bonds: teaches that safe havens can fail; shipping)

## Built in v0.7 · Home and Game of the Day
- Home: one line that knows you, time-aware suggestion with "Not today", saved games, day and night on the map, market weather, a rotating sector pulse, the passport of stamps
- Game of the Day: one real stock a day from a ~100-company universe (one of the day's biggest movers). Read its last 90 days in disguise with three up-or-down calls, name it from four same-sector companies (hints after a miss), then the reveal and a Today card. Share line, no streak counter
- `npm run daily` writes `public/daily/<date>.json` (about 5 KB) and keeps the last 30 days

## Game of the Day: still to do
- ~~Run the daily job automatically~~ Done: `.github/workflows/daily.yml` runs weekdays at 22:30 UTC, commits the file and redeploys. It can also be started by hand from the repo's Actions tab
- Maybe: a small archive of past games, and a War Room-style "why it moved" line once real headlines exist

## Built in v0.8 · Chart Room (phases 1 to 3)
- **Data** (`npm run market`, nightly with the Game of the Day): the S&P 500 (`scripts/market-universe.json`, rebuilt from Wikipedia by `npm run market-universe`), all 11 sectors, airlines, homebuilders, regional banks, chipmakers, and the cross-market set (bonds, junk bonds, the dollar, gold, oil, copper, natural gas, VIX, Bitcoin, developed and emerging markets). Writes `public/market/latest.json`, about 80 KB
- **Page**: the tide (risk-on, risk-off or mixed, with the facts behind it), stocks in play with who moved with them and one question each, chain reactions checked against this week and the last 3 months, sectors with breadth and cohesion, and a Beginner, Intermediate, Advanced toggle
- **The protein** (three.js, loaded only on this page): sectors as a chain in economic-cycle order, other markets as a second chain, folded by real 60-day correlations; a year of weekly folds with a replay; pulses from today's real moves along links that held

## Built in v0.9 · The tour and the new layout
- **Four sections**: Home, Market (Chart Room, Game of the Day), Practice (Simulator, War Room), Learn. Each section remembers its last room; a gold dot marks an unplayed Game of the Day
- **The welcome tour** (`src/tour.ts`, three.js): one camera pull-back from a real Game of the Day candle (call the next day) to its chart, its sector, tonight's fold and a globe of real financial centers. Ends on the point, a level question, and a three-step path. Shown once to everyone after this update; "Take the tour again" on Home
- **The path**: tutorial, Game of the Day, Chart Room guide. Home's top card offers the next step until all three are done; the guide earns a new stamp, Chart reader
- **Protein**: a how-to-read guide that lights up each part, a profile for every shape, and a 1° to 4° structure switch

## Chart Room: next phases
- **Phase 4, the Logbook** ✓ (v1.0): make a call from a Chart Room card (up or down, 5, 10 or 20 days, one line why), saved with the market's context that day; graded in the browser against real closes from the nightly `closes.json`; Learn → Logbook; a graded call waits face down on Home until you turn it over. No edits or deletes after a 10-second undo, so the record stays honest
- **Phase 5, protein v2**: part A ✓ (zoom per level with a caption, labels that never overlap with leader lines, ◇ buttons on cards and sector rows that open the sector in the structure, a link from the profile to its sector row, spin speed from real volatility on a log scale). Part B ✓: selecting a sector unfolds it into its real stocks, each placed by its 60-day correlation with the sector fund (from closes.json and the universe file, computed in the browser), sub-industries side by side, labels for the most and least in step, point at a stock to name it, and the profile lists most in step, own way, tightest and loosest group. Part C ✓ (code): the nightly script measures leads over 250 trading days (today vs the next day, kept only if |r| ≥ 0.2, same sign in both halves, and clearly stronger than the reverse), drawn as dashed arcs with a comet running leader → follower, a Leads and lags profile section and a guide step. Bitcoin is now dated in UTC so it no longer lands a day late. Was: C, lead-and-lag flow along links (needs daily closes for the cross markets in market.mjs)
- **Phase 6**: sector rotation chart and correlation table for Advanced; reorganize the site into Home, Market, Practice and Learn once the Chart Room has been lived with

## Next up
- **Drills** ✓ (v2): Practice → Drills. Short term: 300 real stretches of S&P 500 stocks, five seconds to call up, down or sideways (±1.5% over 10 days, scaled by √time), cut only where the next days went one clear way, each asking about 7–14 days that end at the move's exit. Long term: 120 real signals through one lens (candles, moving averages, Bollinger, MACD), 180 days you can drag back through, no clock, worked examples first; you read the signal (tap it or call it), then call the move; three scores per lens (your read, your call, signal alone). Half credit when a wrong call comes true on one of the 5 faded ghost days after the exit; the guessing baseline (39%) is measured with it. Five-box spaced repetition (half credit keeps the box); Game of the Day misses and wrong Logbook calls join the deck. One shared reader (scripts/drill-read.mjs)
- **Drills next**: lessons open straight into a matching pattern deck; flashcard decks for fundamental analysis (P/E, margins, debt) and technical terms
- **Your progress as a stock** ✓ ($YOU): its own tab, Learn → $YOU. Skills bars on Lessons & Progress open their ticker; every holding has a Practise button (Drills open straight on that pattern or lens). One daily candle per day you practised, built from every graded answer in the app: drills against the deck's measured guessing rate, Game of the Day and Logbook calls against a coin flip (the name against 1 in 4), Simulator and War Room rounds against your own rating going in. 1 point × (points − baseline) per answer, so guessing stays flat at 100; wicks are the day's real highs and lows; volume is answers; days off are skipped like weekends. Period returns, all-time high, 52-week range, tap a day for its breakdown, and what moved $YOU by source. Dev only: `?demo-you` shows a made-up year without saving it v2: no gaps; built like an index you dive into, 4° $YOU → 3° sectors ($DRL, $GOTD, $LOGB, $SIM, $WAR) → 2° holdings (a ticker per pattern, lens, kind of call and skill) → 1° the answers themselves. Each level has its own chart, hit rate vs baseline, and a dashed line for the level above's pace (where it would be at the parent's average edge per answer).
- **$YOU next**: a sparkline on Home; markers for rank-ups and stamps (needs dated records); a 2-for-1 split animation on rank-up
- **Candlestick patterns, after Bulkowski** (suggested Dec 2026): Thomas Bulkowski's *Encyclopedia of Candlestick Charts* and *Encyclopedia of Chart Patterns*, and his free site, define patterns precisely and publish how often each one worked. Use his definitions to add candlestick tags to the reader (hammer, engulfing, doji, three white soldiers…), measure them ourselves on our own data, and show his published figure beside ours with a credit when they differ. Read his pages first; never copy his tables wholesale
- **Explanations show once**: every explanation appears in full the first time, with a "Got it", then folds into a small ⓘ beside its heading (`src/explain.ts`). Use it for every new feature, and retrofit the older pages over time
- **Prediction drills**: freeze the chart and ask "up, down or sideways over the next 10 bars?" 5-second reps, spaced repetition on the patterns you miss
- **Real historical headlines**: attach real news to the bar it happened on, rewritten by Claude (offline, at data-build time) so it doesn't give away the ticker
- **Lesson drills**: each lesson gets a matching scenario chosen from the library (e.g. a squeeze lesson starts you on a real squeeze)
- **Curated scenario library**: tag stretches by type (earnings gap, squeeze, crash, slow grind) and serve them by skill level
- **Bigger data library**: Yahoo only serves 60 days of 5-minute history. Add a provider with deeper intraday history and cache it over time

## Later
- **Source credibility on news** (rumor vs confirmed vs analyst note), for harder levels
- **Sector spillover news** (a competitor's or the sector's news hits your stock), for harder levels
- **Live news input**: paste or stream a current headline, then show how sectors historically reacted to similar news. Keep it educational, not buy/sell advice
- **"From today" mode**: start from the current market and generate a plausible future by stitching real historical stretches whose conditions (trend, volatility) match today's
- **Mirrored data**: flipped series to double the library, used only on calm stretches or as a labeled mode, because real markets fall faster than they rise
- **Multi-stock rounds / sector rotation**: manage a small portfolio across sectors as news hits
- **Limit orders, partial exits, scaling in**
- **Draggable stop and target lines on the chart**
- **Accounts and sync** so progress follows you across devices
- **Skill radar for $YOU** ✓: under the $YOU chart at the index and sector levels. One spoke per holding, grouped by sector arcs; distance = points over guessing (or over a 50 score for Simulator and War Room skills) on the latest 40 answers; a holding needs 20 before it gets a point. Faint dashed shape = the same measure 90 days ago. Strongest, weakest and grew-most lists; tap a point or a chip to dive into that holding.
- **Skill correlation matrix** (needs ~30 days where both holdings traded): a wireframe grid like the Chart Room's correlations, but between your own tickers' daily moves. Shows which skills rise together ($BRKO and $UPTR move as one: you read trend) and which don't (your $SQZ improves on days your $RISK doesn't). Place it next to the radar as its own tab, Shape | Links, so it doesn't crowd the page.
- **Your trading clock** (needs ~200 answers spread over different hours): a round 24-hour clock face, one wedge per hour, wedge length = answers given then, color = edge over guessing then. Answers when you're sharp vs when you're tired, like a market's busy and quiet hours. Fits better in the Drills session report or a Habits corner than next to the radar
