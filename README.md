# Get-Together RSVP

One simple website for Agripino's get-togethers.

- **Friends** open the link, see "Agripino invited you", type their name,
  hit **Yes / Maybe / No**. Guests and "what I'm bringing" are optional.
  Everyone sees who answered.
- **Agripino (host)** taps **I'm the host**, types his PIN, and sees ALL
  get-togethers with who's coming / maybe / can't, with names. He can
  create, edit, and delete get-togethers and remove answers. After posting,
  a big **"Posted! Now send it"** box gives him **Copy WhatsApp message**
  and **Copy link** buttons.

No build step. Plain HTML/CSS/JS, hosted on GitHub Pages, data in Supabase
(free tier).

## Files

- `index.html` — the one page
- `styles.css` — big text, big buttons, phone-friendly
- `app.js` — friends view + host view logic
- `config.js` — Supabase URL + anon key (fill in at setup)
- `supabase/schema.sql` — database tables, security rules, host functions

## How the PIN stays secret

- The PIN is **never in this repo** — not in the website code, not in SQL.
- The database stores only a bcrypt **hash** of the PIN, in a private table
  the public API cannot reach.
- Creating/editing/deleting only works through database functions that check
  the PIN on the server. Friends can read everything and add/update their
  own answer; they cannot create or delete get-togethers.
- The Supabase **anon key** in `config.js` is meant to be public. Never put
  the `service_role` key in this repo.

## Setup (one time)

### 1. Supabase (database)

1. Create a free project at supabase.com.
2. Open **SQL Editor → New query**.
3. Paste all of `supabase/schema.sql`.
4. In the pasted text, find `CHANGE_ME_PIN` (near the bottom) and replace it
   with the real host PIN — **in the SQL editor only, do not save that
   version back into the repo**.
5. Click **Run**.
6. Go to **Project Settings → API** and copy:
   - **Project URL**
   - **anon public** key

### 2. Connect the website

Edit `config.js` and paste in the Project URL and anon key:

```js
window.SITE_CONFIG = {
  SUPABASE_URL: "https://xxxxxxxxxxxx.supabase.co",
  SUPABASE_ANON_KEY: "eyJ...",
  SITE_URL: ""
};
```

Leave `SITE_URL` blank — the site uses its own address as the link copied
to friends. (Set it only if the site moves to a custom domain.)

Until `config.js` is filled in, the page shows a plain "Not connected yet"
message instead of breaking.

### 3. GitHub Pages (hosting)

1. Create a GitHub repo (e.g. `get-together-rsvp`) and push these files.
2. Repo **Settings → Pages → Build and deployment**:
   Source = **Deploy from a branch**, Branch = `main`, folder = `/ (root)`.
3. The site goes live at `https://<username>.github.io/get-together-rsvp/`.
   That is the link to send friends.

### 4. Test it

1. Open the site, tap **I'm the host**, enter the PIN, post a test
   get-together. The "Posted! Now send it" box should appear.
2. Tap **Copy WhatsApp message** and paste it somewhere to check the text.
3. Open the link in a private/incognito window (that's what friends see),
   answer Yes with a test name. It should show on the host view after reload.
4. Delete the test get-together from the host view.

## Day-to-day use

- **Create:** I'm the host → PIN → New get-together → Post →
  Copy WhatsApp message → paste into WhatsApp.
- **Check who's coming:** I'm the host → PIN → everything is on that page.
- **Same link every time** for friends. New get-togethers just appear on it.
- Answers are matched by name: answering again with the same name updates
  that person's answer instead of adding a duplicate.

## Notes / limits

- Friends' answers are name-based (no accounts/passwords — by design, so
  people actually answer). Anyone who knows a name could change that
  answer; the host can remove junk answers.
- Wrong-PIN attempts are slowed down server-side (1-second delay).
- Free Supabase projects pause after long inactivity; opening the Supabase
  dashboard wakes it. Fine at this scale.
