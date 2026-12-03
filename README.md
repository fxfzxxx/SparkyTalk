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

Until a real auth provider is chosen, login is username + password: `POST /auth/login` returns a
session token (30 days) that clients send as `Authorization: Bearer <token>`. Passwords are scrypt
hashes; only a SHA-256 of each token is stored (`sessions` table). Log in on the admin site or the
mobile 「我」 tab. To give an employee a login or change a password (signs them out everywhere):
`pnpm --filter @sparkytalk/api user:set-login <username|employee id> <password> [new username]`.
The demo passwords are trivial — change them before putting real data on a public deployment.

Checks: `pnpm typecheck` and `pnpm test`.

## Deploying

- **Railway (api):** create a service from this repo with the root directory left at the repo
  root and the config file path set to `apps/api/railway.json`. Add a Postgres plugin and set
  `DATABASE_URL`, `ANTHROPIC_API_KEY`, `CORS_ORIGINS` (the Netlify URL). Migrations run as the
  pre-deploy step.
- **Netlify (admin):** set the base directory to `apps/admin`; `netlify.toml` holds the build
  command. Set `NEXT_PUBLIC_API_URL` to the Railway URL.
- **Mobile:** set `EXPO_PUBLIC_API_URL` and build with EAS.

## Database changes

Edit `apps/api/src/db/schema.ts`, then `pnpm db:generate` to write a migration into
`apps/api/drizzle/` and commit it.
