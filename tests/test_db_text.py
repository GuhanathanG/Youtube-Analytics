from ytanalytics.db import _no_nul


def test_nul_characters_are_dropped_from_text():
    row = {"id": "c1", "text": "semma\x00 video", "like_count": 3, "author_name": None}
    assert _no_nul(row) == {"id": "c1", "text": "semma video", "like_count": 3, "author_name": None}


def test_rows_without_nul_are_untouched():
    row = {"id": "c1", "text": "fine"}
    assert _no_nul(row) is row
