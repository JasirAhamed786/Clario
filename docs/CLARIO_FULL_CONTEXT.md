# Clario: Full Project Context

> Briefing for an AI assistant (Claude chat) helping on this project.
> State as of 2026-11-28, branch `feature/ecommerce-revamp` (latest commit `eaaba4a`, not yet merged into `master`).
> Repo: https://github.com/JasirAhamed786/Clario

---

## 1. What Clario is
Clario is an **AI coaching copilot for e-commerce customer-support agents**. It is **e-commerce only** and supports exactly one fictional company, **ShopNest**: an Indian multi-category online marketplace (own inventory plus verified third-party sellers) that prices in **INR (₹)**. There is no general / any-domain mode.

`backend/app/core/domain.py` is the **single source of truth** for the domain, and `GET /api/domain` exposes it:
- `DOMAIN_NAME` ("E-commerce customer support").
- `COMPANY_PROFILE`: brand, tagline, HQ (fictional), categories, support channels and SLAs, ID formats (order `SN-XXXXXXX`, ticket `TKT-XXXXXX`), ShopNest Plus membership, delivery, returns, exchanges, refunds per payment method, debited-but-no-order handling, COD, cancellation, damaged/wrong item, warranty, coupons, goodwill limits (Tier 1 ₹200, Tier 2 ₹1,000, supervisor above), the escalation matrix, mandatory escalation triggers and tone guidelines.
- `INTENTS` (17): order_status, delivery_delay, return_request, refund_status, exchange, damaged_or_wrong_item, payment_failed, cod_issue, cancellation, coupon_or_offer, account_login, product_inquiry, warranty, seller_complaint, membership, complaint, out_of_scope (plus `INTENT_LABELS`).
- `PRODUCT_CATEGORIES` (8), `PAYMENT_METHODS` (7: UPI, credit card, debit card, net banking, ShopNest Wallet, EMI, COD).
- `PERSONAS` (5): first-time buyer, ShopNest Plus member, angry repeat complainer, elderly / less tech-savvy customer, bulk reseller.
- `SCENARIO_PRESETS` (10), each with an id, label, intent, category and description; `DEFAULT_SESSION`.
- Helpers: `policy_brief()` (prompt-ready profile), `scope_line()`, `INJECTION_GUARD`, `wrap_untrusted()`, `describe_session_context()`, `domain_payload()`.

**Rebrand:** edit `COMPANY_PROFILE` in `domain.py`, rewrite `knowledge_base/ecommerce/*.md` to match, then run `python -m scripts.seed_ecommerce_kb --reset` from `backend/` (backend stopped).

The agent holds a support conversation in one of three modes:

| Mode | Who provides the customer side |
|---|---|
| **Simulator** | An LLM role-plays a ShopNest customer (persona, product category / order value / payment method, scenario preset). The human agent replies. |
| **Manual** | The agent pastes real incoming customer messages. |
| **Replay** | A `.txt` transcript (`Customer:` / `Agent:` lines) is chosen with a file picker and stepped through one line at a time. Five ShopNest samples live in `knowledge_base/ecommerce/sample_transcripts/`. |

On every customer message, an agent pipeline runs:

1. **Intent and sentiment**: one of the 17 intents, emotion, frustration 0–100, satisfaction trend.
2. **Knowledge (RAG)**: relevant ShopNest SOP chunks, each with an LLM "why relevant" note (skipped only for `out_of_scope`).
3. **Coaching**: a suggested reply, tone feedback, tips, policy references, a knowledge gap and a confidence score; the agent is coached as Tier 1.
4. **Escalation**: risk 0–100, risk level, reasoning, triggers, recommended tier, recommended action and an alert flag.

At the end of a session, a **summary agent** writes a QA report (rubric scores, overall quality score, sentiment journey, recommendations, escalation triggers, knowledge gaps). An **analytics dashboard** combines all sessions and non-fallback reports.

There is no authentication and no multi-user support. It is a student/portfolio project (milestones M1–M4, followed by the e-commerce revamp).

---

## 2. Tech stack

### Backend (`backend/`)
- **Python 3.12** (it does not install cleanly on 3.13 because of old pins) and **FastAPI 0.115.2** on uvicorn.
- **MongoDB** via pymongo 4.9.2. The connection string must include a database name.
- **ChromaDB 1.0.20**: a local persistent vector store in `backend/chroma_data` (not tracked in git; rebuilt by seeding).
- **sentence-transformers 3.0.1** for local embeddings, using `sentence-transformers/all-MiniLM-L6-v2`.
- **LLMs:**
  - **Groq** (`groq` SDK), model `openai/gpt-oss-120b`: simulator, intent & sentiment, coaching and escalation.
  - **Google Gemini** (`google-genai` SDK), model `gemini-3.5-flash-lite`: knowledge relevance explanations and the post-interaction summary.
