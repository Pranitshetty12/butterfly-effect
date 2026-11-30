import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

export interface DockerResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface DockerOptions {
  input?: Buffer | string;
  timeoutMs?: number;
  /** Stop collecting output past this size. */
  maxBytes?: number;
}

/** Arguments are passed as a list and never through a shell. */
export function docker(args: readonly string[], options: DockerOptions = {}): Promise<DockerResult> {
  const { input, timeoutMs = 60_000, maxBytes = 64_000_000 } = options;
  return new Promise((resolve, reject) => {
    const child = spawn('docker', [...args], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ code: -1, stdout, stderr: `${stderr}\ntimed out after ${timeoutMs} ms` });
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < maxBytes) stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < 200_000) stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

export async function dockerOk(args: readonly string[], options: DockerOptions = {}): Promise<string> {
  const result = await docker(args, options);
  if (result.code !== 0) throw new Error(`docker ${args[0]} failed: ${(result.stderr || result.stdout).trim().slice(-1500)}`);
  return result.stdout;
}

export function dockerStream(args: readonly string[]): ChildProcessWithoutNullStreams {
  return spawn('docker', [...args], { windowsHide: true });
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    return (await docker(['version', '--format', '{{.Server.Os}}'], { timeoutMs: 15_000 })).stdout.trim() === 'linux';
  } catch {
    return false;
  }
}
