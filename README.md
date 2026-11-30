# Butterfly Effect

![The map of a shop. Everything is switched on, and the few proven parts spread into all 250. A coral ring then travels out from one changed constant and lights each part it reaches. One route is traced back to the change, the view zooms in until file names and code appear, and zooms out again.](docs/images/map.webp)

Change one line of code and watch its effects ripple through functions, APIs, database tables and product features. Then **prove which behavior really changed** by running the old and new versions side by side and showing the exact input that differs.

```
node start.mjs
```

That is the only command a fresh clone needs (Node 24). It opens recorded results from the real engine at <http://localhost:4400>. With Docker running you can also analyze a change live.

```
pnpm butterfly analyze main my-branch --repo path/to/project --html report.html
```

## What you get

Every report opens on one sentence and one picture. The map above is there when you want to explore.

![Dragging a rounding constant from 0.5 to 0.49 sends lines out to six of the seven parts of a shop, each showing a total that moves from 10.31 to 10.30, while the tax on an invoice moves from $0.36 to $0.35.](docs/images/hero.gif)

For the change `ROUNDING_POINT = 0.5` → `0.49` in the demo shop:

| | |
| --- | --- |
| Smallest input | `roundCents(0.5)` was `1`, is `0` |
| Shortest session | create a cart, add one book, order, read the invoice |
| What a customer sees | tax $0.36 → $0.35, total $10.31 → $10.30 |
| What was stored | `Order`, `Invoice` and `InvoiceLine` rows, column by column |
| Evidence | each version agreed with itself, then 5 of 5 repeats differed |
| Existing tests that notice | 1 of 34 |
| A copyable failing test | yes, for every difference |

A refactor of four functions in the same files: **nothing proven**, 161 parts reachable.

## Labels

| Label | Meaning |
| --- | --- |
| **PROVEN** | Both versions agreed with themselves, and old and new differed in 5 of 5 new processes |
| **POSSIBLE** | Reachable, but no difference found |
| **UNSTABLE** | A version disagreed with itself, so nothing can be concluded |
| **UNKNOWN** | The analysis or the execution could not see far enough |
| **NO KNOWN PATH** | Not found by this analysis. Never called safe |

## Measured

An author-made benchmark: 48 changes to the demo shop, judged by an independent program that shares no code with the engine. Counts and 95% intervals are in [docs/EVALUATION.md](docs/EVALUATION.md).

| | Development (32) | Held out, run once (16) |
| --- | --: | --: |
| Changed cases with a proven difference | 16 of 16 | 6 of 8 |
| Unchanged cases kept quiet | 16 of 16 | 8 of 8 |
| False proofs | 0 of 62 | 0 of 24 |
| Truly changed targets inside the static reach | 102 of 102 | 47 of 47 |
| Targets in the reach that truly changed | 8.5% | 8.6% |
| Truly changed targets that were proven | 52.9% | 44.7% |
| Failing tests missed by test selection | 0 of 10 | 0 of 7 |
| Median time for one analysis | 95 s | 97 s |

Also tried on 24 real commits of two open-source projects, with every attempt reported. The map zooms at a median of 8.3 ms per frame with 2,000 nodes on a GTX 1650 laptop.

## How it works

1. **Semantic diff** by syntax tree. Formatting, comments and type-only edits are told apart from behavior.
2. **Influence graph** from constant to function, service, route, table, React component and feature. Every edge has a file, line, reason and confidence. Runtime coverage adds observed edges and never replaces inferred ones.
3. **Proof** in two isolated containers with identical databases: controls first, typed and recorded inputs, shrinking, five repeats.
4. **Unknowns stay unknown.** Anything that might be hiding behind `eval`, a computed call, raw SQL or unsupported code is marked, along with everything downstream of it.

Read more: [architecture](docs/ARCHITECTURE.md), [limits](docs/ANALYSIS_LIMITS.md), [threat model](docs/THREAT_MODEL.md), [evaluation](docs/EVALUATION.md), [design](docs/DESIGN.md), [decisions](docs/DECISIONS.md), [two-minute demo](docs/DEMO_SCRIPT.md), [twenty hard questions](docs/INTERVIEW.md).

## Limits worth knowing first

- TypeScript with Node, Fastify, Prisma on Postgres, React and Vitest. Anything else is labelled UNKNOWN.
- Reachability is deliberately broad. Expect many POSSIBLE marks and read the PROVEN ones.
- About half of the truly changed functions and routes are proven. A change that needs one exact combination of stored data and input can stay POSSIBLE.
- React code is followed but not executed.
- Analyzed code runs without internet, secrets, mounts or root, but Docker is the boundary.
- No hosted service, no model and no API key.

## In CI

```yaml
- uses: actions/checkout@v7
  with: { fetch-depth: 0 }
- uses: Pranitshetty12/butterfly-effect@v1.0.0
  with: { project: path/to/project, fail-on: never }
```

It writes a job summary and a JSON report. `--fail-on proven|unstable|unknown|never` sets the exit code.

## Development

```
pnpm install
pnpm test                # unit and property tests
pnpm test:container      # needs Docker
pnpm --filter @butterfly/web exec playwright test
node scripts/mutants.mjs # break five critical rules and check that tests notice
node packages/evaluation/src/tables.ts
```

MIT licensed.
