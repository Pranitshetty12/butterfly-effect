# Limits

What Butterfly Effect cannot see, and what it does about it.

## Never claimed
- **Safety.** NO KNOWN PATH means this analysis found none. POSSIBLE means nothing differed among the inputs tried.
- **Intent.** A proven difference may be exactly what you wanted. A person marks it expected or unexpected.
- **Completeness of UI effects.** React code is followed but not executed.

## Seen and labelled UNKNOWN
`eval`, `new Function`, computed calls that are not lookups in a known table, calls through `any`, `Reflect`, decorators, computed `import()` and `require`, unresolved relative imports, raw SQL, computed route paths, symlinks, submodules, files over 1 MB, hostile file names, and code in any other language. Anything downstream of such a place that has no known path is UNKNOWN too. A change to a dependency, a lockfile, SQL or another configuration file makes every node that is not otherwise reached UNKNOWN.

## Known blind spots that are not detected
- Prototype changes, getters with side effects, proxies and monkey patching done by dependencies.
- Event emitters and message queues: a handler is linked to the place that registers it, not to the place that emits.
- Values that travel through third-party code and come back.
- `with` statements, `arguments` aliasing and other sloppy-mode corners.
- Type information from dependencies is absent, so a call on a value whose type comes from a dependency is treated as external.

## Too much reach
- Tables are the meeting point of data flow. A function that writes `Stock` reaches every function that reads whole `Stock` rows, even when it wrote a column they ignore. Reads with `select` are precise.
- A function that is affected is assumed to affect everything it writes.
- Server hooks are assumed to affect every route.

## Execution
- Functions need to be exported, outside JSX files, with parameters that can be generated: numbers, strings, booleans, dates, literals, arrays, tuples, records, plain objects and unions of these. Functions that take callbacks, class instances, maps or external types are not called directly.
- At most 48 functions per run.
- `NaN` and infinities are not generated. They are rarely meant and drown out real differences.
- Time, `Math.random`, `crypto.randomUUID`, `randomBytes`, `randomInt` and the Web Crypto equivalents are controlled. The `getRandomValues` function taken directly from `node:crypto`, `performance.now`, `process.hrtime` and worker threads are not. If they matter the controls fail and the label is UNSTABLE.
- Time is held still within a scenario, so code that waits for the clock to move times out.
- Apps must be Fastify with a factory function, and databases need committed SQL migrations.
- Only npm lockfiles (version 2 or newer, public registry, integrity hashes) are installed.
- Code in a hostile repository can lie about its own results by tampering with its own process. It cannot affect the other version or leave the sandbox. See [THREAT_MODEL.md](THREAT_MODEL.md).
