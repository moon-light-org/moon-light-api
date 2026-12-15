# Moon Light API (Backend)

## Startup

1. Install dependencies:
```powershell
npm install
```

2. Start development server:
```powershell
npm run dev
```

Dev entrypoint: `src/index.ts` (`tsx watch`).

## Other Scripts

- Build: `npm run build`
- Start built app: `npm run start`
- Run tests: `npm run test`

## Bruno API collection

Open the `bruno/` folder in Bruno and select the `local` environment. Its `baseUrl` defaults to `http://localhost:3000`; update it for another deployment. Replace the `telegramInitData` placeholder with a fresh Telegram Mini App init-data string before sending protected requests. The API validates this header with `BOT_TOKEN` and rejects init data older than one hour. Keep real init data out of Git.

Set `locationId`, `userId`, and `reviewId` to existing database IDs as needed. Set `latitude` and `longitude` to your position for home recommendations and check-ins. Create a user before trying location writes. Admin requests require that Telegram user's role to be `admin`. Delete requests permanently remove data.

## Home recommendations

Apply `database/home_recommendations.sql` in Supabase to index check-ins by place.

- `GET /api/home` returns nearby map pins and the first five Popular and First check-in places.
- `GET /api/home/popular?offset=0` and `GET /api/home/first-check-in?offset=0` return ranked pages of 20.
- Pass `lat` and `lon` for precise suggestions. Otherwise, the API uses Vercel's IP geolocation headers when available, then falls back to general suggestions. IP coordinates are never used for check-in eligibility.
