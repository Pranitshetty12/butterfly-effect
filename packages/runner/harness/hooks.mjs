// Lets Node run project TypeScript as it is, including imports without extensions.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const isFile = (path) => existsSync(path) && statSync(path).isFile();

function candidate(specifier, parentURL) {
  if (!/^\.{1,2}(\/|$)/.test(specifier) || !parentURL?.startsWith('file:')) return null;
  const base = join(dirname(fileURLToPath(parentURL)), specifier);
  const options = [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, join(base, 'index.ts'), base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base.replace(/\.mjs$/, '.mts')];
  return options.find(isFile) ?? null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const path = candidate(specifier, context.parentURL);
    if (path) return { url: pathToFileURL(path).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!/^file:.*\.[mc]?ts$/.test(url) || url.includes('/node_modules/')) return nextLoad(url, context);
    const text = readFileSync(fileURLToPath(url), 'utf8');
    let source;
    try {
      // Strip keeps every offset, so coverage maps straight back to the source.
      source = stripTypeScriptTypes(text, { mode: 'strip' });
    } catch {
      source = stripTypeScriptTypes(text, { mode: 'transform', sourceMap: true, sourceUrl: url });
    }
    return { format: 'module', source, shortCircuit: true };
  },
});
