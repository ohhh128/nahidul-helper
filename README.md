# NAHIDUL COMMUNITY BOT (core edition)

## Discord
1. https://discord.com/developers/applications → New Application → Bot → copy the token.
2. On the Bot page, enable **Message Content Intent** (needed for transcripts).
3. OAuth2 → URL Generator: scopes `bot`, `applications.commands`; permission Administrator. Invite the bot.
4. Drag the bot's role above the roles it should moderate.

## Database
Create a free MongoDB Atlas cluster, add a database user, allow network access from 0.0.0.0/0 (use a strong password), and copy the connection string.

## Railway
1. Push this folder to a private GitHub repo (never commit `.env`).
2. Railway → New Project → Deploy from GitHub repo.
3. Variables: `DISCORD_TOKEN`, `MONGODB_URI`, optionally `GUILD_ID`.
4. Deploy and check the logs for "Online as".

## In your server
Run `/setup`, then `/ticket panel`. Keep the log channel private.

## Local run
Copy `.env.example` to `.env`, then `npm install && npm start`.

## Upgrading
Replace the files, keep the same Railway variables and database, and push to GitHub. Railway redeploys. Folder layout: src/index.js, src/db.js, src/utils.js, src/commands/{tickets,moderation,staff,admin}.js. No new dependencies.

**Required:** enable **Server Members Intent** and Message Content Intent in the Developer Portal before deploying.
