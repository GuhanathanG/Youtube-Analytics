# Test log (28 Nov – 27 Dec 2026)

One entry per day, newest at the bottom. Plan: `docs/TEST_PLAN.md`.

| Day | Date | Site checks | Jobs | Models | Problems found | Fixed | Insight of the day |
|---|---|---|---|---|---|---|---|
| 0 | 27 Nov | Live check built | All green | Reader 0.736 (best), Creator YT 60.8% vs 60.0% | — | — | Baseline recorded |
| 1 | Sat 28 Nov | 56/70 (median 4.9 s) | All green (sync 37/37) | Reader **0.742** (new best, adopted); Creator YT 59.7% vs 59.3% guess | Ask AI ignored "this week"; reel duration "0:94"; Instagram 403s; Analytics React #418; 2 video pages ~22 s | 6 small fixes (below) | Ask AI answered "this week" with a 2022 comment: a creator would act on stale news |
| 2 | Sun 29 Nov | 70 pages + scenario (manual run: schedule delayed) | All green (sync 38/38) | Reader 0.740 (kept 0.742); Tanglish **0.699 now in use**; Creator IG 60.9% vs 50.0% guess; YT 59.4% vs 58.6% | **Supabase egress 11.95 GB of 5.5 GB**; 95 old videos' comments never downloaded; reader rarely reached new comments | Egress cuts; reader live + shadow check | The data plan, not features, is the main risk to keeping it free |
| 3–5 | 30 Nov – 2 Dec | — | — | — | Paused at the owner's request | — | — |
| 6 | Thu 3 Dec | 54/70 (median 3.9 s) | All green (sync 37/38, 1 running) | Reader 80% mood agreement; Creator YT 59% | **Ram With Jaanu channel page crashed** (AI profile list items came back as objects); Instagram images 403; 2 video pages ~21 s; Packaging Lab advice skewed by Shorts | Channel page crash fixed | A creator would lose trust fastest when her own channel page shows an error |

### Day 1 · Sat 28 Nov · Kavya (phone) + Arun (desktop) · deep dive: Platforms

**Accuracy against YouTube (automatic): no problems.** Subscribers match exactly (Keerthi 1.68M, Ram With Jaanu
2.49M). The 10 newest videos per channel are within 0.4% on views. Comments collected are 90–107% of YouTube's
count (above 100% because replies are counted too). No uploads missed.

| Feature | Verdict | Notes |
|---|---|---|
| Comment labels (10 spot-checked) | ✅ | Mood 10/10, including Tanglish ("Vera level look", "Super akka", "Akka nanum vicks sapduvanga"). Language 9/10: "Cute ka" was tagged Hinglish, but it's Tanglish. |
| Video insight ("Switching Lives…") | ✅ 4/5 | Part 2 requests, the home tour request, and the comedy and costume praise all match the top comments. It called Tanglish "Manglish" (fixed). |
| Ask AI ("complaints this week?") | ❌ | It quoted a 2022 and a September comment as "this week" (fixed: time words now filter by date, and dates are shown to the AI). |
| Video pages (3 Instagram reels) | ⚠️ | Numbers are right, but there are three different forecasts on one page (engine 639K vs trend 1.5M vs early "≈1.7M by day 7"). The engine forecast was **below the views it already had**. Instagram pages say "typical YouTube curve" and "YouTube doesn't provide". A reel showed a duration of "0:94" (fixed). |
| Predict | ✅ | Live record: 26/26 day-one forecasts landed within 2× at 30 days. There is an honest note that titles and timing explain little. |
| Comments explorer | ⚠️ | Works. Raw language codes ("en-Latn", "ml-Latn", "ro") are fixed to names. Duplicate channel names without a platform are fixed ("· YouTube" / "· Instagram"). |
| Instagram (deep dive) | ⚠️ | All 4 accounts synced within 2 h, no failures (ScrapeCreators). 403 errors on IG pages (thumbnails, probably expired Instagram image links): proposal. Only 124 of Keerthi's 1,365 posts are stored. |
| Packaging Lab | – | Not reached: the check used the wrong address (fixed). |
| Analytics | ⚠️ | React error #418 (server and browser render different text): proposal. |
| Speed | ⚠️ | Median 4.9 s (target < 4 s). Two YouTube video pages took 22 s on desktop: proposal. |

