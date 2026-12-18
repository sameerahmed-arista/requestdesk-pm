# Request Desk

One place for every client change request, with AI doing the logging.

Client asks for a change on Slack, Gmail, Google Chat or WhatsApp. Request Desk reads the message, splits it into separate requests, matches the client, picks up deadlines and priority, and puts each one on the board. Anything the AI isn't sure about goes to a **Review inbox**, and nothing leaves that inbox until a person approves it. If the AI fails, the whole message is still logged, so no request gets lost.

## What's inside

| Screen | What it does |
| --- | --- |
| **Dashboard** | Open, overdue, due this week, urgent, needs review, no owner, no due date, waiting on client. Below that, the client portfolio: open, overdue and urgent counts per client, next due date, site status, platform, lead and days since last contact. It also lists any message the AI read but didn't log, so you can double-check. |
| **Requests** | Every request with filters (overdue, no owner, by client, by person, search). Change status, owner, priority and due date straight from the list. |
| **Review** | Requests the AI logged without a client match or with low confidence. Set the client, owner and due date, then approve. |
| **Capture** | Paste any message (WhatsApp chat, email, note) or drop in screenshots, including by pasting straight into the box. Works on your phone. |
| **Clients** | Client details, aliases the AI uses for matching ("Agape", "agapetc.com"), and a "Spoke to them today" button for last contact. |
| **Morning digest** | Weekdays at 9:00 IST in a Slack channel: overdue, due today, no owner, needs review. |

How requests come in:

| Channel | How you log a request |
| --- | --- |
| **Slack** | React to a message with 📌, @mention the bot with the request, type "@Request Desk log this" in a thread, or DM the bot. Screenshots in the message are read too. The bot replies in the thread with links. |
| **Gmail** | Add the label **Log request** to an email. Within 5 minutes it's logged and the label changes to **Logged in Request Desk**. |
| **Google Chat** | DM the Request Desk app, or @mention it in a space with the request. It replies with what it logged. |
| **WhatsApp** | Copy the chat or take a screenshot, then paste it into **Capture**. (Automatic WhatsApp capture needs the paid WhatsApp Business API, see the end of this guide.) |

Built with Next.js 16, Supabase (Postgres), Auth.js (Google sign-in) and the Claude API.

---

## Setup

Allow about 30 minutes for the core app. Slack, Gmail and Google Chat are optional and each take 5 to 10 minutes.

### 1. Put the code on GitHub and import it into Vercel

1. Create a new **private** GitHub repo and push this folder to it.
2. In Vercel, click **Add New > Project**, pick the repo and click **Deploy**. The first deploy will fail because the settings aren't in yet. That's expected.

### 2. Add the database (Supabase)

