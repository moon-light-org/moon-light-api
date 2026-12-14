# MoonLight web administration

Open `/admin` on the frontend host. Configure the API with these private environment variables.

- `ADMIN_USERNAME` is the web operator's username.
- `ADMIN_PASSWORD` should be a unique generated password of at least 16 characters.
- `ADMIN_SESSION_SECRET` must be a separate random secret of at least 32 characters.

Generate each secret separately with `openssl rand -hex 32`. Keep these values in the API environment only. Restart the API after changing them. Missing configuration disables the portal API. Rotating credentials invalidates existing sessions.

For local development start the API with `npm run dev` and run `npm run dev` in the TMA frontend. The admin page defaults to http://localhost:3000 in development. Set `VITE_ADMIN_API_URL` to override the API origin. Production defaults to `VITE_BACKEND_URL`. Use HTTPS and configure the frontend host to serve index.html for /admin.

The portal signs in at `POST /api/portal/login`. The browser holds a 30-minute bearer token in memory and drops it on sign-out or reload. Sign-out clears the browser session. The issued token remains valid until expiry or credential rotation. Failed logins are limited per IP per server process. Configure a shared limit at the gateway for multiple instances.

Members supports role changes. Locations supports filtering pending submissions, approving a place, viewing and deleting reviews, and permanently deleting a place with its contributions. Reports shows submitted feedback. Pages default to 25 entries with options for 10 or 50 and search filters the current page.

The Telegram admin interface keeps its existing role check on `/api/admin`. Telegram credentials grant no access to `/api/portal`.
