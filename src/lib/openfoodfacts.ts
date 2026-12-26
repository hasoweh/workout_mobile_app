import type { FoodUnit } from '../db';

/** What Open Food Facts knows about a product. Values are per 100 g/ml and missing when nobody entered them. */
export interface Product {
  name: string;
  kcal?: number;
  protein?: number;
  unit: FoodUnit;
}

const FIELDS = 'product_name,brands,nutriments,quantity,product_quantity_unit';
const TIMEOUT_MS = 12_000;
const KJ_PER_KCAL = 4.184;

/**
 * Checks a scanned or typed EAN/UPC barcode and brings it to one form (8 or 13 digits, the same rule Open
 * Food Facts uses), so the same product always gives the same code. Null when it isn't a valid barcode.
 */
export function normalizeBarcode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^\d{8,14}$/.test(digits)) return null;
  const significant = digits.replace(/^0+/, '');
  if (!significant || !validCheckDigit(digits)) return null;
  return significant.padStart(significant.length <= 8 ? 8 : 13, '0');
}

/** The last digit is a checksum: from the right, digits are weighted 1, 3, 1, 3, ... and must sum to a multiple of 10. */
function validCheckDigit(digits: string): boolean {
  const sum = [...digits].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

/** Expands the short UPC-E form on small US packages (8 digits) to the full 12-digit UPC-A it stands for. */
export function expandUpcE(code: string): string {
  const m = /^([01])(\d{5})(\d)(\d)$/.exec(code);
  if (!m) return code;
  const [, system, d, last, check] = m;
  const body =
    last <= '2' ? `${d.slice(0, 2)}${last}0000${d.slice(2)}`
    : last === '3' ? `${d.slice(0, 3)}00000${d.slice(3)}`
    : last === '4' ? `${d.slice(0, 4)}00000${d.slice(4)}`
    : `${d}0000${last}`;
  return system + body + check;
}

/** Looks a barcode up on Open Food Facts. Null when it isn't in the database; throws when it can't be reached. */
export async function fetchProduct(barcode: string, signal: AbortSignal): Promise<Product | null> {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    credentials: 'omit',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Open Food Facts answered ${res.status}`);
  const data = await res.json() as { product?: Record<string, unknown> };
  return data.product ? toProduct(data.product) : null;
}

function toProduct(p: Record<string, unknown>): Product {
  const nutriments = (p.nutriments ?? {}) as Record<string, unknown>;
  const kj = amount(nutriments['energy-kj_100g']) ?? amount(nutriments['energy_100g']);
  const kcal = amount(nutriments['energy-kcal_100g']) ?? (kj === undefined ? undefined : kj / KJ_PER_KCAL);
  const protein = amount(nutriments['proteins_100g']);
  const liquid = p.product_quantity_unit === 'ml' || (!p.product_quantity_unit && /\d\s*(ml|cl|dl|l)\b/i.test(text(p.quantity)));
  return {
    name: productName(text(p.product_name), text(p.brands).split(',')[0].trim()),
    ...(kcal === undefined ? {} : { kcal: round1(kcal) }),
    ...(protein === undefined ? {} : { protein: round1(protein) }),
    unit: liquid ? 'ml' : 'g',
  };
}

/** "Skyr Natur (Arla)"; the brand is left out when the name already has it. */
function productName(name: string, brand: string): string {
  if (!name || !brand) return name || brand;
  return name.toLowerCase().includes(brand.toLowerCase()) ? name : `${name} (${brand})`;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const round1 = (n: number) => Math.round(n * 10) / 10;

/** A non-negative number; the API sometimes sends numbers as text. */
function amount(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}
