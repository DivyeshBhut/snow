# Utility

Personal productivity toolkit base. Same UI system as Model Studio: React 19, Vite, TypeScript, Tailwind v4, shadcn/ui, Express, and PostgreSQL.

## Run it

```bash
pnpm install
pnpm db:up      # PostgreSQL on localhost:5434
pnpm dev        # web on :5173, api on :4001
```

Defaults are already set in `apps/api/.env`. If it is missing, copy `apps/api/.env.example` to `apps/api/.env`.

Open http://localhost:5173.

## Structure

```
apps/
  api/          Express + PostgreSQL API
    src/db.ts       pool, schema init
    src/routes/     tools, links, servers
    src/sshCommand.ts  builds the OpenSSH command
  web/          Vite + React UI
    src/components/AppSidebar.tsx   app navigation
    src/components/HomePage.tsx     toolbox dashboard
    src/components/ToolsPage.tsx    tool registry (CRUD)
    src/components/LinksPage.tsx    saved links grouped by category
    src/components/ServersPage.tsx  SSH servers and command runs
    src/components/JsonDiffPage.tsx semantic JSON diff tool
    src/lib/jsonDiff.ts             semantic + line diff engine
    src/components/ui/              shadcn/ui components
    src/index.css                   theme tokens
```

## API

| Method | Route          | Purpose        |
| ------ | -------------- | -------------- |
| GET    | /api/health    | API + DB check |
| GET    | /api/tools     | List tools     |
| POST   | /api/tools     | Create tool    |
| PUT    | /api/tools/:id | Update tool    |
| DELETE | /api/tools/:id | Delete tool    |
| GET    | /api/links     | List links     |
| POST   | /api/links     | Create link    |
| PUT    | /api/links/:id | Update link    |
| PATCH  | /api/links/reorder | Reorder / move links |
| PATCH  | /api/links/categories | Rename category |
| DELETE | /api/links/:id | Delete link    |
| GET    | /api/servers   | List servers   |
| POST   | /api/servers   | Create server  |
| PUT    | /api/servers/:id | Update server |
| DELETE | /api/servers/:id | Delete server |
| POST   | /api/servers/:id/run | Run commands over SSH (NDJSON stream) |

Add a new tool page by creating a component in `apps/web/src/components`, adding a nav entry in `AppSidebar.tsx`, and an `ActiveMenu` case in `App.tsx`.

## Servers

- Uses the local OpenSSH client with key or agent auth. Password auth is not stored.
- Trust each host once with `ssh user@host` before running from Utility.
- Commands run top to bottom in one non-interactive `bash` session with `set -e`, so the first failure stops the run.
- No TTY is allocated, so interactive prompts (sudo password, yes/no) fail. Use non-interactive commands. Aliases/functions from your MobaXterm login shell are not loaded; use the full command or source the profile.
- Only one run can execute at a time. Output streams into the page and is kept in memory only.
- The API listens on `127.0.0.1` only. Set `SSH_RUN_TIMEOUT_MS` to change the 30-minute run limit.

## Scripts

- `pnpm dev` — run web + api
- `pnpm build` — typecheck/build both
- `pnpm test` — run unit tests
- `pnpm db:up` / `pnpm db:down` — start/stop PostgreSQL
