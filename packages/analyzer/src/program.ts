import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isSourceFile } from './project.ts';
import type { Project } from './project.ts';

export const ROOT = '/p/';
const LIB_DIR = dirname(fileURLToPath(import.meta.resolve('typescript')));
const libCache = new Map<string, ts.SourceFile>();

export function toProjectPath(fileName: string): string | null {
  return fileName.startsWith(ROOT) ? fileName.slice(ROOT.length) : null;
}

/** A compiler program over in-memory files. Only TypeScript's own lib files touch the disk. */
export function createProgram(project: Project): { program: ts.Program; sources: Map<string, ts.SourceFile> } {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2024,
    lib: ['lib.es2024.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    types: [],
    skipLibCheck: true,
  };
  const read = (name: string): string | undefined => {
    const path = toProjectPath(name);
    if (path !== null) return /\.(ts|tsx|mts|cts|json)$/.test(path) ? project.files.get(path) : undefined;
    const base = name.slice(name.lastIndexOf('/') + 1);
    if (!/^lib\.[\w.]+\.d\.ts$/.test(base)) return undefined;
    const full = join(LIB_DIR, base);
    return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
  };
  const host: ts.CompilerHost = {
    fileExists: (name) => read(name) !== undefined,
    readFile: read,
    getSourceFile: (name, languageVersion) => {
      const isLib = toProjectPath(name) === null;
      if (isLib && libCache.has(name)) return libCache.get(name);
      const text = read(name);
      if (text === undefined) return undefined;
      const file = ts.createSourceFile(name, text, languageVersion, true);
      if (isLib) libCache.set(name, file);
      return file;
    },
    getDefaultLibFileName: () => '/lib/lib.d.ts',
    getDefaultLibLocation: () => '/lib',
    writeFile: () => {},
    getCurrentDirectory: () => ROOT,
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    directoryExists: (name) => {
      const prefix = `${name.replace(/\/$/, '')}/`;
      if (!prefix.startsWith(ROOT)) return false;
      const rest = prefix.slice(ROOT.length);
      for (const path of project.files.keys()) if (path.startsWith(rest)) return true;
      return false;
    },
    getDirectories: () => [],
  };
  const roots = [...project.files.keys()].filter((path) => isSourceFile(project, path)).sort();
  const program = ts.createProgram(roots.map((path) => ROOT + path), options, host);
  const sources = new Map<string, ts.SourceFile>();
  for (const path of roots) {
    const source = program.getSourceFile(ROOT + path);
    if (source) sources.set(path, source);
  }
  return { program, sources };
}
