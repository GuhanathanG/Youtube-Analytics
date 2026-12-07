// Unit tests for pure logic. Run: node --experimental-strip-types tests/logic.test.ts
import assert from "node:assert/strict";
import { quickLabel } from "../lib/quick-labels.ts";
import { parseUtc, utcDate } from "../lib/utc-date.ts";
import { clip, initial } from "../lib/clip.ts";
import { mergeEnglish } from "../lib/queries-shared.ts";
import { thumbUrl, expired } from "../lib/thumb-url.ts";
import { pickGeminiModels } from "../lib/gemini-models.ts";
import { healthScore, normalizeBrand } from "../lib/health-math.ts";
import { buildMoves, type MoveInputs } from "../lib/moves.ts";
import { demandWords, scoreTitle } from "../lib/packaging.ts";
import { THUMB_FEATURES, featureLift, TITLE_FEATURES, durationSeconds, forecastViews, isShort, median, titleWords, weekOf } from "../lib/analytics-math.ts";

// Rule labels (same cases as tests/test_ai.py::test_quick_labels)
assert.equal(quickLabel("first!!")?.sentiment, "neutral");
const semma = quickLabel("Semma anna 🔥🔥");
assert.equal(semma?.sentiment, "positive"); assert.equal(semma?.emotion, "admiration"); assert.equal(semma?.lang, "ta-Latn");
assert.equal(quickLabel("❤️❤️❤️")?.emotion, "love");
assert.equal(quickLabel("😭😭")?.sentiment, "negative");
assert.equal(quickLabel("superrrr bro")?.sentiment, "positive");
assert.equal(quickLabel("bahut accha bhai")?.lang, "hi-Latn");
for (const needsAi of ["mokka padam", "nice?", "super but audio is bad", "😂😭", "check my channel @x", "", "bro",
  "this video is about the new phone and its camera"]) assert.equal(quickLabel(needsAi), null, needsAi);

// Gemini models are discovered, not guessed (same case as the Python test)
const listed = [
  ["gemini-3.5-flash", ["generateContent"]], ["gemini-3.5-flash-lite", ["generateContent"]],
  ["gemini-3.5-flash-image", ["generateContent"]], ["text-embedding-005", ["embedContent"]],
  ["gemini-3.5-pro", ["generateContent"]], ["gemini-3.6-flash-lite-preview", ["generateContent"]],
  ["gemini-3.5-flash-tts", ["generateContent"]],
].map(([n, m]) => ({ name: `models/${n}`, supportedGenerationMethods: m as string[] }));
assert.deepEqual(pickGeminiModels(listed), ["gemini-3.5-flash-lite", "gemini-3.6-flash-lite-preview", "gemini-3.5-flash"]);

// Analytics math
assert.equal(median([5, 1, 3]), 3); assert.equal(median([4, 1, 3, 2]), 2.5); assert.equal(median([]), null);
assert.equal(durationSeconds("PT1H2M3S"), 3723); assert.equal(durationSeconds("PT45S"), 45); assert.equal(durationSeconds("P1DT1M"), 86460);
assert.equal(durationSeconds("bad"), null);
assert.ok(isShort(59) && isShort(180) && !isShort(181) && !isShort(null));
const feat = (key: string, t: string) => TITLE_FEATURES.find((f) => f.key === key)!.test(t);
assert.ok(feat("emoji", "Budget phone 🔥") && !feat("emoji", "Budget phone"));
assert.ok(feat("number", "Top 5 phones") && feat("question", "Worth it?") && feat("caps", "BEST phone") && feat("pipe", "Phone | Review"));
assert.deepEqual(titleWords("The BEST Budget Phone vs iPhone 15 | Review"), ["best", "budget", "phone", "iphone", "review"]);
// Forecast: views = 1000 + 500·ln(hours) -> grows slowly, never below the latest count
const pts = [2, 6, 12, 24].map((h) => ({ hours: h, views: Math.round(1000 + 500 * Math.log(h)) }));
const [d7, d30] = forecastViews(pts, [24 * 8, 24 * 30])!;
assert.ok(Math.abs(d7 - (1000 + 500 * Math.log(192))) < 5 && d30 > d7, `${d7} ${d30}`);
assert.equal(forecastViews(pts.slice(0, 2), [100]), null); // too few points
assert.deepEqual(forecastViews([{ hours: 2, views: 900 }, { hours: 5, views: 800 }, { hours: 10, views: 700 }], [100]), [700]); // never shrinks
assert.equal(weekOf(new Date("2026-11-05T12:00:00Z")), "2026-11-02");

