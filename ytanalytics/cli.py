"""Command line entry point.

    python -m ytanalytics init-db
    python -m ytanalytics add-channel "@SomeCreator"
    python -m ytanalytics sync
    python -m ytanalytics analyze
    python -m ytanalytics pending      # prints how many comments still need analysis
    python -m ytanalytics status
    python -m ytanalytics ai             # AI labels + insights (needs GEMINI_API_KEY / GROQ_API_KEY)
    python -m ytanalytics ai-check       # test which free AI models your keys can use
    python -m ytanalytics plan           # minutes this run may use (GitHub free-minutes budget)
    python -m ytanalytics record-job --started <unix time>
    python -m ytanalytics train          # prediction engine: learn from every channel, save forecasts
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time

from sqlalchemy import func, select

from .config import Settings
from .db import Channel, Comment, Video, init_db, make_engine, make_session_factory, utcnow


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ytanalytics")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init-db", help="create tables")
    add = sub.add_parser("add-channel", help="track a channel (@handle, URL or ID)")
    add.add_argument("query")
    sy = sub.add_parser("sync", help="fetch new data from YouTube")
    sy.add_argument("--minutes", type=float, default=None)
    sy.add_argument("--until", type=float, default=None, help="stop by this unix time")
    an = sub.add_parser("analyze", help="run sentiment on new comments")
    an.add_argument("--limit", type=int, default=None)
    an.add_argument("--minutes", type=float, default=None)
    an.add_argument("--until", type=float, default=None, help="stop by this unix time")
    ai = sub.add_parser("ai", help="AI labels for comments + written insights")
    ai.add_argument("--minutes", type=float, default=None)
    ai.add_argument("--until", type=float, default=None, help="stop by this unix time")
    sub.add_parser("ai-check", help="test the configured free AI models")
    la = sub.add_parser("local-ai", help="free on-machine AI: emotions, questions/requests, topic groups")
    la.add_argument("--until", type=float, default=None, help="stop by this unix time")
    sub.add_parser("topics-due", help="print 1 if any channel's topic groups need rebuilding, else 0")
    ar = sub.add_parser("archive", help="move old analysed comments to the archive database (ARCHIVE_DATABASE_URL)")
    ar.add_argument("--until", type=float, default=None, help="stop by this unix time")
    dh = sub.add_parser("db-health", help="report what makes the database slow")
    dh.add_argument("--unstick", action="store_true", help="also end connections the website left hanging")
    hb = sub.add_parser("heartbeat", help="record that the always-on worker is working")
    hb.add_argument("--name", default="space")
    hb.add_argument("--info", default="")
    hb.add_argument("--new-cycle", action="store_true")
    wa = sub.add_parser("worker-alive", help="print 1 if an always-on worker reported recently, else 0")
    wa.add_argument("--minutes", type=float, default=30)
    la.add_argument("--minutes", type=float, default=None)
    ar.add_argument("--minutes", type=float, default=None)
    sub.add_parser("history-left", help="print how many videos still have comment history to download")
    sub.add_parser("transcripts", help="fetch transcripts (captions) of recent uploads (E3)")
    rd = sub.add_parser("archive-read", help="read archived (older) comments like new ones: local mood pass + AI pass")
    rd.add_argument("--until", type=float, required=True, help="unix time to stop")
    rd.add_argument("--only", choices=["local", "ai"], default=None)
    rd.add_argument("--shard", type=int, default=0, help="this reader's slice (0..shards-1)")
    rd.add_argument("--shards", type=int, default=1, help="parallel readers splitting the comments")
    sub.add_parser("changes", help="detect lasting shifts and spikes in each channel's views and mood (E9)")
    sub.add_parser("ai-waiting", help="number of comments the AI hasn't read yet")
    sub.add_parser("spam-sweep", help="mark copy-paste spam (same text from 3+ accounts) (E7)")
    sub.add_parser("tanglish-train", help="train our own Tanglish-aware mood model on AI-labelled comments (E5)")
    rt = sub.add_parser("reader-train", help="fine-tune the Pulse Reader (our own comment-reading model) and export it")
    rt.add_argument("--out", default="reader-out")
    ts_ = sub.add_parser("training-seed", help="add researched niche channels (and Model Lab requests) to the training database")
    ts_.add_argument("--file", default="data/training/tamil_channels.json")
    sub.add_parser("accuracy-check", help="the dashboard's numbers vs YouTube right now (month-long test; ~2 units per channel)")
    sub.add_parser("review-snapshot", help="read-only database facts for the month-long test's daily review (JSON)")
    sub.add_parser("training-young", help="early-hours views of training channels' new uploads (RSS + ~1 quota unit)")
    tsy = sub.add_parser("training-sync", help="keep the training database's channels and videos fresh")
    tsy.add_argument("--minutes", type=float, default=20)
    ae = sub.add_parser("analyst-export", help="write Pulse Analyst training pairs (prompt -> cloud AI insight) for Kaggle")
    ae.add_argument("--out", default="analyst-data")
    asv = sub.add_parser("analyst-save", help="record a published Pulse Analyst model (download URL + test results)")
    asv.add_argument("--out", default="analyst-out")
    asv.add_argument("--url", required=True)
    ap = sub.add_parser("progress", help="report a training job's stage to the Model Lab's live view")
    ap.add_argument("job")
    ap.add_argument("phase")
    ap.add_argument("--note", default=None)
    ap.add_argument("--done", action="store_true")
    ap.add_argument("--failed", action="store_true")
    sub.add_parser("watchdog", help="start skipped or failed scheduled jobs (training included) and keep schedules switched on")
    sub.add_parser("analyst-due-quick", help="print 1 if the Pulse Analyst may be due (one count query), else 0")
    ak = sub.add_parser("analyst-known", help="exit 0 if these Pulse Analyst results are the ones already recorded")
    ak.add_argument("--out", default="analyst-out")
    ad = sub.add_parser("analyst-due", help="print 1 if there are enough new examples to retrain the Pulse Analyst, else 0")
    ad.add_argument("--out", default="analyst-data")
    aw = sub.add_parser("analyst-write", help="our own writing model (Pulse Analyst, CPU) writes video insights the cloud AI couldn't")
    aw.add_argument("--max", type=int, default=3)
    aw.add_argument("--until", type=float, default=None, help="stop by this unix time")
    sub.add_parser("analyst-waiting", help="videos waiting for an insight that our own writer could write (0 = nothing to do)")
    sub.add_parser("analyst-sha", help="the Pulse Analyst in use (sha256), for caching its file")
    sub.add_parser("reader-shadow", help="our Pulse Reader also answers on new comments the cloud AI read (recorded only) for the live check")
    sub.add_parser("reader-due", help="print 1 if there are enough new AI-read comments to retrain the Pulse Reader, else 0")
    sub.add_parser("reader-status", help="the Pulse Reader in use: download URL and held-out results")
    rs = sub.add_parser("reader-save", help="record a published Pulse Reader (download URL + metrics) for the analyse step")
    rs.add_argument("--out", default="reader-out")
    rs.add_argument("--url", required=True)
    sub.add_parser("forecast-refresh", help="update young videos' 30-day forecasts with their latest views (E4, no scikit-learn)")
    sub.add_parser("train", help="train the prediction engine (needs scikit-learn) and save forecasts + drivers")
    sub.add_parser("pending", help="number of comments waiting for analysis")
    sub.add_parser("status", help="summary of what is stored")
    sub.add_parser("plan", help="print minutes for this run (GitHub Actions budget)")
    rj = sub.add_parser("record-job", help="record a finished GitHub Actions job")
    rj.add_argument("--started", type=float, required=True)
    rj.add_argument("--status", default="ok")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = Settings.from_env()
    if getattr(args, "minutes", None):
        settings.max_run_minutes = args.minutes
    if getattr(args, "until", None):

        # At least ~20 seconds, so new comments are always picked up.
        settings.max_run_minutes = max(0.35, (args.until - time.time()) / 60)
    engine = make_engine(settings.database_url)
    if args.cmd != "db-health":  # the health report only reads; never change tables for it
        init_db(engine)
    if args.cmd in ("sync", "init-db"):
        from .db import ensure_extra_indexes, guard_website_queries
        guard_website_queries(engine)
        ensure_extra_indexes(engine)
        from .rollups import ensure_rollups
        try:
            ensure_rollups(engine)  # running totals (one-time fill, then kept exact by the database)
        except Exception as e:  # never stop the job over it; the next run tries again
            logging.getLogger(__name__).warning("Running totals not built yet: %s", str(e).splitlines()[0])
    Session = make_session_factory(engine)

    with Session() as session:
        if args.cmd == "init-db":
            print("Tables ready.")
        elif args.cmd == "add-channel":
            from .sync import Syncer
            from .youtube import QuotaTracker, YouTubeClient

            yt = YouTubeClient(settings.youtube_api_key, QuotaTracker(session, settings.daily_quota))
            channel = Syncer(session, yt, settings).add_channel(args.query)
            if channel is None:
                print(f"Could not find a channel for {args.query!r}", file=sys.stderr)
                return 1
            print(f"Tracking {channel.title} ({channel.id})")
        elif args.cmd == "sync":
            from .health import check_engine

            print(json.dumps({"health": check_engine(session)}))
            from .sync import run_sync

            if not settings.youtube_api_key:
                print("YOUTUBE_API_KEY is not set. Add it under GitHub → Settings → Secrets and variables "
                      "→ Actions (see README step 4).", file=sys.stderr)
                return 1

            stats = run_sync(session, settings)
            print(json.dumps(stats.__dict__, indent=2))
        elif args.cmd == "analyze":
            from .sentiment import analyze_pending

            from .tanglish import load_head

            head = load_head(session)  # our own Tanglish-aware model (E5), when it beat the default one
            reader, status = None, {"live": False, "reason": "off"}
            if os.environ.get("READER_LIVE", "1") == "1":  # our own Pulse Reader on new comments, with a live check
                try:
                    from .health import send_telegram
                    from .reader import PulseReader, live_check, load_record

                    rec = load_record(session)
                    if rec:
                        status = live_check(session)
                        reader = PulseReader(rec)
                        if not status["live"]:
                            from sqlalchemy import text as _t

                            key = f"reader-live-off:{utcnow():%Y-%m-%d}"
                            hit = session.execute(_t("insert into alerts (kind, key, title, body, link) values ('health', :k, :t, :b, '/lab') "
                                                     "on conflict (key) do nothing returning id"),
                                                  {"k": key, "t": "Pulse Reader paused on new comments", "b": status["reason"]}).first()
                            session.commit()
                            if hit:
                                send_telegram(f"Pulse Reader paused on new comments: {status['reason']}")
                except Exception as e:  # noqa: BLE001  (the basic mood model carries on without it)
                    session.rollback()
                    reader = None
                    status = {"live": False, "reason": f"not loaded: {str(e).splitlines()[0][:150]}"}
            print(f"Pulse Reader on new comments: {'used when confident' if reader and status['live'] else 'recording only' if reader else 'off'} ({status['reason']})")
            n = analyze_pending(session, settings, classifier=head, limit=args.limit, reader=reader, reader_live=bool(reader and status["live"]))
            print(f"Analyzed {n} comments.")
        elif args.cmd == "ai":
            from .ai import run_ai
            from .llm import LLMRouter, slots_from_env

            blocked_file = os.environ.get("AI_BLOCKED_FILE")
            slots = slots_from_env(discover=True)
            if not slots:
                print("No AI key set (GEMINI_API_KEY / GROQ_API_KEY); skipping AI step.")
                if blocked_file:
                    open(blocked_file, "w").write("no keys")
                return 0
            router = LLMRouter(session, slots)
            stats = run_ai(
                session, router, settings.max_run_minutes,
                batch_size=int(os.environ.get("AI_BATCH_SIZE", "100")),
                insights_per_run=int(os.environ.get("AI_INSIGHTS_PER_RUN", "5")),
                channel_insight_hours=int(os.environ.get("AI_CHANNEL_INSIGHT_HOURS", "24")),
            )
            print(json.dumps(stats, indent=2))
            if blocked_file and stats.get("insights_blocked"):
                open(blocked_file, "w").write("cloud AI out")
            print("\nFree AI models today:")
            for slot in slots:
                usage = router._usage(slot)
                problem = router.errors.get(slot.key) or (usage.last_error if usage.exhausted else None)
                state = f"NOT AVAILABLE - {problem}" if problem else "OK"
                print(f"  {slot.key:45s} {usage.requests:4d} requests today  {state}")
            session.commit()
        elif args.cmd == "local-ai":
            from .llm import LLMRouter, slots_from_env
            from .local_ai import build_topics, local_emotions

            deadline = time.monotonic() + settings.max_run_minutes * 60
            n = local_emotions(session, deadline=deadline - 60)
            slots = slots_from_env(discover=True)
            router = LLMRouter(session, slots) if slots else None
            t = build_topics(session, router=router, deadline=deadline)
            print(json.dumps({"emotions": n, "topic_channels": t}))
        elif args.cmd == "archive":
            from .archive import archive_old_comments, archive_urls, should_archive

            go, why = should_archive(session)
            print(f"Archive: {why}")
            if go:
                n = archive_old_comments(session, archive_urls(session),
                                         deadline=time.monotonic() + settings.max_run_minutes * 60)
                print(json.dumps({"archived": n}))
        elif args.cmd == "topics-due":
            from .local_ai import topics_due

            print(1 if topics_due(session) else 0)
        elif args.cmd == "ai-check":
            from .llm import check_models, slots_from_env

            slots = slots_from_env(discover=True)
            if not slots:
                print("No AI key set. Add GEMINI_API_KEY and/or GROQ_API_KEY.")
                return 1
            for model, status in check_models(session, slots):
                print(f"{model:45s} {status}")
        elif args.cmd == "plan":
            from .budget import plan_minutes

            print(plan_minutes(session).as_outputs())
        elif args.cmd == "record-job":
            from .budget import record_job

            record_job(session, args.started, args.status)
        elif args.cmd == "db-health":
            from .dbhealth import report, unstick

            if args.unstick:
                unstick(session)
            report(session)
        elif args.cmd == "heartbeat":
            from .heartbeat import beat

            beat(session, args.name, args.info, args.new_cycle)
        elif args.cmd == "worker-alive":
            from .heartbeat import alive

            print(1 if alive(session, args.minutes) else 0)
        elif args.cmd == "history-left":
            # Same channels the download works on: competitors' comment history is never fetched, so
            # counting it would keep the catch-up job looping for hours.
            from .sync import collected_channels

            n = session.scalar(select(func.count()).select_from(Video).join(Channel, Channel.id == Video.channel_id).where(
                *collected_channels(), Video.comments_backfilled.is_(False), Video.comments_disabled.is_(False)))
            print(int(n or 0))
        elif args.cmd == "transcripts":
            import time as _t

            from .transcripts import fetch_transcripts

            print(json.dumps(fetch_transcripts(session, deadline=_t.time() + 240)))
        elif args.cmd == "archive-read":
            from .archive_ai import read_archive

            print(json.dumps(read_archive(session, args.until, do_local=args.only in (None, "local"),
                                          do_ai=args.only in (None, "ai"), shard=(args.shard, args.shards)), default=str))
        elif args.cmd == "changes":
            from .changes import detect_changes

            print(json.dumps({"new_events": [e["note"] for e in detect_changes(session)]}))
        elif args.cmd == "ai-waiting":
            print(int(session.scalar(select(func.count()).select_from(Comment).where(Comment.ai_at.is_(None))) or 0))
        elif args.cmd == "spam-sweep":
            from .spam import sweep_copy_paste

            print(json.dumps({"marked": sweep_copy_paste(session)}))
        elif args.cmd == "tanglish-train":
            from .tanglish import train_tanglish

            print(json.dumps(train_tanglish(session), default=str))
        elif args.cmd == "reader-train":
            from .reader import train as reader_train

            res = reader_train(session, args.out)
            print(json.dumps(res.metrics, default=str))
        elif args.cmd == "training-seed":
            from .training import seed
            from .youtube import QuotaTracker, YouTubeClient

            yt = YouTubeClient(settings.youtube_api_key, QuotaTracker(session, settings.daily_quota))
            print(json.dumps(seed(session, yt, args.file or None)))
        elif args.cmd == "accuracy-check":
            from .accuracy import main as accuracy_main

            print(accuracy_main(session, settings))
        elif args.cmd == "review-snapshot":
            from .review_snapshot import main as snapshot_main

            print(snapshot_main(session))
        elif args.cmd == "training-young":
            from .training import young

            print(json.dumps(young(session, settings), default=str))
        elif args.cmd == "training-sync":
            from .training import sync as training_sync

            print(json.dumps(training_sync(session, settings, args.minutes), default=str))
        elif args.cmd == "analyst-export":
            from .analyst import export

            print(json.dumps(export(session, args.out)))
        elif args.cmd == "analyst-save":
            from pathlib import Path

            from .analyst import save_record
            from .reader import sha256

            out = Path(args.out)
            m = json.loads((out / "metrics.json").read_text())
            save_record(session, m, args.url, sha256(out / "pulse-analyst.gguf"))
            from .runlog import record

            record(session, "pulse-analyst", m.get("summary_word_overlap"), "summary overlap with the cloud AI", adopted=True, metrics=m,
                   note=f"valid JSON {m.get('valid_json', 0):.0%} on {m.get('test_pairs')} held-out videos")
            print(json.dumps({"saved": args.url}))
        elif args.cmd == "progress":
            from .progress import Progress

            p = Progress(session, args.job, every=0) if args.phase == "start" else None
            if p is None:
                p = Progress.__new__(Progress)
                p.s, p.job, p.every, p.last, p.losses, p.run = session, args.job, 0, 0.0, [], ""
            if args.done or args.failed:
                p.done(args.note, failed=args.failed)
            elif args.phase != "start":
                p.update(args.phase, note=args.note, force=True)
            print("ok")
        elif args.cmd == "watchdog":
            from .watchdog import run as watchdog_run

            print("\n".join(watchdog_run(session)))
        elif args.cmd == "analyst-due-quick":
            from .analyst import due_quick

            ok, why = due_quick(session)
            print(why, file=sys.stderr)
            print(1 if ok else 0)
        elif args.cmd == "analyst-known":
            from pathlib import Path

            from sqlalchemy import text as _t

            new = json.loads((Path(args.out) / "metrics.json").read_text())
            try:
                row = session.execute(_t("select metrics from local_models where name = 'pulse-analyst'")).first()
            except Exception:
                session.rollback()
                row = None
            return 0 if row and json.loads(row[0]) == new else 1
        elif args.cmd == "analyst-due":
            from pathlib import Path

            from .analyst import due

            ok, why = due(session, json.loads((Path(args.out) / "counts.json").read_text()))
            print(why, file=sys.stderr)
            print(1 if ok else 0)
        elif args.cmd == "analyst-write":
            from .analyst_local import write_insights

            print(json.dumps(write_insights(session, args.max, deadline=getattr(args, "until", None))))
        elif args.cmd == "analyst-waiting":
            from .analyst_local import waiting

            print(len(waiting(session)))
        elif args.cmd == "analyst-sha":
            from .analyst_local import record

            print((record(session) or {}).get("sha256", "none"))
        elif args.cmd == "reader-shadow":
            from .reader import PulseReader, load_record, shadow

            rec = load_record(session)
            print(json.dumps(shadow(session, PulseReader(rec)) if rec else {"shadowed": 0, "reason": "no Pulse Reader yet"}, default=str))
        elif args.cmd == "reader-due":
            from .reader import due as reader_due

            ok, why = reader_due(session)
            print(why, file=sys.stderr)
            print(1 if ok else 0)
        elif args.cmd == "reader-status":
            from .reader import load_record

            rec = load_record(session) or {}
            print(json.dumps({"url": rec.get("url"), "sha256": rec.get("sha256"), "thresholds": rec.get("thresholds"), "metrics": rec.get("metrics")}, default=str))
        elif args.cmd == "reader-save":
            from pathlib import Path

            from .reader import load_record, save_record, sha256, should_replace

            out = Path(args.out)
            metrics = json.loads((out / "metrics.json").read_text())
            current = load_record(session)
            ok, why = should_replace(metrics, (current or {}).get("metrics"))
            if ok:
                save_record(session, metrics, args.url, sha256(out / "pulse-reader.tar.gz"))
            from .runlog import record

            prev = ((current or {}).get("metrics") or {}).get("tasks", {}).get("mood", {}).get("macro_f1")
            record(session, "pulse-reader", metrics.get("tasks", {}).get("mood", {}).get("macro_f1"), "mood macro-F1", adopted=ok,
                   metrics=metrics, baseline=prev, note=why)
            print(json.dumps({"saved": ok, "why": why, "url": args.url if ok else None}))
        elif args.cmd == "forecast-refresh":
            from .model import refresh_forecasts

            print(json.dumps({"refreshed": refresh_forecasts(session)}))
        elif args.cmd == "train":
            from .model import train

            print(json.dumps(train(session), default=str))
        elif args.cmd == "pending":
            from .sentiment import count_pending

            print(count_pending(session))
        elif args.cmd == "status":
            print(json.dumps({
                "channels": session.scalar(select(func.count()).select_from(Channel)),
                "videos": session.scalar(select(func.count()).select_from(Video)),
                "comments": session.scalar(select(func.count()).select_from(Comment)),
                "analyzed": session.scalar(select(func.count()).select_from(Comment)
                                           .where(Comment.analyzed_at.is_not(None))),
            }, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
