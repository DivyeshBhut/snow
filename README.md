# Snow

Snow is a local-first desktop developer utility built with Electron, React 19, Vite, Express, and SQLite.

## Features

- **Links**: Organize bookmarks into folders with drag-and-drop reordering, search, and quick-open actions.
- **Servers**: Manage SSH server profiles and run remote commands or health checks with encrypted credentials.
- **JSON Diff**: Compare two JSON payloads or compare against saved testcase fixtures.
- **Todo**: Priority swimlane board (`Board`), weekly agenda (`Calendar`) with drag-and-drop scheduling, daily recurring templates, rollover, estimates, and desktop reminders.
- **Settings**: Appearance (theme & accent), Desktop preferences (close to tray, open at login), Testcase Compare configuration, Todo daily templates, Backup & Data export/import, keyboard shortcuts, and System info.

## Tech Stack

- **Desktop shell**: Electron (`electron/main.ts`, `electron/preload.ts`)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui (`apps/web`)
- **Local API & storage**: Express, SQLite via `better-sqlite3`, Zod (`apps/api`, stored in `snow.db`)
- **Monorepo**: pnpm workspaces (`apps/api`, `apps/web`)

## Project Structure

```text
snow/
├── apps/
│   ├── api/                 # Express API + SQLite (snow.db)
│   │   └── src/
│   │       ├── db.ts        # Schema, migrations, DB path resolution
│   │       ├── crypto.ts    # AES-256-GCM encryption for server secrets
│   │       ├── index.ts     # Server bootstrap & route registration
│   │       └── routes/      # backup.ts, fixtures.ts, links.ts, servers.ts, todos.ts
│   └── web/                 # React 19 + Vite renderer
│       └── src/
│           ├── components/  # Page components + todo/ & ui/ subfolders
│           └── lib/         # Typed API clients, branded IDs, helpers
├── electron/                # Electron main process, tray, notifications, preload
├── resources/               # App icons
└── test/                    # Workspace test runner (node test/run.mjs)
```

## Getting Started

```bash
pnpm install
```

### Development

Run the web + API dev servers in parallel:

```bash
pnpm run dev
```

Or launch the full Electron desktop app in dev mode:

```bash
pnpm run electron:dev
```

### Typecheck, Build & Test

```bash
pnpm run typecheck
pnpm run test
pnpm run build
```

### Packaging (Windows)

```bash
pnpm run pack:dir   # Unpacked directory build in release/
pnpm run pack:win   # Windows installer build in release/
```

## Contributor Guide

### Code Conventions

- **Branded IDs & Zod schemas**: Define entity schemas and branded ID types in `apps/web/src/lib/` and `apps/api/src/routes/`.
- **Avoid unsafe `as` casts**: Validate external boundaries (API responses, Electron IPC, `localStorage`, `<Select>` values) with Zod `safeParse` or type guards.
- **Modular UI**: Keep feature-specific subcomponents under `apps/web/src/components/<feature>/` and shared primitives under `apps/web/src/components/ui/`.

### Adding a New Feature

1. **Database & API (`apps/api/src/`)**: Add table migrations in `db.ts`, create a route module in `routes/`, register it in `index.ts`, and include the data in `routes/backup.ts` export/import.
2. **Typed Client (`apps/web/src/lib/`)**: Add Zod schemas, branded IDs if needed, and `apiFetch` helpers.
3. **UI (`apps/web/src/components/`)**: Build the page and subcomponents, wire navigation in `App.tsx`, and add tests covering both API routes and UI behavior.
4. **Verify**: Run `pnpm run typecheck` and `pnpm run test` before committing.