// Health score
const strong = healthScore({ subscriberGrowthPct: 6, likeRate: 0.06, commentRate: 0.01, mood: 0.6, loyalShare: 0.2, weeksWithUploads: 8, weeks: 8, recentOutlier: 2 });
assert.equal(strong.score, 97); assert.equal(strong.grade, "Excellent"); assert.equal(strong.parts.length, 6);
const weak = healthScore({ subscriberGrowthPct: -3, likeRate: 0.01, commentRate: null, mood: -0.4, loyalShare: null, weeksWithUploads: 1, weeks: 8, recentOutlier: 0.5 });
assert.ok(weak.score! < 45 && weak.grade === "Needs attention" && weak.parts.length === 5, JSON.stringify(weak));
assert.equal(healthScore({ subscriberGrowthPct: null, likeRate: null, commentRate: null, mood: null, loyalShare: null, weeksWithUploads: 0, weeks: 0, recentOutlier: null }).score, null);
// Brand names
assert.equal(normalizeBrand("Samsung Galaxy S26 (shown on desk)."), "Samsung Galaxy S26");
assert.equal(normalizeBrand("the host"), null); assert.equal(normalizeBrand("x"), null);

// Thumbnail features vs outlier score: faces do 2x better here
const items = [...Array(4)].map(() => ({ outlier: 2, data: { faces: 1, text_words: 2 } }))
  .concat([...Array(4)].map(() => ({ outlier: 1, data: { faces: 0, text_words: 2 } })));
const face = featureLift(items, THUMB_FEATURES).find((f) => f.label === "Shows a face")!;
assert.equal(face.lift, 2); assert.equal(face.with, 4);
assert.ok(!featureLift(items, THUMB_FEATURES).some((f) => f.label === "Has text")); // no "without" group -> not shown


// Next moves: evidence-backed actions, ranked by impact and effort
const base: MoveInputs = { channelId: "UCx", questions: [], ideas: [], heatmapBest: null, titleFeatures: [], lengths: [], formats: null, topVideos: [],
  rising: [], healthParts: [], superfans: [], critics: [], predictions: [], lastUploadDays: null, typicalGapDays: null };
assert.deepEqual(buildMoves(base), []);
const moves = buildMoves({ ...base,
  questions: [{ id: "q1", text: "Which mic do you use?", translation: null, like_count: 40, video_title: "V" }],
  ideas: [{ title: "Budget phone guide", why: "Many ask", requests: 20, likes: 80 }],
  heatmapBest: { day: "Saturday", block: "6–9 pm", outlier: 1.6, count: 5 },
  titleFeatures: [{ label: "a number", with: 6, without: 9, lift: 1.8 }, { label: "a question", with: 1, without: 9, lift: 3 }],
  predictions: [{ video_id: "v9", title: "New video", age_hours: 20, index: 2.1 }],
  healthParts: [{ key: "consistency", label: "Consistency", score: 30, detail: "uploads in 2 of 8 weeks" }],
  lastUploadDays: 30, typicalGapDays: 7 });
const ids = moves.map((m) => m.id);
assert.ok(ids.includes("answer-questions") && ids.includes("make-requested") && ids.includes("push-v9") && ids.includes("timing"));
assert.ok(ids.includes("title-a number") && !ids.includes("title-a question"), "needs 3+ videos with the pattern");
assert.ok(ids.includes("cadence") && ids.includes("health-consistency"));
assert.equal(moves[0].impact, 3, "highest impact first");
assert.ok(moves.every((m) => m.evidence.length > 0 && m.href.startsWith("/")));
assert.ok(moves.find((m) => m.id === "answer-questions")!.evidence[0].includes("40 likes"));
assert.equal(buildMoves({ ...base, questions: moves.length ? [{ id: "q", text: "?", translation: null, like_count: 1, video_title: "" }] : [] }, 8)[0].impact, 2);

// Packaging Lab: titles are scored against this channel's own winners
const tctx = { features: [{ label: "Has a number", with: 6, without: 8, lift: 1.8 }, { label: "Has an emoji", with: 5, without: 9, lift: 0.6 }],
  words: [{ word: "budget", count: 4, outlier: 2.4 }, { word: "vlog", count: 5, outlier: 0.5 }], demand: ["camera", "battery"] };