- pydantic 2.8.2 / pydantic-settings 2.4.0, pypdf 5.1.0 and python-multipart.
- Dev: `requirements-dev.txt` = `requirements.txt` + pytest.

### Frontend (`frontend/`)
- React 18.3, TypeScript 5.5, Vite 5.4 (port 5173, strictPort), react-router-dom 6.26, Tailwind 3.4 (`darkMode: 'class'`), framer-motion, lucide-react and recharts.
- API base URL from `VITE_API_BASE_URL` (default `http://localhost:8000`; see `frontend/.env.example`).
- There is no test or lint script. Type-check with `npx tsc --noEmit`.

### Other repo content
- `README.md`, `docs/PROJECT_DOCUMENTATION.md` and this file.
- `knowledge_base/ecommerce/`: 15 ShopNest SOP files (`01_company_overview_and_support_standards.md` … `15_escalation_matrix_and_complaint_handling.md`), a `README.md` with a key-facts table (not ingested), and `sample_transcripts/` with 5 Replay transcripts (`01_delayed_order.txt`, `02_refund_not_received.txt`, `03_wrong_item_delivered.txt`, `04_upi_debited_order_failed.txt`, `05_angry_consumer_forum_threat.txt`; not ingested).
- `Clario_Project_Documentation.pdf`, `Clario_Agile_Final_5_Sheets.xlsx`, `Clario_Defect_Tracker.xlsx` and `Clario_Unit_Test_Plan.xlsx` (course deliverables).
- `TODO.md` and the frontend `*_TODO.md` / `MILESTONE3_FRONTEND_LOG.md` files are historical.
- A broken root `.venv` is committed (it was created on another machine) and should be ignored. The real venv is `backend/.venv`, which git ignores. `__pycache__` folders are not tracked.

---

## 3. How to run (Windows, PowerShell)
```powershell
# One-time setup
cd backend
& "$env:APPDATA\uv\python\cpython-3.12-windows-x86_64-none\python.exe" -m venv .venv   # any Python 3.12 works
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\frontend; npm install

# Seed the ShopNest knowledge pack (optional: the backend auto-seeds when the collection is empty).
# Stop the backend first; it holds the Chroma files open.
cd backend; .\.venv\Scripts\Activate.ps1; python -m scripts.seed_ecommerce_kb --reset

# Run. Terminal 1:
cd backend; .\.venv\Scripts\Activate.ps1; python -m uvicorn app.main:app --reload --port 8000
# Terminal 2:
cd frontend; npm run dev
```
- Open **http://localhost:5173**, not 127.0.0.1, because CORS allows only `FRONTEND_ORIGIN`. The frontend calls `VITE_API_BASE_URL` (default `http://localhost:8000`).
- API docs are at http://localhost:8000/docs. Health check: `GET /api/health` → `{status, domain, brand}`.
- `backend/.env` must be in `backend/`, because config reads `.env` from the directory the server starts in. Keys:
  - **Required:** `MONGODB_URI`.
  - **Usually set:** `GROQ_API_KEY`, `GEMINI_API_KEY`, `CHROMA_PERSIST_DIR=./chroma_data`, `FRONTEND_ORIGIN=http://localhost:5173`, `EMBEDDING_MODEL_NAME` and `ANONYMIZED_TELEMETRY`.
  - **Optional overrides (in `core/config.py`):** `CHROMA_COLLECTION_NAME`, `GROQ_SIMULATOR_MODEL`, `GROQ_INTENT_MODEL` (also used by escalation), `GROQ_COACHING_MODEL`, `GEMINI_KNOWLEDGE_MODEL` (also used by the summary), `MAX_RETRIES` (3) and `RETRY_BASE_DELAY` (2.0).
- Without the LLM keys the app runs on agent fallbacks; startup logs a warning per provider.
- The app will not start if MongoDB is unreachable (a startup ping re-raises the error). A failed knowledge auto-seed never blocks startup.
- **Seed script:** `python -m scripts.seed_ecommerce_kb [--reset] [--yes]`. It prints the database name, Chroma folder, collection and pack size (never the URI or credentials), asks for confirmation unless `--yes`, and `--reset` clears **only** the Chroma collection and the `knowledge_docs` collection.
- **Tests:** `cd backend; pip install -r requirements-dev.txt; python -m pytest tests` (offline; see §4.8).

