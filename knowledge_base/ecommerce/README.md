# ShopNest Knowledge Pack

Internal support policies for **ShopNest**, the fictional Indian marketplace that Clario coaches agents for.
Every value here mirrors `COMPANY_PROFILE` in `backend/app/core/domain.py`, which is the single source of truth.

- `01`–`15` `*.md`: policy/SOP documents that are ingested into ChromaDB.
- `sample_transcripts/`: `Customer:` / `Agent:` transcripts for Replay mode (not ingested).
- This README is not ingested.

## Seeding

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python -m scripts.seed_ecommerce_kb --reset   # clears ONLY the Chroma collection + knowledge_docs
```

The backend also auto-seeds this pack on startup when the Chroma collection is empty.

## Key facts

| Topic | ShopNest policy |
|---|---|
| Company | ShopNest: "Everything you need, delivered with care". Indian multi-category marketplace (own inventory + verified sellers), INR |
| HQ | Bengaluru, Karnataka (fictional address) |
| Categories | Electronics, Mobiles & Accessories, Fashion, Home & Kitchen, Beauty & Personal Care, Grocery, Books, Toys |
| Support channels | In-app chat 24x7 (first response 2 min); email support@shopnest.example (24 h); phone 8 AM–10 PM IST (fictional number) |
| IDs | Order `SN-XXXXXXX` (7 digits); ticket `TKT-XXXXXX` |
| Membership | ShopNest Plus, ₹499/year: free delivery, early sale access, priority support |
| Delivery | Standard 3–7 days (free above ₹499, else ₹40); Express 1–2 days (₹99) in metro cities; serviceability by PIN code |
| Returns | 10 days for most items; 7 days for fashion. Non-returnable: innerwear, perishables/grocery, opened personal care, gift cards, customised items |
| Exchanges | Size/colour exchange within 7 days for fashion and footwear |
| Refunds (after pickup + QC) | UPI & wallet 1–3 business days; cards & net banking 5–7 business days; COD → ShopNest Wallet instantly or bank via IMPS 3–5 business days |
| Debited, no order | Auto-reversal within 48 h; else payment-reconciliation ticket, resolved within 5 business days |
| COD | Orders up to ₹50,000; ₹20 handling fee; not available for Express on some PIN codes |
| Cancellation | Free before shipping; after shipping refuse at delivery or request a return |
| Damaged / defective / wrong | Report within 48 h with photos/unboxing video → free replacement or full refund, no return fee |
| Warranty | Brand warranty per product page; ShopNest handles DOA within 10 days, then brand service centre |
| Coupons | One per order; not stackable with bank offers unless stated; expired coupons not reinstated; goodwill coupon up to ₹200 |
| Goodwill limits | Tier 1 up to ₹200 wallet credit; Tier 2 up to ₹1,000; above → supervisor |
| Escalation matrix | Tier 1 (chat agent) → Tier 2 (senior resolution, 24 h) → Supervisor (48 h) → Grievance Officer (legal/consumer-law, 72 h) |
| Mandatory escalation | Legal/consumer-forum threats; chargeback mentions; product safety hazards; 3+ contacts on the same issue; orders above ₹25,000 with an unresolved problem |
| Tone | Warm, apologetic where appropriate; never blame courier or customer; use the customer's name; exact timelines; never over-promise |