const pkStrong = scoreTitle("5 budget phones with the best camera in 2026", tctx);
const pkWeak = scoreTitle("my vlog 😀", tctx);
assert.ok(pkStrong.score > pkWeak.score + 20, `${pkStrong.score} vs ${pkWeak.score}`);
assert.ok(pkStrong.good.some((g) => g.includes("budget")) && pkStrong.good.some((g) => g.includes("camera")));
assert.ok(pkWeak.fix.some((f) => f.includes("vlog")) && pkWeak.fix.some((f) => f.includes("emoji")));
assert.ok(scoreTitle("THIS IS ALL CAPS SHOUTING TITLE", tctx).fix.some((f) => f.includes("capitals")));
assert.equal(scoreTitle("", tctx).score, 0);
assert.deepEqual(demandWords(["ram anna jaanu akka trip plan", "jaanu trip vlog", "ram trip"], 12, ["Ram With Jaanu", "@ramwithjaanu"]), ["trip"]);
assert.deepEqual(demandWords(["please make camera test", "camera test video please", "battery life?", "battery backup"]).slice(0, 3).sort(),
  ["battery", "camera", "test"]);

// Competitor breakouts become a move; Instagram wording
const rivalMoves = buildMoves({ ...base, rivalBreakouts: [{ channel: "Rival", id: "rv1", title: "Phone camera shootout", outlier: 3.2 }] });
assert.ok(rivalMoves.some((m) => m.id === "rival-rv1" && m.href.startsWith("/studio?topic=")));
const igMoves = buildMoves({ ...base, platform: "instagram", lastUploadDays: 20, typicalGapDays: 4,
  formats: { shorts: { count: 5, medianOutlier: 3 }, long: { count: 5, medianOutlier: 1 } } });
assert.ok(igMoves.some((m) => m.title === "Time for the next post") && !igMoves.some((m) => m.id === "format"));

// Private analytics (connected channel) become moves
const ownMoves = buildMoves({ ...base, owner: { avgViewPct: 45, ctr: 2.8,
  videos: [{ id: "v1", title: "Leaky video", views: 5000, avgViewPct: 22 }, { id: "v2", title: "Fine video", views: 4000, avgViewPct: 50 }],
  trafficShare: [{ source: "SUBSCRIBER", label: "Subscriptions feed", share: 0.6 }] } });
assert.ok(ownMoves.some((m) => m.id === "retention-v1") && !ownMoves.some((m) => m.id === "retention-v2"));
assert.ok(ownMoves.some((m) => m.id === "ctr" && m.impact === 3) && ownMoves.some((m) => m.id === "reach"));

// Prediction engine what-if (mirror of ytanalytics/model.py features)
{
  const { draftFeatures, estimateDraft } = await import("../lib/whatif.ts");
  const f = draftFeatures({ title: "Top 10 BEST phones?! 🔥 (2026) | Review", short: false, minutes: 12, day: 5, hour: 18 });
  for (const k of ["has_number", "has_question", "has_exclaim", "has_emoji", "has_brackets", "has_caps_word", "has_pipe", "is_weekend"]) assert.equal(f[k], 1, k);
  assert.equal(draftFeatures({ title: "a calm vlog", short: true, minutes: 1, day: 1, hour: 9 }).has_number, 0);
  const m = { features: ["has_number", "is_short"], mean: [0.5, 0.5], scale: [0.5, 0.5], coef: [0.35, 0], intercept: 0, baseline: 10000 };
  const withNum = estimateDraft(m, { title: "5 tips", short: false, minutes: 10, day: 1, hour: 18 });
  const without = estimateDraft(m, { title: "tips", short: false, minutes: 10, day: 1, hour: 18 });
  assert.ok(withNum.multiple > 1 && without.multiple < 1 && withNum.views! > without.views!);
  assert.ok(Math.abs(withNum.multiple / without.multiple - Math.exp(0.7)) < 1e-9);
}
{
  const { estimateDraft } = await import("../lib/whatif.ts");
  const wild = estimateDraft({ features: ["hour_sin"], mean: [0], scale: [0.001], coef: [5], intercept: 0, baseline: 1000 }, { title: "x", short: false, minutes: 10, day: 1, hour: 6 });
  assert.ok(Number.isFinite(wild.multiple) && wild.multiple <= Math.exp(3) + 1e-9, String(wild.multiple));
}
console.log("logic unit tests: all passed");