**Technical:**
- Jobs: sync 37/37, archive reading 4/4, training channels 4/4, Creator Model, Reader and Analyst all succeeded.
- No Vercel runtime errors. Main database 120 MB of 500. Quota 98 units today, 1,087 yesterday.
- Early signals: 38 of 66 training videos from the last 3 days have a 6-hour view count, and 49 have a 24-hour one.
- Live grading: 45 forecasts graded, 100% within 2×.

**Fixed today:**
1. Insight prompt: the audience is Tamil (Tanglish, not Manglish, Malayalam or Hindi).
2. Ask AI: understands "today / this week / this month / recently" and shows each comment's date to the AI.
3. Reel durations ("0:94" → "1:34").
4. Readable language names.
5. Platform in the channel filter.
6. Live check: Packaging Lab address, full-page screenshots, failed request addresses logged. The watchdog now covers the live check.

**Proposals (not done):**
- One clear forecast per video, never below the current views.
- Instagram-specific wording on Instagram pages.
- Re-fetch expired Instagram images.
- Analytics hydration error.
- Video page speed.

**Customer insight:** Kavya trusts the numbers: they match YouTube to the digit. But she would have acted on Ask AI's
"this week" answer and been wrong, so dates matter as much as accuracy.

### Day 2 · Sun 29 Nov · Arun (desktop) · deep dive: Models + the week

**The urgent issue: Supabase egress.**
- The free plan's egress hit 11.95 GB of 5.5 GB. Supabase restricts the project from 1 Dec unless usage drops or the plan is upgraded.
- Causes, from `pg_stat_statements`:
  - 148k new connections (the website dropped idle connections after 5 s);
  - 45k type-catalogue downloads;
  - the 30-minute insight check loading every insight's text;
  - the nightly writing-model check rebuilding all its pairs;
  - the nightly reader reading ~54k comments.
- Fixed in PR 121 (counters reset 07:37 UTC to measure the effect).
- The owner's options: stay and accept a block until the billing reset, move the main database to Neon, or an Oracle free server. Waiting for the reset date.

**Models (score history):**
- Pulse Reader: 72.4 → 73.3 → 73.6 → **74.2** → 74.0 (kept 74.2).
- Tanglish head: **69.9%**, beating the general mood model (67.9%), so it's now in use.
- Creator Instagram: 53 → 51 → 56 → 60 → **61%** (guess 50%).
- Creator YouTube: flat at ~59–61%, about 1 point over the guess. Ranking fell from 0.20 to 0.15.
- Pulse Analyst: waiting for 10% more insights.

**Comment coverage:**
- Main database: 0 pending mood or AI reading on every channel.
- Archive: mood 100%. Cloud-AI deep reading is 38% (Ram With Jaanu) and 52% (Keerthi), with ~745k waiting at ~3,000 a day, limited by free AI quota.
- **95 Ram With Jaanu videos (Jan 2019 – Jun 2020) never had their comments downloaded (~138,700 comments).** They're marked done, but 0 are stored.
- Instagram comments are partial by design (2–3%). Rival comments aren't collected.

**Deployed:**
- The Pulse Reader is live on new comments (PR 122): its answer is used when confident, with a live check against the cloud AI and a self-pause under 85%.
- Finding: the website's live engine has the cloud AI read new comments within minutes, so the reader rarely gets a fallback turn. A shadow check was added (archive-read, 4×/day: up to 400 AI-read new comments, answers recorded only) so agreement is measured daily.