---

## 4. Backend structure (`backend/app/`)
```
main.py                  FastAPI app, CORS, /api/health, startup (Mongo ping, provider log, KB auto-seed), router mounting
core/config.py           pydantic-settings Settings (env vars above)
core/domain.py           ShopNest domain: COMPANY_PROFILE, INTENTS, categories, payment methods, personas, presets, prompt helpers
models/schemas.py        doc-only schema helper functions (UNUSED)
utils/llm_client.py      GroqClient / GeminiClient wrappers, retry with backoff, JSON parsing
services/mongo.py        Mongo singleton: sessions, messages, reports, knowledge_docs, replay_transcripts
services/rag.py          RAGService: extract text, chunk, embed, Chroma store/query/delete
services/kb_seed.py      Seeds knowledge_base/ecommerce/*.md (except README); reset; seed_if_empty for startup
agents/                  simulator, intent_sentiment, knowledge, coaching, escalation, summary
orchestration/pipeline.py  run_pipeline(): orders and combines the agents
routers/                 domain, sessions, knowledge, simulator, conversation, replay, coaching,
                         escalation, reports, analytics
scripts/seed_ecommerce_kb.py   CLI seeder (run as python -m scripts.seed_ecommerce_kb)
tests/                   conftest.py (offline harness), test_ecommerce.py, test_milestone4.py,
                         test_milestone2.py (live script, excluded from pytest)
debug_test.py, debug_inspect_db.py   manual debugging scripts
```

### 4.1 LLM client (`utils/llm_client.py`)
- **`llm.generate_json(agent=..., ...)`** (the `LLMRouter`) is what agents call. Each agent's provider comes from `AGENT_PROVIDER_<AGENT>` (`groq` | `gemini`) with per-provider model settings. Defaults: simulator and coaching → Groq; merged intent+escalation, knowledge explanations and summary → Gemini. It **never raises**; on failure it returns `{"error": ...}` and the agent falls back.
- **Failover:** on a 429 / quota / overload error the same call is retried once on the other provider straight away, and the limited provider cools down for its `retry-after` (else 20 s). If every provider is limited, the primary is retried with the capped backoff. Other errors do not fail over.
- **One retry layer:** SDK retries are disabled (Groq `max_retries=0`); `_retry_with_backoff` honours `retry-after` and caps the total wait at `LLM_MAX_RETRY_WAIT_S` (10 s).
- **Reasoning:** gpt-oss on Groq gets `reasoning_effort` per agent (`REASONING_EFFORT_*`, low by default; medium for high-risk coaching). On Gemini, effort maps to a thinking budget (low 0, medium 1024, high 4096) added on top of the answer's cap; "lite" models get no thinking config. Output caps per agent: `MAX_TOKENS_*`. Groq `json_validate_failed` (output cut off) is retried once with low effort.
- **Gemini** uses JSON response mode and a real `system_instruction`. Its free tier is limited to 15 requests/min **per model** (the 429 body names the quota; it is logged).
- SDK clients are created once and reused. Every call is logged in one line (`[llm] provider model agent=... seconds in/out (reasoning) tpm_remaining`) and reported to `CALL_HOOKS` (used by the profiler and tests).
- `_parse_json_response` strips code fences, tries a JSON parse, then falls back to a regex `{...}` match.

### 4.2 Agents (every agent has a non-LLM fallback and never raises)

All prompts are ShopNest-scoped (`scope_line()`, and `policy_brief()` where policy matters) and **injection-hardened**: customer/agent text is wrapped by `wrap_untrusted()` in `<<<BEGIN_UNTRUSTED>>>` / `<<<END_UNTRUSTED>>>` (any `<<<`/`>>>` inside is neutralised), and `INJECTION_GUARD` tells the model to treat it strictly as data.

