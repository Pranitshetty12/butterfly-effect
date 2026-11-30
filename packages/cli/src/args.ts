import { parseArgs } from 'node:util';

export interface AnalyzeOptions {
  command: 'analyze';
  base: string;
  head: string;
  repo: string;
  project: string;
  json: string | null;
  html: string | null;
  summary: string | null;
  staticOnly: boolean;
  failOn: 'proven' | 'unstable' | 'unknown' | 'never';
}

export class UsageError extends Error {}

export const USAGE = `butterfly analyze BASE HEAD [options]

  --repo PATH       git repository to read (default: current directory)
  --project DIR     subdirectory of the repository that holds the project
  --static          skip the sandbox, only follow the code
  --json FILE       write the full report as JSON
  --html FILE       write a self-contained HTML report
  --summary FILE    append a Markdown summary (GitHub job summary)
  --fail-on LEVEL   proven | unstable | unknown | never (default: proven)

Exit codes: 0 nothing at or above the level, 1 found, 2 wrong usage, 3 analysis failed
`;

export function parse(argv: readonly string[]): AnalyzeOptions {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        repo: { type: 'string' },
        project: { type: 'string' },
        json: { type: 'string' },
        html: { type: 'string' },
        summary: { type: 'string' },
        static: { type: 'boolean' },
        'fail-on': { type: 'string' },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { positionals, values } = parsed;
  if (positionals[0] !== 'analyze') throw new UsageError('The only command is "analyze"');
  if (positionals.length !== 3) throw new UsageError('analyze needs a BASE and a HEAD revision');
  const failOn = values['fail-on'] ?? 'proven';
  if (!['proven', 'unstable', 'unknown', 'never'].includes(failOn)) throw new UsageError('--fail-on must be proven, unstable, unknown or never');
  const project = (values.project ?? '').replaceAll('\\', '/').replace(/^\.\/|\/$/g, '');
  if (project.split('/').includes('..') || project.startsWith('/') || /^-|\0/.test(project)) throw new UsageError('--project must be a path inside the repository');
  return {
    command: 'analyze',
    base: positionals[1]!,
    head: positionals[2]!,
    repo: values.repo ?? process.cwd(),
    project,
    json: values.json ?? null,
    html: values.html ?? null,
    summary: values.summary ?? null,
    staticOnly: values.static ?? false,
    failOn: failOn as AnalyzeOptions['failOn'],
  };
}
