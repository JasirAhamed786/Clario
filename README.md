<div align="center">

# **Clario**

### E-commerce Support Copilot

Real-time AI coaching for **ShopNest** customer-support agents: the right policy, a ready-to-send reply and escalation risk on every turn.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white)](https://www.mongodb.com/)

[Overview](#overview) • [ShopNest profile](#the-shopnest-company-profile) • [Architecture](#architecture) • [Getting started](#getting-started) • [Knowledge base](#knowledge-base) • [API](#api-reference) • [Tests](#tests)

</div>

---

## Overview

Clario sits next to a support agent during a live text conversation with an online shopper. After every customer message, a multi-agent pipeline:

- classifies the **e-commerce intent** (order status, delivery delay, refund status, UPI debited but no order, COD issue, warranty, …) and the customer's **emotion and frustration**
- retrieves the matching **ShopNest policy** from a RAG knowledge base
- drafts a **policy-grounded reply** the agent can send, with tone feedback and any knowledge gaps to verify
- scores **escalation risk (0–100)** against the ShopNest escalation matrix and mandatory triggers
- writes a **QA report** when the session ends (policy accuracy, empathy, resolution, first-contact resolution, escalation handling) and rolls it into team **analytics**

Clario is **e-commerce only**. It supports one fictional store, ShopNest. Anything unrelated to shopping is classified as `out_of_scope`, and the copilot suggests a polite redirect.

### Modes

| Mode | What happens |
|---|---|
| **Simulator** | An AI shopper (persona + scenario preset, SN- order IDs, ₹ prices, light Hinglish) chats with the agent and reacts to the quality of each reply. |
| **Manual** | The agent pastes real customer messages from their live chat tool and gets coaching on each one. |
| **Replay** | Upload a `Customer:` / `Agent:` transcript (.txt) and step through it line by line. Samples are in `knowledge_base/ecommerce/sample_transcripts/`. |

---

## The ShopNest company profile

`backend/app/core/domain.py` is the **single source of truth** for the brand, policies, intents, product categories, payment methods, personas and scenario presets. Every agent prompt is built from it, the UI reads it from `GET /api/domain`, and the knowledge pack mirrors it (see the key-facts table in [`knowledge_base/ecommerce/README.md`](./knowledge_base/ecommerce/README.md)).

ShopNest is fictional: an Indian multi-category marketplace (INR) with 7-digit `SN-` order IDs, ShopNest Plus membership (₹499/year), 10-day returns (7 for fashion), refunds in 1–3 business days for UPI/wallet and 5–7 for cards/net banking, a 48-hour auto-reversal for payments that were debited without an order, and an escalation matrix of Tier 1 → Tier 2 (24 h) → Supervisor (48 h) → Grievance Officer (72 h).

### Rebranding

1. Edit `COMPANY_PROFILE` (and, if needed, `SCENARIO_PRESETS` / `PERSONAS`) in `backend/app/core/domain.py`.
2. Rewrite `knowledge_base/ecommerce/*.md` so the facts match.
3. Stop the backend and re-seed: `python -m scripts.seed_ecommerce_kb --reset` (from `backend/`).

---

## Architecture

```
Customer message (simulated, pasted or replayed)
        │
        ▼
 1. Customer Simulator  (Simulator mode only)      Groq · openai/gpt-oss-120b
        │
        ▼
 2. Intent & Sentiment  → one of 17 ShopNest intents Groq · openai/gpt-oss-120b
        │
        ├──────────────────────────────┐
        ▼                              ▼
 3. Knowledge (RAG)               5. Escalation risk 0–100
    every intent except              matrix + mandatory triggers
    out_of_scope                     Groq · openai/gpt-oss-120b
    ChromaDB + Gemini explanations
        │
        ▼
 4. Coaching: suggested reply, policy refs, knowledge gap   Groq · openai/gpt-oss-120b
        │
        ▼
 Live Console  ──(end session)──▶ 6. QA Summary (Gemini · gemini-3.5-flash-lite) ──▶ Reports & Analytics
```

- **Never crash a turn.** Every agent has a fallback path, and `_safe_run_agent` wraps each call. Fallback summaries are flagged `is_fallback: true`, carry no score, and are excluded from analytics.
- **Prompt-injection hardening.** All customer and agent text is wrapped in `<<<BEGIN_UNTRUSTED>>>` delimiters and treated as data only.
- **Server-side risk levels.** The model returns 0–100; the server recomputes the level (≥ 75 high, ≥ 45 medium). Mandatory triggers such as consumer-forum threats, chargebacks or safety hazards have a deterministic keyword floor.
- **Retries.** Groq and Gemini calls both retry with exponential backoff on rate limits and transient errors.
- **Turn convention (Simulator).** The opening customer message is turn 0, then agent 1 → customer 2, and so on. The frontend's next turn is the highest loaded `turnIndex` + 1.

---

## Getting started

### Prerequisites
Python 3.12, Node.js 18+, a MongoDB database (e.g. Atlas), and [Groq](https://console.groq.com/) and [Gemini](https://aistudio.google.com/) API keys. Without keys, every agent falls back to safe heuristics.

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Create `backend/.env` (see `.env.example`):

```env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<DatabaseName>
GROQ_API_KEY=...
GEMINI_API_KEY=...
CHROMA_PERSIST_DIR=./chroma_data
FRONTEND_ORIGIN=http://localhost:5173
EMBEDDING_MODEL_NAME=sentence-transformers/all-MiniLM-L6-v2
```

The database name in `MONGODB_URI` is the one Clario uses. Then run:

```powershell
uvicorn app.main:app --reload --port 8000
```

> **Windows:** `--reload` can hang after a file change (the old worker never exits and requests stall). Stop the server with Ctrl+C and start it again.

Health check: `GET http://localhost:8000/api/health`. On first start with an empty Chroma collection, the ShopNest knowledge pack is **auto-seeded**.

### Frontend

```powershell
cd frontend
npm install
npm run dev -- --port 5173
```

Open `http://localhost:5173`. The backend URL comes from `VITE_API_BASE_URL` (default `http://localhost:8000`); copy `frontend/.env.example` to `frontend/.env` to change it. Use `localhost`, not `127.0.0.1`, because backend CORS only allows `FRONTEND_ORIGIN`.

---

## Themes

Pick a colour theme from the palette icon in the top bar: **Ocean** (default), **Emerald**, **Sunset**, **Royal** or **Graphite**, each with Light, Dark or System appearance. The choice is saved in the browser. `?theme=sunset&mode=dark` opens the app in a given theme.

Colours are CSS variables in `frontend/src/themes.css`. After editing a palette, run `node scripts/check-contrast.mjs` (from `frontend/`) to re-check WCAG AA for every theme.

---

## Knowledge base

- `knowledge_base/ecommerce/01_…15_*.md`: 15 ShopNest policy/SOP documents (orders, shipping, delays, returns, refunds, exchanges, damaged items, payments, COD, cancellation, coupons and membership, account security, warranty, escalation matrix).
- `knowledge_base/ecommerce/sample_transcripts/`: 5 Replay transcripts (delayed order, refund not received, wrong item, UPI debited but order failed, consumer-forum threat).

Seed or re-seed (stop the backend first, because it holds the Chroma files open):

```powershell
cd backend
python -m scripts.seed_ecommerce_kb --reset
```

The script prints the database name and Chroma folder before doing anything, and `--reset` clears **only** the Chroma collection and the `knowledge_docs` collection. To add more ShopNest documents (PDF/TXT/MD, up to 10 MB), use the Knowledge Base page.

---

## API reference

All routes are under `/api`.

| Area | Endpoint | Purpose |
|---|---|---|
| Health | `GET /health` | Status, domain and brand |
| Domain | `GET /domain` | ShopNest profile, intents, categories, payment methods, personas, scenario presets |
| Sessions | `POST /sessions` | Create a session (`mode`, `persona`, `product_category`, `order_value`, `payment_method`, `scenario_preset`; legacy `product_context`/`scenario` still accepted) |
| Sessions | `GET /sessions`, `GET /sessions/{id}`, `GET /sessions/{id}/messages` | List, get, and get history |
| Knowledge | `POST /knowledge/upload` | Add a document (pdf/txt/md, 10 MB max) |
| Knowledge | `GET /knowledge/documents` | Documents with chunk counts and upload dates |
| Knowledge | `POST /knowledge/query`, `GET /knowledge/stats` | Direct retrieval and collection stats |
| Simulator | `POST /simulator/start`, `POST /simulator/message` | Opening message and simulator turn |
| Conversation | `POST /conversation/turn` | Run a Simulator/Manual turn through the pipeline |
| Replay | `POST /replay/upload`, `GET /replay/status/{id}`, `POST /replay/next` | Transcript replay |
| Coaching | `GET /coaching/feed/{session_id}` | Persisted coaching suggestions, newest first |
| Escalation | `GET /escalation/alerts?min_level=medium` | Medium/high alerts across sessions |
| Reports | `POST /reports/generate/{id}`, `GET /reports/{id}`, `GET /reports` | QA reports |
| Analytics | `GET /analytics/dashboard` | KPIs, intent distribution, trends, triggers, knowledge gaps |

---

## Tests

```powershell
cd backend
pip install -r requirements-dev.txt
python -m pytest tests
```

The suite runs offline: Groq, Gemini, MongoDB and ChromaDB are mocked, so it never touches Atlas. `tests/test_milestone2.py` is a live smoke script that needs real services, and pytest skips it.

Frontend checks: `npx tsc --noEmit` and `npm run build` in `frontend/`.

---

## Project structure

```
backend/
  app/
    core/domain.py          # ShopNest COMPANY_PROFILE, intents, personas, presets (source of truth)
    core/config.py          # settings (.env)
    agents/                 # simulator, intent_sentiment, knowledge, coaching, escalation, summary
    orchestration/pipeline.py
    routers/                # domain, sessions, knowledge, simulator, conversation, replay,
                            # coaching, escalation, reports, analytics
    services/               # mongo, rag (ChromaDB), kb_seed
    utils/llm_client.py     # Groq + Gemini clients with retry/backoff
  scripts/seed_ecommerce_kb.py
  tests/
knowledge_base/ecommerce/   # ShopNest policy pack + sample transcripts
frontend/src/
  components/ui/            # Button, Card, Badge, Input, Select, Tabs, Tooltip, Modal, Toast, Meter, …
  components/layout/        # Sidebar, TopBar
  context/                  # SessionContext (persisted active session), DomainContext
  pages/                    # Home, SessionConfig, KnowledgeBaseUpload, LiveConsole,
                            # CoachingFeed, EscalationAlerts, Reports, Analytics
  services/api.ts
```

See [`docs/PROJECT_DOCUMENTATION.md`](./docs/PROJECT_DOCUMENTATION.md) for full technical detail.

---

## License

MIT, see [LICENSE](./LICENSE).

<div align="center">
Built by <b>Jasir Ahamed M</b> · Infosys Internship Project · Vidzai Digital
</div>