// Niche outlier finder: each video vs its own channel's earlier uploads of the same kind
{
  const { scoreVideos, patterns, kindOf, bandCounts } = await import("../lib/outlier-math.ts");
  const day = (d: number) => new Date(Date.UTC(2026, 0, 1 + d, 12)).toISOString();
  const vids = [
    ...Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, channel_id: "A", title: `normal video ${i}`, thumbnail_url: null, duration: "PT12M",
      view_count: 1000, like_count: 0, comment_count: 0, published_at: day(i), age: 100 - i })),
    { id: "aHit", channel_id: "A", title: "Huge 10 MISTAKES?", thumbnail_url: null, duration: "PT12M", view_count: 8000, like_count: 0, comment_count: 0,
      published_at: day(20), age: 80 },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, channel_id: "A", title: `short ${i}`, thumbnail_url: null, duration: "PT40S",
      view_count: 50000, like_count: 0, comment_count: 0, published_at: day(i), age: 100 - i })),
    { id: "ig_X", channel_id: "ig_b", title: "reel", thumbnail_url: null, duration: "PT20S", view_count: 5, like_count: 0, comment_count: 0, published_at: day(1), age: 99 },
  ];
  const s = scoreVideos(vids);
  const hit = s.find((v) => v.id === "aHit")!;
  assert.equal(hit.normal, 1000); assert.equal(hit.score, 8); // shorts (50K) don't raise the long-video bar
  assert.equal(s.find((v) => v.id === "s5")!.score, 1);
  assert.ok(!s.some((v) => v.id === "a2"), "needs 5 earlier uploads before a video is scored");
  assert.equal(kindOf({ id: "ig_X", duration: "PT20S" }), "reel"); assert.equal(kindOf({ id: "ig_Y", duration: null }), "post");
  assert.equal(bandCounts(s).reduce((a, b) => a + b, 0), s.length);
  const many = [...s, ...[1, 2, 3].map((k) => ({ ...hit, id: `h${k}`, title: `${k} BIG NEWS?` }))];
  const p = patterns(many, many.filter((v) => v.score >= 3));
  assert.ok(p.some((x) => x.label === "Asks a question" && x.ratio > 1.25), JSON.stringify(p));
}
console.log("outlier finder: ok");

// Keyword scores from search suggestions
{
  const { prefixesOf, rankIn, demandScore, opportunity, titleMatches } = await import("../lib/keyword-math.ts");
  assert.deepEqual(prefixesOf("phone review"), ["phone", "phone rev", "phone review"]);
  assert.equal(rankIn(["a", "Phone Review", "b"], "phone review"), 1);
  assert.equal(rankIn(["phone review unboxing"], "phone review"), 0); // a longer suggestion that starts with it counts
  assert.equal(rankIn(["phones"], "phone"), -1);
  const at = (stage: number, rank: number) => ["phone", "phone rev", "phone review"].map((prefix, i) =>
    ({ prefix, suggestions: i === stage ? [...Array(rank).fill("x"), "phone review"] : ["other"] }));
  assert.equal(demandScore(at(0, 0), "phone review"), 100); // suggested after a third of the letters, first
  assert.ok(demandScore(at(1, 0), "phone review") === 70 && demandScore(at(2, 9), "phone review") === 20);
  assert.equal(demandScore([{ prefix: "zz", suggestions: [] }], "zz"), 0);
  assert.equal(opportunity(50, 4, 3), 75); // niche proof is capped at ±25 assert.equal(opportunity(50, 0.5, 3), 35); assert.equal(opportunity(50, 4, 1), 50);
  assert.ok(titleMatches("My PHONE camera review!", "phone review") && !titleMatches("phone unboxing", "phone review"));
}
console.log("keyword scores: ok");

