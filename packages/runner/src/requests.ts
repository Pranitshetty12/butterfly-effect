import fc from 'fast-check';
import { bestMatches } from '@butterfly/analyzer';
import type { RouteInfo } from '@butterfly/analyzer';
import type { Scenario, ScenarioStep } from './report.ts';

export const DAY_CLOCK = '2026-03-05T14:30:00.000Z';
/** Evening in the Americas, already tomorrow in UTC. */
export const NIGHT_CLOCK = '2026-04-01T02:30:00.000Z';

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/** Reads a recording file. Anything malformed is dropped. */
export function parseRecording(text: string): Scenario[] {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw?.scenarios)) return [];
  const out: Scenario[] = [];
  for (const item of raw.scenarios) {
    const steps: ScenarioStep[] = (Array.isArray(item?.steps) ? item.steps : [])
      .filter((step: any) => METHODS.has(step?.method) && typeof step.url === 'string' && step.url.startsWith('/') && step.url.length < 2000)
      .map((step: any) => ({ method: step.method, url: step.url, ...(step.body === undefined ? {} : { body: step.body }) }));
    if (steps.length > 0) out.push({ name: String(item.name ?? 'recording').slice(0, 120), origin: 'recorded', clock: DAY_CLOCK, steps });
  }
  return out;
}

export function routeOf(routes: readonly RouteInfo[], step: ScenarioStep): RouteInfo | null {
  const path = step.url.split('?')[0]!;
  return bestMatches(routes.filter((route) => route.method === step.method || route.method === 'ANY'), path)[0] ?? null;
}

interface Template {
  route: RouteInfo;
  /** Observed steps on this route. */
  steps: ScenarioStep[];
}

function templates(routes: readonly RouteInfo[], recorded: readonly Scenario[]): Template[] {
  const found = new Map<string, Template>();
  for (const scenario of recorded) {
    for (const step of scenario.steps) {
      const route = routeOf(routes, step);
      if (!route) continue;
      const template = found.get(route.id) ?? { route, steps: [] };
      template.steps.push(step);
      found.set(route.id, template);
    }
  }
  for (const route of routes) {
    if (!found.has(route.id) && route.method === 'GET' && !route.path.includes(':')) found.set(route.id, { route, steps: [{ method: 'GET', url: route.path }] });
  }
  return [...found.values()];
}

/** Observed values for each place in each route, plus ids from neighbouring routes. */
function segmentPool(all: readonly Template[], name: string, route: RouteInfo): string[] {
  const values = new Set<string>();
  for (const template of all) {
    const parts = template.route.path.split('/');
    parts.forEach((part, i) => {
      if (part !== `:${name}`) return;
      const sameParent = parts[i - 1] === route.path.split('/')[route.path.split('/').indexOf(`:${name}`) - 1];
      // A name like :sku means the same thing everywhere. A bare :id does not.
      if (name === 'id' && !sameParent) return;
      for (const step of template.steps) values.add(step.url.split('?')[0]!.split('/')[i]!);
    });
  }
  if ([...values].every((value) => /^\d+$/.test(value))) for (const id of ['1', '2', '3', '4', '5']) values.add(id);
  return [...values];
}

function mutateValue(value: unknown, interesting: readonly number[]): fc.Arbitrary<unknown> {
  if (typeof value === 'number') {
    const whole = interesting.filter((n) => Number.isInteger(n) && n >= 0 && n <= 100);
    return fc.oneof({ weight: 2, arbitrary: fc.constant(value) }, { weight: 3, arbitrary: fc.integer({ min: 1, max: 9 }) }, { weight: 1, arbitrary: fc.constantFrom(0, 1, 2, 98, 99, ...whole) });
  }
  if (Array.isArray(value) || value === null || typeof value !== 'object') return fc.constant(value);
  return fc.record(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mutateValue(item, interesting)])), { noNullPrototype: true });
}

function stepArbitrary(template: Template, all: readonly Template[], interesting: readonly number[]): fc.Arbitrary<ScenarioStep> {
  const segments = template.route.path.split('/').map((part) => {
    if (!part.startsWith(':')) return fc.constant(part);
    const pool = segmentPool(all, part.slice(1), template.route);
    return pool.length > 0 ? fc.constantFrom(...pool) : fc.constant('1');
  });
  return fc.tuple(fc.tuple(...segments), fc.constantFrom(...template.steps)).chain(([parts, seen]) => {
    const query = seen.url.includes('?') ? `?${seen.url.split('?')[1]}` : '';
    const url = parts.join('/') + query;
    if (seen.body === undefined) return fc.constant({ method: template.route.method, url });
    return mutateValue(seen.body, interesting).map((body) => ({ method: template.route.method, url, body }));
  });
}

export interface RequestPlan {
  scenarios: Scenario[];
}

/** Recorded sessions first, then one request per simple route, then generated sequences. */
export function planScenarios(
  routes: readonly RouteInfo[],
  recorded: readonly Scenario[],
  impacted: ReadonlySet<string>,
  interesting: readonly number[],
  generated = 26,
): Scenario[] {
  const touches = (scenario: Scenario): boolean => scenario.steps.some((step) => impacted.has(routeOf(routes, step)?.id ?? ''));
  const out: Scenario[] = recorded.filter(touches);
  out.push(...out.map((scenario): Scenario => ({ ...scenario, name: `${scenario.name}, at night`, clock: NIGHT_CLOCK })));
  const all = templates(routes, recorded);
  // Reading every affected list afterwards shows what a session left behind.
  const observers = all
    .filter((template) => impacted.has(template.route.id) && template.route.method === 'GET' && !template.route.path.includes(':'))
    .map((template) => template.steps[0]!);
  if (observers.length > 0) {
    for (const scenario of recorded.filter((item) => item.steps.some((step) => step.method !== 'GET') && touches(item))) {
      out.push({ ...scenario, name: `${scenario.name}, then read everything`, steps: [...scenario.steps, ...observers] });
    }
  }
  for (const template of all) {
    if (impacted.has(template.route.id) && template.route.method === 'GET' && !template.route.path.includes(':')) {
      out.push({ name: `GET ${template.route.path}`, origin: 'generated', clock: DAY_CLOCK, steps: [template.steps[0]!] });
    }
  }
  const usable = all.filter((template) => impacted.has(template.route.id) || template.route.method !== 'GET');
  if (usable.length > 0 && generated > 0) {
    const step = fc.oneof(...usable.map((template) => stepArbitrary(template, all, interesting)));
    // Starting an app costs more than a request, so sequences are long. Shrinking makes them short again.
    const sequence = fc.array(step, { minLength: 3, maxLength: 14, size: 'max' });
    fc.sample(sequence, { numRuns: generated, seed: 77 }).forEach((steps, i) => {
      const scenario: Scenario = { name: `generated sequence ${i + 1}`, origin: 'generated', clock: i % 4 === 3 ? NIGHT_CLOCK : DAY_CLOCK, steps };
      if (touches(scenario)) out.push(scenario);
    });
  }
  return out;
}
