# Architecture

```
git objects ──> analyzer ──> graph + changes + impact ──┐
                                                        ├──> report ──> CLI text, JSON, HTML, job summary
lockfile ──> image ──> sandbox (old | new | Postgres) ──┘         └──> SQLite ──> API ──> web
```

## Packages

| Package | Job | Must never |
| --- | --- | --- |
| `analyzer` | Read two revisions from git, diff them, build the graph, follow influence | Run or install repository code, write to disk |
| `runner` | Build images, run both versions, compare, label, build the report | Trust anything printed by repository code |
| `cli` | Arguments, output formats, exit codes | Print unescaped repository text |
| `api` | Store reports and verdicts, start one live run at a time | Answer anything but localhost |
| `web` | Show the report | Render repository text as markup |
| `evaluation` | Cases, independent judge, baselines, tables | Share code between the judge and the engine |
| `demo-shop` | A normal project with its own lockfile | Depend on the monorepo |

Node runs the TypeScript directly. There is no build step outside the web app.

## Analyzer

1. `git.ts` resolves revisions and reads blobs with hardened settings.
2. `project.ts` keeps supported files in memory and records everything else as a blind spot.
3. `program.ts` gives the TypeScript compiler a virtual file system. Third-party types are absent on purpose: installing them would mean trusting the repository.
4. `graph.ts` turns each file into *units* (functions, methods, constants, routes, hooks, module code) and adds edges. Influence points from cause to effect. Every edge stores file, line, reason, confidence and whether it was inferred or observed.
5. `diff.ts` compares units by fingerprint. A fingerprint is the syntax tree without trivia, and a second one leaves out erased types, so a type-only edit is known not to change behavior. Imported names carry the identity of what they resolve to, so swapping a re-export counts as a change to its users.
6. `impact.ts` runs Dijkstra from the changes over *(node, how influence arrived)* states. A function that is handed a changed argument can store it or pass it on, but does not affect its other callers. Without this rule one changed value would light up half the graph.
7. Blind spots are seeds of a second traversal over whatever the first did not reach. Those nodes are UNKNOWN.

## Proof

Functions:

1. Types become fast-check generators that crowd around the literals in the code and the gaps between old and new values.
2. The same inputs run on old twice and new twice, each in a new process. Old against old and new against new are the controls.
3. The plainest differing input is simplified, staying inside its declared type.
4. Five more new processes per side repeat it.

Routes: recorded sessions, the same sessions at night, sessions followed by every affected list, single requests, and generated sequences built from recorded ones. Each scenario gets its own copy of a template database and its own app. Responses and the full contents of the database are compared. Shrinking and repeating are batched across routes.

`decideLabel` in `functions.ts` is the only place a PROVEN label can come from. It looks at controls first.

## Runtime graph

The project's own Vitest suite runs with precise V8 coverage taken around each test. Functions that ran become observed edges to that test. While routes are compared, coverage around each request gives observed edges to that route. Observed edges are added beside inferred ones and never replace them.

## Report

One JSON document, `Report` in `runner/src/report.ts`. The web app imports its type, so the interface cannot drift from the engine. Shipped samples are compacted engine output from GitHub-hosted runners, produced by `scripts/record-reports.mjs`.

## Web

The map is a plain class that owns PixiJS. React gives it data and receives selections. Labels are HTML positioned over the canvas, chosen each frame by importance and collision, so text stays sharp and zooming reveals features, then routes, then functions. The ripple clock lives outside React. Nothing is drawn while nothing moves.
