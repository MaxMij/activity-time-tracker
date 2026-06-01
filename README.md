# Activity Time Tracker

Track how long you spend on different activities. Data is stored in Supabase (PostgreSQL).

## Features

- Add, rename, and delete activities
- Start and stop a timer (only one activity runs at a time)
- Live updating durations
- Manually add minutes
- Reset tracked time for an activity
- Total time across all activities

## Stack

- Frontend: HTML, CSS, vanilla JavaScript
- Backend: Node.js + Express
- Database: PostgreSQL on Supabase

## Setup

### 1. Database

1. Open your Supabase project.
2. Go to **SQL Editor**.
3. Run the script in `db/schema.sql`.

### 2. Environment

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` with your Supabase database password.

Example:

```
DATABASE_URL=postgresql://postgres:YOUR-PASSWORD@db.your-project.supabase.co:5432/postgres
```

### 3. Install and run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/activities` | List all activities |
| POST | `/api/activities` | Create activity `{ name }` |
| PATCH | `/api/activities/:id` | Rename `{ name }` |
| DELETE | `/api/activities/:id` | Delete activity |
| POST | `/api/activities/:id/start` | Start timer |
| POST | `/api/activities/:id/stop` | Stop timer |
| POST | `/api/activities/:id/manual` | Add time `{ minutes }` |
| POST | `/api/activities/:id/reset` | Reset tracked time to zero |

## Security

Keep `DATABASE_URL` only in `.env` on the server. Never expose it in frontend code.
