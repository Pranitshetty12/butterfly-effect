# Twenty hard questions

**1. Why should I believe PROVEN?** Because there is one function that can grant it, `decideLabel` in `packages/runner/src/functions.ts`, and it checks in order: old agrees with old, new agrees with new, a difference exists, and five of five repeats in new processes matched the first run on both sides. Removing the control checks is one of five mutants in `scripts/mutants.mjs`.

**2. Why is a missing path not "safe"?** The graph is an approximation. `computeImpact` in `analyzer/src/impact.ts` separates `none` from `unknown`, and the label text never says safe.

**3. How is UNKNOWN propagated?** Code with a call that cannot be identified might be calling the changed code. Those places seed a second traversal over everything the first did not reach.

**4. What stops everything becoming reachable?** The traversal state is the node plus how influence arrived (`Mode` in `impact.ts`). After arriving through an argument, influence may go on to stored data and further callees but not back to other callers. It is a small context-sensitive analysis.

**5. Why not just diff text?** `fingerprint.ts` prints a syntax tree without trivia, normalises literals, and has a second form without erased types. A property test inserts random comments and whitespace between tokens and requires no change.

**6. An import now resolves somewhere else and the file is untouched. Do you notice?** Yes. Imported identifiers are printed together with the id of the declaration they resolve to, and the program covers the whole project. There are tests for a swapped import and a swapped re-export.

**7. How do you analyze a repository without running it?** Blobs come from `git cat-file` into memory, and the compiler host in `program.ts` serves them from a map. Nothing is checked out and no dependency is installed for analysis.

**8. Isn't git itself a risk?** A repository's own config can start programs. Every call overrides `core.fsmonitor`, hooks, pager and protocols and disables lazy fetch. A test sets a malicious fsmonitor and checks that it never ran.

**9. How can two databases be identical?** One template per side, built from the base migrations and seed. Extra migrations in the new revision run afterwards on the new template. Every scenario gets its own copy with `CREATE DATABASE ... TEMPLATE`.

**10. `psql` runs `\!`. What about SQL in the repository?** Untrusted SQL runs after `\restrict` with a random token, as an unprivileged user and a database role that owns only its side. A test tries `\!`.

**11. Why does each side get its own network?** So the new version cannot reach the old one or its database and make them agree.

**12. The code under test prints `{"ready":true}`. What happens?** Nothing. Replies are prefixed with a nonce that the supervisor receives on standard input and the worker never sees. See `Channel` in `sandbox.ts` and the `liar` case.

**13. Can it still lie?** About itself, yes: it shares a process with the worker. That is written down as an accepted risk. It cannot alter the other side.

**14. How are inputs generated?** `signature.ts` turns checker types into shapes, `generate.ts` turns shapes into fast-check arbitraries biased towards literals in the changed code and the midpoints between old and new values. That is how 0.5 is found for a change from 0.5 to 0.49.

**15. Why write your own shrinker?** Library shrinking minimises towards generator defaults, which gave negative percentages and prices of 12.5 cents. `simplify.ts` minimises a readability score, prefers positive whole numbers and never leaves the declared type. A property test shows every step lowers the score, so it terminates.

**16. How are request sequences shrunk without taking an hour?** Steps after the first difference cannot have caused it, so they are cut for free. The rest is shrunk in shared rounds: one pair of processes tries candidates for every route at once. See `shrinkAll`.

**17. How does coverage map to source?** Types are stripped, not transpiled, so V8 offsets equal source offsets and the smallest enclosing unit is the function that ran. Under Vitest, where code is transformed, functions are matched by file and name.

**18. What did you get wrong?** The first graph followed calls but not arguments, so `GET /api/invoices` was missing from the hero change. The demo script said no existing test noticed the change; the runtime graph showed that one did.

**19. How do you know the numbers are fair?** They may not be: the benchmark is mine. The judge in `evaluation/oracle` shares no code with the engine, held-out cases ran once, intervals are printed, and `docs/EVALUATION.md` lists disagreements.

**20. Where would it break first at scale?** The impact queue is a linear scan and the compiler program is rebuilt per revision, so very large repositories would be slow before they were wrong. Route comparison is the main cost. The queue would become a heap and unchanged old-side runs would be cached by content hash.
