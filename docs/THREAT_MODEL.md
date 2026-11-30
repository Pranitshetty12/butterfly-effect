# Threat model

**Protected:** the machine and account running the analysis, the reader of a report, and the meaning of PROVEN.
**Attacker:** whoever wrote the analyzed repository, including its file names, git configuration, lockfile, SQL and text.

| Threat | Defence | Test |
| --- | --- | --- |
| Git settings that run programs (`core.fsmonitor`, hooks, lazy fetch) | Settings overridden on every call, minimal environment, no checkout | `analyzer/test/git.test.ts` |
| Option and command injection through revision names | `--end-of-options`, strict check, argument lists instead of a shell | same |
| Path traversal, symlinks, control characters, reserved keys in file names | Files are read from git objects into memory; bad paths are recorded as UNKNOWN | same |
| Install scripts | `npm ci --ignore-scripts`; only dependency fields of `package.json` are used | `sandbox.container.test.ts` |
| Lockfile that points elsewhere | Public registry and integrity hash required for every package | `requests.test.ts` |
| Code that reaches the network | Internal Docker networks, one per version | `sandbox.container.test.ts` |
| Code that reaches the host | Non-root, all capabilities dropped, no new privileges, read-only root, no mounts, no Docker socket, no secrets | `sandbox.container.test.ts`, `hostile.container.test.ts` |
| Fork bombs, memory, endless loops | Process, memory and CPU limits; every call has a timeout; container lifetime is limited | same |
| One version tampering with the other | Separate containers, networks, database roles and databases | `sandbox.container.test.ts` |
| SQL that runs shell commands through `psql` | `\restrict`, unprivileged system user, role without superuser | `sandbox.container.test.ts` |
| Fake results printed to standard output | Results carry a random nonce and travel on a channel the code is not given | `hostile.container.test.ts` |
| Flaky code passed off as a difference | Old against old and new against new first, then five repeats | `labels.test.ts`, `hostile.container.test.ts` |
| Markup in names, code or values | React text nodes, no `innerHTML`, strict CSP without `unsafe-eval`, escaped script-free HTML report | `security.spec.ts`, `cli.test.ts` |
| Terminal and Markdown injection | Control characters escaped, repository text in code spans | `cli.test.ts` |
| Other websites calling the local API | Host check, Origin check, required custom header, listens on 127.0.0.1 | `api.test.ts` |
| Containers left behind | Labels, cleanup in `finally`, on signals and at the next start; CI asserts nothing remains | container tests |

## Accepted risks
- Docker is the boundary. A kernel or runtime escape is out of scope; run on a disposable machine if that matters to you.
- While dependencies are installed the build has internet access. No repository code runs at that point.
- Repository code shares a process with the harness that reports its results. It can falsify its own behavior, for example to hide a change. It cannot falsify the other side.
- Dependencies themselves run inside the sandbox and are trusted no more than the repository.