| Agent | Provider / temp | Inputs | Output |
|---|---|---|---|
| `simulator_agent.run_simulator_agent` | Groq, 0.7 | persona, product_context, scenario, user_agent_message, history (last 6), turn_index | `{customer_message, internal_frustration_level, turn_index: turn_index+1, metadata{tone,language}}` |
| `intent_escalation_agent` (used by the pipeline) | router (Gemini by default), 0.1 | latest customer message + last 6 messages, product_context | `{"intent_sentiment": <intent shape>, "escalation": <escalation shape>}` from ONE call; validation shared with the two agents below; their heuristics are the fallback |
| `intent_sentiment_agent` (standalone; helpers reused) | Groq, 0.1 | customer message and last 3 messages | `{intent (one of the 17, normalized), emotion, frustration_score 0-100, satisfaction_trend}`; falls back to a word-boundary keyword heuristic |
| `knowledge_agent` | Chroma top 3 (similarity ≥0.15), **no LLM** | query text (the customer message), intent | `{agent, turn_index, results:[{chunk_text, source_document, relevance_score, why_relevant, why_relevant_source:"rule"}]}`, or `note:"no relevant knowledge found"`. `why_relevant` = chunk topic + best-matching sentence; an LLM explanation is fetched only when a card is expanded (`GET /api/knowledge/explain`, cached on the message) |
| `coaching_agent` | router (Groq by default), 0.3 | message, intent, emotion, frustration, risk level, session context, scenario, top 2 KB excerpts (~700 chars around the relevant fact), last 6 messages | `{suggested_response, tone_feedback, communication_tips[3], coaching_tips (alias), policy_references[≤4], knowledge_gap, confidence}`; the system prompt carries only the policy sections the intent needs |
| `escalation_agent` (standalone; helpers reused) | Groq (`GROQ_INTENT_MODEL`), 0.2 | latest + last 4 customer messages, intent, emotion, frustration, product_context, turn_index | `{escalation_risk 0-100, risk_level, reasoning[≤3], triggers[], recommended_tier, recommended_action, alert_triggered}` |
| `summary_agent` | Gemini, 0.3 | full transcript, product_context, scenario | `{interaction_summary, rubric_scores{}, resolution_quality_score, sentiment_journey[], coaching_recommendations, escalation_triggers, knowledge_gaps, is_fallback, generated_at}` |

More detail:
- **Simulator:** role-plays an Indian online shopper with a consistent `SN-` order ID, ₹ prices and light Hinglish. Frustration baseline is the frustration from the **most recent message that has one** (default 35), plus a keyword-based adjustment of -15 to +25 based on the agent's message.
- **Intent:** LLM labels outside the taxonomy are normalized; non-shopping requests (poems, code, other companies) are `out_of_scope`. Keyword fallbacks use word boundaries (so "explain" no longer matches "plan").
- **Knowledge:** does **not** write to Mongo. The routers save its result on the correct message.
- **Coaching:** grounded in KB excerpts and the policy profile; must not invent numbers; if a fact is missing it avoids the number and sets `knowledge_gap`. The agent is **Tier 1**: goodwill credit/coupon up to ₹200; larger amounts go to Tier 2 (≤ ₹1,000) or a supervisor. Out-of-scope messages get a friendly redirect. `_strip_markdown` cleans the reply.
- **Escalation:** applies the ShopNest matrix (Tier 1 → Tier 2, 24 h → Supervisor, 48 h → Grievance Officer, 72 h) and mandatory triggers (legal / consumer-forum threats, chargebacks, product safety hazards, 3+ contacts on the same issue, orders above ₹25,000 unresolved) which require risk ≥ 75. A deterministic keyword floor (`keyword_triggers`) raises the score and adds the trigger even if the model misses it. A 0–1 answer is rescaled. The server **recomputes** `risk_level`: ≥ 75 high, ≥ 45 medium, else low; `alert_triggered` = high.
- **Summary:** QA rubric keys `policy_accuracy`, `empathy`, `resolution`, `first_contact_resolution`, `escalation_handling` (each 0–100). On LLM error / missing key it returns a **fallback** with `is_fallback: true` and **no score** (`resolution_quality_score: null`), which analytics exclude.

### 4.3 Pipeline (`orchestration/pipeline.py`, `run_pipeline`)
Plain Python. The steps for one customer message:

1. The message to analyse is the latest customer message in the history, or the input message if there is none.
2. **Simulator mode only:** the simulator generates the new customer reply, which then becomes the message to analyse.
3. **Fast path** (`orchestration/fast_path.py`): trivial messages ("ok", "thanks", "hi", emoji) make **zero LLM calls**; the previous turn's intent, knowledge and escalation are reused (keyword floor re-applied) and a templated reply is returned, all with the usual shapes plus `source:"rule"`. Only when the message is made entirely of trivial phrases (no digits, order IDs or domain/complaint words), the previous agent message was not a question, and the previous turn's risk was low. In Manual mode the agent's replies are not stored, so "ok"/"yes"/👍 mid-conversation always run the full pipeline. `FAST_PATH_ENABLED` turns it off.
4. **Intent + escalation in ONE LLM call** (skipped, with rule-based results, if there is no customer text).
5. In Manual or Replay mode, the input message is copied into `customer_simulation.customer_message`, and frustration is taken from the intent result.
6. Knowledge retrieval runs for **every intent except `out_of_scope`** (no LLM call), then **Coaching** runs with the knowledge results and the escalation level (high risk → more reasoning).
7. It returns `{session_id, mode, turn_index, intent_sentiment, knowledge, coaching, escalation, customer_simulation}`.

