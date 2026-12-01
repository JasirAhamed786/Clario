"""Batch 5: turn idempotency, replay re-upload/race, report ids (offline, fake Mongo)."""

from __future__ import annotations

import inspect
import io
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException, UploadFile

from app.routers import conversation, replay, reports
from tests.fakes import FakeMongo


def _pipeline_out(req_turn, customer_msg, mode):
    return {
        "session_id": "s1", "mode": mode, "turn_index": req_turn,
        "intent_sentiment": {"intent": "refund_status"}, "knowledge": {"results": []},
        "coaching": {"suggested_response": f"reply to {customer_msg}"},
        "escalation": {"risk_level": "low", "escalation_risk": 20},
        "customer_simulation": {"turn_index": req_turn + 1 if mode == "Simulator" else req_turn,
                                "customer_message": customer_msg, "internal_frustration_level": 30},
    }


@pytest.fixture
def env(monkeypatch):
    fake = FakeMongo()
    for mod in (conversation, replay, reports):
        monkeypatch.setattr(mod, "mongo", fake)
    return fake


def _turn(mode, msg, idx):
    return conversation.conversation_turn(conversation.ConversationTurnRequest(
        session_id="s1", mode=mode, product_context="", scenario="", user_message=msg, turn_index=idx))


def test_manual_retry_returns_stored_result_without_rerunning(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Manual"})
    pipe = MagicMock(side_effect=lambda **kw: _pipeline_out(kw["turn_index"], kw["input_message"], "Manual"))
    monkeypatch.setattr(conversation, "run_pipeline", pipe)
    first = _turn("Manual", "refund not received", 0)
    retry = _turn("Manual", "refund not received", 0)
    assert pipe.call_count == 1
    assert retry.coaching == first.coaching
    assert retry.customer_simulation["customer_message"] == "refund not received"
    assert "processing" not in env.messages.docs[0]


def test_retry_with_different_text_is_a_conflict(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Manual"})
    monkeypatch.setattr(conversation, "run_pipeline",
                        lambda **kw: _pipeline_out(kw["turn_index"], kw["input_message"], "Manual"))
    _turn("Manual", "refund not received", 0)
    with pytest.raises(HTTPException) as e:
        _turn("Manual", "something else", 0)
    assert e.value.status_code == 409


def test_turn_being_processed_is_a_conflict(env, monkeypatch):
    from app.utils.timeutil import utcnow

    env.sessions.insert_one({"_id": "s1", "mode": "Manual"})
    env.messages.insert_one({"_id": "m0", "session_id": "s1", "turn_index": 0, "role": "customer",
                             "content": "hello there", "processing": True, "processing_at": utcnow()})
    pipe = MagicMock()
    monkeypatch.setattr(conversation, "run_pipeline", pipe)
    with pytest.raises(HTTPException) as e:
        _turn("Manual", "hello there", 0)
    assert e.value.status_code == 409
    assert pipe.call_count == 0


def test_simulator_retry_returns_the_stored_customer_reply(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Simulator"})
    replies = iter(["first simulated reply", "a DIFFERENT reply that must not be returned"])
    pipe = MagicMock(side_effect=lambda **kw: _pipeline_out(kw["turn_index"], next(replies), "Simulator"))
    monkeypatch.setattr(conversation, "run_pipeline", pipe)
    first = _turn("Simulator", "Hi, how can I help?", 1)
    retry = _turn("Simulator", "Hi, how can I help?", 1)
    assert pipe.call_count == 1
    assert retry.customer_simulation["customer_message"] == "first simulated reply"
    assert first.customer_simulation["customer_message"] == "first simulated reply"
    stored = [d for d in env.messages.docs if d["role"] == "customer"]
    assert [d["content"] for d in stored] == ["first simulated reply"]


def _upload(text):
    return replay.upload_replay_transcript(session_id="s1", file=UploadFile(file=io.BytesIO(text.encode()), filename="t.txt"))


def test_replay_reupload_analyses_the_new_transcript(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Replay"})
    seen = []

    def pipe(**kw):
        history = kw["conversation_history"]
        seen.append([m["content"] for m in history])
        return _pipeline_out(kw["turn_index"], kw["input_message"], "Replay")

    monkeypatch.setattr(replay, "run_pipeline", pipe)
    _upload("Customer: OLD first line\nAgent: old reply\nCustomer: OLD last line about a chargeback")
    for _ in range(3):
        replay.replay_next(session_id="s1")
    _upload("Customer: NEW first line\nAgent: new reply")
    out = replay.replay_next(session_id="s1")
    assert out.content == "NEW first line"
    assert seen[-1] == ["NEW first line"]  # no old (or later) lines in the history
    assert {d["content"] for d in env.messages.docs} == {"NEW first line"}


def test_replay_history_never_includes_later_lines(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Replay"})
    seen = []
    monkeypatch.setattr(replay, "run_pipeline", lambda **kw: seen.append(
        [m["turn_index"] for m in kw["conversation_history"]]) or _pipeline_out(kw["turn_index"], "x", "Replay"))
    _upload("Customer: a\nAgent: b\nCustomer: c")
    # a leftover later message (e.g. from an interrupted run) must not leak in
    env.messages.insert_one({"_id": "late", "session_id": "s1", "turn_index": 5, "role": "customer", "content": "later"})
    replay.replay_next(session_id="s1")
    assert seen[0] == [0]


def test_concurrent_replay_step_is_a_conflict(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Replay"})
    pipe = MagicMock()
    monkeypatch.setattr(replay, "run_pipeline", pipe)
    _upload("Customer: a\nAgent: b")
    # Another request claimed position 0 between our read and our claim.
    monkeypatch.setattr(env.replay_transcripts, "find_one_and_update", lambda *a, **k: None)
    with pytest.raises(HTTPException) as e:
        replay.replay_next(session_id="s1")
    assert e.value.status_code == 409
    assert pipe.call_count == 0


def test_transcript_upload_rejected_for_non_replay_sessions(env):
    env.sessions.insert_one({"_id": "s1", "mode": "Manual"})
    env.messages.insert_one({"_id": "keep", "session_id": "s1", "turn_index": 0, "role": "customer", "content": "x"})
    with pytest.raises(HTTPException):
        _upload("Customer: a")
    assert len(env.messages.docs) == 1  # nothing deleted


def test_replay_upload_is_not_async():
    assert not inspect.iscoroutinefunction(replay.upload_replay_transcript)


def test_generated_report_returns_the_stored_id(env, monkeypatch):
    env.sessions.insert_one({"_id": "s1", "mode": "Manual"})
    env.messages.insert_one({"_id": "m", "session_id": "s1", "turn_index": 0, "role": "customer", "content": "x"})
    monkeypatch.setattr(reports, "run_summary_agent", lambda **kw: {"interaction_summary": "s",
                                                                   "resolution_quality_score": 80})
    first = reports.generate_report("s1")
    again = reports.generate_report("s1")
    stored = env.reports.docs[0]
    assert first["_id"] == stored["_id"] != "s1"
    assert again["_id"] == first["_id"]
    assert again["created_at"] == first["created_at"]  # regenerating keeps the original creation time
