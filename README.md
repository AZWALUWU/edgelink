# EdgeLink

Personal URL shortener built with React, Cloudflare Pages Functions, D1, and KV. Create short links, manage aliases and expiry, then redirect visitors through `/r/:slug`.

**Live demo:** [edgelink-01a.pages.dev](https://edgelink-01a.pages.dev)  
**Status:** Personal MVP. Review the limitations and security notes below before public use.

## Screenshots

| Sign in | Link dashboard |
| --- | --- |
| ![EdgeLink sign-in screen](https://raw.githubusercontent.com/AZWALUWU/edgelink/main/docs/screenshots/auth.png) | ![EdgeLink dashboard](https://raw.githubusercontent.com/AZWALUWU/edgelink/main/docs/screenshots/dashboard.png) |

## Features

- Email and password registration and sign-in with HttpOnly session cookies.
- Create links with optional custom aliases and expiration dates.
- Enable, disable, edit, and delete links.
- HTTP 302 redirects at `/r/:slug`.
- Click-event recording and a per-link analytics API.
- URL protocol validation and a basic KV-backed creation rate limit.

## Stack

React, TypeScript, Vite, Hono, Cloudflare Pages Functions, D1, KV, Wrangler.

## Run locally

Requirements: Node.js and npm. From the project directory:

```sh
npm install
npm run dev
```

`npm run dev` applies local D1 migrations, builds the app, then starts Wrangler Pages at `http://127.0.0.1:8788`. Use that URL, not Vite's `5173` port. Local D1/KV state is separate from production.

Useful checks:

```sh
npm run build
npm run test
npm run lint
```

## Deploy

To deploy to your own Cloudflare account, create the D1 database and KV namespaces, update the binding IDs in `wrangler.toml`, create a Pages project named `edgelink`, and authenticate Wrangler. Then:

```sh
npm run db:migrate:remote
npx wrangler pages deploy dist --project-name edgelink --branch main
```

Set a strong `JWT_SECRET` with `npx wrangler pages secret put JWT_SECRET --project-name edgelink` before deployment. Do not put secret values in this repository or in `wrangler.toml`. The production database should have the migrations applied before accepting registrations.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/links`, `POST /api/links`, `PATCH /api/links/:id`, `DELETE /api/links/:id`
- `GET /api/links/:id/analytics`
- `GET /r/:slug`

Authenticated endpoints use the session cookie. Link URLs use the deployed host with `/r/` followed by the slug.

## Current limitations

- QR codes and a visual analytics dashboard are not implemented; analytics are available through the API.
- Click logging is asynchronous and may miss events. KV propagation is eventually consistent, so link changes may not appear immediately everywhere.
- The KV rate limit is approximate and is not atomic under concurrent requests.
- Registration is open. Add an access policy before using this as a private-only service.
- Account recovery, email verification, account deletion, and automatic data retention are not implemented.

## License

No license has been added. All rights reserved unless the owner adds one.
