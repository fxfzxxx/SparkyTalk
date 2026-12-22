# SparkyTalk

AI-first job management for New Zealand electricians. Product direction and design
decisions live in [CLAUDE.md](CLAUDE.md).

## Layout

| Path | What | Deploys to |
|---|---|---|
| `apps/api` | Hono + Drizzle + Postgres API | Railway |
| `apps/admin` | Next.js owner dashboard | Netlify |
| `apps/mobile` | Expo app for workers/owners | EAS Build → App Store / Play |
| `packages/shared` | zod schemas, types, API client, NZ date helpers | — |
| `packages/ai` | Claude prompts and calls (command parsing, blueprint extraction) | — |

## Local setup

Requires Node 22+ and pnpm 10 (`corepack enable`). No Postgres install needed: `pnpm db:start`
runs a portable one with data in `.pgdata/` (gitignored). Using your own Postgres also works —
just point `DATABASE_URL` at it and skip `db:start`.

```bash
pnpm install
cp .env.example apps/api/.env          # fill in ANTHROPIC_API_KEY (never commit it)
pnpm db:start                          # keep running; use a second terminal for the rest
pnpm db:migrate
pnpm --filter @sparkytalk/api db:seed  # logins: admin/admin (owner), job/job (worker)
pnpm dev                               # api :8787, admin :3000, Expo
```

Just looking at the screens (no AI key, no Expo): `pnpm db:demo` instead of the seed fills in a
realistic week of staff, roster, visits and progress, and `pnpm dev:web` starts only the api and admin.

Until a real auth provider is chosen, login is username + password: `POST /auth/login` returns a
session token (30 days) that clients send as `Authorization: Bearer <token>`. Passwords are scrypt
hashes; only a SHA-256 of each token is stored (`sessions` table). Log in on the admin site or the
mobile 「我」 tab. To give an employee a login or change a password (signs them out everywhere):
`pnpm --filter @sparkytalk/api user:set-login <username|employee id> <password> [new username]`.
The demo passwords are trivial — change them before putting real data on a public deployment.

Checks: `pnpm typecheck` and `pnpm test`.

## Deploying

- **Railway (test deployment, project `SparkyTalk`):** two services built from `main` with Railpack,
  root directory left at the repo root (pnpm workspace), plus a Postgres service.
  - `api`: build `pnpm --filter @sparkytalk/api... build`, pre-deploy
    `pnpm --filter @sparkytalk/api db:migrate && pnpm --filter @sparkytalk/api db:seed` (the seed
    does nothing once the database has data; drop it before real data goes in), start
    `pnpm --filter @sparkytalk/api start`, healthcheck `/health`. Variables: `DATABASE_URL` =
    `${{Postgres.DATABASE_URL}}`, `ANTHROPIC_API_KEY`, `CORS_ORIGINS` = the admin domain.
  - `admin`: build `pnpm --filter @sparkytalk/admin... build`, start
    `pnpm --filter @sparkytalk/admin start`. `NEXT_PUBLIC_API_URL` = `https://${{api.RAILWAY_PUBLIC_DOMAIN}}`
    (read at build time, so redeploy admin after changing it).
  - These settings live on the services; `apps/api/railway.json` documents the same api commands.
- **Netlify (admin, alternative):** set the base directory to `apps/admin`; `netlify.toml` holds the
  build command. Set `NEXT_PUBLIC_API_URL` to the API URL.
- **Mobile:** set `EXPO_PUBLIC_API_URL` and build with EAS.

## Database changes

Edit `apps/api/src/db/schema.ts`, then `pnpm db:generate` to write a migration into
`apps/api/drizzle/` and commit it.
