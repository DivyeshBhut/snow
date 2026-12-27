<p align="center">
  <img src="docs/assets/banner.png" alt="Snow — Local-first developer workspace, built for speed" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/DivyeshBhut/snow/releases">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#project-structure">Architecture</a> ·
  <a href="#development">Development</a> ·
  <a href="#build--release">Build</a> ·
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  Manage your links, SSH servers, JSON diffs, and daily tasks in one fast, local-first Windows desktop app.
</p>

---

## Preview

<p align="center">
  Download the latest Windows installer from <a href="https://github.com/DivyeshBhut/snow/releases">GitHub Releases</a>.
</p>

<p align="center">
  <img src="docs/assets/preview-v2.png" alt="Snow Todo Calendar Preview" width="100%" />
</p>

## Features

- **Links** — Organize bookmarks into folders with drag-and-drop reordering, search, and quick-open actions.
- **Servers** — Manage SSH server profiles and run remote commands or health checks with AES-256-GCM encrypted credentials.
- **JSON Diff** — Compare two JSON payloads side-by-side or validate against saved testcase fixtures.
- **Todo** — Priority swimlane **Board**, weekly **Calendar** agenda with drag-and-drop scheduling, daily recurring templates, rollover, time estimates, and desktop reminders.
- **Settings** — Theme & accent customization, desktop tray/login preferences, Testcase Compare profiles, Todo daily templates, full JSON backup export/import, and keyboard shortcuts.

## Tech Stack

- **Desktop Shell**: Electron (`electron/main.ts`, `electron/preload.ts`)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui (`apps/web`)
- **Local API & Storage**: Express, SQLite via `better-sqlite3`, Zod (`apps/api`, stored in `snow.db`)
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
├── docs/assets/             # README banner & preview images
├── electron/                # Electron main process, tray, notifications, preload
├── resources/               # App icons
└── test/                    # Workspace test runner (node test/run.mjs)
```

## Development

```bash
pnpm install
```

Run the web + API dev servers in parallel:

```bash
pnpm run dev
```

Or launch the full Electron desktop app in dev mode:

```bash
pnpm run electron:dev
```

### Typecheck & Test

```bash
pnpm run typecheck
pnpm run test
```

## Build & Release

```bash
pnpm run build      # Build API, Web, and Electron TypeScript
pnpm run pack:dir   # Unpacked Windows build in release/win-unpacked
pnpm run pack:win   # Windows NSIS installer in release/Snow Setup <version>.exe
```

## Contributing

### Code Conventions

- **Branded IDs & Zod schemas** — Define entity schemas and branded ID types in `apps/web/src/lib/` and `apps/api/src/routes/`.
- **Avoid unsafe `as` casts** — Validate external boundaries (API responses, Electron IPC, `localStorage`, `<Select>` values) with Zod `safeParse` or type guards.
- **Modular UI** — Keep feature-specific subcomponents under `apps/web/src/components/<feature>/` and shared primitives under `apps/web/src/components/ui/`.

### Adding a New Feature

1. **Database & API (`apps/api/src/`)** — Add table migrations in `db.ts`, create a route module in `routes/`, register it in `index.ts`, and include the data in `routes/backup.ts` export/import.
2. **Typed Client (`apps/web/src/lib/`)** — Add Zod schemas, branded IDs if needed, and `apiFetch` helpers.
3. **UI (`apps/web/src/components/`)** — Build the page and subcomponents, wire navigation in `App.tsx`, and add tests covering both API routes and UI behavior.
4. **Verify** — Run `pnpm run typecheck` and `pnpm run test` before opening a PR.
