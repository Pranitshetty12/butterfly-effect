import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { LABELS } from '../lib/labels.ts';
import type { Camera, MapNode, RippleMap } from './ripple-map.ts';

const SIZE = 132;

/** An overview in the corner. Hidden on small screens, where the fit button does the job. */
export function Minimap({ nodes, camera, map }: { nodes: MapNode[]; camera: Camera; map: RefObject<RippleMap | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const instance = map.current;
    const context = element?.getContext('2d');
    if (!element || !instance || !context) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = SIZE * ratio;
    element.height = SIZE * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style = getComputedStyle(element);
    const { radius, places, rings } = instance.layout;
    const k = SIZE / 2 / radius;
    context.clearRect(0, 0, SIZE, SIZE);
    context.strokeStyle = style.getPropertyValue('--contour');
    context.lineWidth = 0.5;
    for (const ring of rings) {
      context.beginPath();
      context.arc(SIZE / 2, SIZE / 2, (ring.outer + 18) * k, 0, Math.PI * 2);
      context.stroke();
    }
    for (const node of nodes) {
      const place = places.get(node.id);
      if (!place || node.label === 'NO KNOWN PATH') continue;
      context.fillStyle = style.getPropertyValue(LABELS[node.label].color.slice(4, -1));
      const s = node.label === 'PROVEN' ? 3 : 1.6;
      context.fillRect(SIZE / 2 + place.x * k - s / 2, SIZE / 2 + place.y * k - s / 2, s, s);
    }
    const { width, height } = instance.size;
    context.strokeStyle = style.getPropertyValue('--fg');
    context.lineWidth = 1.2;
    const w = (width / camera.scale) * k;
    const h = (height / camera.scale) * k;
    context.strokeRect(SIZE / 2 + camera.x * k - w / 2, SIZE / 2 + camera.y * k - h / 2, w, h);
  }, [nodes, camera, map]);

  const go = (event: React.PointerEvent): void => {
    const instance = map.current;
    if (!instance || (event.type === 'pointermove' && event.buttons === 0)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const k = SIZE / 2 / instance.layout.radius;
    instance.moveTo((event.clientX - box.left - SIZE / 2) / k, (event.clientY - box.top - SIZE / 2) / k);
  };
  return (
    <canvas
      ref={canvas}
      className="paper absolute bottom-3 left-3 hidden cursor-crosshair rounded-full md:block"
      style={{ width: SIZE, height: SIZE }}
      aria-hidden="true"
      onPointerDown={go}
      onPointerMove={go}
    />
  );
}
