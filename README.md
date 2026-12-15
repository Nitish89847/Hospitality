# Hospitality

**Insurance-aware hospital and care navigation.** Map your policy to eligible hospitals, covered room categories, and a real-time out-of-pocket cost estimate before and during admission.

🔗 **Live demo:** https://hospitality-fawn.vercel.app
🔗 **API:** https://hospitality-backend-ojog.onrender.com

[screenshot or GIF of the main flow]

---

## The Problem

When a family member is admitted, patients and caregivers need answers fast:

- Which hospitals accept my insurance?
- Which room category does my policy cover?
- What will I actually pay out of pocket?

These answers are usually buried in policy documents and hospital desks. Hospitality brings policy rules, hospital networks, and a coverage-calculation engine into one place.

## Features

- **Policy ingestion:** structured room eligibility, co-pay, caps, and exclusions
- **Hospital matching:** via private insurer networks or government scheme empanelment
- **Room-level eligibility engine:** coverage, cap-excess cost, co-pay, and out-of-pocket estimate per room category
- **ICU-specific coverage logic:** handled separately from regular rooms (see below)
- **Care journey tracking:** admission → investigation → procedure → recovery → discharge
- **JWT authentication** with refresh-token handling

## How the Eligibility Engine Works

Regular room categories form a **tier ladder**: a policy covering "up to semi-private" also covers every tier below it, so eligibility is a simple comparison against the policy's highest covered tier.

**ICU doesn't fit this ladder.** It is a different kind of care with its own cap and coverage rules, so the engine routes requests through two separate functions:

| Category type | Function | Logic |
|---|---|---|
| Regular rooms | `[calculate_room_coverage]` | Tier-ladder comparison, cap, co-pay |
| ICU | `[calculate_icu_coverage]` | Independent ICU cap and coverage rules |

This split came out of manually verifying edge cases during development, and those cases are now covered by tests.

**Example** (illustrative numbers): `[room rate ₹X/day, policy cap ₹Y/day, co-pay Z%] → [covered amount, cap-excess, co-pay, estimated out-of-pocket]`

## Tech Stack

| Layer | Tools |
|---|---|
| Frontend | Next.js (App Router), React, TypeScript, Tailwind CSS |
| Backend | Django, Django REST Framework, JWT auth |
| Database | PostgreSQL |
| Deployment | Vercel (frontend), Render (backend + Postgres) |

## Getting Started

### Prerequisites
- Python 3.14+, Node.js 20.9+, PostgreSQL 14+

### Backend

```bash
cd backend
python -m venv env
source env/bin/activate        # Windows: env\Scripts\activate
pip install -r requirements.txt
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```