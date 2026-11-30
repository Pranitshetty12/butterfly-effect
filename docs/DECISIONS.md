# Decisions

Each entry: what was chosen, why, and what it costs.

## D1. TypeScript 6.0 for the analyzer, not 7
TypeScript 7 (the native port) is `latest` on npm, but it does not ship the in-process Compiler API that the analyzer needs. 6.0.3 is the newest release that does.

## D2. Prisma 7, not 8
Prisma 8 is still a release candidate. 7.10.1 is stable, has no Rust query engine and can generate a client offline, which matters because the sandbox has no internet.

## D3. The demo shop is a standalone npm project
`demo-shop/` is outside the pnpm workspace and has its own `package-lock.json`. The engine must treat it exactly like any unfamiliar repository: installed from its own lockfile with install scripts off. Sharing the monorepo `node_modules` would hide dependency problems.

## D4. Analysis reads git objects, never the working tree
The analyzer reads blobs with `git ls-tree` and `git cat-file` into memory. Nothing from an analyzed repository is written to the host disk, so symlinks and `../` filenames have nothing to escape to.

## D5. The database schema comes from committed SQL migrations
The sandbox applies `prisma/migrations/*/migration.sql` with `psql`. This needs no Prisma schema engine (a binary fetched by an install script, which we refuse to run). Projects without committed migrations get UNKNOWN for database behavior.

## D6. Source reaches the sandbox as a tar stream into tmpfs
No bind mounts at all. The container root filesystem is read-only, dependencies live in an image layer, and source is piped into a size-limited tmpfs.

## D7. Opening questions skipped
The request said not to ask, so defaults were chosen: private repo, Docker Desktop (already installed), noreply email.
