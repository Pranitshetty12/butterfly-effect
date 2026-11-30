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

## D8. Container work runs on GitHub-hosted runners
The development machine has 8 GB of memory, shared with other work, and could not run two versions plus Postgres. Container tests, the recorded results and the evaluation ran on GitHub-hosted runners. Interface work and the drawing measurements ran locally. One full analysis was later run on the Windows development machine and gave the same three proven results as on Linux.

## D9. Arguments carry influence one way
A function handed a changed argument can store it or pass it on, but its other callers are not affected. Found when `GET /api/invoices` was missing from the hero change.

## D10. UI code stays POSSIBLE, not UNKNOWN
React components and client functions are reachable but never executed. The label says what is true of them (reachable, no difference shown) and the reason says that UI code is not executed.

## D11. One existing shop test notices the hero change
The demo would read better if none did. The test was left alone and every text says "only one".

## D12. Own shrinker instead of the library's
Library shrinking preferred generator defaults and produced negative or fractional prices. `simplify.ts` minimises a readability score and stays inside the declared type.

## D13. Held-out misses stay missed
Two of eight changed held-out cases were not proven. The engine was not changed afterwards.

## D14. Commit history
Files were written in batches and committed as separate logical steps. Branches used to trigger recording and evaluation runs (`record-*`, `eval-*`, `throwaway-*`) are left on the remote because deleting remote branches needs approval.

## D7. Opening questions skipped
The request said not to ask, so defaults were chosen: private repo, Docker Desktop (already installed), noreply email.

## D15. A misnamed recording was left in place
The recorded session "a silver member spends exactly the minimum" spends 51.25, not the 50.00 minimum, so the discount boundary is proven for functions but not for a route. Fixing the recording after the engine was frozen would have changed the inputs of the evaluation, so it stays, and the result shows a real limit.
