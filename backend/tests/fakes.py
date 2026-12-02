"""Minimal in-memory stand-ins for the pymongo collections used by the routers."""

from __future__ import annotations

import copy
from typing import Any


def _get(doc: dict, dotted: str) -> Any:
    cur: Any = doc
    for part in dotted.split("."):
        if not isinstance(cur, dict):
            return None
        cur = cur.get(part)
    return cur


def _matches(doc: dict, query: dict) -> bool:
    for key, cond in query.items():
        if key == "$or":
            if not any(_matches(doc, q) for q in cond):
                return False
            continue
        val = _get(doc, key)
        if isinstance(cond, dict) and any(k.startswith("$") for k in cond):
            for op, arg in cond.items():
                if op == "$in" and val not in arg:
                    return False
                if op == "$exists" and (val is not None) != bool(arg):
                    return False
                if op == "$ne" and val == arg:
                    return False
                if op == "$lte" and not (val is not None and val <= arg):
                    return False
                if op == "$lt" and not (val is not None and val < arg):
                    return False
        elif val != cond:
            return False
    return True


from pymongo.errors import DuplicateKeyError  # noqa: E402  (same class the routers catch)


class FakeCursor(list):
    def sort(self, key, direction=1):
        items = sorted(self, key=lambda d: (_get(d, key) is None, _get(d, key)), reverse=direction == -1)
        return FakeCursor(items)

    def limit(self, n):
        return FakeCursor(self[:n])


class FakeResult:
    def __init__(self, n=0, upserted_id=None):
        self.deleted_count = n
        self.modified_count = n
        self.matched_count = n
        self.upserted_id = upserted_id


class FakeCollection:
    def __init__(self, name: str = "c", unique: list[tuple[str, ...]] | None = None):
        self.name = name
        self.docs: list[dict] = []
        self.unique = unique or []
        self.indexes: list[tuple] = []

    # reads
    def find(self, query: dict | None = None, projection: dict | None = None):
        return FakeCursor(copy.deepcopy(d) for d in self.docs if _matches(d, query or {}))

    def find_one(self, query: dict | None = None, *args, sort=None, **kwargs):
        cur = self.find(query)
        if sort:
            for key, direction in reversed(sort):
                cur = cur.sort(key, direction)
        return cur[0] if cur else None

    def count_documents(self, query: dict) -> int:
        return len(self.find(query))

    def estimated_document_count(self) -> int:
        return len(self.docs)

    # writes
    def _check_unique(self, doc: dict, ignore: dict | None = None):
        for fields in self.unique:
            key = tuple(_get(doc, f) for f in fields)
            for d in self.docs:
                if d is not ignore and tuple(_get(d, f) for f in fields) == key:
                    raise DuplicateKeyError(str(key))

    def insert_one(self, doc: dict):
        self._check_unique(doc)
        self.docs.append(copy.deepcopy(doc))
        return FakeResult(1)

    def _apply(self, doc: dict, update: dict):
        for k, v in (update.get("$set") or {}).items():
            cur: Any = doc
            parts = k.split(".")
            for p in parts[:-1]:
                cur = cur[int(p)] if isinstance(cur, list) else cur.setdefault(p, {})
            if isinstance(cur, list):
                cur[int(parts[-1])] = copy.deepcopy(v)
            else:
                cur[parts[-1]] = copy.deepcopy(v)
        for k, v in (update.get("$inc") or {}).items():
            doc[k] = doc.get(k, 0) + v
        for k in (update.get("$unset") or {}):
            doc.pop(k, None)

    def update_one(self, query: dict, update: dict, upsert: bool = False):
        for d in self.docs:
            if _matches(d, query):
                self._apply(d, update)
                return FakeResult(1)
        if upsert:
            doc = {k: v for k, v in query.items() if not isinstance(v, dict)}
            self._apply(doc, update)
            for k, v in (update.get("$setOnInsert") or {}).items():
                doc[k] = v
            self.docs.append(doc)
            return FakeResult(0, upserted_id=doc.get("_id"))
        return FakeResult(0)

    def find_one_and_update(self, query: dict, update: dict, return_document=None, **kwargs):
        for d in self.docs:
            if _matches(d, query):
                before = copy.deepcopy(d)
                self._apply(d, update)
                return copy.deepcopy(d) if return_document else before
        return None

    def delete_many(self, query: dict):
        keep = [d for d in self.docs if not _matches(d, query)]
        n = len(self.docs) - len(keep)
        self.docs = keep
        return FakeResult(n)

    def create_index(self, keys, **kwargs):
        self.indexes.append((tuple(keys) if isinstance(keys, list) else keys, kwargs))
        return "idx"


class FakeMongo:
    def __init__(self):
        self.sessions = FakeCollection("sessions")
        self.messages = FakeCollection("messages", unique=[("session_id", "turn_index", "role")])
        self.reports = FakeCollection("reports")
        self.knowledge_docs = FakeCollection("knowledge_docs")
        self.replay_transcripts = FakeCollection("replay_transcripts")

    def connect(self):
        return None
