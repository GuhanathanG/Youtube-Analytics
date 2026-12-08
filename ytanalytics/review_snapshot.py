"""Read-only database facts for the month-long test's daily review (prod-check.yml saves them as review.json).

The daily review runs unattended, so it must not need anyone to approve database access: the GitHub job (which already
holds the database secret) gathers what the review checks, and the review only reads the artifact. Small queries only
(free-plan egress): 10 sample comments, the newest insights, model scores, alerts, sizes, coverage and Instagram collection.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

QUERIES = {
    "comment_sample": """select c.channel_id, left(c.text, 300) as text, left(c.translation, 200) as translation, c.language,
        c.sentiment, c.reader_mood, round(c.reader_conf::numeric, 2) as reader_conf, c.emotion, c.is_question, c.is_suggestion,
        c.is_spam, c.aspects, c.ai_model from comments c where c.ai_at > now() - interval '2 days' order by random() limit 10""",
    "newest_insights": """select scope, target_id, created_at, comment_count, model, left(data, 3500) as data
        from insights order by created_at desc limit 3""",
    "model_runs": """select model, run_at, score, score_name, baseline, adopted, note from model_runs
        where run_at > now() - interval '3 days' order by run_at desc""",
    "alerts": """select created_at, kind, title, left(body, 300) as body from alerts
        where created_at > now() - interval '1 day' order by created_at desc limit 30""",
    "run_failures": """select kind, started_at, status, left(summary, 300) as summary from run_log
        where started_at > now() - interval '1 day' and status not in ('ok', 'success', 'running') order by started_at desc limit 20""",
    "quota": "select day, units from quota_usage order by day desc limit 3",
    "db_size_mb": "select round(pg_database_size(current_database()) / 1048576.0) as mb",
    "biggest_tables": """select relname as table, round(pg_total_relation_size(relid) / 1048576.0) as mb
        from pg_catalog.pg_statio_user_tables order by pg_total_relation_size(relid) desc limit 8""",
    "coverage": """select ch.title, coalesce(ch.platform, 'youtube') as platform, count(c.id) as comments,
        count(c.id) filter (where c.analyzed_at is null) as not_analyzed, count(c.id) filter (where c.ai_at is null) as not_ai_read
        from channels ch left join comments c on c.channel_id = ch.id
        where ch.active and coalesce(ch.role, '') not in ('competitor', 'training') group by ch.title, ch.platform""",
    # Instagram collection per account: when its profile was last read, and the newest errors (which provider, why).
    "instagram_accounts": """select c.id, c.title, max(r.started_at) filter (where r.kind = 'details' and r.status = 'SUCCEEDED') as last_profile,
        max(r.started_at) filter (where r.kind = 'comments' and r.status = 'SUCCEEDED') as last_comments,
        count(*) filter (where r.started_at > now() - interval '1 day') as runs_24h,
        count(*) filter (where r.started_at > now() - interval '1 day' and r.status <> 'SUCCEEDED') as failed_24h
        from channels c left join ig_runs r on r.channel_id = c.id
        where c.active and c.platform = 'instagram' group by c.id, c.title order by last_profile nulls first""",
    "instagram_errors": """select channel_id, kind, source, status, started_at, left(error, 200) as error from ig_runs
        where started_at > now() - interval '2 days' and status <> 'SUCCEEDED' order by started_at desc limit 12""",
    "reader_live_14d": """select count(*) as compared, round(avg((reader_mood = sentiment)::int)::numeric, 3) as agreement
        from comments where reader_mood is not null and sentiment_source = 'ai' and ai_at > now() - interval '14 days'""",
}


def snapshot(session: Session) -> dict:
    out: dict = {"at": datetime.now(timezone.utc).isoformat()}
    for name, sql in QUERIES.items():
        try:
            out[name] = [dict(r._mapping) for r in session.execute(text(sql))]
            session.commit()
        except Exception as e:  # noqa: BLE001 - one missing table must not hide the rest
            session.rollback()
            out[name] = {"error": str(e).splitlines()[0][:200]}
    return out


def main(session: Session) -> str:
    return json.dumps(snapshot(session), default=str, ensure_ascii=False, indent=1)
