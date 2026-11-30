// Refuses to continue when a tracked file looks like it contains a credential.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const RULES = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['API key', /\bsk-[A-Za-z0-9_-]{24,}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['personal email', /[A-Za-z0-9._%+-]+@(?:gmail|outlook|yahoo|hotmail)[.]com/i],
  ['home directory', /[A-Z]:[/\x5c]Users[/\x5c](?!runner)[A-Za-z]/],
];

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split(String.fromCharCode(0))
  .filter(Boolean);
let hits = 0;
for (const file of files) {
  if (/[.](png|gif|jpg|woff2|ico)$/.test(file) || file === 'scripts/scan-secrets.mjs') continue;
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  for (const [name, re] of RULES) {
    const m = re.exec(text);
    if (m) {
      hits++;
      console.error(`${file}: possible ${name} at line ${text.slice(0, m.index).split('\n').length}`);
    }
  }
}
if (hits) process.exit(1);
console.log(`secret scan: ${files.length} files clean`);
