# ISC NC Portal — Deploy to Render in 5 Steps

## What's included
- Node.js / Express backend
- PostgreSQL database (auto-created by Render)
- Single-file React-free frontend
- All tables created automatically on first start

---

## Step 1 — Push to GitHub

1. Create a new repository on https://github.com (name it `isc-nc-portal`)
2. Open Terminal and run:

```bash
cd "path/to/nc-portal"
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/isc-nc-portal.git
git push -u origin main
```

---

## Step 2 — Create account on Render

Go to https://render.com and sign up (free tier is enough for testing).

---

## Step 3 — Deploy using render.yaml (Blueprint)

1. In Render dashboard, click **"New"** → **"Blueprint"**
2. Connect your GitHub account and select your `isc-nc-portal` repository
3. Render reads `render.yaml` automatically and sets up:
   - A **Web Service** (Node.js app)
   - A **PostgreSQL database**
   - The `DATABASE_URL` environment variable is wired automatically
4. Click **"Apply"** — deployment starts

---

## Step 4 — Wait for first deploy (~2-3 minutes)

Render will:
- Install npm packages
- Start the server
- The server auto-creates all database tables on first boot

You'll see `✅ Database schema ready` and `🚀 ISC NC Portal → port 10000` in the logs.

---

## Step 5 — Open your app

Render gives you a URL like:
```
https://isc-nc-portal.onrender.com
```

Open it and start entering data!

---

## First steps in the app

1. Go to **Masters → Machine Master** — add your machines (VMC-001, TRN-001, etc.)
2. Go to **Masters → Product Master** — add your parts and drawing numbers
3. Go to **Masters → Operation Sequence** — link Op10, Op20… to machines for each part
4. Go to **Masters → Rejection Reasons** — add MR, DOS, POR, etc.
5. Go to **Log NC** — now you can raise your first NC

---

## Notes on Free Tier

- The free Render web service **spins down after 15 minutes of inactivity**
  — first load after idle takes ~30 seconds to wake up
- Free PostgreSQL database has a **90-day expiry** on Render's free plan
  — upgrade to a paid plan ($7/month) for permanent storage
- All data persists in PostgreSQL between sessions

---

## Environment Variables (set by render.yaml automatically)

| Variable       | Value                              |
|----------------|------------------------------------|
| DATABASE_URL   | Injected from Render PostgreSQL    |
| NODE_ENV       | production                         |
| PORT           | Set by Render (usually 10000)      |