// Goals & milestones, title-change effect
{
  const { pacePerDay, goalView, rateAround } = await import("../lib/growth-math.ts");
  const day = 86400_000, t0 = Date.UTC(2026, 0, 1);
  const pts = [0, 1, 2, 3].map((d) => ({ t: t0 + d * day, v: 1000 + d * 100 }));
  assert.equal(Math.round(pacePerDay(pts)!), 100);
  assert.equal(pacePerDay([{ t: t0, v: 1 }, { t: t0 + 3600_000, v: 2 }]), null); // under 12 hours: no pace yet
  const g = goalView(1300, 2300, 100, new Date(t0 + 20 * day), new Date(t0));
  assert.equal(g.etaDays, 10); assert.equal(g.needPerDay, 50); assert.equal(g.onTrack, true); assert.equal(Math.round(g.progress * 100), 57);
  assert.equal(goalView(500, 400, null, null).reached, true);
  assert.equal(goalView(100, 400, -5, null).etaDays, null); // shrinking: no date
  const at = t0 + 2 * day, snaps = [-48, -24, 0, 24, 48].map((h) => ({ t: at + h * 3600_000, v: 10000 + (h < 0 ? h * 10 : h * 30) }));
  const r = rateAround(snaps, at);
  assert.equal(Math.round(r.before!), 10); assert.equal(Math.round(r.after!), 30); assert.equal(r.lift, 3);
}
console.log("growth: ok");

// YouTube vs Instagram side by side
{
  const { istParts, timingGrid, bestSlot, engagementRate, repurposeIdeas } = await import("../lib/platform-math.ts");
  assert.deepEqual(istParts("2026-01-05 13:00:00"), { day: 0, hour: 18 }); // Monday 13:00 UTC = 18:30 India
  assert.deepEqual(istParts("2026-01-04T20:00:00Z"), { day: 0, hour: 1 });  // Sunday 20:00 UTC = Monday 01:30 India
  const v = (id: string, at: string, score: number, kind = "long", age = 10, views = 1000, likes = 50, comments = 10) =>
    ({ id, channel_id: "c", title: id, thumbnail_url: null, duration: null, view_count: views, like_count: likes, comment_count: comments, published_at: at, age, kind, normal: 1, score }) as never;
  const xs = [v("a", "2026-01-05 13:00:00", 3), v("b", "2026-01-12 13:00:00", 5), v("c", "2026-01-06 03:00:00", 1)];
  const grid = timingGrid(xs);
  assert.equal(grid[0][3], 4); assert.equal(grid[1][1], null); // Monday evening: median of 3 and 5; one upload alone isn't enough
  assert.deepEqual(bestSlot(grid), { day: 0, slot: 3, score: 4 });
  assert.equal(engagementRate([v("e", "2026-01-01", 1, "long", 10, 1000, 50, 10)]), 0.06);
  const ideas = repurposeIdeas([v("s", "x", 3, "short"), v("l", "x", 6, "long"), v("old", "x", 9, "short", 400)], [v("ig_r", "x", 4, "reel"), v("ig_p", "x", 9, "post")]);
  assert.deepEqual(ideas.map((i) => [i.from.id, i.to]), [["l", "instagram"], ["ig_r", "youtube"], ["s", "instagram"]]); // old ones and photos left out
}
console.log("platforms: ok");

// Navigation: 5 hubs, every page in exactly one hub
{
  const { HUBS, hubOf, pageMatches } = await import("../lib/nav.ts");
  assert.equal(HUBS.length, 5);
  const all = HUBS.flatMap((h) => h.pages.map((p) => p.href));
  assert.equal(new Set(all).size, all.length, "no page in two hubs");
  for (const p of ["/", "/command", "/glance", "/comments", "/ask", "/analytics", "/predict", "/growth", "/outliers", "/keywords", "/platforms", "/radar", "/compare", "/studio", "/ideas"])
    assert.ok(hubOf(p), `${p} has a hub`);
  assert.equal(hubOf("/"), HUBS[0]); assert.equal(hubOf("/comments?x=1".split("?")[0])?.key, "audience");
  assert.equal(hubOf("/channels/UC1"), null); assert.equal(hubOf("/manage"), null);
  assert.ok(!pageMatches("/", "/comments") && pageMatches("/radar", "/radar") && !pageMatches("/predict", "/predictions"));
}
console.log("nav: ok");