### Week 1 summary (27–29 Nov)
- **Trust:** numbers match YouTube to the digit. Comment mood is reliable (10/10 spot-checked). Insights are good (4/5).
- **Most useful:** video pages (first-hours performance, forecast range), comment search and filters, Instagram freshness.
- **Least useful / wrong:**
  - Ask AI ignored time words (fixed);
  - video pages show three different forecasts;
  - YouTube predictions barely beat a guess.
- **Reliability:** all jobs green. GitHub's schedule delays the morning check (the watchdog now covers it).
- **Cost:** ₹0 so far, but Supabase egress is over the free plan. **Decision needed from the owner:** the reset date, or move to Neon.
- **Fixes this week:** 12 small fixes over 4 PRs (#120–#122 plus the Day 0 setup).

### Pending actions
- [x] **After the Supabase billing reset** (restriction lifted 3 Dec): 97 Ram With Jaanu videos (Jan 2019 – Jun 2020, ~139,300 comments on YouTube, 0 stored) marked for re-download on 3 Dec. The daily review checks the channel reaches ~100% collected (review.json → coverage).

### Day 6 · Thu 3 Dec · Kavya (laptop, planning) · deep dive: Create

**Accuracy against YouTube:** no problems. Subscribers match exactly. No uploads missed. Supabase hasn't restricted the database (still working on 3 Dec).

| Feature | Verdict | Notes |
|---|---|---|
| Ram With Jaanu YouTube channel page | ❌ → fixed | Error screen on desktop and phone (React #31): the 2 Dec AI profile returned `recurring_requests` items as `{suggestion: …}`. Fix: AI list items and profile text are turned into text before display (`lib/ai-text.ts`, tested). |
| Studio (plan from top audience request) | ✅ | The plan is built on real requests (old content style, Part 2s, ghost stories). Angles are useful. Its titles add "\| @ramwithjaanu", which its own scorer marks down (0.7×). |
| Packaging Lab (last 5 real titles) | ⚠️ | Scores are consistent, but the tips are the same for every title. "\| separators 0.4×" while nearly every video uses them. "#hashtag 5.9×" / "question 1.7×" are likely Shorts vs long-form confounding. "Viewers ask about: aunty, happened, videos" isn't meaningful. Proposal: compare within the same format only, and ignore the channel's own fixed suffix. |
| Ask AI ("which topics make people comment most?") | ⚠️ | Mostly grounded: fashion criticism [78, 85] and romance [64–72] match. But "First comment ❤" [7] was cited as health-update concern, and citation numbers run together in the text ("646872"). |
| Instagram pages | ⚠️ | Still 403s on expired Instagram image links (proposal from Day 1). |
| Video pages | ⚠️ | Two YouTube video pages took ~21 s (desktop). Proposal from Day 1. |
| Analytics | ⚠️ | React #418 still (proposal). |

**Note:** the daily review's scheduled task could not be switched back on automatically after the pause (the session's safety check blocked it). The owner needs to allow it.


### 3 Dec: daily test switched back on, fully unattended
- The daily review no longer queries the database directly (that needed approvals). The live-site check saves `review.json` (read-only database facts) with its other results, and the review reads only that.
- Supabase lifted the egress restriction on 3 Dec (billing cycle reset).

### Day 7 · Fri 4 Dec · Arun (desktop) and Kavya (phone) · deep dive: Market

**Accuracy against YouTube:** no problems. Subscribers match exactly (Ram With Jaanu 2.49M, Keerthi Shrathah 1.68M), video totals match, no uploads missed. **Site check: 70/70**, median load 1.0 s.

| Feature | Verdict | Notes |
|---|---|---|
| Comment labels (10 spot-checked) | ✅ 9/10 | Tanglish read well ("Epo marriage pana poringa" → question, "romba over poguthu" → negative). Miss: "Eating challenge please" marked positive (a neutral request). |
| Ask AI ("negative comments to reply to today?") | ⚠️ | Found the one real critique today (a long Tamil comment, translated correctly) [1]. But [2] is an old comment saying the new videos "feel fake", cited as warm nostalgia. 3/4 citations support the answer. |
| Comment search ("super") | ✅ / fixed | Results are right. The language filter listed **English twice** (`en` and `en-Latn`); fixed: one English entry that matches both. |
| Video pages (3 newest, Instagram) | ⚠️ / fixed | Forecasts disagree on one page: 0.4× usual, "0.9× normal", 418K vs 585K by day 30 (known proposal). Wording fixed: "Estimate based on compared with…", and "typical YouTube curve" on Instagram posts. |
| Outliers (30 days ≥2×, all time ≥5×) | ✅ / fixed | Multiples check out (e.g. 271.9K vs normal 20K = 14×). All-time chart axis read "Nov 17, Nov 18…" (years); fixed to "2017, 2018…". The all-time view took ~32 s to settle. |
| Keywords (3 searches) | ⚠️ / fixed | Demand scores plausible and related searches real. **Bug:** "Untested in your niche" next to 21 and 800 tracked uploads; fixed. Ideas "from your niche's breakouts" were channel names and "with"; fixed. |
| Radar | ✅ / fixed | Pace and breakouts right. "Topic gaps" listed the rival's own name ("deepika", "venkatachalam"); fixed, plus common words ("been", "her"). |
| Compare (Keerthi vs rival) | ✅ / fixed | Numbers consistent. Chips showed "Ram With Jaanu" and "Keerthi Shrathah" twice; now marked YouTube / Instagram. |
| Packaging Lab | ⚠️ | Same as Day 6. "Proven word: her" and "viewers ask about: aunty, happened, tell" now filtered out. Format confounding stays a proposal. |

**Technical:**
- Runs (24 h): the 15 sync failures were all before last night's NUL fix; all syncs since pass. Pulse Analyst failed once at 21:29 UTC (Supabase dropped the connection while saving release 17); the watchdog's retry succeeded.
- Today's scheduled site check didn't start by 09:53 India time (GitHub timer delay); started by hand.
- Database 135 MB of 500. Quota 1,900 units (3 Dec). All comments AI-read (no backlog).
- Models: Pulse Analyst 17 adopted (summary overlap 0.18, valid JSON 88%); Creator YouTube 58.8% vs 58.5% guess; Creator Instagram 57.4% vs 53.2%; Pulse Reader 0.746 (adopted 2 Dec); live agreement 75.9% on 3,214 comments (still paused).
- Old Ram With Jaanu comments: 45,286 stored (40,131 two days ago); the download continues.

**Customer insight:** for Market, Arun trusts Outliers and Radar (the multiples are honest and the rivals' breakouts are real). He wouldn't act on Keywords or Packaging Lab yet: their hints were dominated by channel names and filler words. With those filtered out, they're worth another look next Friday.

### Day 8 · Sat 5 Dec · Kavya (phone) and Arun (desktop) · deep dive: Platforms

**Accuracy against YouTube:** no problems. Subscribers match exactly, video totals match, no uploads missed; newest videos' views within 0.2 % and comments 100 % collected. **Site check: 63/70** on the first run; all 7 failures were one Instagram thumbnail per page (404 from our image route), median load 0.8 s.

| Feature | Verdict | Notes |
|---|---|---|
| Instagram post pages (3 newest) | ❌ / fixed | "COMMENTS 109 · **0 on Instagram**" on a 1.2M-view reel, comment rate 0.00 %. Since 3 Dec only Bright Data still has credits, and its profile scrape has no per-post comment count; it was saved as 0, so no new Instagram post looked like it had comments and none were fetched. Fixed: an unknown count keeps the last known one, and the page says "count not reported" instead of 0. |
| Instagram thumbnails | ⚠️ / fixed | One image per Instagram page missing. The posts exist; Instagram rate-limits our server now and then (429 → login page), and the failure was cached for an hour. Fixed: one retry, failure cached 10 min. The site check now records which post failed. |
| YT vs IG (Keerthi YouTube vs Karpagam Instagram) | ⚠️ | Numbers and heat maps render. "Carry it across" tells Keerthi to post Karpagam's reel as a Short: the check pairs two different creators, so the advice can't apply (test setup; the page could warn when the accounts aren't the same person — proposal). One card claims 576.7×, not verified today. |
| Comment search ("next video") | ⚠️ | Results relevant (requests and questions labelled right). One translation wrong: "I bought a new phone, the first video I watched on it was yours, talk about it in the next video" came out as "…watch my video, tell me next video". |
| Video pages / forecasts | ⚠️ | Same known proposal: 0.4× usual vs 0.8× normal vs 509K vs 366K by day 30 on one reel. |
| Packaging Lab (5 Keerthi titles) | ⚠️ / fixed | "Viewers often ask about: aunty, **ram, jaanu**" — the channel's own names; now left out. The check scored Keerthi's titles against Ram With Jaanu (no channel picked in the scenario). |
| Ask AI ("what do viewers want next?") | ✅ | Home tour, pranks, Q&A, pets (Febbie and Marsh), travel: all real recurring requests. |
| Comment labels (10 spot-checked) | ✅ 9/10 | Tanglish horror reactions read well ("Heart beat 100 thaandi poguthu" → positive/fear). Debatable: "Bayama iruku" on a horror video → negative. |

**Technical:**
- Runs (24 h): 34 syncs, 3 training, 2 Pulse Analyst, 4 archive readers: all green. The one cancelled run is the catch-up job, stopped by hand after its work was done (it was looping on a competitor's history; fixed in #132).
- Alert at 15:31 UTC 4 Dec "AI stopped reading, 8,138 waiting": the old comments the catch-up had just downloaded; they were archived minutes later and coverage shows 0 unread now.
- Database 136 MB of 500. Quota 1,103 units (4 Dec).
- Models: Creator YouTube 58.9 % vs 58.2 % guess; Creator Instagram 57.4 % vs 53.2 %; Pulse Analyst 17 (overlap 0.18); live reader agreement 75.8 % on 3,727 comments (still paused, 84 % on confident answers).
- Old Ram With Jaanu comments: history complete (about 97 % of what YouTube reports, most in the archive).
- Instagram providers: ScrapeCreators, SociaVault and HikerAPI are out of free credits; Bright Data is the only working source.

**Customer insight:** Kavya posts the same reels on both platforms, so "Instagram keeping up?" is a real evening question for her — and today the answer was quietly wrong: Instagram showed "0 comments" on her biggest reel of the week. A count of zero next to a 1.2M-view reel is the kind of thing that makes her stop trusting the page; "not reported" is honest until real counts come back.

### Day 9 · Sun 6 Dec · Arun (desktop) · deep dive: Models and the week

**Accuracy against YouTube:** no problems. Subscribers exact (2.49M, 1.68M), video totals match (1,520 / 1,272), no uploads missed, newest videos' views within 0.4 %, comments collected 91–100 %. **Site check: 63/70**, median 0.8 s; all 7 failures are Instagram thumbnails again.

| Feature | Verdict | Notes |
|---|---|---|
| Model Lab: score history | ✅ / fixed | Honest: magenta diamonds where a run was rejected, previous model kept. Pulse Analyst's chart read "18 % 18 % 18 %…" on every tick (two runs 0.3 pts apart); now one decimal when scores are close. |
| Model Lab: live training | ✅ | Pulse Reader weekly retrain visibly running (step 2,910 of 6,250, about 2 h left), the rest "done" with times. |
| Creator Model (predictions) | ⚠️ | YouTube 58.8 % vs 58.0 % "every video does the usual": still only a sliver better than the simple guess, and down 1.6 pts since the first run. Instagram improved: 58.3 % vs 52.1 % with the richer features. Live record: 33/33 day-one forecasts within 2×. |
| Tanglish mood head | ✅ | 70.5 % vs 67.6 % for the current mood model; adopted. |
| Pulse Reader live | ⚠️ | 75.7 % agreement on 3,801 comments; still paused on new comments (84 % on confident answers, needs 85 %). |
| Instagram comments | ❌ / fixed | Still no new Instagram comments (1,279 / 717, same as yesterday) and "0 on Instagram" still shown. Yesterday's fix stops new zeros, but the posts saved as 0 stayed 0, and a post whose count is unknown was never due. Now recent posts with an unknown count (or 0 while we already hold comments) are read once a day, and the page says "count not reported". |
| Instagram thumbnails | ⚠️ | 5 posts failed from Vercel; all 5 load fine from elsewhere, so it's Instagram rate-limiting Vercel's servers. The retry didn't help. Proposal: store a copy of each thumbnail when the post is first collected. |
| Ask AI ("complaints this week") | ✅ | Dressing/glamour, public intimacy, "staged" feel: all cited from this week's 1 Dec video, Tamil and Tanglish translated well. Citations support the claims. |
| Comment search ("audio") | ✅ | Real audio complaints first ("Audio low ha iruku BGM matum sound ha iruku"). Also surfaced viewers landing on YouTube's **English auto-dub** track — a useful find. Some noise ("audio launch"). |
| Comment labels (10 spot-checked) | ✅ 9/10 | "நோ ட்ரெஸ்ஸஸ் கேவலம்" → negative/disgust, right. Miss: "Enga love story Ep.6…" (impatient) labelled neutral with no emotion. |

**Technical:**
- Runs (24 h): 35 syncs passed, 1 failed at 23:31 UTC: YouTube answered "400 processingFailure" for one video in the likes/replies refresh and the whole run stopped. Fixed: that video is skipped and refreshed next time. Everything else green.
- Database 138 MB of 500. Quota 852 units (5 Dec). Coverage: every comment AI-read.
- New uploads seen: Keerthi Shrathah "yenda ippadi maarita 😂", Deepika Venkatachalam (rival).

**Customer insight:** Arun reads the Model Lab as "can I trust the forecasts?" The page answers that honestly — the YouTube model barely beats a simple guess, and it says so — but the useful number for him is the live record (33/33 day-one forecasts within 2×). That's the one to put at the top.

## Week 2 summary (Days 6–9; the daily test was off 30 Nov – 2 Dec)

**Trust and accuracy:** numbers vs YouTube were exact or within 0.4 % every day, no missed uploads, comments 91–100 % collected. Comment labels 9/10 on every spot check; Ask AI citations mostly support the answers (one misread nostalgia comment on Day 7). Site check 70/70 on Days 6–7, 63/70 on Days 8–9 (Instagram thumbnails only).

**Most useful (as the customer):** Ask AI on complaints and requests, comment search in Tanglish, Outliers and Radar (honest multiples, real rival breakouts), the video page's first-hours reading.
**Least useful:** Keywords and Packaging Lab (their hints were channel names and filler words until this week's fixes), YT vs IG when comparing two different creators, Instagram pages (missing comments and thumbnails).

**Models:** Creator YouTube flat at ~59 % vs ~58 % guess; Creator Instagram up to 58 % vs 52 %; Tanglish head 71 % (adopted); Pulse Reader 0.746, live agreement ~76 %, paused; Pulse Analyst 17 in use (overlap 0.18). All training runs succeeded; the watchdog retried one Pulse Analyst failure.

**Fixes this week (PRs #127–#134):** hydration error from a cut emoji, expired Instagram images, NUL bytes that failed 15 syncs, English listed twice, Untested/Proven keyword labels, channel names in idea and demand words, all-time chart axis, catch-up job looping on a competitor, Instagram comment counts, YouTube processingFailure crash, Model Lab axis.

**Decisions needed from the owner:**
1. **Instagram sources:** three of four free providers are out of credits; only Bright Data works and it reports no comment counts. Connecting your own accounts through Meta's free official API would give every comment (old ones too). Your call: set up Meta's API, top up a provider, or stay on Bright Data.
2. **Forecasts disagree on one video page** (three different numbers): agree to show one forecast per video?
3. **Instagram thumbnails:** OK to store a copy of each thumbnail when a post is collected (a little more database space)?

### Day 10 · Mon 7 Dec · Kavya (phone, morning) · deep dive: Pulse

**Accuracy against YouTube:** no problems. Subscribers exact, video totals match (1,520 / 1,272), no uploads missed, views within 0.2 %, comments 91–100 % collected. **Site check: 70/70**, median 0.8 s (the Instagram thumbnails all loaded today).

| Feature | Verdict | Notes |
|---|---|---|
| Weekly reports (Monday alerts) | ❌ / fixed | All 7 reports said "Comments last week: **0 −100 %** · Uploads: **0**", even for Ram With Jaanu (YouTube), which had both. They're sent Monday 03:00 UTC and took the *current* week (3 hours old) as "last week". Fixed: the report and the report page use the last two finished weeks. Unit test added. The rest of each report was right: best recent video, rising topic ("Missing old Ram and Jaanu ▲92 %"), top unanswered question ("Aunty ku ena achi solunga"). |
| Overview | ✅ | 1,140,261 comments, +4 in 24 h, mood +48, 70 % deep-read by the AI (archive included). Matches the database facts. |
| Next move ("Ride the wave: My favourite place…") | ✅ | Right pick: the 1 Dec video is 4× usual on Instagram and the strongest of the week on YouTube. "Pin a comment, plan a follow-up" is something Kavya would do today. |
| Ask AI ("questions I haven't answered?") | ⚠️ / fixed | Weak: said there are no persistent unanswered questions, while the weekly report found one ("what happened to aunty?"). One of 7 citations was **the creators' own comment** (@RamWithJaanu explaining a family member). Fixed: the creator's own comments are no longer used as audience evidence. One translation wrong: "ipo lam video paakurathea niruththitan" (I've stopped watching) → "why are you not making videos like that?". |
| Instagram comments | ✅ (fix confirmed) | Flowing again after Sunday's fix: Keerthi 1,279 → 1,308, Ram with Jaanu 717 → 767. |
| Comment labels (10 spot-checked) | ✅ 10/10 | Short Tanglish read well: "Moratu" → excitement, "Mudiyala🔥" → "can't handle it (in a good way)", "Yaruda neenga mental" → humor. |

**Technical:**
- Runs (24 h): all green (36 syncs, 4 training, 4 archive readers, Pulse Analyst, Prediction engine).
- Alerts: "Instagram profiles is behind (8 h)" at 01:01 UTC (Bright Data is the only working source); Pulse Reader still paused (84 % on confident answers).
- Pulse Reader's weekly retrain scored 0.737 vs 0.746 in use: **not adopted**, the old one stays (correct behaviour).
- Creator Instagram 60.4 % vs 54.2 % guess (up again); Creator YouTube 58.4 % vs 57.7 %.
- Database 139 MB of 500. Quota 895 units (6 Dec). Every comment AI-read.

**Customer insight:** Monday's weekly report is the first thing Kavya reads, and "0 comments, −100 %" would have scared her into thinking the channel had died overnight. One wrong headline number costs more trust than a week of right ones. With the week fixed, the report's own lines ("Missing old Ram and Jaanu ▲92 %", "what happened to aunty?") are exactly the two things she'd talk about in her next video.

### 7 Dec: owner's three decisions (delegated: "whatever suits the website best, without costing anything")
1. **Instagram source:** stay on Bright Data (free; comments are flowing again since the unknown-count fix). Meta's official API stays the better long-term route (every comment, old ones too, also free) but needs the owner to create a Meta app and connect the accounts; not started.
2. **One forecast per video:** the engine forecast (graded daily against real 30-day views: 33/33 within 2×) is the only forecast on a video page. "Early performance" keeps the measurement (views now vs usual at this age) and drops its own day-7 projection; the "rough trend" tile shows only when the engine has no forecast for the video.
3. **Instagram thumbnails:** our own copy of each post's picture is kept in the database (`ig_thumbs`), taken when the post is collected (the provider's link is fresh then) and whenever the image route fetches one. The route serves the copy first, so Instagram's rate limits no longer leave empty frames. Small images only; a few MB of the 500 MB.

### Day 11 · Tue 8 Dec · Kavya (desktop, midday) · deep dive: Audience

**Accuracy against YouTube:** no problems. Subscribers exact (2.49 M / 1.68 M), video totals match (1,520 / 1,273), no uploads missed, views within 0.1 %, comments 92–100 % collected. **Site check: 68/70**, median 1.0 s. Both failures are one Instagram post page (below).

| Feature | Verdict | Notes |
|---|---|---|
| Comments explorer + search "romba" | ✅ | Mood split 49 / 31 / 20 % (90 days), mood river to 8 Dec, language filter lists Tanglish 22,347, English 21,826, Tamil 978. Search answered in 8 s (slowest page of the day apart from the one below, ~5–6 s on both devices). |
| Comment labels (10 spot-checked) | ✅ 10/10 | "road enga eruku 😂" → "Where is the road?", humor ✓. "Vtla erunthe pandra business tips kudega" → home-business tips, question + request ✓. "Anyone again in 2025" → question ✓. |
| Ask AI ("Which recent video got the warmest comments, and why?") | ✅ | "My favourite place…" (1 Dec), and the 4 cited comments say exactly what the answer claims: partner wishes (115 likes), "match made in heaven", and the "old Ram and Jaanu… corona time videos" nostalgia, translated right. |
| Insight (Keerthi Instagram ideas) | ✅ 4/5 | "Product links" (14 requests: "Lipstick link", "Dress link") and "saree try-on" are real and actionable. The sunscreen idea rests on one comment (162 likes, so it fits). |
| Instagram post page "My favourite place…" | ❌ / fixed | Took ~70 s to load on desktop and phone (it opened in under 1.2 s on Days 8–10; the morning action timed out at 30 s too). The page itself rendered. Its picture held the browser's "load" up (the frame stays empty in the screenshot). The image route got deadlines on every step (#137), but the recheck was still 70 s: the page used the post's *stored* Instagram link directly, because it didn't look expired, and that link now hangs. Fixed: a post page always loads its picture through our route (stored copy first, every step time-limited). It loaded in under 1 s at 14:24 UTC on 7 Dec with the same code, so the link went bad between then and now. |
| Comment rate when Instagram doesn't report a count | ⚠️ / fixed | "Surprise Surpriseee!" said "Comment rate 0.00 % · 0 comments · beats 10 %" under a header saying "count not reported by Instagram". It now says "–" and "count not reported". |

**Technical:**
- Runs (24 h): all green (36+ syncs, training channels, archive readers); no run failures.
- Alerts: **"Instagram profiles is behind" growing every 6 h (13 h → 19 h → 25 h → 31 h).** The new review facts (#137) name the cause: **Bright Data answers "400: Customer is not active" to every call since 6 Dec ~17:00 UTC** (all 4 accounts, 14–33 failed tries each in 24 h). It was the last working free source (ScrapeCreators, SociaVault and HikerAPI are out of credits), so **Instagram collection has stopped**: no new posts, followers or comments since 6 Dec. (Day 10's "comments flowing again" was right for 6 Dec; the counts haven't moved since.) This needs the owner: reactivate the Bright Data account, or connect Meta's free official API. Pulse Reader still paused (84 %).
- Models: Creator YouTube 58.4 % vs 57.7 %, Creator Instagram 60.4 % vs 54.2 %; Pulse Reader live agreement 75.7 %. Live forecast record: 97 % of 37 day-one forecasts within 2×.
- Database 141 MB of 500. Quota 928 units (7 Dec). Every comment AI-read.

**Customer insight:** at midday Kavya wants to know what her audience is asking for, and today the answers were all concrete: "lipstick link", "dress link", "saree look", "old Ram and Jaanu". The product-link requests (14) are money she's leaving on the table: a pinned comment or a link sticker answers them in a minute.
