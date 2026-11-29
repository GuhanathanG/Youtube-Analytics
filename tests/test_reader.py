"""Pulse Reader: label encoding/decoding, held-out split and trust thresholds (no torch needed)."""
from ytanalytics.ai import ASPECTS, EMOTIONS
from ytanalytics.reader import FLAGS, MOODS, decode, encode, evaluate, in_holdout, macro_f1, threshold_for


def test_encode_maps_ai_labels():
    t = encode({"sentiment": "negative", "emotion": "sarcasm", "is_question": True, "is_spam": None,
                "aspects": "host:pos,audio:neg,bogus:pos,content:weird"})
    assert t["mood"] == 0 and t["emotion"] == EMOTIONS.index("sarcasm")
    assert t["flags"] == [1, 0, 0, 0]
    assert t["aspects"][ASPECTS.index("host")] == 1 and t["aspects"][ASPECTS.index("audio")] == 2
    assert t["aspects"][ASPECTS.index("content")] == 0 and sum(t["aspects"]) == 3
    assert encode({"sentiment": "meh", "emotion": None})["mood"] == -1


def test_decode_gives_ai_shaped_row_with_confidence():
    aspects = [[5, 0, 0, 0] for _ in ASPECTS]
    aspects[ASPECTS.index("editing")] = [0, 0, 6, 0]
    emo = [0.0] * len(EMOTIONS)
    emo[EMOTIONS.index("anger")] = 4
    p = decode([3, 0, -2], emo, [4, -4, -6, 2], aspects)
    assert p["sentiment"] == "negative" and p["score"] < 0
    assert p["emotion"] == "anger"
    assert p["is_question"] and not p["is_suggestion"] and not p["is_spam"] and p["is_toxic"]
    assert p["aspects"] == "editing:neg"
    assert 0.9 < p["conf"]["mood"] < 1 and set(p["conf"]) == {"mood", "emotion", "aspects", *FLAGS}


def test_holdout_is_stable_and_about_5_percent():
    ids = [f"c{i}" for i in range(20000)]
    share = sum(map(in_holdout, ids)) / len(ids)
    assert 0.04 < share < 0.06
    assert [in_holdout(i) for i in ids[:50]] == [in_holdout(i) for i in ids[:50]]


def test_threshold_finds_confident_slice():
    # High-confidence answers are right, low-confidence ones are a coin flip.
    conf = [0.99 - i * 0.001 for i in range(400)] + [0.5] * 400
    ok = [True] * 400 + [i % 2 == 0 for i in range(400)]
    r = threshold_for(conf, ok, target=0.9)
    assert r["threshold"] is not None and r["threshold"] >= 0.5
    assert 0.5 <= r["coverage"] <= 1 and r["agreement"] >= 0.9
    assert threshold_for([0.6] * 100, [False] * 100)["threshold"] is None


def test_macro_f1_and_evaluate_shapes():
    assert macro_f1([0, 1, 2], [0, 1, 2], 3) == 1.0
    rows = [{"sentiment": MOODS[i % 3], "emotion": "joy", "is_question": i % 2 == 0, "aspects": None} for i in range(60)]
    preds = [decode([1 if i % 3 == 0 else 0, 1 if i % 3 == 1 else 0, 1 if i % 3 == 2 else 0],
                    [1 if e == "joy" else 0 for e in EMOTIONS], [2 if i % 2 == 0 else -2, -3, -3, -3],
                    [[3, 0, 0, 0] for _ in ASPECTS]) for i in range(60)]
    res = evaluate(preds, rows)
    assert res["mood"]["accuracy"] == 1.0 and res["emotion"]["accuracy"] == 1.0
    assert res["question"]["f1"] == 1.0 and res["aspects"]["exact_match"] == 1.0


def test_new_model_only_replaces_when_not_worse():
    from ytanalytics.reader import should_replace

    new = {"trained": True, "tasks": {"mood": {"macro_f1": 0.80}}}
    assert should_replace(new, None)[0]
    assert should_replace(new, {"tasks": {"mood": {"macro_f1": 0.80}}})[0]  # a tie keeps the newer one
    assert not should_replace(new, {"tasks": {"mood": {"macro_f1": 0.805}}})[0]  # slightly worse never takes over
    assert not should_replace(new, {"tasks": {"mood": {"macro_f1": 0.85}}})[0]
    assert not should_replace({"trained": False, "reason": "x"}, None)[0]


