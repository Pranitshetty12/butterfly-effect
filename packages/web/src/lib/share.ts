import { layoutRings } from '../map/layout.ts';
import { LABELS } from './labels.ts';
import type { Report } from './labels.ts';

const W = 1200;
const H = 630;

/** Draws a 1200 by 630 card of the ripple. Everything on it comes from the report. */
export async function shareImage(report: Report, title: string, headline: string): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const style = getComputedStyle(document.documentElement);
  const color = (name: string): string => style.getPropertyValue(`--${name}`).trim();
  const changed = new Set(report.changes.map((change) => change.id));
  const nodes = report.nodes.filter((node) => node.layer !== 'test' && node.kind !== 'column').map((node) => ({ ...node, changed: changed.has(node.id) }));
  const { places, rings, radius } = layoutRings(nodes, report.edges);
  c.fillStyle = color('ink');
  c.fillRect(0, 0, W, H);
  const cx = 850;
  const cy = H / 2;
  const k = 300 / radius;
  c.strokeStyle = color('contour');
  for (const ring of rings) {
    c.beginPath();
    c.arc(cx, cy, (ring.outer + 18) * k, 0, Math.PI * 2);
    c.stroke();
  }
  const labels = new Map(nodes.map((node) => [node.id, node.label]));
  c.strokeStyle = color('coral');
  c.globalAlpha = 0.5;
  for (const edge of report.edges) {
    const a = places.get(edge.from);
    const b = places.get(edge.to);
    if (!a || !b || labels.get(edge.to) !== 'PROVEN' || !(labels.get(edge.from) === 'PROVEN' || changed.has(edge.from))) continue;
    c.beginPath();
    c.moveTo(cx + a.x * k, cy + a.y * k);
    c.lineTo(cx + b.x * k, cy + b.y * k);
    c.stroke();
  }
  c.globalAlpha = 1;
  for (const node of nodes) {
    const place = places.get(node.id)!;
    c.fillStyle = color(LABELS[node.label].color.slice(6, -1));
    c.beginPath();
    c.arc(cx + place.x * k, cy + place.y * k, node.label === 'PROVEN' ? 6 : node.label === 'NO KNOWN PATH' ? 1.6 : 3, 0, Math.PI * 2);
    c.fill();
  }
  const proven = nodes.filter((node) => node.label === 'PROVEN').length;
  c.fillStyle = color('fg');
  c.font = '500 50px Alegreya';
  wrap(c, title, 60, 150, 430, 56);
  c.font = '30px "Alegreya Sans"';
  wrap(c, headline, 60, 330, 430, 38);
  c.fillStyle = color('coral');
  c.font = '500 34px Alegreya';
  c.fillText(`${proven} proven ${proven === 1 ? 'difference' : 'differences'}`, 60, 470);
  c.fillStyle = color('quiet');
  c.font = '24px "Alegreya Sans"';
  c.fillText(`${report.project}, ${report.mode} analysis`, 60, 520);
  c.fillText('Butterfly Effect', 60, 570);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be made.'))), 'image/png'));
}

function wrap(c: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, line: number): void {
  let current = '';
  for (const word of text.split(' ')) {
    const next = current ? `${current} ${word}` : word;
    if (c.measureText(next).width > width && current) {
      c.fillText(current, x, y);
      y += line;
      current = word;
    } else current = next;
  }
  c.fillText(current, x, y);
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