`_safe_run_agent` wraps each agent and returns an error dict instead of raising. A normal turn makes 2 LLM calls (3 in Simulator mode); measured ~2.5–6 s at a human pace (see `docs/audit/`).

### 4.4 RAG (`services/rag.py`) and seeding (`services/kb_seed.py`)
- A single shared cosine-distance collection, `clario_knowledge_base`. Embeddings are computed locally and passed to Chroma.
- Text extraction: `.txt` and `.md` are read as UTF-8; PDFs go through pypdf.
- `chunk_text`:
  - Splits into 380-word windows with a 60-word overlap.
  - A document of 380 words or fewer becomes **one chunk**.
  - A short tail window (under 80 words) is **merged into the previous chunk**.
  - Empty text returns `[]`.
- `store_in_chroma` first **deletes existing chunks with the same `source_document`**, so a re-upload replaces them. Chunk IDs are `{filename}_chunk_{i}_{timestamp}`, and metadata is `{source_document, chunk_index, upload_date}`.
- `query` returns `similarity = 1 - distance`.
- `kb_seed.seed()` ingests every `knowledge_base/ecommerce/*.md` except `README.md` and upserts a `knowledge_docs` record per file with `source: "shopnest_pack"` (uploads use `source: "upload"`). `reset_knowledge()` clears only the Chroma collection and `knowledge_docs`. `seed_if_empty()` runs at startup when the collection has 0 chunks.

### 4.5 MongoDB collections
| Collection | Fields |
|---|---|
| `sessions` | `_id` (uuid), mode, product_context, scenario, persona, product_category, order_value, payment_method, scenario_preset, created_at, status ("created" → "completed"), completed_at |
| `messages` | `_id`, session_id, turn_index, role ("agent"/"customer"), content, created_at, intent_sentiment_result, knowledge_result, coaching_result, escalation_result, frustration_level |
| `reports` | `_id` (uuid), session_id, mode, context fields, persona, all summary fields incl. rubric_scores, is_fallback, note, total_turns, created_at, updated_at |
| `knowledge_docs` | `_id`, filename (one record per filename), upload_date, chunk_count, source, persona |
| `replay_transcripts` | `_id` = session_id, turns[{role, content}], position, uploaded_at |

Session notes: on create, `product_context` is built as "ShopNest {category} order worth ₹{value}, paid via {method}" unless legacy free text is sent; `scenario` stores the preset label; a persona id is stored as its label. Missing fields fall back to `DEFAULT_SESSION`. Old (pre-revamp, general-domain) sessions lack the four e-commerce fields and still load.

Indexes are created idempotently at startup (`mongo.ensure_indexes()`): `messages(session_id, turn_index, role)` **unique** (created non-unique, with a log line, if legacy duplicate rows exist), `messages(role, escalation_result.risk_level, created_at)` for alerts, `reports(session_id)` unique, `reports(created_at)`, `sessions(created_at)`.

Turn requests are idempotent: `/conversation/turn` claims the turn's message atomically; a retry of a processed turn returns the stored result (no LLM calls), and a different message for an existing turn, or a turn still being processed, returns 409. Uploading a replay transcript clears that session's previous messages, and `/replay/next` claims each line atomically.

### 4.6 Turn-index convention (unchanged)
- **Simulator:**
  - The opening customer message is **turn 0**. `/simulator/start` saves it and is idempotent: if turn 0 already exists, it returns that message.
  - After that, the agent message is turn **N** and the simulated customer reply is **N+1**. So the order is customer 0 → agent 1 → customer 2 → agent 3 → customer 4.
- **Manual:** each pasted customer message is saved as role `customer` at the current turn.
- **Replay:** `turn_index` equals the line's position in the transcript.
- **Frontend:** the next turn is (highest loaded `turnIndex`) + 1, or 0 for an empty session.
- Sessions created before the turn-ordering fix (commit `7c90e6a`) have the old layout: the first agent message is at turn 0 and the opening customer message was never saved.

### 4.7 API endpoints (all prefixed `/api`)

