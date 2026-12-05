# VelvetFocus

## Features

- Focus and break timers with cycle progress, browser-tab countdown, and floating timer.
- Editable task categories, optional signup starter categories for work, school, and personal use, looping audio, completion chime, and browser notifications.
- Automatic and manual session logging, searchable history sortable by date, task, category, or duration, and weekly statistics.
- Account authentication and optional email-based password recovery.
- Guest focus and break timers: completed sessions stay in this browser and transfer automatically after signup or sign-in; history, stats, and preferences require an account.
- Password-confirmed account deletion removes the account and its session history.
- Installable home-screen app with a standalone window and VelvetFocus icon.

The included lo-fi selections are from [OpenLo-Fi](https://github.com/btahir/open-lofi), whose catalog identifies them as CC0-1.0. Choose a session track on Focus or preview and save a default in Preferences. The default is Random, which picks a track at the start of each focus session; a manual selection before starting takes precedence.

On iPhone and iPad, use the device volume controls to adjust the music. Other supported devices use the in-app volume slider.

Sign-in persists in the same browser or installed app until you sign out, browser data is cleared, or the seven-day session expires. On a shared device, sign out to protect your account. Browser and installed-app storage may be separate. Unfinished timers remain specific to the current browser session.

Guest sessions are stored on the device until successfully transferred or browser data is cleared. On shared devices, anyone who signs in can transfer unclaimed guest sessions. Once a transfer starts, remaining sessions are tied to that account for safe retries; transferring requires a browser with Web Locks support.

## Home screen

Open VelvetFocus over HTTPS on your device. On iPhone or iPad, use Safari's Share menu and choose **Add to Home Screen**. On Android, use the browser menu to install the app or add it to your home screen; wording and availability vary by browser. The installed app opens separately and may require you to sign in again. An internet connection is required; the app does not cache content for offline use.

After a completed focus session, mobile browser users can dismiss a home-screen suggestion. The dismissal is remembered in that browser; it is not shown when the app is already open in standalone mode. Installed apps can use separate storage, so guests should sign up or sign in from their browser to transfer sessions before switching to the installed app.

## Setup

1. Install Node.js 22.22.3 or later, npm, and MongoDB Community Server (`mongod` on `PATH`).
2. Install dependencies and create the API settings file:

   ```sh
   npm install
   cp apps/api/.env.example apps/api/.env
   ```

3. Configure `apps/api/.env` using the variables below. Keep it private.
4. Start MongoDB with `npm run dev:db`, then start the app in another terminal with `npm run dev`. If MongoDB is already running, skip `npm run dev:db`.
5. Open [localhost:4200](http://localhost:4200).

## Environment variables

| Variable                                  | Requirement                                                                                                                                      |
|-------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------|
| `MONGODB_URI`                             | Required: MongoDB connection URI.                                                                                                                |
| `AUTH_JWT_SECRET`                         | Required: unique random signing secret of at least 32 characters.                                                                                |
| `PORT`, `API_PORT`                        | Optional: hosting-provided `PORT` takes priority over `API_PORT`, then defaults to `3000`. Update `apps/web/proxy.conf.json` if changed locally. |
| `WEB_APP_ORIGIN`                          | Required in production: HTTPS app origin. Defaults to `http://localhost:4200` locally.                                                           |
| `NODE_ENV`                                | Set to `production` in production.                                                                                                               |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` | Required for password recovery; leave `SMTP_PASSWORD` empty to disable it.                                                                       |
| `SMTP_PORT`, `SMTP_SECURE`                | Optional: default to `465` and `true`.                                                                                                           |
| `SMTP_FROM`                               | Optional: defaults to `SMTP_USER`.                                                                                                               |

Never commit credentials or database connection strings containing secrets.
When SMTP is disabled, the login page hides password recovery and direct recovery requests show it as unavailable.
Account deletion requires MongoDB transactions (a replica set or sharded cluster). Standalone MongoDB supports the rest of the app, but account deletion returns an unavailable message. Deletion also clears the current browser session’s account-specific timer and audio data; device-local notification and chime settings are shared browser settings.

## Tests

```sh
npm test                           # API and web unit tests
npx playwright install chromium   # Install the browser used by Playwright
npm run test:e2e                  # 60 browser runs covering 49 core scenarios
npm run test:e2e:integration      # 6 optional real-API browser workflows
npm run typecheck:e2e --workspace @velvetfocus/web
```

- Set `TEST_MONGODB_URI` to a local MongoDB server to run API integration tests; they create and remove uniquely named test databases.
- Set `TEST_API_URL` to an isolated API backed by a dedicated disposable database to run the full-stack browser workflows. They do not clean up their data and never use production or shared databases. The regular browser command also runs these workflows when this variable is set.
- The default browser suite runs 43 desktop and 17 mobile cases. Tests tagged `@mobile` run in both projects; `@mobile-only` tests run only on mobile. Full-stack scenarios are grouped in `apps/web/e2e/fullstack.integration.spec.ts` and are skipped unless `TEST_API_URL` is set.

## Build and deployment

Run `npm run build` to compile both applications. The frontend output is in `apps/web/dist/web/browser/`; the API output is in `apps/api/dist/src/`.

Configure the web server to serve the frontend and forward `/api/` requests to the API. `apps/web/src/.htaccess` provides Apache route fallback rules only; hosting-specific process configuration belongs on the server. Preserve the server's existing `.htaccess` when uploading frontend files.
