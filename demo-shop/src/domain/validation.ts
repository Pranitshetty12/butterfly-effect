export class ShopError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function notFound(what: string): ShopError {
  return new ShopError(404, 'not-found', `${what} was not found`);
}

export function parseId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new ShopError(400, 'bad-id', 'The id must be a positive whole number');
  }
  return id;
}

export function parseQuantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 99) {
    throw new ShopError(400, 'bad-quantity', 'Quantity must be a whole number from 0 to 99');
  }
  return value;
}

export function normaliseCode(code: string): string {
  return code.trim().toUpperCase();
}
