// Pixi normally builds functions from strings, which the page's content security policy forbids.
import 'pixi.js/unsafe-eval';
import { Application, Container, Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { Edge, Label, ReportNode } from '../lib/labels.ts';
import { Grid, layoutRings } from './layout.ts';
import type { Layout } from './layout.ts';
import { colorOf, makeTextures, readPalette } from './marks.ts';
import type { Palette } from './marks.ts';

export type MapNode = Pick<ReportNode, 'id' | 'kind' | 'layer' | 'name' | 'label' | 'distance' | 'path'> & {
  changed: boolean;
  /** Shown when zoomed in far enough: where it lives, then its first lines. */
  where?: string;
  code?: string;
};
export type MapEdge = Pick<Edge, 'from' | 'to' | 'kind' | 'origin' | 'confidence'>;

export interface Camera {
  x: number;
  y: number;
  scale: number;
}

export interface LabelSpot {
  id: string;
  name: string;
  x: number;
  y: number;
  side: 'left' | 'right' | 'top';
  strong: boolean;
  faded: boolean;
  /** Extra lines under the name, one zoom level at a time. */
  detail: string;
  width: number;
  label: Label;
  kind: MapNode['kind'];
}

export interface MapEvents {
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onFrame: (camera: Camera, labels: LabelSpot[]) => void;
}

const MIN_SCALE = 0.12;
const MAX_SCALE = 5;
/** How long a change of layout takes, in milliseconds. */
const MORPH = 650;
/** Past these zooms a label also says where the code is, and then shows it. */
const WHERE_SCALE = 2;
const CODE_SCALE = 3.1;

/** Draws the chart with WebGL. React owns the data; this class owns the pixels. */
export class RippleMap {
  readonly #app = new Application();
  readonly #world = new Container();
  readonly #water = new Graphics();
  readonly #edges = new Graphics();
  readonly #trace = new Graphics();
  readonly #wave = new Graphics();
  readonly #marks = new Container();
  readonly #host: HTMLElement;
  readonly #events: MapEvents;
  #palette: Palette;
  #textures: Record<Label | 'drop', Texture> | null = null;
  #nodes: MapNode[] = [];
  #edgeList: MapEdge[] = [];
  #allEdges: readonly MapEdge[] = [];
  #sprites: Sprite[] = [];
  #index = new Map<string, number>();
  #layout: Layout = { places: new Map(), rings: [], radius: 100 };
  #grid = new Grid([]);
  #visible: boolean[] = [];
  #near: Map<string, Set<string>> = new Map();
  #selected: string | null = null;
  #hovered: string | null = null;
  #progress = 1;
  #camera: Camera = { x: 0, y: 0, scale: 1 };
  #target: Camera = { x: 0, y: 0, scale: 1 };
  #animate: boolean;
  #ready = false;
  #dead = false;
  #frame = 0;
  #last = 0;
  #thin = 1;
  #spots: { x: number; y: number; alpha: number }[] = [];
  #from = new Map<string, { x: number; y: number; alpha: number }>();
  #morphStart = -Infinity;
  #velocity = { x: 0, y: 0, at: 0 };
  #fitted = false;
  #still = false;
  readonly frameTimes: number[] = [];

  constructor(host: HTMLElement, events: MapEvents, animate: boolean) {
    this.#host = host;
    this.#events = events;
    this.#animate = animate;
    this.#palette = readPalette(host);
  }

  async start(): Promise<void> {
    await this.#app.init({
      resizeTo: this.#host,
      // Nothing is drawn while nothing moves.
      autoStart: false,
      sharedTicker: false,
      preference: 'webgl',
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
      powerPreference: 'high-performance',
    });
    if (this.#dead) {
      this.#app.destroy(true);
      return;
    }
    this.#app.canvas.setAttribute('aria-hidden', 'true');
    this.#app.canvas.style.display = 'block';
    this.#app.canvas.style.touchAction = 'none';
    this.#host.prepend(this.#app.canvas);
    this.#world.addChild(this.#water, this.#edges, this.#wave, this.#trace, this.#marks);
    this.#app.stage.addChild(this.#world);
    this.#textures = makeTextures(this.#app.renderer, this.#palette);
    this.#ready = true;
    this.#rebuild();
    this.#listen();
    this.#app.renderer.on('resize', this.#onResize);
    this.#touch();
  }

  /** Asks for one more frame. Calls within a frame are merged. */
  #touch(): void {
    if (this.#frame === 0 && this.#ready) this.#frame = requestAnimationFrame(this.#tick);
  }

  #onResize = (): void => {
    if (!this.#fitted) this.fit(true);
    this.#touch();
  };

  destroy(): void {
    this.#dead = true;
    if (!this.#ready) return;
    cancelAnimationFrame(this.#frame);
    this.#app.renderer.off('resize', this.#onResize);
    this.#unlisten();
    this.#app.destroy({ removeView: true }, { children: true, texture: true });
  }

  setData(nodes: MapNode[], edges: readonly MapEdge[]): void {
    const sameShape = nodes.length === this.#nodes.length && nodes.every((node, i) => node.id === this.#nodes[i]!.id && node.changed === this.#nodes[i]!.changed);
    this.#nodes = nodes;
    this.#allEdges = edges;
    if (!sameShape) {
      this.#leave();
      const ids = new Set(nodes.map((node) => node.id));
      this.#edgeList = edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to) && edge.kind !== 'contains');
      this.#layout = layoutRings(nodes, this.#edgeList);
      this.#grid = new Grid(nodes.map((node) => this.#layout.places.get(node.id)!));
      this.#index = new Map(nodes.map((node, i) => [node.id, i]));
      this.#near = new Map();
      for (const edge of this.#edgeList) {
        for (const [a, b] of [[edge.from, edge.to], [edge.to, edge.from]] as const) {
          const set = this.#near.get(a);
          if (set) set.add(b);
          else this.#near.set(a, new Set([b]));
        }
      }
      this.#visible = nodes.map(() => true);
      this.#fitted = false;
    }
    if (this.#ready) this.#rebuild();
  }

  /** Remembers where everything is, so a new layout can be reached by moving instead of jumping. */
  #leave(): void {
    if (!this.#animate || !this.#ready || this.#index.size === 0) return;
    this.#from = new Map([...this.#index].map(([id, i]) => [id, { ...this.#spots[i]! }]));
    this.#morphStart = performance.now();
  }

  setFilter(accept: (node: MapNode) => boolean): void {
    this.#visible = this.#nodes.map(accept);
    this.#drawEdges();
    this.#touch();
  }

  setSelected(id: string | null, move = true): void {
    this.#selected = id;
    this.#drawTrace();
    this.#touch();
    const place = id ? this.#layout.places.get(id) : null;
    if (place && move) this.#keepInView(place.x, place.y);
  }

  /** 0 is the moment of impact, 1 is when the ring has reached the edge. */
  setProgress(value: number): void {
    this.#progress = value;
    this.#drawWave();
    this.#touch();
  }

  setTheme(): void {
    this.#palette = readPalette(this.#host);
    if (!this.#ready) return;
    this.#textures = makeTextures(this.#app.renderer, this.#palette);
    this.#rebuild();
  }

  get layout(): Layout {
    return this.#layout;
  }

  get camera(): Camera {
    return this.#camera;
  }

  get size(): { width: number; height: number } {
    return this.#ready ? { width: this.#app.screen.width, height: this.#app.screen.height } : { width: this.#host.clientWidth, height: this.#host.clientHeight };
  }

  fit(now = false): void {
    const { width, height } = this.size;
    // Names hang off the sides of the chart, so wide maps keep room for them.
    const side = width > 640 ? 138 : width > 480 ? 84 : 6;
    const scale = Math.max(MIN_SCALE, Math.min(width - side * 2, height - 24) / (2 * this.#layout.radius));
    this.#target = { x: 0, y: 0, scale };
    if (now || !this.#animate) this.#camera = { ...this.#target };
    this.#fitted = width > 0 && height > 0;
    this.#touch();
  }

  zoom(factor: number, at?: { x: number; y: number }): void {
    const { width, height } = this.size;
    const point = at ?? { x: width / 2, y: height / 2 };
    const from = this.#target;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, from.scale * factor));
    const wx = (point.x - width / 2) / from.scale + from.x;
    const wy = (point.y - height / 2) / from.scale + from.y;
    this.#target = { x: wx - (point.x - width / 2) / scale, y: wy - (point.y - height / 2) / scale, scale };
    if (!this.#animate) this.#camera = { ...this.#target };
    this.#touch();
  }

  focus(id: string, scale = 2.4): void {
    const place = this.#layout.places.get(id);
    if (!place) return;
    this.#target = { x: place.x, y: place.y, scale };
    if (!this.#animate) this.#camera = { ...this.#target };
    this.#touch();
  }

  moveTo(x: number, y: number): void {
    this.#target = { ...this.#target, x, y };
    this.#camera = { ...this.#camera, x, y };
    this.#touch();
  }

  panBy(dx: number, dy: number): void {
    this.#target = { ...this.#target, x: this.#target.x - dx / this.#target.scale, y: this.#target.y - dy / this.#target.scale };
    if (!this.#animate) this.#camera = { ...this.#target };
    this.#touch();
  }

  /** The connected node that lies most in a direction. Falls back to any node that way. */
  neighbour(id: string, dx: number, dy: number): string | null {
    const from = this.#layout.places.get(id);
    if (!from) return null;
    const score = (other: string): number => {
      const place = this.#layout.places.get(other)!;
      const vx = place.x - from.x;
      const vy = place.y - from.y;
      const along = vx * dx + vy * dy;
      if (along <= 1) return Infinity;
      return Math.hypot(vx, vy) * (2 - along / Math.hypot(vx, vy));
    };
    const pick = (ids: Iterable<string>): string | null => {
      let best: string | null = null;
      let low = Infinity;
      for (const other of ids) {
        const i = this.#index.get(other);
        if (other === id || i === undefined || !this.#visible[i]) continue;
        const value = score(other);
        if (value < low) [best, low] = [other, value];
      }
      return best;
    };
    return pick(this.#near.get(id) ?? []) ?? pick(this.#index.keys());
  }

  #keepInView(x: number, y: number): void {
    const { width, height } = this.size;
    const { scale } = this.#target;
    const sx = (x - this.#target.x) * scale;
    const sy = (y - this.#target.y) * scale;
    const mx = width / 2 - 70;
    const my = height / 2 - 70;
    if (Math.abs(sx) <= mx && Math.abs(sy) <= my) return;
    this.#target = {
      ...this.#target,
      x: Math.abs(sx) > mx ? x - (Math.sign(sx) * mx) / scale : this.#target.x,
      y: Math.abs(sy) > my ? y - (Math.sign(sy) * my) / scale : this.#target.y,
    };
    if (!this.#animate) this.#camera = { ...this.#target };
  }

  #rebuild(): void {
    if (!this.#textures) return;
    for (const sprite of this.#marks.removeChildren()) sprite.destroy();
    this.#sprites = this.#nodes.map((node) => {
      const place = this.#layout.places.get(node.id)!;
      const sprite = new Sprite(this.#textures![node.changed && node.label !== 'PROVEN' ? 'drop' : node.label]);
      sprite.anchor.set(0.5);
      sprite.position.set(place.x, place.y);
      this.#marks.addChild(sprite);
      return sprite;
    });
    if (!this.#fitted) this.fit(this.#from.size === 0);
    this.#settle(performance.now());
    this.#drawWater();
    this.#drawEdges();
    this.#drawTrace();
    this.#drawWave();
    this.#touch();
  }

  /** Places every node for this moment of a move. Returns whether the move is still going. */
  #settle(now: number): boolean {
    const t = Math.min(1, Math.max(0, (now - this.#morphStart) / MORPH));
    const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    this.#spots = this.#nodes.map((node) => {
      const to = this.#layout.places.get(node.id)!;
      const from = t < 1 ? this.#from.get(node.id) : undefined;
      if (from) return { x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease, alpha: 1 };
      return { x: to.x, y: to.y, alpha: this.#from.size > 0 && t < 1 ? Math.max(0, ease * 2 - 1) : 1 };
    });
    this.#sprites.forEach((sprite, i) => sprite.position.set(this.#spots[i]!.x, this.#spots[i]!.y));
    const lines = this.#from.size > 0 && t < 1 ? Math.max(0, ease * 2 - 1) : 1;
    this.#edges.alpha = lines;
    this.#trace.alpha = lines;
    this.#water.alpha = lines;
    if (t >= 1) this.#from.clear();
    return t < 1;
  }

  #drawWater(): void {
    const g = this.#water.clear();
    const { rings, radius } = this.#layout;
    const { contour } = this.#palette;
    for (const ring of rings) {
      g.circle(0, 0, ring.outer + 18).stroke({ color: contour, width: 1, alpha: 0.8, pixelLine: true });
      for (let r = ring.inner; r < ring.outer; r += 22) g.circle(0, 0, r).stroke({ color: contour, width: 1, alpha: 0.25, pixelLine: true });
    }
    g.circle(0, 0, radius).stroke({ color: contour, width: 1, alpha: 0.28, pixelLine: true });
  }

  #curve(g: Graphics, a: { x: number; y: number }, b: { x: number; y: number }): void {
    // Bend towards the centre, the way a current would.
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    g.moveTo(a.x, a.y).quadraticCurveTo(mx * 0.82, my * 0.82, b.x, b.y);
  }

  #drawEdges(): void {
    const g = this.#edges.clear();
    const { contour, coral } = this.#palette;
    const many = this.#edgeList.length > 3000;
    const proven = new Set<MapEdge>();
    for (const node of this.#nodes) {
      if (node.label !== 'PROVEN') continue;
      for (const index of node.path) {
        const edge = this.#allEdges[index];
        if (edge && this.#index.has(edge.from) && this.#index.has(edge.to)) proven.add(edge);
      }
    }
    const dim: MapEdge[] = [];
    for (const edge of this.#edgeList) {
      const a = this.#index.get(edge.from)!;
      const b = this.#index.get(edge.to)!;
      if (!this.#visible[a] || !this.#visible[b]) continue;
      const from = this.#nodes[a]!;
      const to = this.#nodes[b]!;
      if (from.label === 'NO KNOWN PATH' || to.label === 'NO KNOWN PATH') continue;
      // Argument flow and registration are kept for tracing but would only blur the picture.
      if (edge.kind === 'passes' || edge.kind === 'registers' || edge.kind === 'executes') continue;
      if (!proven.has(edge)) dim.push(edge);
    }
    const draw = (edge: MapEdge): void => {
      const a = this.#layout.places.get(edge.from)!;
      const b = this.#layout.places.get(edge.to)!;
      // A straight line is far cheaper to build when there are thousands.
      if (many) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      else this.#curve(g, a, b);
    };
    if (dim.length > 0) {
      for (const edge of dim) draw(edge);
      g.stroke({ color: contour, width: 1, alpha: many ? 0.3 : 0.5, pixelLine: true });
    }
    if (proven.size > 0) {
      for (const edge of proven) draw(edge);
      g.stroke({ color: coral, width: 1.3 * this.#thin, alpha: 0.6 });
    }
  }

  #drawTrace(): void {
    const g = this.#trace.clear();
    const id = this.#selected;
    const i = id === null ? undefined : this.#index.get(id);
    if (i === undefined) return;
    const node = this.#nodes[i]!;
    const color = colorOf(node.label, this.#palette);
    for (const index of node.path) {
      const edge = this.#allEdges[index];
      const a = edge && this.#layout.places.get(edge.from);
      const b = edge && this.#layout.places.get(edge.to);
      if (!a || !b) continue;
      this.#curve(g, a, b);
      g.stroke({ color, width: 3.2 * this.#thin, cap: 'round' });
      g.circle(b.x, b.y, 4 * this.#thin).fill({ color });
    }
    const place = this.#layout.places.get(node.id)!;
    g.circle(place.x, place.y, 15 * this.#thin).stroke({ color: this.#palette.fg, width: 2 * this.#thin });
  }

  #waveRadius(): number {
    return this.#progress * (this.#layout.radius + 30);
  }

  #drawWave(): void {
    const g = this.#wave.clear();
    if (this.#progress <= 0 || this.#progress >= 1) return;
    const r = this.#waveRadius();
    const { coral } = this.#palette;
    g.circle(0, 0, r).stroke({ color: coral, width: 2.4, alpha: 0.9 * (1 - this.#progress * 0.5) });
    for (let i = 1; i <= 3; i++) {
      const inner = r - i * 16;
      if (inner > 0) g.circle(0, 0, inner).stroke({ color: coral, width: 1.4, alpha: (0.4 / i) * (1 - this.#progress * 0.5) });
    }
  }

  #tick = (now: number): void => {
    this.#frame = 0;
    const started = performance.now();
    const delta = Math.min(60, Math.max(1, now - this.#last));
    this.#last = now;
    const t = this.#target;
    const c = this.#camera;
    const k = this.#animate ? 1 - Math.exp(-delta / 90) : 1;
    const moving = Math.abs(t.x - c.x) * c.scale > 0.2 || Math.abs(t.y - c.y) * c.scale > 0.2 || Math.abs(t.scale - c.scale) / c.scale > 0.001;
    if (moving) {
      c.x += (t.x - c.x) * k;
      c.y += (t.y - c.y) * k;
      c.scale += (t.scale - c.scale) * k;
      this.#touch();
      this.#still = false;
    } else if (!this.#still) {
      this.#still = true;
      this.#camera = { ...t };
      this.#touch();
    }

    if (this.#from.size > 0 && this.#settle(now)) this.#touch();
    const { width, height } = this.size;
    const { x, y, scale } = this.#camera;
    this.#world.scale.set(scale);
    this.#world.position.set(width / 2 - x * scale, height / 2 - y * scale);
    // Lines keep their weight on screen instead of growing with the zoom.
    const thin = 1 / Math.max(1, scale);
    if (Math.abs(thin / this.#thin - 1) > 0.18) {
      this.#thin = thin;
      this.#drawTrace();
      if (this.#edgeList.length < 3000) this.#drawEdges();
    }
    this.#paintMarks(scale);
    this.#events.onFrame(this.#camera, this.#labels());
    this.#app.renderer.render(this.#app.stage);
    this.frameTimes.push(performance.now() - started);
    if (this.frameTimes.length > 600) this.frameTimes.shift();
  };

  #paintMarks(scale: number): void {
    const wave = this.#waveRadius();
    const grow = Math.max(0.36, Math.min(1.5, 1 / Math.sqrt(scale)));
    const focus = this.#hovered ?? null;
    const near = focus ? this.#near.get(focus) : null;
    let easing = false;
    for (let i = 0; i < this.#nodes.length; i++) {
      const sprite = this.#sprites[i]!;
      const node = this.#nodes[i]!;
      const place = this.#layout.places.get(node.id)!;
      const r = Math.hypot(place.x, place.y);
      const reached = this.#progress >= 1 || r <= wave;
      sprite.visible = this.#visible[i]!;
      let alpha = reached ? 1 : node.label === 'NO KNOWN PATH' ? 1 : 0.14;
      if (near && node.id !== focus && !near.has(node.id)) alpha *= 0.35;
      alpha *= this.#spots[i]?.alpha ?? 1;
      // Ease towards the wanted strength, so hovering and the ring never blink.
      const gap = alpha - sprite.alpha;
      if (this.#animate && Math.abs(gap) > 0.02) {
        sprite.alpha += gap * 0.28;
        easing = true;
      } else sprite.alpha = alpha;
      // A node swells for a moment as the ring crosses it.
      const crossing = this.#progress < 1 && reached && node.label !== 'NO KNOWN PATH' ? Math.max(0, 1 - (wave - r) / 60) : 0;
      sprite.scale.set(grow * (node.changed ? 1.35 : 1) * (1 + crossing * 0.8));
    }
    if (easing) this.#touch();
  }

  #labels(): LabelSpot[] {
    const { width, height } = this.size;
    const { x, y, scale } = this.#camera;
    const wave = this.#waveRadius();
    const near = this.#hovered ? this.#near.get(this.#hovered) : null;
    const picks: { i: number; rank: number; sx: number; sy: number }[] = [];
    for (let i = 0; i < this.#nodes.length; i++) {
      if (!this.#visible[i]) continue;
      const node = this.#nodes[i]!;
      const place = this.#spots[i] ?? this.#layout.places.get(node.id)!;
      const sx = (place.x - x) * scale + width / 2;
      const sy = (place.y - y) * scale + height / 2;
      if (sx < -40 || sy < -20 || sx > width + 40 || sy > height + 20) continue;
      const rank = this.#rank(node, scale, near);
      if (rank < 100) picks.push({ i, rank, sx, sy });
    }
    picks.sort((a, b) => a.rank - b.rank);
    const taken: [number, number, number, number][] = [];
    const out: LabelSpot[] = [];
    for (const { i, sx, sy } of picks) {
      if (out.length >= 90) break;
      const node = this.#nodes[i]!;
      const place = this.#layout.places.get(node.id)!;
      const strong = node.changed || node.id === this.#selected || node.id === this.#hovered;
      const detail = scale > CODE_SCALE && node.code ? `${node.where ?? ''}\n${node.code}` : scale > WHERE_SCALE ? (node.where ?? '') : '';
      const widest = detail === '' ? 0 : Math.max(...detail.split('\n').map((line) => line.length)) * 7.1 + 16;
      const height = 20 + (detail === '' ? 0 : detail.split('\n').length * 17);
      const w = Math.max(Math.min(230, node.name.length * (node.kind === 'feature' || node.changed ? 8.6 : 7) + 8), Math.min(430, widest));
      const gap = 11 + (node.label === 'PROVEN' ? 3 : 0);
      let side: LabelSpot['side'] = node.changed && Math.hypot(place.x, place.y) < 1 ? 'top' : place.x < -0.5 ? 'left' : 'right';
      // Near an edge the name turns inwards instead of being cut off.
      if (side === 'left' && sx - gap - w < 0 && sx + gap + w < width) side = 'right';
      else if (side === 'right' && sx + gap + w > width && sx - gap - w > 0) side = 'left';
      const left = side === 'right' ? sx + gap : side === 'left' ? sx - gap - w : sx - w / 2;
      const top = side === 'top' ? sy - 34 : sy - 10;
      const box: [number, number, number, number] = [left, top, left + w, top + height];
      if (!strong && taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
      taken.push(box);
      out.push({ id: node.id, detail, width: detail === '' ? 0 : w, name: node.name, x: sx + (side === 'right' ? gap : side === 'left' ? -gap : 0), y: side === 'top' ? sy - 24 : sy, side, strong, faded: this.#progress < 1 && Math.hypot(place.x, place.y) > wave, label: node.label, kind: node.kind });
    }
    return out;
  }

  /** Smaller is more important. 100 and above is hidden at this zoom. */
  #rank(node: MapNode, scale: number, near: Set<string> | null | undefined): number {
    if (node.id === this.#selected || node.id === this.#hovered) return 0;
    if (node.changed) return 1;
    if (near?.has(node.id)) return 4;
    if (node.kind === 'feature') return 2;
    const quiet = node.label === 'NO KNOWN PATH';
    // With few parts on the chart there is room to name nearly all of them.
    if (this.#nodes.length < 110) return node.label === 'PROVEN' ? (node.kind === 'route' ? 3 : 5) : node.kind === 'table' || node.kind === 'component' || scale > 1.2 ? 9 : 100;
    if (node.kind === 'route') return scale > (quiet ? 1.2 : 0.62) ? (node.label === 'PROVEN' ? 5 : 8) : 100;
    if (node.kind === 'table') return scale > (quiet ? 1.2 : 0.7) ? 7 : 100;
    if (node.label === 'PROVEN') return scale > 0.75 ? 6 : 100;
    if (node.kind === 'component') return scale > 1 ? 10 : 100;
    if (node.kind === 'column') return scale > 2.1 ? 14 : 100;
    return scale > (quiet ? 2 : 1.35) ? 12 : 100;
  }

  // Pointer handling
  #pointers = new Map<number, { x: number; y: number }>();
  #dragged = 0;
  #spread = 0;

  #local(event: PointerEvent | WheelEvent): { x: number; y: number } {
    const box = this.#app.canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  #hit(point: { x: number; y: number }): string | null {
    const { width, height } = this.size;
    const { x, y, scale } = this.#camera;
    const i = this.#grid.nearest((point.x - width / 2) / scale + x, (point.y - height / 2) / scale + y, 18 / scale, (index) => this.#visible[index]!);
    return i < 0 ? null : this.#nodes[i]!.id;
  }

  #onDown = (event: PointerEvent): void => {
    this.#app.canvas.setPointerCapture(event.pointerId);
    this.#pointers.set(event.pointerId, this.#local(event));
    this.#velocity = { x: 0, y: 0, at: performance.now() };
    this.#dragged = 0;
    this.#spread = 0;
  };

  #onMove = (event: PointerEvent): void => {
    const point = this.#local(event);
    const before = this.#pointers.get(event.pointerId);
    if (!before) {
      const hit = this.#hit(point);
      if (hit !== this.#hovered) {
        this.#hovered = hit;
        this.#app.canvas.style.cursor = hit ? 'pointer' : 'grab';
        this.#events.onHover(hit);
        this.#touch();
      }
      return;
    }
    this.#pointers.set(event.pointerId, point);
    if (this.#pointers.size === 2) {
      const [a, b] = [...this.#pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.#spread > 0) {
        this.zoom(spread / this.#spread, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        this.#camera = { ...this.#target };
      }
      this.#spread = spread;
      this.#dragged = 99;
      return;
    }
    this.#dragged += Math.hypot(point.x - before.x, point.y - before.y);
    if (this.#dragged > 4) {
      const dx = point.x - before.x;
      const dy = point.y - before.y;
      const now = performance.now();
      const dt = Math.max(1, now - this.#velocity.at);
      this.#velocity = { x: this.#velocity.x * 0.6 + (dx / dt) * 0.4, y: this.#velocity.y * 0.6 + (dy / dt) * 0.4, at: now };
      this.panBy(dx, dy);
      this.#camera = { ...this.#target };
    }
  };

  #onUp = (event: PointerEvent): void => {
    const point = this.#pointers.get(event.pointerId);
    this.#pointers.delete(event.pointerId);
    if (point && event.type === 'pointerup' && this.#dragged <= 4) this.#events.onSelect(this.#hit(point));
    // Let go while moving and the chart drifts to a stop.
    else if (this.#animate && this.#pointers.size === 0 && this.#dragged < 90 * 50 && performance.now() - this.#velocity.at < 60) this.panBy(this.#velocity.x * 160, this.#velocity.y * 160);
  };

  #onLeave = (): void => {
    if (this.#hovered === null) return;
    this.#hovered = null;
    this.#events.onHover(null);
    this.#touch();
  };

  #onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.zoom(Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.04 : 0.0016)), this.#local(event));
  };

  #onDouble = (event: MouseEvent): void => {
    const hit = this.#hit(this.#local(event as PointerEvent));
    if (hit) this.focus(hit);
  };

  #listen(): void {
    const { canvas } = this.#app;
    canvas.addEventListener('pointerdown', this.#onDown);
    canvas.addEventListener('pointermove', this.#onMove);
    canvas.addEventListener('pointerup', this.#onUp);
    canvas.addEventListener('pointercancel', this.#onUp);
    canvas.addEventListener('pointerleave', this.#onLeave);
    canvas.addEventListener('wheel', this.#onWheel, { passive: false });
    canvas.addEventListener('dblclick', this.#onDouble);
  }

  #unlisten(): void {
    const { canvas } = this.#app;
    canvas.removeEventListener('pointerdown', this.#onDown);
    canvas.removeEventListener('pointermove', this.#onMove);
    canvas.removeEventListener('pointerup', this.#onUp);
    canvas.removeEventListener('pointercancel', this.#onUp);
    canvas.removeEventListener('pointerleave', this.#onLeave);
    canvas.removeEventListener('wheel', this.#onWheel);
    canvas.removeEventListener('dblclick', this.#onDouble);
  }
}
