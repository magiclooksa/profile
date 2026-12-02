import { describe, expect, it } from 'vitest';
import { FORMS, blankRecord, findForm } from '../src/domain/forms';
import { FieldError, formatNumber, searchText, validateRecord } from './records';

const form = (key: string) => findForm(key)!;
const EMP = '0123456789abcdef01234567';

describe('HR and finance records', () => {
  it('every form has unique keys and prefixes, and list columns that exist', () => {
    expect(new Set(FORMS.map((f) => f.key)).size).toBe(FORMS.length);
    expect(new Set(FORMS.map((f) => f.prefix)).size).toBe(FORMS.length);
    for (const f of FORMS) {
      for (const k of f.listFields) expect(f.fields.some((x) => x.key === k), `${f.key}.${k}`).toBe(true);
      if (f.amountField) expect(f.fields.some((x) => x.key === f.amountField)).toBe(true);
    }
  });

  it('a blank record of each form is complete except for required fields', () => {
    for (const f of FORMS) expect(() => blankRecord(f, '2026-12-02')).not.toThrow();
  });

  it('works out leave days and refuses a range that runs backwards', () => {
    const d = validateRecord(form('leave'), { employee: EMP, leaveType: 'سنوية', startDate: '2026-12-01', endDate: '2026-12-10' });
    expect(d.days).toBe(10);
    expect(() => validateRecord(form('leave'), { employee: EMP, leaveType: 'سنوية', startDate: '2026-12-10', endDate: '2026-12-01' }))
      .toThrow('تاريخ النهاية قبل تاريخ البداية');
  });

  it('recalculates totals instead of trusting the ones sent', () => {
    const d = validateRecord(form('purchase'), {
      requestedBy: EMP, date: '2026-12-02', total: 1,
      items: [
        { description: 'خشب بلوط', quantity: 3, unit: 'لوح', price: 120.5, lineTotal: 9 },
        { description: '', quantity: null, unit: 'قطعة', price: null },
      ],
    });
    expect(d.items).toEqual([{ description: 'خشب بلوط', quantity: 3, unit: 'لوح', price: 120.5, lineTotal: 361.5 }]);
    expect(d.total).toBe(361.5);
  });

  it('keeps preset checklist rows', () => {
    const def = form('clearance');
    const d = validateRecord(def, { ...blankRecord(def, '2026-12-02'), employee: EMP, lastDay: '2026-12-02', reason: 'استقالة' });
    expect(d.checklist).toHaveLength(5);
  });

  it('names the field that is missing or wrong', () => {
    const fieldOf = (fn: () => unknown): string | undefined => {
      try { fn() } catch (e) { return e instanceof FieldError ? e.field : 'other' }
      return undefined;
    };
    expect(fieldOf(() => validateRecord(form('receipt'), { date: '2026-12-02', amount: 50, method: 'نقداً', purpose: 'دفعة' }))).toBe('receivedFrom');
    expect(fieldOf(() => validateRecord(form('receipt'), { date: '2026-13-40', receivedFrom: 'أ', amount: 5, method: 'نقداً', purpose: 'x' }))).toBe('date');
    expect(fieldOf(() => validateRecord(form('receipt'), { date: '2026-12-02', receivedFrom: 'أ', amount: -5, method: 'نقداً', purpose: 'x' }))).toBe('amount');
    expect(fieldOf(() => validateRecord(form('receipt'), { date: '2026-12-02', receivedFrom: 'أ', amount: 5, method: 'بيتكوين', purpose: 'x' }))).toBe('method');
    expect(fieldOf(() => validateRecord(form('leave'), { employee: 'not-an-id', leaveType: 'سنوية', startDate: '2026-12-01', endDate: '2026-12-02' }))).toBe('employee');
  });

  it('drops keys the form does not have', () => {
    const d = validateRecord(form('receipt'), { date: '2026-12-02', receivedFrom: 'أحمد', amount: '1500', method: 'نقداً', purpose: 'دفعة أولى', $where: 'x' });
    expect(d).not.toHaveProperty('$where');
    expect(d.amount).toBe(1500);
  });

  it('numbers and search text', () => {
    expect(formatNumber('RV', 2026, 7)).toBe('RV-2026-0007');
    expect(searchText('LV-2026-0001', { employee: EMP, reason: 'سفر' }, { [EMP]: 'سارة علي' })).toContain('سارة علي');
  });
});
