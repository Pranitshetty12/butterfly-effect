declare module 'gifenc' {
  type Palette = number[][];
  export function GIFEncoder(): { writeFrame(index: Uint8Array, width: number, height: number, options: { palette: Palette; delay: number }): void; finish(): void; bytes(): Uint8Array };
  export function quantize(data: Uint8Array, colors: number): Palette;
  export function applyPalette(data: Uint8Array, palette: Palette): Uint8Array;
}
