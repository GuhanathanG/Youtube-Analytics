from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from ytanalytics.review_snapshot import QUERIES, snapshot


def test_snapshot_never_fails_and_reports_each_part():
    # Postgres-only SQL fails on SQLite: each part must report its own error instead of stopping the snapshot.
    out = snapshot(Session(create_engine("sqlite://")))
    assert set(QUERIES) <= set(out)
    assert all(isinstance(out[k], (list, dict)) for k in QUERIES)
