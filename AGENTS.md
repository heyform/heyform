# AGENTS.md

Based on the [local development guide](https://docs.heyform.net/open-source/local-development).

## Requirements

- Node.js 22.12 or later
- pnpm 12
- Docker and Docker Compose

## Environment variables

Copy the example file in each package. `.env.*` files are ignored by git.

```bash
cp packages/server/.env.example packages/server/.env.local
cp packages/webapp/.env.example packages/webapp/.env.local
```

- Server: see the [configuration docs](https://docs.heyform.net/configuration) for values. The example's `MONGO_URI` and `REDIS_*` defaults match the development Docker services.
- Set `DATABASE_DIALECT=postgres` and `DATABASE_URL` to use the PostgreSQL repositories. The development Compose service listens on port 5432.
- Set `DATABASE_DIALECT=mysql` and a `mysql://` `DATABASE_URL` for MySQL 8.4+ or MariaDB 11.4+. The development Compose services listen on port 3306 (MySQL) and 3307 (MariaDB). Use `?ssl-mode=REQUIRED` or `VERIFY_IDENTITY` for TLS, or `?allowPublicKeyRetrieval=true` without it for MySQL 8.4. The user needs ALTER on the database.
- Webapp: the example already sets the values needed locally:
  - `VITE_HOMEPAGE_URL=http://127.0.0.1:3000`
  - `VITE_COOKIE_DOMAIN=127.0.0.1`
  - `VITE_PROXY_TARGET=http://127.0.0.1:9157`

## Run

Run from the repository root.

```bash
# Start the databases and Redis (keeps running, so use a separate terminal)
pnpm dev:database

pnpm install

# Build the shared packages, then start the server and webapp
pnpm dev
```

| Service | URL                     |
| ------- | ----------------------- |
| Server  | `http://127.0.0.1:9157` |
| Webapp  | `http://127.0.0.1:3000` |
| MongoDB | `127.0.0.1:27017`       |
| MySQL   | `127.0.0.1:3306`        |
| MariaDB | `127.0.0.1:3307`        |
| Redis   | `127.0.0.1:6379`        |

## Test and lint

```bash
pnpm --filter ./packages/server test:unit
# Requires MongoDB, PostgreSQL (CREATEDB), MySQL and MariaDB (root, see test/repository/mysql.ts), and Redis
pnpm --filter ./packages/server test:repository
# With .env, SESSION_KEY and FORM_ENCRYPTION_KEY configured
DATABASE_DIALECT=postgres pnpm --filter ./packages/server test:e2e:docker
pnpm --filter ./packages/webapp test:unit
pnpm lint
```

## Release

Release from an up-to-date `next`. Replace `3.0.6` with the new version.

1. Set `version` to `3.0.6` in `packages/server/package.json` and `packages/webapp/package.json`. These are the only files a release changes.
2. Commit and tag:

   ```bash
   git add packages/server/package.json packages/webapp/package.json
   git commit -m "release: v3.0.6"
   git tag v3.0.6
   ```

3. Push the commit and the tag. The tag triggers `publish-docker-image.yml`, which publishes `heyform/community-edition:v3.0.6` and `latest` to Docker Hub.

   ```bash
   git push origin next v3.0.6
   ```

4. Publish the GitHub release. The webapp's update badge reads the latest release from GitHub.

   ```bash
   gh release create v3.0.6 --title v3.0.6 --generate-notes
   ```
