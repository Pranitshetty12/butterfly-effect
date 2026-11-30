import { Graphics } from 'pixi.js';
import type { Renderer, Texture } from 'pixi.js';
import type { Label } from '../lib/labels.ts';

export interface Palette {
  ink: string;
  basin: string;
  sheet: string;
  contour: string;
  fg: string;
  quiet: string;
  coral: string;
  gold: string;
  violet: string;
  rust: string;
  link: string;
}

export function readPalette(element: Element): Palette {
  const style = getComputedStyle(element);
  const get = (name: string): string => style.getPropertyValue(`--${name}`).trim() || '#888888';
  return { ink: get('ink'), basin: get('basin'), sheet: get('sheet'), contour: get('contour'), fg: get('fg'), quiet: get('quiet'), coral: get('coral'), gold: get('gold'), violet: get('violet'), rust: get('rust'), link: get('link') };
}

export function colorOf(label: Label, palette: Palette): string {
  return { PROVEN: palette.coral, POSSIBLE: palette.gold, UNSTABLE: palette.rust, UNKNOWN: palette.violet, 'NO KNOWN PATH': palette.quiet }[label];
}

/** The same shapes as the SVG marks, so the legend and the map always agree. */
function draw(label: Label, palette: Palette): Graphics {
  const g = new Graphics();
  const color = colorOf(label, palette);
  switch (label) {
    case 'PROVEN':
      g.circle(0, 0, 10).stroke({ color, width: 1.6, alpha: 0.75 });
      g.circle(0, 0, 6).fill({ color });
      break;
    case 'POSSIBLE':
      g.circle(0, 0, 5.4).fill({ color: palette.basin }).stroke({ color, width: 1.8 });
      break;
    case 'UNSTABLE':
      g.poly([0, -7.5, 7, 5.5, -7, 5.5]).fill({ color: palette.basin }).stroke({ color, width: 1.8 });
      break;
    case 'UNKNOWN':
      g.rect(-5.5, -5.5, 11, 11).fill({ color: palette.basin }).stroke({ color, width: 1.6 });
      g.moveTo(-5.5, 1.5).lineTo(-1.5, 5.5).moveTo(-5.5, -4).lineTo(4, 5.5).moveTo(-1.5, -5.5).lineTo(5.5, 1.5).stroke({ color, width: 1.1 });
      break;
    default:
      g.circle(0, 0, 2.6).fill({ color, alpha: 0.8 });
  }
  return g;
}

const ALL: Label[] = ['PROVEN', 'POSSIBLE', 'UNSTABLE', 'UNKNOWN', 'NO KNOWN PATH'];

export function makeTextures(renderer: Renderer, palette: Palette): Record<Label | 'drop', Texture> {
  const out = {} as Record<Label | 'drop', Texture>;
  // The change itself: the one drop that everything else answers to.
  const drop = new Graphics();
  drop.circle(0, 0, 11).stroke({ color: palette.fg, width: 1.4, alpha: 0.6 });
  drop.circle(0, 0, 6.5).fill({ color: palette.fg });
  out.drop = renderer.generateTexture({ target: drop, resolution: 4, antialias: true });
  drop.destroy();
  for (const label of ALL) {
    const g = draw(label, palette);
    out[label] = renderer.generateTexture({ target: g, resolution: 4, antialias: true });
    g.destroy();
  }
  return out;
}
