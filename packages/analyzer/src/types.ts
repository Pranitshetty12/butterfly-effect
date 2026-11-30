export type NodeKind =
  | 'function'
  | 'method'
  | 'class'
  | 'type'
  | 'constant'
  | 'module'
  | 'hook'
  | 'route'
  | 'table'
  | 'column'
  | 'component'
  | 'feature'
  | 'test'
  | 'config';

/** Distance bands from code to product. Used for layout and filtering. */
export type Layer = 'code' | 'service' | 'api' | 'data' | 'ui' | 'feature' | 'test';

export type Confidence = 'certain' | 'likely' | 'guess';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  layer: Layer;
  name: string;
  file: string | null;
  line: number | null;
  endLine: number | null;
  exported: boolean;
  side: 'both' | 'base' | 'head';
}

export type EdgeKind =
  | 'calls'
  | 'references'
  | 'dispatches'
  | 'extends'
  | 'handles'
  | 'hooks'
  | 'registers'
  | 'reads'
  | 'writes'
  | 'contains'
  | 'requests'
  | 'renders'
  | 'delivers'
  | 'exercises'
  | 'passes'
  | 'executes';

/** Influence flows from -> to: a change in `from` may change `to`. */
export interface GraphEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  file: string;
  line: number;
  reason: string;
  confidence: Confidence;
  origin: 'inferred' | 'observed';
  /** Only on `passes`: every argument is a literal or comes straight from the caller's own parameters. */
  passthrough?: boolean;
}

export type BlindSpotKind =
  | 'eval'
  | 'dynamic-call'
  | 'dynamic-import'
  | 'reflection'
  | 'raw-sql'
  | 'dynamic-route'
  | 'unresolved-import'
  | 'unsupported-file'
  | 'hostile-path'
  | 'too-large';

/** A place the analysis cannot see through. `owner` is null when it belongs to no known symbol. */
export interface BlindSpot {
  kind: BlindSpotKind;
  owner: string | null;
  file: string;
  line: number;
  detail: string;
}

export interface Graph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  blindSpots: BlindSpot[];
}

export type ChangeKind = 'added' | 'removed' | 'modified';

export interface LiteralChange {
  before: string;
  after: string;
}

export interface Change {
  id: string;
  kind: ChangeKind;
  nodeKind: NodeKind;
  name: string;
  file: string;
  line: number;
  /** True when only erased type syntax changed, so run-time behavior cannot differ. */
  typeOnly: boolean;
  literals: LiteralChange[];
  before: string | null;
  after: string | null;
}

export interface SkippedFile {
  path: string;
  kind: BlindSpotKind;
  detail: string;
}

export interface FeatureConfig {
  name: string;
  components: string[];
}

export interface ProjectConfig {
  name: string;
  sources: string[];
  tests: string[];
  app: { module: string; export: string; isolation: 'app' | 'process' } | null;
  prisma: { schema: string; migrations: string; seed: string | null } | null;
  recordings: string[];
  features: FeatureConfig[];
}
