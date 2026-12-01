"""Batch 6: Mongo indexes are created idempotently and never break startup (offline)."""

from __future__ import annotations

from pymongo.errors import OperationFailure

from app.services import mongo as mongo_mod
from app.services.mongo import INDEXES, MongoService
from tests.fakes import FakeCollection


class FakeDB(dict):
    name = "fake_db"

    def __missing__(self, name):
        self[name] = FakeCollection(name)
        return self[name]


def _service(db):
    svc = MongoService()
    svc.client = object()  # connect() becomes a no-op
    svc.db = db
    return svc


def test_index_creation_is_idempotent():
    db = FakeDB()
    svc = _service(db)
    first = svc.ensure_indexes()
    second = svc.ensure_indexes()
    assert len(first) == len(second) == len(INDEXES)
    unique = [o for c, k, o in INDEXES if o.get("unique")]
    assert {o["name"] for o in unique} == {"session_turn_role", "session_id"}


def test_duplicate_rows_fall_back_to_a_non_unique_index():
    class DupMessages(FakeCollection):
        def create_index(self, keys, **kw):
            if kw.get("unique"):
                raise OperationFailure("E11000 duplicate key error", code=11000)
            return super().create_index(keys, **kw)

    db = FakeDB()
    db["messages"] = DupMessages("messages")
    created = _service(db).ensure_indexes()
    assert "idx" in created
    msg_indexes = db["messages"].indexes
    assert any(opts.get("name") == "session_turn_role" and "unique" not in opts for _, opts in msg_indexes)


def test_index_errors_never_raise():
    class Broken(FakeCollection):
        def create_index(self, keys, **kw):
            raise OperationFailure("not authorized", code=13)

    db = FakeDB()
    for name in ("messages", "reports", "sessions"):
        db[name] = Broken(name)
    assert _service(db).ensure_indexes() == []


def test_connect_creates_one_client_under_concurrency(monkeypatch):
    import threading

    made = []

    class Client:
        def __init__(self, uri):
            made.append(uri)

        def get_default_database(self):
            return FakeDB()

    monkeypatch.setattr(mongo_mod, "MongoClient", Client)
    svc = MongoService()
    threads = [threading.Thread(target=svc.connect) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(made) == 1