| Method and path | Purpose |
|---|---|
| GET `/health` | Liveness check: `{status, domain, brand}` |
| GET `/` (no prefix) | App info |
| GET `/domain` | `{domain_name, company_profile, intents, intent_labels, product_categories, payment_methods, personas, scenario_presets, defaults}` |
| POST `/sessions` | Create a session `{mode, product_category?, order_value?, payment_method?, scenario_preset?, persona?, product_context?, scenario?}` → `{session_id}`. Legacy `product_context`/`scenario` still accepted; unknown `scenario_preset` → 400 |
| GET `/sessions?limit=20` | List the newest sessions (includes the e-commerce fields, null for old sessions) |
| GET `/sessions/{id}` | Session details (404 if missing) |
| GET `/sessions/{id}/messages` | Saved messages `[{role, content, turn_index}]` sorted by turn |
| POST `/knowledge/upload` | multipart `file` (pdf/txt/md, **10 MB limit** → 413) plus optional `persona` → `{filename, chunk_count, total_chunks_in_collection, chroma_collection_id}`. 400 for an empty or unreadable file |
| GET `/knowledge/documents` | `{documents:[{filename, chunk_count, upload_date, source}], total_chunks_in_collection}` (ShopNest pack + uploads) |
| POST `/knowledge/query` | `{query, top_k=3, filter_source_document?, filter_category?}`. `filter_category` never matches, because no category metadata is stored |
| GET `/knowledge/stats` | Collection name, chunk count and model |
| POST `/knowledge/delete-all` | Wipes the collection and knowledge_docs. **No auth** |
| POST `/simulator/start` | Generates or returns the opening customer message (turn 0) → `{session_id, thread_id, messages:[...]}` |
| POST `/simulator/message` | Legacy endpoint the frontend doesn't use. Saves the agent message, runs the pipeline and saves the customer reply |
| POST `/conversation/turn` | **Main turn endpoint.** `{session_id, mode, product_context, scenario, persona?, user_message, turn_index}` → the full pipeline output |
| POST `/replay/upload` | multipart `session_id` plus a `.txt` transcript → `{total_turns, position:0}` |
| GET `/replay/status/{id}` | `{total_turns, position, done}` |
| POST `/replay/next` | form `session_id` → the next line plus pipeline results (customer lines only) |
| GET `/coaching/feed/{id}` | **Reads persisted results:** `{session_id, items:[{turn_index, customer_message, intent, coaching}]}` from customer messages, newest first |
| GET `/escalation/alerts?min_level=medium&limit=50` | **Reads persisted results:** `{alerts:[{session_id, turn_index, risk, score, reasons, recommended_action, recommended_tier, customer_message}]}` for medium/high (or high only) customer messages across sessions, newest first (limit capped at 200) |
| POST `/reports/generate/{id}` | Runs the summary agent, upserts the report (incl. rubric_scores, is_fallback) and marks the session completed |
| GET `/reports/{id}` / GET `/reports` | One report / the 50 most recent |
| GET `/analytics/dashboard` | `{summary{total_sessions, completed_reports, fallback_reports_excluded, total_messages, avg_resolution_score}, intent_distribution, frustration_trend, top_escalation_triggers, top_escalation_trigger_counts, identified_knowledge_gaps}` |

There is **no SSE / streaming endpoint** (the old `/simulator/stream` was removed).

`/conversation/turn` in detail:
1. The stored session config overrides the request body.
2. The incoming message is saved idempotently by (session, turn, role). In Simulator mode it's saved as `agent`; in Manual or Replay as `customer`.
3. The full history is loaded and the pipeline runs.
4. **Manual/Replay:** all results are attached to that customer message.
5. **Simulator:** the simulated customer message is saved at N+1 with all results, and the intent, coaching and escalation results are also attached to the agent message.

Analytics details: reports are read in `created_at` order; fallback reports (`is_fallback: true`, or legacy ones whose note is "Generated via heuristic analysis due to API fallback.") are excluded from every report-derived metric; intent distribution counts customer messages only (top 8, labelled via `INTENT_LABELS`); the trend uses the last 10 real reports; "top" lists are frequency-ranked (`most_common(6)`).

### 4.8 Tests (`backend/tests/`)
- Run: `cd backend; pip install -r requirements-dev.txt; python -m pytest tests`.
- `conftest.py` makes everything **offline**: blank Groq/Gemini keys (agents take fallback paths unless a test patches a client), an unroutable dummy `MONGODB_URI` with in-memory fake collections, and stubbed `chromadb` / `sentence_transformers` (no model download, no access to `backend/chroma_data`).
- `test_ecommerce.py`: keyword intents, word-boundary matching, intent normalization, out-of-scope redirect, knowledge for every intent except out_of_scope, the 15-file KB pack chunks cleanly, sample transcripts parse, ShopNest-scoped prompts, `wrap_untrusted`, consumer-forum threat → high without an LLM, server-side level recomputation, `/api/domain`, fallback reports excluded from analytics, seed `--reset` only clears knowledge data.
- `test_milestone4.py`: summary agent fallback structure, empty history, mocked real response, bad LLM output falling back.
- `test_milestone2.py`: live script needing real Mongo and API keys; listed in `collect_ignore`, so pytest skips it.

