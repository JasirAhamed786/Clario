# Clario — AI E-commerce Support Coaching Copilot
## Technical Project Documentation

**Project:** AI Customer Support Coaching Assistant (e-commerce edition, coaching agents of the fictional marketplace ShopNest)
**Organization:** Vidzai Digital (Infosys Internship Project)
**Author:** Jasir Ahamed M
**Status:** All four milestones complete, followed by the ShopNest e-commerce revamp
**Repository:** https://github.com/JasirAhamed786/Clario

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Problem Statement](#2-problem-statement)
3. [Objectives](#3-objectives)
4. [System Architecture](#4-system-architecture)
5. [Agent Specifications](#5-agent-specifications)
6. [Multi-Agent Pipeline Orchestration](#6-multi-agent-pipeline-orchestration)
7. [Interaction Modes](#7-interaction-modes)
8. [RAG Knowledge Pipeline](#8-rag-knowledge-pipeline)
9. [Data Models](#9-data-models)
10. [API Reference](#10-api-reference)
11. [Frontend Architecture](#11-frontend-architecture)
12. [Milestone-by-Milestone Summary](#12-milestone-by-milestone-summary)
13. [Engineering Decisions & Bug Fixes](#13-engineering-decisions--bug-fixes)
14. [Testing & Validation](#14-testing--validation)
15. [Setup & Deployment](#15-setup--deployment)
16. [Known Limitations & Future Work](#16-known-limitations--future-work)
17. [Conclusion](#17-conclusion)

---

## 1. Introduction

Clario is a full-stack, multi-agent AI platform that coaches customer support agents **during** live text-based interactions rather than after the fact. It was developed as a four-milestone Infosys internship project for Vidzai Digital, moving from architecture design through to a fully working platform with real LLM-backed agents, a persistent React coaching console, post-interaction reporting, and cross-session analytics.

After the four milestones, Clario was revamped into an **e-commerce-only** copilot. It supports exactly one fictional company, **ShopNest**, an Indian multi-category online marketplace that prices everything in INR (₹). There is no general or "any domain" mode: every agent prompt, the knowledge pack, the sample transcripts and the UI are scoped to ShopNest's orders, deliveries, returns, refunds, payments, exchanges, warranties, coupons, accounts, membership and marketplace sellers.

The system supports three interaction modes (Simulator, Manual, Replay), runs a multi-agent AI pipeline on every customer message, and produces structured QA reports and aggregate analytics once sessions conclude.

### 1.1 Domain single source of truth

`backend/app/core/domain.py` defines the whole domain and is exposed read-only at `GET /api/domain`:

| Constant | Contents |
|---|---|
| `DOMAIN_NAME` | `"E-commerce customer support"` |
| `COMPANY_PROFILE` | ShopNest brand, tagline, currency, HQ (fictional), categories, support channels and SLAs, order/ticket ID formats (`SN-XXXXXXX`, `TKT-XXXXXX`), ShopNest Plus membership, delivery, returns, exchanges, refunds, COD, cancellation, damaged/wrong item, warranty, coupon rules, goodwill limits, escalation matrix, mandatory escalation triggers, tone guidelines |
| `INTENTS` | 17 intents: `order_status`, `delivery_delay`, `return_request`, `refund_status`, `exchange`, `damaged_or_wrong_item`, `payment_failed`, `cod_issue`, `cancellation`, `coupon_or_offer`, `account_login`, `product_inquiry`, `warranty`, `seller_complaint`, `membership`, `complaint`, `out_of_scope` |
| `PRODUCT_CATEGORIES` | Electronics, Mobiles & Accessories, Fashion, Home & Kitchen, Beauty & Personal Care, Grocery, Books, Toys |
| `PAYMENT_METHODS` | UPI, Credit card, Debit card, Net banking, ShopNest Wallet, EMI, Cash on Delivery |
| `PERSONAS` | 5 customer personas (first-time buyer, ShopNest Plus member, angry repeat complainer, elderly/less tech-savvy customer, bulk reseller) |
| `SCENARIO_PRESETS` | 10 presets (order delayed, refund not received, wrong size, UPI debited but order failed, COD cancelled by courier, damaged on delivery, coupon not applied, account locked/OTP, return pickup missed twice, defective phone within warranty) |

The module also provides `policy_brief()` (a compact, prompt-ready rendering of the profile used in agent prompts), `scope_line()`, the prompt-injection guard and `wrap_untrusted()`.

**To rebrand:** edit `COMPANY_PROFILE` in `domain.py`, rewrite `knowledge_base/ecommerce/*.md` to match, then re-seed the knowledge base from `backend/` with `python -m scripts.seed_ecommerce_kb --reset` (stop the backend first).

---

## 2. Problem Statement

Customer service representatives handle dozens of support interactions daily, often without access to real-time guidance, relevant knowledge resources, or immediate feedback on response quality. In e-commerce this is sharpened by policy-heavy questions (return windows, refund timelines per payment method, COD rules, goodwill limits, escalation SLAs) where a wrong number damages trust. Training agents through post-call reviews is slow and reactive, failing to improve performance during live interactions where it matters most. Organizations need intelligent systems that coach agents in the moment — improving resolution quality, reducing escalations, and enhancing customer experience continuously.

---

## 3. Objectives

1. Develop a multi-agent real-time coaching pipeline that analyzes each customer message and delivers instant, policy-grounded guidance to the support agent.
2. Build a Customer Simulator Agent that generates realistic, persona- and scenario-based ShopNest customer messages for self-contained simulation without real users.
3. Provide RAG-powered knowledge recommendations — surfacing the relevant ShopNest SOP sections for each conversation turn.
4. Detect escalation risk continuously, applying the ShopNest escalation matrix and mandatory triggers, with reasoning and a recommended tier and action.
5. Generate post-interaction QA reports with a rubric, sentiment journey, resolution quality scoring, and personalized improvement recommendations.

---

## 4. System Architecture

### 4.1 High-Level Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│                         React Frontend (Vite)                       │
│  DomainContext (GET /api/domain) + SessionContext → layout → pages  │
└───────────────────────────┬────────────────────────────────────────┘
                            │ REST (fetch)
┌───────────────────────────▼────────────────────────────────────────┐
│                      FastAPI Backend (main.py)                      │
│  ┌──────────────┐  ┌────────────────────┐  ┌─────────────────────┐ │
│  │   Routers    │→ │   Orchestration    │→ │   Agent Layer       │ │
│  │ (domain,     │  │   pipeline.py      │  │ (6 specialized      │ │
│  │  sessions,   │  │                    │  │  LLM agents)        │ │
│  │  conversation│  └────────────────────┘  └──────────┬──────────┘ │
│  │  replay, ...)│                                     │            │
│  └──────┬───────┘   core/domain.py (ShopNest profile, │            │
│         │           intents, personas, presets)       │            │
│  ┌──────▼─────────┐                        ┌──────────▼──────────┐ │
│  │  MongoDB       │                        │  Groq / Gemini      │ │
│  │  (mongo.py)    │                        │  clients            │ │
│  │  sessions,     │                        │  (llm_client.py)    │ │
│  │  messages,     │                        └─────────────────────┘ │
│  │  reports,      │                        ┌─────────────────────┐ │
│  │  knowledge_docs│                        │  ChromaDB (rag.py)  │ │
│  │  replay_...    │                        │  shared collection, │ │
│  └────────────────┘                        │  ShopNest SOP pack  │ │
│                                            └─────────────────────┘ │
└────────────────────────────────────────────────────────────────────┘
```

### 4.2 Design Principles

- **One domain, one source of truth.** All brand, policy and taxonomy values come from `core/domain.py`, so prompts, the knowledge pack, the UI dropdowns and tests cannot drift apart.
- **Fail-safe agent execution.** Every agent call is wrapped in `_safe_run_agent()`, and every agent also has its own non-LLM fallback, so it never raises. One flaky LLM response never takes down a live coaching session.
- **Provider separation to manage rate limits.** Groq (`openai/gpt-oss-120b`) runs the four per-turn agents — Customer Simulator, Intent & Sentiment, Coaching, and Escalation. Gemini (`gemini-3.5-flash-lite`) runs the Knowledge agent's relevance explanations and the Post-Interaction Summary.
- **Prompt-injection hardening.** Customer and agent text is wrapped in `<<<BEGIN_UNTRUSTED>>>` / `<<<END_UNTRUSTED>>>` delimiters (any `<<<` / `>>>` inside the text is neutralised first), and every system prompt includes a guard telling the model to treat that text strictly as data.
- **Grounded, bounded coaching.** Coaching is grounded in retrieved ShopNest SOP excerpts plus the policy profile, must not invent numbers, and treats the agent as Tier 1 (goodwill up to ₹200).
- **Correctness-ordered execution, not blind parallelism.** Knowledge and Escalation are independent and run concurrently via `ThreadPoolExecutor`; Coaching waits for Knowledge. Where one stage's output is a hard input to another (Simulator → Intent/Sentiment in Simulator mode), they run sequentially — see §13 for why this was a deliberate fix.
- **Persistent, navigation-safe frontend state.** All session state lives in one `SessionContext` above the router, and the active session ID is stored in `sessionStorage`, so an agent can move between pages — or refresh the browser — without losing the active session.

---

## 5. Agent Specifications

Clario implements six specialized agents, each with a single responsibility. All of them are ShopNest-scoped through `scope_line()` / `policy_brief()` and use the injection guard.

### 5.1 Customer Simulator Agent
- **File:** `backend/app/agents/simulator_agent.py`
- **Provider:** Groq (`openai/gpt-oss-120b`, temperature 0.7)
- **Mode:** Simulator mode only
- **Input:** product context (built from category, order value and payment method), scenario preset, persona, the agent's latest message, conversation history, turn index
- **Output:** `customer_message`, `internal_frustration_level` (0–100), `metadata` (tone, language), `turn_index` (assigned as `agent_turn_index + 1`)
- **Purpose:** Role-plays a realistic Indian online shopper (consistent `SN-` order ID, ₹ prices, light Hinglish allowed) with emotional continuity: frustration builds if the agent is vague, dismissive or blames the courier, and eases when the agent is empathetic and quotes exact timelines.

### 5.2 Intent & Sentiment Analysis Agent
- **File:** `backend/app/agents/intent_sentiment_agent.py`
- **Provider:** Groq (`openai/gpt-oss-120b`, temperature 0.1)
- **Input:** the customer's message for the current turn, recent conversation context
- **Output:** `intent` (exactly one of the 17 `INTENTS`; labels outside the taxonomy are normalized), `emotion`, `frustration_score` (0–100), `satisfaction_trend`
- **Fallback:** a keyword heuristic that uses word-boundary matching (so, for example, "explain" no longer matches "plan").
- **Purpose:** Classifies what the customer wants and how they feel; feeds every downstream agent. Anything unrelated to shopping with ShopNest (poems, coding, other companies, chit-chat) is `out_of_scope`.

### 5.3 Knowledge Recommendation Agent
- **File:** `backend/app/agents/knowledge_agent.py`
- **Provider:** ChromaDB retrieval + Gemini (`gemini-3.5-flash-lite`, temperature 0.4) for relevance explanations
- **Trigger:** every intent **except** `out_of_scope`
- **Input:** intent, persona, product context, query text (the customer's message)
- **Output:** up to 3 chunks (similarity ≥ 0.15) with `chunk_text`, `source_document`, `relevance_score` and an AI-generated `why_relevant`, or a "no relevant knowledge found" note
- **Purpose:** RAG retrieval of the relevant ShopNest SOP sections for the current turn. The agent does not write to MongoDB; the routers persist its result on the correct message.

### 5.4 Coaching & Response Suggestion Agent
- **File:** `backend/app/agents/coaching_agent.py`
- **Provider:** Groq (`openai/gpt-oss-120b`, temperature 0.3)
- **Input:** customer message, intent, emotion, frustration score, session context and scenario, top knowledge excerpts
- **Output:** `suggested_response` (plain text, ready to paste), `tone_feedback`, `communication_tips` (3; `coaching_tips` is an alias), `policy_references` (the policy facts used), `knowledge_gap` (missing ShopNest policy topic, or empty), `confidence` (0–1)
- **Rules:** every policy statement must come from the KB excerpts or the policy profile, never invented; if a fact is missing the reply avoids the number and `knowledge_gap` is set. The agent is **Tier 1**: goodwill wallet credit or coupons up to ₹200 only; larger amounts go to Tier 2 (up to ₹1,000) or a supervisor. Out-of-scope messages get a polite redirect back to ShopNest help.
- **Note:** The prompt forbids markdown, and a defensive `_strip_markdown()` regex pass is applied in code as a safety net.

### 5.5 Escalation Risk Monitor Agent
- **File:** `backend/app/agents/escalation_agent.py`
- **Provider:** Groq (`openai/gpt-oss-120b`, temperature 0.2)
- **Trigger:** every turn, regardless of intent
- **Input:** latest customer message, recent customer messages, intent, emotion, frustration score, session context, turn index
- **Output:** `escalation_risk` (**0–100**), `risk_level` (`low` / `medium` / `high`), `reasoning` (≤ 3), `triggers`, `recommended_tier`, `recommended_action`, `alert_triggered` (true when `risk_level == "high"`)
- **ShopNest rules:** applies the escalation matrix **Tier 1 (chat agent) → Tier 2 (senior resolution, 24 h) → Supervisor (48 h) → Grievance Officer (legal/consumer-law, 72 h)** and the mandatory triggers (legal or consumer-forum threats, chargeback mentions, product safety hazards, 3+ contacts on the same issue, orders above ₹25,000 with an unresolved problem), which require risk ≥ 75.
- **Server-side guarantees:** a deterministic keyword floor raises the score when a mandatory trigger appears even if the model misses it, and the server recomputes `risk_level` from the score (≥ 75 high, ≥ 45 medium, else low) instead of trusting the model. A 0–1 answer is rescaled to 0–100.

### 5.6 Post-Interaction Summary Agent
- **File:** `backend/app/agents/summary_agent.py`
- **Provider:** Gemini (`gemini-3.5-flash-lite`, temperature 0.3)
- **Trigger:** on demand, after a session ends (`POST /api/reports/generate/{session_id}`, also offered by the top bar's "Generate report & end")
- **Input:** full conversation transcript, product context, scenario, ShopNest policy profile
- **Output:**
  - `interaction_summary` — 2–3 sentence summary
  - `rubric_scores` — e-commerce QA rubric, each 0–100: `policy_accuracy`, `empathy`, `resolution`, `first_contact_resolution`, `escalation_handling`
  - `resolution_quality_score` — overall 0–100
  - `sentiment_journey` — per customer turn `{turn, customer_sentiment, score, summary}`
  - `coaching_recommendations` — 2–4 concrete points referencing ShopNest policy
  - `escalation_triggers` — phrases/events that agitated the customer or required escalation
  - `knowledge_gaps` — missing or misquoted ShopNest policy topics
- **Fallback:** if the LLM fails or no key is set, the report carries `is_fallback: true` and **no score** (`resolution_quality_score: null`); analytics exclude it.

---

## 6. Multi-Agent Pipeline Orchestration

**File:** `backend/app/orchestration/pipeline.py`, function `run_pipeline()` (plain Python with a `ThreadPoolExecutor`).

Execution order per turn:

1. **Customer Simulator** (Simulator mode only) — generates this turn's customer message *first*.
2. **Intent & Sentiment Analysis** — analyzes that fresh message (Simulator mode) or the externally supplied message (Manual/Replay mode).
3. **Knowledge Recommendation** and **Escalation** — run concurrently. Knowledge runs for every intent except `out_of_scope`.
4. **Coaching** — runs once the Knowledge results are available.
5. Results from all stages are merged into one payload: `{session_id, mode, turn_index, intent_sentiment, knowledge, coaching, escalation, customer_simulation}`.

Every stage is wrapped in `_safe_run_agent()`:

```python
def _safe_run_agent(agent_name, agent_func, **kwargs) -> dict:
    try:
        return agent_func(**kwargs)
    except Exception as e:
        # log, then return a fallback dict instead of raising
        return {"agent": agent_name, "error": str(e), ...}
```

This ensures a single agent failure (timeout, malformed JSON, rate limit) degrades gracefully rather than failing the whole turn. In addition, both LLM clients retry transient failures (Groq 429s; Gemini 429/503/overloaded errors) with exponential backoff (`MAX_RETRIES` = 3, `RETRY_BASE_DELAY` = 2.0 s).

---

## 7. Interaction Modes

| Mode | How it works | Customer message source |
|---|---|---|
| **Simulator** | The agent (a human, practicing) types replies; the Customer Simulator Agent generates the next ShopNest customer message each turn from the persona, scenario preset and history. | Generated live by the Simulator Agent, inside the same pipeline call. |
| **Manual** | The agent pastes in a real customer message received from an actual support channel. | Supplied directly by the user via the UI. |
| **Replay** | A `.txt` transcript (alternating `Customer:` / `Agent:` lines) is chosen with a file picker in the Live Console and stepped through one line at a time. Five ShopNest sample transcripts are provided in `knowledge_base/ecommerce/sample_transcripts/`. | Parsed from the uploaded transcript by `_parse_transcript()` in `replay.py`. |

In Manual and Replay modes, the customer message is already known before the pipeline runs, so it's persisted to MongoDB first and then passed into `run_pipeline()`. In Simulator mode, it doesn't exist until the Simulator Agent generates it *during* the pipeline call — this is why Simulator generation is sequenced before Intent/Sentiment analysis (see §13.1).

**Turn-index convention:** in Simulator mode the opening customer message is turn 0 (saved by `/api/simulator/start`, idempotently), then agent 1 → customer 2 → agent 3 → customer 4…; in Replay mode the turn index is the line's position in the transcript.

---

## 8. RAG Knowledge Pipeline

**Files:** `backend/app/services/rag.py`, `backend/app/services/kb_seed.py`, `backend/scripts/seed_ecommerce_kb.py`

- **ShopNest knowledge pack.** `knowledge_base/ecommerce/` holds 15 ShopNest SOP documents (`01_company_overview_and_support_standards.md` … `15_escalation_matrix_and_complaint_handling.md`) plus a `README.md` with a key-facts table. Every value mirrors `COMPANY_PROFILE`. The README and the `sample_transcripts/` folder are not ingested.
- **Chunking and embedding.** Documents (`.md`, `.txt`, `.pdf`) are split into 380-word windows with 60-word overlap (short documents become one chunk; a short tail is merged into the previous chunk) and embedded locally with `sentence-transformers/all-MiniLM-L6-v2`.
- **Storage.** Chunks go into a **single shared, cosine-distance ChromaDB collection** (`clario_knowledge_base`) with metadata (`source_document`, `chunk_index`, `upload_date`). Re-uploading a file replaces its chunks. Each document is also recorded in the MongoDB `knowledge_docs` collection (source `shopnest_pack` or `upload`).
- **Seeding.** From `backend/` (with the backend stopped, since it holds the Chroma files open): `python -m scripts.seed_ecommerce_kb --reset`. The script prints the database name and the Chroma folder (never the URI or credentials), asks for confirmation (skip with `--yes`), and `--reset` clears **only** the Chroma collection and `knowledge_docs`. On startup the backend auto-seeds the pack if the collection is empty.
- **Uploads.** Extra documents can be added from the Knowledge Base page (`POST /api/knowledge/upload`, 10 MB limit).
- **Retrieval.** The Knowledge Agent queries the collection with the customer's message, keeps the top 3 results above the similarity threshold, and asks Gemini to explain why each is relevant — shown in the Live Console's knowledge panel.
- **Local data.** `backend/chroma_data` and `__pycache__` folders are not tracked in git; the vector store is rebuilt by the seed script or the startup auto-seed.

---

## 9. Data Models

Request/response contracts are Pydantic models defined inside each router, keeping FastAPI's OpenAPI schema accurate for the frontend client in `frontend/src/services/api.ts`. (`backend/app/models/schemas.py` is a legacy doc-only helper and is not used.)

Core MongoDB collections:

- **sessions** — `_id` (uuid), `mode`, `product_context`, `scenario`, `persona`, `product_category`, `order_value`, `payment_method`, `scenario_preset`, `created_at`, `status` (`created` → `completed`), `completed_at`. The four e-commerce fields are optional; sessions created before the revamp simply lack them and still load.
- **messages** — `session_id`, `turn_index`, `role` (`customer` / `agent`), `content`, `created_at`, plus per-turn pipeline outputs (`intent_sentiment_result`, `knowledge_result`, `coaching_result`, `escalation_result`, `frustration_level`), which also back the coaching feed and escalation alerts endpoints.
- **reports** — `session_id`, mode and context fields, `interaction_summary`, `rubric_scores`, `resolution_quality_score`, `sentiment_journey`, `coaching_recommendations`, `escalation_triggers`, `knowledge_gaps`, `is_fallback`, `note`, `total_turns`, `created_at`, `updated_at`
- **knowledge_docs** — `filename`, `upload_date`, `chunk_count`, `source`, optional `persona`
- **replay_transcripts** — `_id` = session_id, parsed `turns`, `position`, `uploaded_at`

---

## 10. API Reference

Endpoints are served under `/api`. Full request/response detail is available via FastAPI's interactive docs at `http://localhost:8000/docs` when running locally.

| Router | Method & Path | Description |
|---|---|---|
| Health | `GET /api/health` | Liveness check: `{status, domain, brand}` |
| Domain | `GET /api/domain` | `COMPANY_PROFILE`, intents and labels, product categories, payment methods, personas, scenario presets and session defaults |
| Sessions | `POST /api/sessions` | Create a session: `mode` plus optional `product_category`, `order_value`, `payment_method`, `scenario_preset`, `persona` (legacy free-text `product_context` / `scenario` still accepted; unknown presets return 400) |
| Sessions | `GET /api/sessions?limit=20` | List the newest sessions |
| Sessions | `GET /api/sessions/{session_id}` | Get one session (pre-revamp sessions included) |
| Sessions | `GET /api/sessions/{session_id}/messages` | Saved messages ordered by turn, used to restore a session |
| Knowledge | `POST /api/knowledge/upload` | Upload + chunk + embed a `.pdf` / `.txt` / `.md` file (10 MB limit; 413 if larger, 400 if empty/unreadable) |
| Knowledge | `GET /api/knowledge/documents` | Every document in the knowledge base (ShopNest pack + uploads) with chunk counts |
| Knowledge | `POST /api/knowledge/query` | Direct RAG query (debugging/testing) |
| Knowledge | `GET /api/knowledge/stats` | Collection name, chunk count, embedding model |
| Knowledge | `POST /api/knowledge/delete-all` | Clear the collection and `knowledge_docs` |
| Simulator | `POST /api/simulator/start` | Generate (or return the existing) opening customer message at turn 0 |
| Simulator | `POST /api/simulator/message` | Legacy single-turn endpoint (the frontend uses `/conversation/turn`) |
| Conversation | `POST /api/conversation/turn` | Main turn endpoint (Simulator or Manual) through the full pipeline |
| Replay | `POST /api/replay/upload` | Upload a `.txt` transcript for a Replay session |
| Replay | `GET /api/replay/status/{session_id}` | Replay progress (`total_turns`, `position`, `done`) |
| Replay | `POST /api/replay/next` | Step to the next transcript line; customer lines run the pipeline |
| Coaching | `GET /api/coaching/feed/{session_id}` | Persisted coaching results for a session's customer messages, newest first |
| Escalation | `GET /api/escalation/alerts?min_level=medium&limit=50` | Persisted medium/high escalation results across sessions, newest first, with score, reasons, recommended action and tier |
| Reports | `POST /api/reports/generate/{session_id}` | Run the Summary Agent, upsert the report, mark the session completed |
| Reports | `GET /api/reports/{session_id}` | Fetch one report |
| Reports | `GET /api/reports` | The 50 most recent reports |
| Analytics | `GET /api/analytics/dashboard` | Totals, average resolution score, intent distribution, frustration/resolution trend, top escalation triggers, knowledge gaps — fallback reports (flagged or legacy) are excluded and counted separately |

There is no streaming/SSE endpoint; all calls are plain REST.

---

## 11. Frontend Architecture

**Stack:** React 18 + TypeScript + Vite + Tailwind CSS + Framer Motion + lucide-react + recharts

**API base URL:** `VITE_API_BASE_URL` (default `http://localhost:8000`). Open the app on `http://localhost:5173` — use `localhost`, not `127.0.0.1`, because the backend's CORS only allows `FRONTEND_ORIGIN`.

### 11.1 State Management
- `frontend/src/context/DomainContext.tsx` loads the ShopNest profile and taxonomy once from `GET /api/domain`; pages use it for dropdowns, labels and the brand name.
- `frontend/src/context/SessionContext.tsx` holds all live session state (messages, latest intent/knowledge/coaching/escalation, escalation history, turn count, replay progress) in a single reducer-driven context above the router:
  - Navigating between pages never loses the active session.
  - The active session ID is persisted in `sessionStorage` and restored (session details plus saved messages) after a page refresh.
  - State resets only when the session is ended.

### 11.2 Design system and layout
- **Design system:** design tokens in `styles.css` / `tailwind.config.js`, light mode plus class-based dark mode (toggle in the top bar), Inter for text and Space Grotesk for display headings.
- **UI kit** (`components/ui`): Button, Card, Badge, Input, Textarea, Select, Skeleton, EmptyState, ErrorState, Meter, StatTile, PageHeader, Tabs, Tooltip, Modal and toasts.
- **Layout** (`components/layout`): a collapsible sidebar with grouped navigation (Workspace: Console, Coaching, Escalations; Insights: Reports, Analytics; Setup: New Session, Knowledge Base) and a top bar showing the active session with an **End session** dialog that offers **"Generate report & end"** (or ending without a report).

### 11.3 Pages
| Page | Route | Purpose |
|---|---|---|
| `Home.tsx` | `/` | Landing/overview with quick actions |
| `SessionConfig.tsx` | `/session` | Choose mode, product category, order value, payment method, scenario preset and persona; starts the session and opens the console (or loads an existing session by ID) |
| `KnowledgeBaseUpload.tsx` | `/knowledge` | Lists the knowledge documents and uploads new ones (drag-and-drop or file picker) |
| `LiveConsole.tsx` | `/console` | The core real-time coaching interface; Replay transcripts are chosen with a file picker here |
| `CoachingFeed.tsx` | `/coaching` | Persisted coaching suggestions for the active session |
| `EscalationAlerts.tsx` | `/escalation` | Medium/high escalation alerts with reasons, tier and recommended action |
| `Reports.tsx` | `/reports` | QA reports, rubric and sentiment journey chart (recharts) |
| `Analytics.tsx` | `/analytics` | Cross-session analytics charts (recharts) |

### 11.4 Live Console Layout
1. **Customer Interaction** — the conversation thread with a turn tracker and the mode-specific input (reply box, pasted customer message, or Replay "Next" stepping)
2. **Intent & Sentiment** — intent, emotion, frustration level, satisfaction trend
3. **Knowledge** — top ShopNest SOP matches with AI relevance notes
4. **Live Coaching** — suggested response, tone feedback, tips, policy references, knowledge gap, confidence, and a "Use this reply" button that fills the reply box without sending it
5. **Escalation** — a risk meter (0–100 with level), an escalation-reasoning card, and a dismissible banner when risk turns medium ("Escalation risk rising") or high ("Escalation recommended") naming the recommended tier

---

## 12. Milestone-by-Milestone Summary

**Milestone 1 (Weeks 1–2):** Architecture design, agent responsibilities, orchestration flow, data models. Session configuration module. Knowledge Base ingestion with chunking, embedding, and ChromaDB indexing.

**Milestone 2 (Weeks 3–4):** Customer Simulator Agent and Intent & Sentiment Analysis Agent (Groq), Knowledge Recommendation Agent (ChromaDB + Gemini), all wired through the first version of the orchestration pipeline.

**Milestone 3 (Weeks 5–6):** Coaching & Response Suggestion Agent and Escalation Risk Monitor Agent, the multi-panel Live Console UI, Manual Mode, and Replay Mode with transcript upload.

**Milestone 4 (Weeks 7–8):** Post-Interaction Summary Agent (Gemini), Performance Analytics Module, end-to-end testing across all three modes and all six agents, and this technical documentation.

**E-commerce revamp (post-milestones):** Clario was re-scoped to e-commerce only, for the fictional marketplace ShopNest: `core/domain.py` as the single source of truth and `GET /api/domain`; rewritten agents (17-intent taxonomy, policy-grounded Tier 1 coaching with policy references and knowledge gaps, ShopNest escalation matrix with keyword floor, QA-rubric summaries); the 15-document ShopNest knowledge pack, 5 Replay transcripts and the seed script with startup auto-seed; injection-hardened prompts; persisted coaching feed and escalation alerts; a redesigned frontend; and an offline pytest suite.

---

## 13. Engineering Decisions & Bug Fixes

This section documents real bugs found and fixed during development — included because diagnosing and explaining these was part of the engineering work, not just writing the original code.

### 13.1 Sentiment-lag race condition (pipeline.py)
**Symptom:** The Live Console's Intent & Sentiment panel displayed emotion/frustration readings that appeared to belong to an earlier customer message than the one currently shown in the chat.

**Root cause:** In Simulator mode, the Customer Simulator Agent and the Intent & Sentiment Agent originally ran **concurrently** via `ThreadPoolExecutor`. Intent/Sentiment read its input from `conversation_history`, which does not yet contain the new customer message the Simulator generates *during that same pipeline call*. The result: Intent/Sentiment always analyzed the previous turn's customer message while the API response paired it with the Simulator's brand-new message — a one-turn lag baked into every response.

**Fix:** Restructured Stage 1 so the Simulator runs first (in Simulator mode), and its output is fed into `customer_message_to_analyze` before Intent & Sentiment runs. Manual/Replay mode was unaffected, since the customer message is already known before the pipeline call begins in those modes.

### 13.2 Turn-index collision (SessionContext.tsx / simulator.py)
**Symptom:** The Post-Interaction Summary Agent occasionally produced a sentiment journey with a duplicate turn number (e.g. two entries both labeled "Turn 5").

**Root cause:** The backend assigns `agent turn_index = N`, `customer turn_index = N + 1`, but the frontend advanced its turn counter by a flat `+1` per round, so the next agent message reused the previous customer message's index. The opening customer message was also never saved.

**Fix:** The opening customer message is now persisted at turn 0, giving the fixed convention customer 0 → agent 1 → customer 2 → …, and the frontend derives the next turn from the backend-assigned / loaded indices instead of blindly incrementing.

### 13.3 Markdown leakage in suggested responses (coaching_agent.py)
**Symptom:** The suggested response occasionally displayed literal `**` characters, because the UI renders `suggested_response` as plain text but the model sometimes returned markdown.

**Fix:** An explicit no-markdown instruction in the Coaching Agent's system prompt, plus a defensive `_strip_markdown()` regex pass in code.

### 13.4 E-commerce revamp hardening
- **Prompt injection:** customer/agent text is delimited with `<<<BEGIN_UNTRUSTED>>>` markers and every prompt carries a guard instruction (§4.2).
- **Escalation scale and level:** risk is 0–100 everywhere; the server recomputes `risk_level`, and a deterministic keyword floor enforces the mandatory triggers (§5.5).
- **Keyword fallbacks:** word-boundary matching replaces substring matching (previously "explain" matched "plan" and was classified as billing).
- **Knowledge retrieval:** now runs for every intent except `out_of_scope` (previously skipped for complaints and cancellations, which need policy too).
- **Gemini resilience:** Gemini calls now retry transient errors with exponential backoff, like Groq.
- **Honest analytics:** fallback summaries are flagged `is_fallback: true` with no score instead of a made-up score of 75; analytics exclude them, including legacy fallback reports identified by their note.
- **Upload limit:** knowledge uploads are capped at 10 MB.
- **Stubs replaced:** the coaching feed and escalation alerts endpoints now read persisted results; the unused SSE stream endpoint was removed.

---

## 14. Testing & Validation

- **Automated (offline) pytest suite** — run from `backend/`:

  ```bash
  pip install -r requirements-dev.txt
  python -m pytest tests
  ```

  `tests/conftest.py` makes every test offline: Groq/Gemini keys are blanked (agents take their fallback paths unless a test patches a client), MongoDB is replaced with in-memory fakes, and ChromaDB / sentence-transformers are stubbed, so no external service, model download or local Chroma data is touched.
  - `tests/test_ecommerce.py` — keyword intent fallback and word-boundary matching, intent normalization, out-of-scope redirect, knowledge retrieval for every intent except `out_of_scope`, the 15-file KB pack chunks cleanly, sample transcripts parse, ShopNest-scoped prompts, `wrap_untrusted` neutralises fake delimiters, consumer-forum threats escalate to high without an LLM, server-side risk-level recomputation, the `/api/domain` endpoint, fallback reports excluded from analytics, and seed `--reset` clearing only knowledge data.
  - `tests/test_milestone4.py` — Summary Agent fallback structure (no score, `is_fallback`), empty history, a mocked real response, and bad LLM output falling back.
  - `tests/test_milestone2.py` — a live, script-style check of the Simulator, Intent and Knowledge agents that needs real MongoDB and API keys; it is excluded from pytest collection.
- **End-to-end manual testing** across all three interaction modes using the ShopNest scenario presets and the five sample transcripts (e.g. stepping through `05_angry_consumer_forum_threat.txt` is a check that escalation risk climbs to high once the consumer-forum threat appears).
- **Report generation and analytics** were validated by generating reports for completed sessions and checking sentiment-journey turn numbers and aggregate figures.

---

## 15. Setup & Deployment

See the [README](../README.md) for full local setup instructions. In brief:

```bash
# Backend (Python 3.12)
cd backend
python -m venv .venv && source .venv/bin/activate   # or .venv\Scripts\activate on Windows
pip install -r requirements.txt
# create backend/.env with MONGODB_URI (required), GROQ_API_KEY, GEMINI_API_KEY,
# CHROMA_PERSIST_DIR=./chroma_data, FRONTEND_ORIGIN=http://localhost:5173
python -m scripts.seed_ecommerce_kb --reset   # optional: the backend also auto-seeds when the collection is empty
uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend
npm install
npm run dev          # http://localhost:5173 ; set VITE_API_BASE_URL if the API is not on http://localhost:8000
```

Without the LLM keys the app still runs; agents use their fallbacks and the startup log says so.

---

## 16. Known Limitations & Future Work

- **Single fictional company.** Clario is intentionally scoped to ShopNest; supporting another brand means editing `COMPANY_PROFILE`, rewriting the knowledge pack and re-seeding, not configuring at runtime.
- **Single-turn coupling in Simulator mode.** Running the Simulator before Intent/Sentiment (§13.1) trades a little parallel latency for correctness.
- **No authentication/multi-tenant support.** The platform assumes a single trusted user (including for `knowledge/delete-all`); agent accounts and session ownership would be needed for a team deployment.
- **PDF/structured report export.** Reports are viewable in-app; exporting a report as a shareable PDF remains a natural next step.
- **Analytics filtering.** The dashboard aggregates across all sessions; filtering by date range, scenario, category or agent would make it more actionable for a team lead.

---

## 17. Conclusion

Clario delivers on all five stated project outcomes for e-commerce support: a real-time multi-agent coaching pipeline, a persona- and scenario-based ShopNest Customer Simulator, RAG-powered recommendations over a ShopNest SOP pack, continuous escalation risk detection grounded in the ShopNest escalation matrix, and structured post-interaction QA reporting with sentiment journeys and resolution scoring. All four milestones and the e-commerce revamp are complete, covered by an offline test suite, and documented above.

---

*Infosys Internship Project*
