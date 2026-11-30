export interface TarEntry {
  path: string;
  data: Buffer;
  executable?: boolean;
}

function header(name: string, size: number, type: string, mode: string): Buffer {
  const block = Buffer.alloc(512);
  block.write(name, 0, 100, 'utf8');
  block.write(`000${mode}\0`, 100);
  block.write('0001750\0', 108);
  block.write('0001750\0', 116);
  block.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  block.write('00000000000\0', 136);
  block.write('        ', 148);
  block.write(type, 156);
  block.write('ustar\0', 257);
  block.write('00', 263);
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return block;
}

function padded(data: Buffer): Buffer[] {
  const rest = data.length % 512;
  return rest === 0 ? [data] : [data, Buffer.alloc(512 - rest)];
}

/** A tar archive held in memory, so repository files never touch the host disk. */
export function tar(entries: readonly TarEntry[]): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const bytes = Buffer.from(entry.path, 'utf8');
    if (bytes.length > 99) {
      const long = Buffer.concat([bytes, Buffer.from([0])]);
      parts.push(header('././@LongLink', long.length, 'L', '0644'), ...padded(long));
    }
    parts.push(header(bytes.subarray(0, 99).toString('utf8'), entry.data.length, '0', entry.executable ? '0755' : '0644'), ...padded(entry.data));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}