---

## 5. Frontend structure (`frontend/src/`)
```
main.tsx            StrictMode, BrowserRouter, App
App.tsx             ToastProvider > DomainProvider > SessionProvider; Sidebar + TopBar + animated routes;
                    Reports and Analytics are lazy-loaded (recharts)
context/DomainContext.tsx    loads GET /api/domain once (useDomain, useBrand)
context/SessionContext.tsx   global useReducer state, all session actions, sessionStorage restore
services/api.ts     API client: API_BASE = VITE_API_BASE_URL ?? http://localhost:8000; request() with
                    AbortController timeouts (60 s default, 120 s for Simulator turns) and real error details
lib/theme.ts        class-based dark mode toggle (choice kept in localStorage)
lib/format.ts       formatting helpers
components/ui/      UI kit: Button, Card, CardHeader, Badge, Input, Textarea, Select, Skeleton, EmptyState,
                    ErrorState, Meter, StatTile, PageHeader, Tabs, Tooltip, Modal, ToastProvider/useToast
components/layout/  Sidebar.tsx (collapsible, grouped nav), TopBar.tsx (active session, End session, theme toggle)
pages/              Home, SessionConfig, KnowledgeBaseUpload, LiveConsole, CoachingFeed,
                    EscalationAlerts, Reports, Analytics
styles.css, tailwind.config.js   design tokens, light + dark themes, Inter (text) / Space Grotesk (display)
```

### Routes
| Route | Page | Notes |
|---|---|---|
| `/` | Home | Landing / overview with quick actions |
| `/session` | SessionConfig | Mode, product category, order value, payment method, scenario preset and persona (options from `/api/domain`). Starting a session makes it active and opens `/console`; can also load an existing session by ID |
| `/knowledge` | KnowledgeBaseUpload | Lists knowledge documents; drag-and-drop or file-picker upload of pdf/txt/md (the only drag-drop in the app) |
| `/console` | LiveConsole | Main working page; Replay transcripts are chosen with a file picker (`.txt`) |
| `/coaching` | CoachingFeed | Uses `GET /api/coaching/feed/{id}` for the active session |
| `/escalation` | EscalationAlerts | Uses `GET /api/escalation/alerts` |
| `/reports` | Reports | Report list, rubric, sentiment journey line chart |
| `/analytics` | Analytics | Cross-session charts (recharts) |
| `*` | → `/` | Redirect |

Sidebar groups: Workspace (Console, Coaching, Escalations), Insights (Reports, Analytics), Setup (New Session, Knowledge Base). The collapsed state is kept in localStorage.

### State (`SessionContext.tsx`)
- **State fields:** sessionId, threadId, sessionMode, session config (product context, scenario, persona and the e-commerce fields), isSessionActive, messages[], latest intent/sentiment, knowledge, coaching and escalation, escalationHistory, turnStatus, turnCount, and the replay counters (total, position, done).
- **Actions:** `SESSION_STARTED`, `RESTORE_START`, `RESTORE_DONE`, `AGENT_MESSAGE_SENT` (optimistic), `TURN_PENDING`, `TURN_SUCCESS`, `TURN_ERROR`, `MANUAL_TURN_SUCCESS`, `REPLAY_LOADED`, `REPLAY_STEP_SUCCESS`, `REPLAY_ERROR`, `SESSION_ENDED`.
- **Functions:**
  - `startSession`: creates the session (with the e-commerce fields), plus `startSimulator` in Simulator mode.
  - `submitTurn`: Simulator mode, with a 120 s timeout.
  - `submitManualMessage`.
  - `uploadReplayTranscript` and `advanceReplay`.
  - `loadExistingSession`: fetches the session and its saved messages. It calls `startSimulator` only if a Simulator session has no messages.
  - `endSession`: clears local state and the stored session ID.
- **Persistence:** the active session ID is stored in `sessionStorage` (`clario-active-session`, guarded with try/catch) and restored on refresh via `loadExistingSession`.
- `mapCoaching` drops `communication_tips` when it duplicates `coaching_tips`. `mapEscalation` normalises the escalation result.