def test_archive_reader_rows_split_full_and_partial():
    from datetime import datetime

    from ytanalytics.archive_ai import reader_rows

    def pred(mood_conf):
        return {"sentiment": "positive", "score": 0.8, "emotion": "joy", "is_question": False, "is_suggestion": False,
                "is_spam": False, "is_toxic": False, "aspects": "host:pos",
                "conf": {"mood": mood_conf, "emotion": 0.9, "question": 0.99, "suggestion": 0.99, "spam": 0.99,
                         "toxic": 0.99, "aspects": 0.5}}

    th = {"mood": 0.8, "emotion": 0.6, "question": 0.9, "suggestion": 0.9, "spam": 0.9, "toxic": 0.9, "aspects": 0.9}

    def trusted(p):
        out = {}
        for task, field in [("mood", "sentiment"), ("emotion", "emotion"), ("aspects", "aspects"), ("question", "is_question"),
                            ("suggestion", "is_suggestion"), ("spam", "is_spam"), ("toxic", "is_toxic")]:
            if p["conf"][task] >= th[task]:
                out[field] = p[field]
                if task == "mood":
                    out["score"] = p["score"]
        return out

    now = datetime(2026, 11, 22)
    rows, full = reader_rows(["a", "b"], [pred(0.95), pred(0.5)], trusted, now)
    assert full == 1
    a, b = rows
    assert a["ai_model"] == "local/pulse-reader" and a["ai_at"] == now and a["sentiment"] == "positive"
    assert "aspects" not in a and "score" not in a and a["sentiment_source"] == "reader"
    assert b == {"id": "b", "analyzer": "pulse-reader"}  # untrusted mood: only marked as seen


def test_per_task_bar_picked_from_curve():
    from ytanalytics.reader import pick_threshold, task_targets

    task = {"threshold": None, "curve": {"0.95": {"threshold": None}, "0.9": {"threshold": None},
                                         "0.85": {"threshold": 0.7}, "0.8": {"threshold": 0.5}}}
    assert pick_threshold(task, 0.8) == 0.5 and pick_threshold(task, 0.85) == 0.7 and pick_threshold(task, 0.9) is None
    assert pick_threshold({"threshold": 0.6}, 0.8) == 0.6  # older metrics without a curve
    assert task_targets({"READER_TARGETS": "emotion=0.75"}) == {"emotion": 0.75}


def test_rare_flags_must_beat_always_no():
    from ytanalytics.reader import FLAGS, decode, evaluate

    # 2% spam; the model calls 5% of comments spam: 95% agreement, worse than always "no" (98%).
    rows = [{"sentiment": "neutral", "emotion": "joy", "is_spam": i < 4, "aspects": None} for i in range(200)]
    preds = []
    for i in range(200):
        spam_logit = 3.0 if i < 10 else -0.2  # flags 10 (4 right, 6 wrong); the rest barely "no"
        preds.append(decode([0, 2, 0], [1 if e == "joy" else 0 for e in EMOTIONS], [-3, -3, spam_logit, -3], [[3, 0, 0, 0] for _ in ASPECTS]))
    res = evaluate(preds, rows)
    assert res["spam"]["floor"] >= 0.98
    assert res["spam"]["threshold"] is None or res["spam"]["agreement"] >= res["spam"]["floor"]
    assert set(FLAGS) <= set(res)


