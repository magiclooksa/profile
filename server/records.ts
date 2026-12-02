import { applyComputed, type FormDef, type RecordData, type Row, type Scalar } from '../src/domain/forms';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 300;
const MAX_LONG = 5000;
const MAX_ROWS = 200;

export class FieldError extends Error {
  constructor(readonly field: string, message: string) { super(message) }
}

const isDate = (v: string): boolean => DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

function scalar(type: string, value: unknown, label: string, field: string, options?: readonly string[]): Scalar {
  if (value === undefined || value === null || value === '') return type === 'checkbox' ? false : null;
  switch (type) {
    case 'text':
    case 'textarea': {
      if (typeof value !== 'string') throw new FieldError(field, `«${label}» يجب أن يكون نصاً`);
      const s = value.trim();
      const max = type === 'text' ? MAX_TEXT : MAX_LONG;
      if (s.length > max) throw new FieldError(field, `«${label}» أطول من ${max} حرف`);
      return s || null;
    }
    case 'date':
      if (typeof value !== 'string' || !isDate(value)) throw new FieldError(field, `«${label}» تاريخ غير صحيح`);
      return value;
    case 'number':
    case 'money': {
      const n = typeof value === 'string' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e12) throw new FieldError(field, `«${label}» يجب أن يكون رقماً`);
      if (type === 'money' && n < 0) throw new FieldError(field, `«${label}» لا يكون سالباً`);
      return type === 'money' ? Math.round(n * 100) / 100 : n;
    }
    case 'checkbox':
      return value === true;
    case 'select':
      if (typeof value !== 'string' || !options?.includes(value)) throw new FieldError(field, `«${label}» قيمة غير موجودة في القائمة`);
      return value;
    case 'employee':
      if (typeof value !== 'string' || !/^[0-9a-f]{24}$/.test(value)) throw new FieldError(field, `«${label}» غير صحيح`);
      return value;
    default:
      return null;
  }
}

/**
 * Checks a record against its form: types, required fields, list values and sizes.
 * Unknown keys are dropped and computed fields are recalculated, so totals cannot be typed in.
 */
export function validateRecord(def: FormDef, input: unknown): RecordData {
  const body = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const data: RecordData = {};
  for (const f of def.fields) {
    if (f.type === 'computed') continue;
    if (f.type === 'table') {
      const raw = body[f.key];
      if (raw !== undefined && raw !== null && !Array.isArray(raw)) throw new FieldError(f.key, `«${f.label}» يجب أن يكون جدولاً`);
      const list = (raw ?? []) as unknown[];
      const template = f.defaultRows?.length === 1 ? f.defaultRows[0] : undefined;
      if (list.length > MAX_ROWS) throw new FieldError(f.key, `«${f.label}»: الحد الأقصى ${MAX_ROWS} سطراً`);
      data[f.key] = list.map((r, i) => {
        const src = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
        const row: Row = {};
        for (const c of f.columns) {
          if (c.type === 'computed') continue;
          row[c.key] = scalar(c.type, src[c.key], `${f.label} - ${c.label} (سطر ${i + 1})`, `${f.key}.${i}.${c.key}`, c.type === 'select' ? c.options : undefined);
        }
        return row;
      // A row counts only if something was typed in it: a list choice, a tick or a value left as in
      // the blank template row (e.g. unit "قطعة") alone does not. Preset rows (a checklist) always count.
      }).filter((row) => f.columns.some((c) => ['text', 'date', 'number', 'money'].includes(c.type)
        && row[c.key] !== null && row[c.key] !== 0 && row[c.key] !== template?.[c.key]));
      if (f.required && !(data[f.key] as Row[]).length) throw new FieldError(f.key, `«${f.label}» مطلوب`);
      continue;
    }
    const value = scalar(f.type, body[f.key], f.label, f.key, f.type === 'select' ? f.options : undefined);
    if (f.required && (value === null || value === '')) throw new FieldError(f.key, `«${f.label}» مطلوب`);
    data[f.key] = value;
  }
  // Date ranges must run forwards.
  for (const [from, to] of [['startDate', 'endDate'], ['periodFrom', 'periodTo']] as const) {
    const a = data[from];
    const b = data[to];
    if (typeof a === 'string' && typeof b === 'string' && b < a) throw new FieldError(to, 'تاريخ النهاية قبل تاريخ البداية');
  }
  return applyComputed(def, data);
}

/** The text searched by the list's search box: the number plus every text value (and employee names). */
export function searchText(number: string, data: RecordData, names: Record<string, string>): string {
  const parts: string[] = [number];
  const add = (v: unknown): void => {
    if (typeof v === 'string') parts.push(names[v] ?? v);
    else if (typeof v === 'number') parts.push(String(v));
  };
  for (const v of Object.values(data)) {
    if (Array.isArray(v)) v.forEach((r) => Object.values(r).forEach(add));
    else add(v);
  }
  return parts.join(' ').toLowerCase().slice(0, 20_000);
}

/** RV-2026-0007 */
export const formatNumber = (prefix: string, year: number, seq: number): string =>
  `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