### User workflows
1. The ShopNest knowledge pack is seeded automatically; optionally upload extra docs on `/knowledge`.
2. On `/session`, choose mode, category, order value, payment method, scenario preset and persona, then start (or load an existing session by ID).
3. Converse on `/console`:
   - **Simulator:** type replies; customer replies come back with analysis.
   - **Manual:** paste customer messages.
   - **Replay:** pick a transcript file (e.g. from `knowledge_base/ecommerce/sample_transcripts/`), then step with "Next line".
4. Panels show the chat, intent/sentiment, knowledge results, coaching ("Use this reply" fills the input box; policy references and "Verify before quoting" knowledge gaps are shown), an escalation risk meter and reasoning, and a dismissible banner when risk is medium/high (naming the recommended tier). `/coaching` and `/escalation` show persisted results in more detail.
5. End the session from the top bar: "Generate report & end" (or end without a report). `/reports` shows reports; `/analytics` shows combined stats (fallback reports excluded).

---

## 6. History
- **Commit `7c90e6a` (turn ordering and KB upload fixes):** opening customer message saved at turn 0; knowledge agent no longer writes to Mongo; frustration carries over between turns; `/simulator/message` validates the session and saves the reply; KB upload handles short/empty files and replaces chunks on re-upload; loading a session restores history (`/sessions/{id}/messages`); Coaching Feed tips de-duplicated; chromadb upgraded 0.5.5 → 1.0.20.
- **E-commerce revamp (branch `feature/ecommerce-revamp`):**
  - `core/domain.py` + `GET /api/domain`; ShopNest-only agents rewritten (17 intents, Tier 1 policy-grounded coaching with `policy_references` / `knowledge_gap`, ShopNest escalation matrix with keyword floor and `recommended_tier` / `triggers`, QA-rubric summaries).
  - Injection-hardened prompts; word-boundary keyword fallbacks; Gemini retry with backoff; knowledge retrieval for every intent except out_of_scope.
  - Fallback summaries flagged `is_fallback` with no score; analytics exclude them (and legacy fallbacks), order by `created_at`, count intents on customer messages only, rank by frequency.
  - Sessions accept product_category / order_value / payment_method / scenario_preset; `GET /api/knowledge/documents`; 10 MB upload limit; `/api/health` returns domain + brand.
  - Coaching feed and escalation alerts endpoints read persisted results; the SSE stream endpoint was removed.
  - ShopNest knowledge pack (15 SOPs + README), 5 sample transcripts, seed script and startup auto-seed; `sample_faq.txt` removed; `backend/chroma_data` and `__pycache__` untracked.
  - Frontend redesign: design tokens, light/dark mode, UI kit, collapsible sidebar, top bar with "Generate report & end", renamed pages (no more `*Placeholder` files), recharts, `VITE_API_BASE_URL`, sessionStorage restore, SessionConfig now starts the active session, LiveConsole escalation banner, `react-router.d.ts` removed.
  - Offline pytest suite.

## 7. Known remaining issues (not yet fixed)
- **Backend:**
  - No authentication anywhere. The destructive `POST /knowledge/delete-all` is disabled unless `ALLOW_KB_DELETE_ALL=true`.
  - The `Clario` database has legacy duplicate `(session_id, turn_index, role)` messages (from before the turn-ordering fix), so that index is non-unique until they are cleaned up.
  - Gemini free tier: 15 requests/min per model; heavy Groq throttling plus fast stepping can exhaust it, and agents then fall back to heuristics.
- **Frontend:** the session context is one large object rebuilt on every state change (every consumer re-renders); requests can't be cancelled by callers (`request()` owns the AbortSignal).
- **Tests:** the frontend has no tests.

## 8. Conventions for working on this repo
- Windows, with PowerShell as the shell. The backend runs from `backend/` using the `.venv` Python 3.12 interpreter.
- Git: the remote is `origin` (GitHub). Work goes on feature branches; `master` is the main branch.
- Keep `core/domain.py` the single source of truth: never hard-code ShopNest policy values elsewhere; keep `knowledge_base/ecommerce/*.md` in sync with `COMPANY_PROFILE` and re-seed after changes.
- Every agent must keep its "never raise, always fall back" behaviour, wrap customer/agent text with `wrap_untrusted()`, and each router persists the agent results itself.
- Keep escalation on the 0–100 scale with server-side `risk_level` recomputation, and keep fallback reports flagged (`is_fallback`) and scoreless.
- Keep the tests offline (mock every external service) and run `python -m pytest tests` from `backend/`.
- Keep the turn-index convention in §4.6 whenever you change the conversation, replay or frontend turn logic.
- Never commit or print `backend/.env` or connection strings.