def test_reader_runs_alongside_the_basic_model_and_is_checked_live():
    from datetime import datetime, timedelta

    from sqlalchemy import select

    from ytanalytics.config import Settings
    from ytanalytics.db import Channel, Comment, Video, init_db, make_engine, make_session_factory, utcnow
    from ytanalytics.reader import live_check
    from ytanalytics.sentiment import analyze_pending

    eng = make_engine("sqlite://")
    init_db(eng)
    with make_session_factory(eng)() as s:
        s.add(Channel(id="UC1", title="c", active=True))
        s.commit()
        s.add(Video(id="v1", channel_id="UC1", title="v", published_at=datetime(2026, 11, 1)))
        s.commit()
        for i in range(4):
            s.add(Comment(id=f"c{i}", video_id="v1", channel_id="UC1", text=f"text {i}", published_at=utcnow() - timedelta(hours=i)))
        s.commit()

        class Basic:
            name = "basic"

            def __call__(self, texts):
                return [{"neutral": 0.9, "positive": 0.05, "negative": 0.05} for _ in texts]

        class Reader:
            def __call__(self, texts):
                return [{"sentiment": "positive", "score": 0.8, "conf": {"mood": 0.95 if t.endswith(("0", "1")) else 0.4}} for t in texts]

            def trusted(self, p):
                return {"sentiment": p["sentiment"]} if p["conf"]["mood"] >= 0.7 else {}

        analyze_pending(s, Settings.from_env(), classifier=Basic(), reader=Reader(), reader_live=True)
        rows = {c.id: c for c in s.scalars(select(Comment))}
        assert rows["c0"].sentiment == "positive" and rows["c0"].sentiment_source == "reader"  # confident: used
        assert rows["c2"].sentiment == "neutral" and rows["c2"].reader_mood == "positive"  # unsure: recorded only
        assert all(r.reader_conf is not None for r in rows.values())
        # No published reader record in this database: the live check says so instead of failing.
        assert live_check(s)["live"] is False


def test_live_check_pauses_the_reader_when_it_stops_agreeing():
    import json
    from datetime import datetime, timedelta

    from sqlalchemy import text

    from ytanalytics.db import Channel, Comment, Video, init_db, make_engine, make_session_factory, utcnow
    from ytanalytics.reader import live_check
    from ytanalytics.tanglish import ensure_table

    eng = make_engine("sqlite://")
    init_db(eng)
    with make_session_factory(eng)() as s:
        ensure_table(s)
        s.execute(text("insert into local_models (name, trained_at, metrics, payload) values ('pulse-reader', :t, '{}', :p)"),
                  {"t": utcnow(), "p": json.dumps({"url": "x", "sha256": "y", "thresholds": {"mood": 0.7}})})
        s.add(Channel(id="UC1", title="c", active=True))
        s.commit()
        s.add(Video(id="v1", channel_id="UC1", title="v", published_at=datetime(2026, 11, 1)))
        s.commit()
        for i in range(10):  # the cloud AI read them: 9 agree, 1 doesn't
            s.add(Comment(id=f"c{i}", video_id="v1", channel_id="UC1", text="x", published_at=utcnow() - timedelta(days=1),
                          reader_mood="positive", reader_conf=0.9, sentiment="positive" if i < 9 else "negative", sentiment_source="ai"))
        s.commit()
        assert live_check(s, min_n=50)["live"] is True  # too few compared yet: keep checking
        ok = live_check(s, min_n=5)
        assert ok["live"] is True and ok["agreement"] == 0.9
        s.execute(text("update comments set sentiment = 'neutral' where id in ('c0', 'c1')"))
        s.commit()
        bad = live_check(s, min_n=5)
        assert bad["live"] is False and "not used" in bad["reason"]  # 70% < 85%


def test_shadow_records_answers_on_ai_read_comments():
    from datetime import datetime, timedelta

    from ytanalytics.db import Channel, Comment, Video, init_db, make_engine, make_session_factory, utcnow
    from ytanalytics.reader import shadow

    eng = make_engine("sqlite://")
    init_db(eng)
    with make_session_factory(eng)() as s:
        s.add(Channel(id="UC1", title="c", active=True))
        s.commit()
        s.add(Video(id="v1", channel_id="UC1", title="v", published_at=datetime(2026, 11, 1)))
        s.commit()
        s.add(Comment(id="a", video_id="v1", channel_id="UC1", text="super", published_at=utcnow(), sentiment="positive", sentiment_source="ai"))
        s.add(Comment(id="b", video_id="v1", channel_id="UC1", text="old", published_at=utcnow() - timedelta(days=30), sentiment_source="ai"))
        s.commit()
        out = shadow(s, lambda texts: [{"sentiment": "positive", "conf": {"mood": 0.9}} for _ in texts])
        assert out["shadowed"] == 1 and s.get(Comment, "a").reader_mood == "positive" and s.get(Comment, "b").reader_mood is None