1. Go to [supabase.com](https://supabase.com), sign in and click **New project**. Pick a name, set a database password (save it somewhere safe) and choose the **Mumbai** region (closest to your team). Wait about 2 minutes while it sets up.
2. In the left menu open **SQL Editor**, click **New query**, paste in everything from `db/schema.sql` and click **Run**. This creates the tables and loads your 16 clients.
3. Click **Connect** at the top of the project. Under **Transaction pooler**, copy the connection string. It looks like
   `postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`
4. Replace `[YOUR-PASSWORD]` with the password from step 1. This whole line is your `DATABASE_URL` (you add it to Vercel in step 5).

Use the **Transaction pooler** string (port 6543), not the direct connection. Vercel runs the app as many short-lived functions, and the pooler is built for that.

The app also works with Neon or any other Postgres. Just put that database's connection string in `DATABASE_URL`.

### 3. Set up Google sign-in

1. Go to [Google Cloud Console](https://console.cloud.google.com/) > **APIs & Services > Credentials > Create credentials > OAuth client ID**. Choose **Web application**.
   (If asked, set up the consent screen first: choose **Internal** if you're on Google Workspace, so only your company can sign in.)
2. Under **Authorized redirect URIs**, add:
   `https://YOUR-APP.vercel.app/api/auth/callback/google`
   and for local testing `http://localhost:3000/api/auth/callback/google`.
3. Copy the Client ID and Client secret.

### 4. Get a Claude API key

Create a key at [console.anthropic.com](https://console.anthropic.com/) > **API Keys**. Each logged message costs a fraction of a cent to a cent, depending on its length and how many screenshots it has.

### 5. Add the environment variables in Vercel

**Settings > Environment Variables**:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | The Supabase connection string from step 2 |
| `AUTH_SECRET` | Run `npx auth secret` or `openssl rand -base64 32` and paste the result |
| `AUTH_GOOGLE_ID` | From step 3 |
| `AUTH_GOOGLE_SECRET` | From step 3 |
| `ALLOWED_EMAIL_DOMAIN` | Your company domain, e.g. `yourcompany.com`. Only these emails can sign in. |
| `ALLOWED_EMAILS` | Optional. Extra emails outside the domain, comma separated |
| `ANTHROPIC_API_KEY` | From step 4 |
| `APP_URL` | `https://YOUR-APP.vercel.app` |
| `APP_TIMEZONE` | `Asia/Kolkata` |
| `CRON_SECRET` | Any long random string. Vercel sends it with the digest job. |

Then **Deployments > ⋯ > Redeploy**. Open the app and sign in. Every teammate should sign in once, which adds them to the owner list.

### 6. Slack (optional)

1. Go to [api.slack.com/apps](https://api.slack.com/apps) > **Create New App > From scratch**. Name it "Request Desk".
2. **OAuth & Permissions > Bot Token Scopes**: add `reactions:read`, `channels:history`, `groups:history`, `im:history`, `mpim:history`, `app_mentions:read`, `chat:write`, `users:read`, `files:read`.
3. **Install to Workspace**, then copy the **Bot User OAuth Token** (`xoxb-…`) into Vercel as `SLACK_BOT_TOKEN`.
4. **Basic Information > Signing Secret** → Vercel as `SLACK_SIGNING_SECRET`. Redeploy.
5. **Event Subscriptions**: turn on, set the Request URL to `https://YOUR-APP.vercel.app/api/intake/slack` (it should say Verified), and subscribe to bot events `reaction_added`, `app_mention`, `message.im`.
6. **App Home**: turn on **Messages Tab** so people can DM the bot.
7. Invite the bot to your client channels: `/invite @Request Desk`.
8. For the morning digest, put the digest channel's ID (right-click the channel > View channel details, at the bottom) in Vercel as `SLACK_DIGEST_CHANNEL` and invite the bot there.

Want a different emoji than 📌? Set `SLACK_CAPTURE_EMOJI` to its name without colons, e.g. `memo`.

### 7. Gmail (optional, each teammate who wants it)

1. In Vercel, set `INTAKE_SECRET` to a long random string and redeploy.
2. Open [script.google.com](https://script.google.com) > **New project**. Paste in `integrations/gmail-apps-script.gs`.
3. Change `APP_URL` and `INTAKE_SECRET` at the top.
4. Choose `setup` in the function menu and click **Run**. Approve the permissions.

The script runs every 5 minutes inside the teammate's own Gmail, so no email ever goes through a third party.

### 8. Google Chat (optional, needs Google Workspace)

1. In the same Google Cloud project as step 3, enable the **Google Chat API**.
2. Open **Google Chat API > Configuration**:
   - App name: Request Desk. Add an avatar URL and description.
   - Turn on **Join spaces and group conversations**.
   - Connection settings: **HTTP endpoint URL** = `https://YOUR-APP.vercel.app/api/intake/gchat`
   - Authentication Audience: **HTTP endpoint URL**
   - Visibility: your team, or your whole domain.
3. In Vercel, set `GCHAT_AUDIENCE` to exactly that same URL and redeploy.
4. In Google Chat, find Request Desk under **+ New chat > Apps**, then DM it or add it to a space.

---

## Run it on your computer

```bash
npm install
cp .env.example .env.local   # fill it in
npm run db:migrate           # only if you didn't run schema.sql in Supabase already
npm run dev
```

Open http://localhost:3000.

## How the AI decides

- One message can become several requests ("change the banner and fix the footer link" is two).
- Clients are matched by name, aliases and site URL. Add aliases on the Clients page if a client keeps going unmatched.
- Deadlines like "by Friday" or "tomorrow" become real dates in IST.
- Priority is Urgent only when the site is broken or the sender says it's urgent.
- A request goes to **Review** when no client is matched or the AI's confidence is under 75%. You can change that number in `lib/intake.ts` (`REVIEW_BELOW`).
- The prompt lives in `lib/ai.ts`. Edit the rules there to match how your team works.
- The model defaults to `claude-sonnet-5-5`. Set `ANTHROPIC_MODEL` to change it.

## Automatic WhatsApp capture (later)

WhatsApp doesn't let apps read normal chats. Automatic capture means moving client conversations to a WhatsApp Business number through the WhatsApp Business Platform (Meta directly, or Twilio), which costs money and requires approval. Once that's set up, a `/api/intake/whatsapp` webhook can call `ingestMessage()` in the same way as the Slack one. Until then, paste or screenshot into **Capture**, which also works from the phone's browser. Add the app to your home screen to make it one tap away.

## Project layout

```
app/                    pages and server actions
app/api/intake/*        Slack, Gmail and Google Chat webhooks
app/api/cron/digest     morning Slack digest (schedule in vercel.json)
lib/ai.ts               the Claude prompt and request extraction
lib/intake.ts           stores each message, runs the AI, saves requests
lib/queries.ts          dashboard and list queries
db/schema.sql           tables and the starting client list
integrations/           Gmail Apps Script
```
