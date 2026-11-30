# Evaluation

All numbers are in [EVALUATION_TABLES.md](EVALUATION_TABLES.md), generated from `packages/evaluation/raw` by one command:

```
node packages/evaluation/src/tables.ts
```

## What this is
An **author-made benchmark**. The person who wrote the engine also wrote the shop and the 48 changes. It shows how the system behaves and where it fails. It does not predict how it would do on another codebase.

- 48 changes to the demo shop: 32 development, 16 held out. Half of each set is meant to keep behavior.
- The engine was tuned on the development cases only. The held-out file was written after the last engine change (`accuse no route of a stored difference that was not traced to it`) and the set was run **once**.
- Labels are never read by the engine. They are only compared with the judge.

## The judge
`packages/evaluation/oracle/probe.mjs` knows the shop by hand: dense grids of inputs for every exported domain function and 149 sessions against a real Postgres. It imports no engine code, runs in plain Node and must agree with itself before it is used. A target counts as truly changed when any recorded result differs between the two versions.

The judge is not complete either. When the engine proves something the judge did not see, `oracle/replay.mjs` runs the engine's own example outside the engine. A proof is false only if that replay shows no difference.

## What it shows
- **Nothing false was proven.** 0 false proofs in 86 (62 development, 24 held out). All 24 unchanged cases stayed quiet. Eleven proofs the judge had missed were all real when replayed.
- **Reach is complete here and very broad.** The full static graph contains every target that truly changed (149 of 149), but only about one in twelve targets it names really changed. Tables are the reason: everything that writes a table reaches everything that reads it. POSSIBLE is a weak claim and is labelled as one.
- **The runtime graph added nothing to recall here.** The static graph was already complete for this shop, and observed edges only added eight claims. Its value was test ranking and telling executed code from unexecuted code.
- **Proof finds about half of the truly changed targets.** At the level of whole cases it caught 16 of 16 in development and **6 of 8 held out**.

## The two held-out misses
- `h03-quantity-limit` lowers a limit from 99 to 98. `parseQuantity` takes `unknown`, so it cannot be called with generated inputs, and no generated request sent exactly 99.
- `h06-reserved` changes a comparison in a service that needs a database. A request would have to bring stock down to exactly what is reserved.

Both were labelled POSSIBLE with a path, not safe. Both need a value that only appears by combining a constant with stored data. The engine was not changed afterwards, because the set is meant to be run once.

## Test selection
Across both sets 46 cases had a full run on both versions. 17 tests failed only on the new version, and all 17 had been selected. Each set alone still allows a true miss rate above 25%, so this is not a reason to skip a full run.

## Open source
The newest 12 commits touching source files of two permissively licensed projects, with every attempt counted. Neither uses Fastify or Prisma, so this covers functions only. `fb55/css-what` had two commits that could not be installed because their lockfile entry does not name the npm registry, which the sandbox refuses. `fb55/entities` had real differences proven, for example `encodeHTML("-")` in commit `622209a`. Whether a difference was intended is not something the tool decides, and no precision is claimed because there is no independent truth.

## Drawing
Measured on the author's laptop (GTX 1650, 120 Hz screen, Chrome). Zooming continuously at 2,000 nodes keeps a median frame of 8.3 ms, which is the screen's own limit. At 5,000 nodes the slowest 5% of frames take 17.7 ms. A software renderer or an integrated GPU will be slower and was not measured.

## Not measured
- Any repository with Fastify, Prisma and React other than the demo shop.
- Very large repositories.
- Agreement between several people on what counts as a behavior change.

### One open-source finding in full
Commit [`622209a`](https://github.com/fb55/entities/commit/622209a) of `fb55/entities`, titled "use faster numeric encoding and shorter entity names", was proven to change `encodeHTML("-")` from `&#x2d;` to `&#45;`. Commit `1d737a2`, "preserve compatibility for the next release", was proven to change it back. The engine found both without any configuration or knowledge of the project.
