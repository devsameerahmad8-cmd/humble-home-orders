# FREE receipt reader — Gemini Flash + Google Drive folder — setup

Sameer decided 2026-12-05: **FREE only**. Receipts are read by
**Gemini Flash on the free API tier**, with the existing free
Tesseract.js in the browser as the fallback. **No Document AI, no
paid API, no billing account, no $5 prepay, no Google AI Pro /
Premium subscription.** Nothing in this guide asks for a card.

## What it does

1. Staff drop receipt photos into **one Google Drive folder,
   "Humble Home Receipts"**. A daily job (04:30 UTC = 09:30 PKT)
   lists new photos there, reads each one with Gemini Flash, and
   stores the read as a **pending receipt** — staff check it on
   the staff page (same review panel as an uploaded photo) and
   only then create the order. A photo is never read twice.
2. Uploading a photo on the staff page now tries Gemini Flash
   first, then falls back to Tesseract in the browser if Gemini
   is not set up or its free quota is used up for the day.
3. Deadline is still sale date + 7 days (a written delivery date
   on the receipt overrides it), reminder deadline − 2 days by
   email. Uploading or reading a receipt sends nothing anywhere.

## Step 1 — Free Gemini API key (Sameer, in his own browser)

No card, no billing, no Premium. The key is free from Google AI
Studio:

1. Open https://aistudio.google.com/ and sign in with
   **devsameerahmad8@gmail.com**.
2. Click **Get API key** (top left) > **Create API key**.
   If it asks for a Google Cloud project, create a new one
   (any name, e.g. `humble-home-orders`) — creating the project
   is free, and **do NOT turn on billing**.
3. Copy the key once (it starts `AIza…`). **Never paste it in
   chat.** Keep it somewhere safe on your own computer.

## Step 2 — The Drive folder (Sameer, in his own browser)

1. Open https://drive.google.com/ as devsameerahmad8@gmail.com
   and create a folder called **Humble Home Receipts**.
2. Share it with the Firebase service account: right-click the
   folder > Share > add the service-account email from the
   `FIREBASE_SERVICE_ACCOUNT_JSON` value already in Vercel
   (the `"client_email"` inside it, ending in
   `iam.gserviceaccount.com`) as **Viewer**, and Share.
   Without this share the daily job cannot see the folder.
3. Copy the folder ID from the folder's Drive link — it is the
   part after `/folders/` in the address bar.

## Step 3 — Vercel env vars (Production + Preview)

Vercel project `humble-home-orders` > Settings > Environment
Variables. **All values are secrets — env vars only, never in
the repo, never in chat.**

| Env var | Value |
|---|---|
| `GEMINI_API_KEY` | The free key from step 1 |
| `GEMINI_MODEL` | Optional — leave unset for the default `gemini-3.8-flash`. Only a Flash model is ever allowed; a Pro/Ultra name is refused by the code. NOTE: `gemini-2.5-flash` was retired 1 Dec 2026 and returns HTTP 404 for new projects — do not set it. There is no model called `gemini-3-flash`. |
| `DRIVE_RECEIPTS_FOLDER_ID` | The folder ID from step 2.3 |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Already set (from the 2026-12-04 setup) — the Drive job reuses it, no new key |
| `CRON_SECRET` | Already set — the Drive cron uses the same secret as the reminders cron |

Then **redeploy** the project (Deployments > … > Redeploy) so the
functions pick the vars up.

## Step 4 — check it

1. `GET /api/config` should say `reader: "gemini-flash-free"`,
   `geminiConfigured: true`, `driveConfigured: true`.
   (Before setup it says `reader: "tesseract-only"` and the app
   works exactly as before, on Tesseract alone.)
2. Dry run (no read, no secret needed):
   `GET /api/cron/drive-receipts?dryRun=1` — lists the new
   photos in the folder.
3. Upload the Inv 1244 photo on the staff page: it should now
   read with Gemini first. Staff still check every value.
4. Drop a test photo in the Drive folder, wait for the 09:30 PKT
   run (or call the cron URL with the secret once), and check
   the staff page shows it under "Receipts from Google Drive".

## Free-tier limits to watch

- Gemini Flash free tier: **no card, no expiry**, but it is
  rate-limited per day and per minute, and Google can change
  the limits. Published figures for Flash models vary by
  account (roughly 20 requests/day for Flash, 500/day for
  Flash-Lite, resetting at midnight Pacific). Check your own numbers at
  aistudio.google.com — do not trust a single figure from a blog.
- Humble Home reads a few receipts a day, so it is far under
  any published cap. If the cap is ever hit, the app answers
  HTTP 429, falls back to Tesseract, and flags the receipt for
  a staff check. It **never** switches to a paid model — the
  code refuses Pro/Ultra model names outright.
- Privacy trade-off of the free tier: Google may use free-tier
  prompts to improve its products. Receipts carry customer
  names and phone numbers. The paid tier (not used here) would
  not train on prompts. Staff should know this.
- Cost if the free tier ever ran out: there is no automatic
  charge — without billing turned on, calls simply stop with
  a 429. Nothing can spend money by accident.

## If something goes wrong

- `/api/config` says `tesseract-only`: `GEMINI_API_KEY` is
  missing or the deploy did not pick it up — redeploy.
- Drive cron says `Drive intake is not configured`: the folder
  ID is missing, or the folder was not shared with the service
  account email (step 2.2).
- A receipt stays in "pending" with no deadline: the sale date
  was not read — staff type it by hand in the review panel,
  and the deadline fills in as sale + 7 days.
- A 429 in the cron log: free quota used up for the day. Wait
  for the midnight Pacific reset; Tesseract covers uploads in
  the meantime. Do NOT turn on billing to "fix" it without
  Sameer's explicit go-ahead — the whole point is free only.
