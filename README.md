# VelvetFocus

Lo-Fi Pomodoro Timer & Session Logger

## Development setup

Requirements: Node.js 22.22.3 or later and npm.

1. Install the monorepo dependencies:

   ```sh
   npm install
   ```

2. Create the API environment file and set `MONGODB_URI` to a MongoDB database you can access:

   ```sh
   cp apps/api/.env.example apps/api/.env
   ```

3. Start the Angular client and API together:

   ```sh
   npm run dev
   ```

   The client is served at `http://localhost:4200`; requests to `/api` are proxied to the API on port `3000`.

Useful commands:

```sh
npm run build
npm test
npm run dev:web
npm run dev:api
```

See [the design reference notes](docs/design-reference.md) before implementing any screen. The desktop and mobile Figma prototypes are the required visual source of truth.