// Phase 4 visuals geometry
{
  const { fillDays, logPos, gaugeAngle, forecastScale, goalTrack } = await import("../lib/viz-math.ts");
  const filled = fillDays([{ day: "2026-01-10", positive: 4, neutral: 2, negative: 2, pending: 0 }], 3, new Date("2026-01-10T12:00:00Z"));
  assert.deepEqual(filled.map((r) => r.day), ["2026-01-08", "2026-01-09", "2026-01-10"]);
  assert.equal(filled[2].positive, 4); assert.equal(filled[0].positive, 0);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  near(logPos(1, 0.1, 10), 0.5); assert.equal(logPos(1000, 0.1, 10), 1); assert.equal(logPos(0, 0.1, 10), 0);
  near(gaugeAngle(1), 0); near(gaugeAngle(10), 90); near(gaugeAngle(0.1), -90);
  const sc = forecastScale([{ low: 100, high: 1000, views_now: 50 }]);
  assert.ok(sc.lo < 50 && sc.hi > 1000);
  const gt = goalTrack(100, 50);
  assert.ok(gt.eta! > gt.deadline!); assert.ok(Math.abs(gt.span - 108) < 1e-9);
  near(goalTrack(null, null).span, 7 * 1.08);
  console.log("viz-math: ok");
}

// Engine freshness rules (E1)
{
  const { judge, overall, fmtMin } = await import("../lib/freshness-math.ts");
  assert.equal(judge("yt_comments", 30).state, "ok");
  assert.equal(judge("yt_comments", 90).state, "warn");
  assert.equal(judge("yt_comments", 200).state, "bad");
  assert.equal(judge("ai", null).state, "idle");
  assert.equal(judge("ig_comments", 400, 2).state, "warn");
  assert.equal(judge("ig_comments", 800, 2).state, "bad");
  assert.ok(judge("ig_comments", 400, 2).note.includes("2 waiting"));
  assert.equal(overall([judge("ai", null), judge("yt_comments", 10)]), "ok");
  assert.equal(overall([judge("yt_comments", 10), judge("forecasts", 4000)]), "bad");
  assert.equal(fmtMin(30), "30 min"); assert.equal(fmtMin(180), "3 h"); assert.equal(fmtMin(4000), "3 days");
  console.log("freshness: ok");
}

// Linked accounts found in a YouTube description
{
  const { findSocialLinks } = await import("../lib/social-links.ts");
  const desc = `Love Love ❤\nRam & Jaanu\n\nWanna be friends??  Follow\nRam's Instagram id:\nhttps://www.instagram.com/raam_me/?hl=en\n\nJaanu's Instagram id:\nhttps://instagram.com/keerthishrathah?igshid=n7f1e3iapka1\n\nFacebook Page:\nhttps://www.facebook.com/Ramwithjaanu/\nWatch: https://www.instagram.com/reel/Cx12/ and twitter.com/ramjaanu tiktok.com/@ramjaanu`;
  const links = findSocialLinks(desc);
  const ig = links.filter((l) => l.platform === "instagram");
  assert.deepEqual(ig.map((l) => l.handle), ["raam_me", "keerthishrathah"]); // the reel link is not a profile
  assert.equal(ig[0].label, "Ram's Instagram id");
  assert.equal(ig[1].url, "https://www.instagram.com/keerthishrathah");
  assert.ok(links.some((l) => l.platform === "facebook" && l.handle === "ramwithjaanu"));
  assert.ok(links.some((l) => l.platform === "x" && l.handle === "ramjaanu"));
  assert.ok(links.some((l) => l.platform === "tiktok" && l.handle === "ramjaanu"));
  assert.deepEqual(findSocialLinks(null), []);
  console.log("social-links: ok");
}

{
  // Ask AI understands time words, and comment dates print as days
  const { timeWindow, dayOf } = await import("../lib/ask-time.ts");
  assert.equal(timeWindow("What are people complaining about this week?"), 7);
  assert.equal(timeWindow("any comments today?"), 1);
  assert.equal(timeWindow("What did viewers say last month"), 31);
  assert.equal(timeWindow("What do people say about my recent videos"), 14);
  assert.equal(timeWindow("What do viewers want me to make next?"), null);
  assert.equal(dayOf(new Date("2022-10-14T02:55:12Z")), "2022-10-14");
  assert.equal(dayOf("2026-09-19 16:37:33"), "2026-09-19");
  assert.equal(dayOf(null), "?");
  console.log("ask-time: ok");
}

{
  // AI JSON list items that aren't text never crash a page (the channel page showed an error on {suggestion: …})
  const { aiText, aiList } = await import("../lib/ai-text.ts");
  assert.equal(aiText("Part 2 please"), "Part 2 please");
  assert.equal(aiText({ suggestion: "Do a home tour" }), "Do a home tour");
  assert.equal(aiText({ month: "2026-11", what: "Engagement" }), "2026-11 — Engagement");
  assert.deepEqual(aiList(["a", { suggestion: "b" }, null, 3]), ["a", "b", "3"]);
  assert.deepEqual(aiList("not a list"), []);
  console.log("ai-text: ok");
}

