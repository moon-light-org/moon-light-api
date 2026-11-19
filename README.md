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

## Home recommendations

Apply `database/home_recommendations.sql` in Supabase to index check-ins by place.

- `GET /api/home` returns nearby map pins and the first five Popular and First check-in places.
- `GET /api/home/popular?offset=0` and `GET /api/home/first-check-in?offset=0` return ranked pages of 20.
- Pass `lat` and `lon` for precise suggestions. Otherwise, the API uses Vercel's IP geolocation headers when available, then falls back to general suggestions. IP coordinates are never used for check-in eligibility.
