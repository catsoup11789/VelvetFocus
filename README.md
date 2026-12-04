# VelvetFocus

Lo-Fi Pomodoro Timer & Session Logger

## Development setup

Requirements: Node.js 22.22.3 or later and npm.

### First-time setup

From the project folder in Terminal, install dependencies and create the API settings file:

```sh
npm install
cp apps/api/.env.example apps/api/.env
```

Keep `apps/api/.env` private; it is ignored by git. To enable password recovery, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and optionally `SMTP_FROM` in that file using your mail provider's settings. `SMTP_FROM` defaults to `SMTP_USER`. Use a hostname matching the server's TLS certificate; do not disable certificate verification. Without an SMTP password, the rest of the app runs, but password recovery is unavailable.

### Launch in WebStorm

Install MongoDB Community Server for your operating system and make sure `mongod` is available on your `PATH`. Make sure the first-time setup above is complete and `apps/api/.env` exists. In WebStorm's run-configuration selector, start **VelvetFocus - MongoDB** and leave it running. Then start **VelvetFocus - App**. The first configuration starts MongoDB using the project-local `.data/mongodb` directory; the second runs the API and Angular dev server.

Open **http://localhost:4200/auth/signup** in your browser and create an account. Sign in later at **http://localhost:4200/auth/login**. The Angular app is on port `4200`; its `/api` requests are sent to the API on port `3000`, which stores account and application data in MongoDB.

Stop each configuration with the red **Stop** button in WebStorm. The local MongoDB files remain in `.data/mongodb` (excluded from git).

### Launch from Terminal

If you prefer Terminal, open two windows in the project folder. MongoDB Community Server must be installed, and `mongod` must be available on your `PATH`.

In Terminal 1, start MongoDB and leave that window open:

```sh
npm run dev:db
```

In Terminal 2, start the API and Angular app:

```sh
npm run dev
```

Stop either process with `Ctrl+C` in its Terminal window.

If you already run MongoDB another way, skip Terminal 1 and set `MONGODB_URI` in `apps/api/.env` to that database.

Useful commands:

```sh
npm run build
npm test
npx playwright install chromium
npm run test:e2e
npm run dev:web
npm run dev:api
```

The browser test command checks authentication, profile, history, and focus screens at phone, tablet, desktop, and 320px widths, including axe accessibility and keyboard-flow checks.

Session-history API integration tests can be run with `TEST_MONGODB_URI` set to a local MongoDB server; they create and remove a uniquely named test database. For example: `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test --workspace @velvetfocus/api`.

The Focus page uses your saved timer and audio preferences. Completed focus sessions are saved to history; skipped or reset timers are not. Timer progress and unsaved completions are retained in the current browser tab. Signing out pauses the timer, and leaving Focus stops audio.

The audio player currently uses a temporary original loop in `apps/web/public/audio/placeholder.wav`. Replace it with a properly licensed WAV file at the same path when your audio is ready; change the track label in `apps/web/src/app/focus/focus.html` as needed. The placeholder can be regenerated with `python3 tools/generate-placeholder-audio.py`.

The Stats page counts both manually entered and timer-completed sessions, grouped into local calendar weeks (Monday through Sunday). Select this week, last week, or any other week. The streak counts consecutive local days with sessions, ending on the selected week's last day or the preceding day; for the current week it is anchored to today or yesterday. It can extend beyond the selected week.

See [the design reference notes](docs/design-reference.md) before implementing any screen. The desktop and mobile Figma prototypes are the required visual source of truth.
