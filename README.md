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
  Manage your links, JSON diffs, and daily tasks in one fast, local-first Windows desktop app.
</p>

---

## Preview

<p align="center">
  Download the latest Windows installer from <a href="https://github.com/DivyeshBhut/snow/releases">GitHub Releases</a>.
</p>

<p align="center">
  <img src="docs/assets/preview-v2.png" alt="Snow Preview" width="100%" />
</p>

## Features

- **Links** — Organize bookmarks into folders with drag-and-drop reordering, pinned items, and quick-open actions (jump/search anytime with `Ctrl+K`).
- **JSON Diff** — Side-by-side diff computed in a Web Worker with virtualized rendering, inline character highlights, hunk navigation, and saved Testcase Compare profiles.
- **Task** — Calm **Today · Later · Logbook** workspace with dated sub-steps, drag-and-drop reordering and date moves, previous-day completion straight into Logbook, Undo toasts, and lazy month-by-month Logbook loading.
- **Settings** — Theme, motion, UI size, Acrylic/solid sidebar fallback, desktop tray & login preferences, Testcase Compare profiles, transactional JSON backup & restore, diagnostics/about info, and keyboard shortcuts.

## Security & Architecture

- **Desktop Shell**: Electron (`electron/main.ts`, `electron/preload.ts`) with `sandbox: true`, `contextIsolation: true`, and `nodeIntegration: false`.
- **Authenticated Local API**: Each launch generates a random session token (`X-Snow-Token`) verified in constant time by Express (`apps/api`). `Origin: null` is rejected and packaged builds serve the renderer from the same loopback origin.
- **OS-Backed Key Storage**: Encryption keys for saved API header secrets use Electron `safeStorage` (legacy plaintext `.encryption-key` files are automatically migrated and removed on desktop).
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui, locally bundled `Inter` and `JetBrains Mono` fonts (`@fontsource`).
- **Storage**: Built-in Node.js SQLite (`node:sqlite` `DatabaseSync`) in WAL mode (`snow.db`).
- **Monorepo**: pnpm workspaces (`apps/api`, `apps/web`).

## Project Structure

```text
snow/
├── apps/
│   ├── api/                 # Express API + node:sqlite (snow.db)
│   │   └── src/
│   │       ├── db.ts        # Schema, migrations, DB path resolution
│   │       ├── crypto.ts    # AES-256-GCM encryption (safeStorage-backed in desktop)
│   │       ├── index.ts     # Server bootstrap, auth token middleware, CORS
│   │       ├── services/    # todoService.ts (queries, formatting, lazy logbook)
│   │       └── routes/      # backup.ts, fixtures.ts, links.ts, todos.ts
│   └── web/                 # React 19 + Vite renderer
│       └── src/
│           ├── components/  # Page components + json-diff/, links/, task/, ui/
│           ├── hooks/       # useLinksData.ts, useLinkDragDrop.ts, useTasksData.ts
│           ├── workers/     # jsonDiffWorker.ts (off-thread parsing & diffing)
│           └── lib/         # Typed API clients, auth headers, branded IDs, helpers
├── docs/assets/             # README banner & preview images
├── electron/                # Electron main process, tray, safeStorage, preload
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

### Lint, Typecheck & Test

```bash
pnpm run lint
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