// Chart dates: the same text on the server and in the browser (hydration error #418)
assert.equal(parseUtc("2026-09-03 12:00:00"), Date.UTC(2026, 8, 3, 12));
assert.equal(parseUtc("2026-09-03T12:00:00.000Z"), Date.UTC(2026, 8, 3, 12));
assert.equal(parseUtc("2026-09-03"), Date.UTC(2026, 8, 3));
assert.equal(parseUtc("2026-09-03T17:30:00+05:30"), Date.UTC(2026, 8, 3, 12));
assert.equal(utcDate(Date.UTC(2026, 8, 3), { day: true, month: "short", year: "numeric" }), "3 Sep 2026");
assert.equal(utcDate(Date.UTC(2026, 8, 3), { month: "long", year: "2-digit" }), "September 26");
assert.equal(utcDate(Date.UTC(2026, 8, 3), { day: true, pad: true, month: "short" }), "03 Sep");

// Instagram image links expire: expired ones switch to Instagram's always-fresh post image address
const now = Date.UTC(2026, 11, 3);
const hex = (ms: number) => Math.floor(ms / 1000).toString(16).toUpperCase();
const old = `https://scontent.cdninstagram.com/v/x.jpg?stp=a&oe=${hex(now - 86_400_000)}&_nc_sid=1`;
const fresh = `https://scontent.cdninstagram.com/v/x.jpg?oe=${hex(now + 5 * 86_400_000)}`;
assert.equal(expired(old, now), true);
assert.equal(expired(fresh, now), false);
assert.equal(thumbUrl("ig_DFXpVcgSP4X", old, "m", now), "/api/ig-img?c=DFXpVcgSP4X&s=m");
assert.equal(thumbUrl("ig_DFXpVcgSP4X", fresh, "m", now), fresh);
assert.equal(thumbUrl("ig_DFXpVcgSP4X", null, "l", now), "/api/ig-img?c=DFXpVcgSP4X&s=l");
assert.equal(thumbUrl("dQw4w9WgXcQ", "https://i.ytimg.com/vi/x/hqdefault.jpg", "m", now), "https://i.ytimg.com/vi/x/hqdefault.jpg");
assert.equal(thumbUrl("dQw4w9WgXcQ", null, "m", now), null);

// Shortening never cuts an emoji in half (hydration error #418 on Analytics)
const pumpkin = "குடும்பமா halloween-கு Ready ஆகிட்டோம் 🎃  | @ramwithjaanu";
assert.equal(clip(pumpkin, 40), "குடும்பமா halloween-கு Ready ஆகிட்டோம் ");
assert.equal(clip(pumpkin, 41), "குடும்பமா halloween-கு Ready ஆகிட்டோம் 🎃");
assert.equal(clip("short", 40), "short");
assert.equal(clip(null, 5), "");
assert.equal(initial("🎃 Pumpkin"), "🎃");
assert.equal(initial("Ram"), "R");
assert.equal(initial(""), "");

// Comment languages: "en" and "en-Latn" are one English entry (the filter showed "English" twice)
{
  const m = mergeEnglish([{ code: "ta-Latn", comments: 50, avg: 0.2 }, { code: "en", comments: 30, avg: 0.5 }, { code: "en-Latn", comments: 10, avg: -0.5 }]);
  assert.deepEqual(m.map((r) => [r.code, r.comments]), [["ta-Latn", 50], ["en", 40]]);
  assert.equal(m[1].avg, 0.25);
  assert.deepEqual(mergeEnglish([{ code: "en-Latn", comments: 3, avg: null }]).map((r) => r.code), ["en"]);
}

// Weekly report on a Monday morning: the current week (hours old) is not "last week".
{
  const { lastFullWeeks } = await import("../lib/health-math.ts");
  const weeks = [{ week: "2026-11-23", n: 5 }, { week: "2026-11-30", n: 9 }, { week: "2026-12-07", n: 0 }];
  const [prev, last] = lastFullWeeks(weeks, new Date("2026-12-07T03:01:00Z"));
  assert.equal(prev?.n, 5); assert.equal(last?.n, 9);
  assert.equal(lastFullWeeks(weeks, new Date("2026-12-14T00:00:00Z"))[1]?.n, 0);
}
