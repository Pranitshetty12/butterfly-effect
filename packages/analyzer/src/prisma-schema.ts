export interface SchemaField {
  name: string;
  type: string;
  relation: boolean;
  line: number;
  text: string;
}

export interface SchemaModel {
  name: string;
  client: string;
  line: number;
  endLine: number;
  fields: Map<string, SchemaField>;
}

/** Reads the parts of a Prisma schema needed for tables, columns and relations. */
export function parsePrismaSchema(text: string): Map<string, SchemaModel> {
  const models = new Map<string, SchemaModel>();
  const lines = text.split(/\r?\n/);
  let current: SchemaModel | null = null;
  lines.forEach((raw, index) => {
    const line = raw.replace(/\/\/.*$/, '').trim();
    const open = /^model\s+(\w+)\s*\{/.exec(line);
    if (open) {
      const name = open[1]!;
      current = { name, client: name[0]!.toLowerCase() + name.slice(1), line: index + 1, endLine: index + 1, fields: new Map() };
      models.set(name, current);
      return;
    }
    if (!current) return;
    if (line === '}') {
      current.endLine = index + 1;
      current = null;
      return;
    }
    const field = /^(\w+)\s+(\w+)(\[\]|\?)?/.exec(line);
    if (field && !line.startsWith('@@')) {
      current.fields.set(field[1]!, {
        name: field[1]!,
        type: field[2]!,
        relation: false,
        line: index + 1,
        text: line.replace(/\s+/g, ' '),
      });
    }
  });
  for (const model of models.values()) {
    for (const field of model.fields.values()) field.relation = models.has(field.type);
  }
  return models;
}

export function modelByClientName(models: Map<string, SchemaModel>): Map<string, SchemaModel> {
  return new Map([...models.values()].map((model) => [model.client, model]));
}
