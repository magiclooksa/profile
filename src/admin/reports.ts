/** HR and finance reports: each one gathers records for a period, shows totals and tables, prints and exports. */
import { FORMS, STATUS_LABELS, num, type RecordData, type Row } from '../domain/forms';
import { h } from '../presentation/dom';
import type { AdminClient, RecordItem } from './client';
import { ContactLine, Letterhead, hijriDate, longDate, money, printSheet } from './print';
import type { OfficeContext } from './records';

type Cell = string | number;
interface Col { label: string; kind?: 'money' | 'num' | 'text'; width?: string }
/** `half`: a narrow table, printed side by side with the next half table. */
interface Table { title: string; note?: string; columns: Col[]; rows: Cell[][]; total?: Cell[]; half?: boolean }
interface Result { kpis: { label: string; value: string }[]; tables: Table[] }

interface Ctx { client: AdminClient; from: string; to: string }
interface ReportDef {
  key: string;
  title: string;
  description: string;
  group: 'hr' | 'finance';
  /** Starting period, or null for a report of the current state (no dates). */
  period: 'month' | 'year' | null;
  build(ctx: Ctx): Promise<Result>;
}

const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = (): string => iso(new Date());
/** Days from today to `date` (negative when it is in the past). */
const daysUntil = (date: string): number => Math.round((Date.parse(`${date.slice(0, 10)}T00:00:00Z`) - Date.parse(`${todayIso()}T00:00:00Z`)) / 86_400_000);
const daysSince = (date: string): number => Math.max(0, -daysUntil(date));
const round = (n: number): number => Math.round(n * 100) / 100;

const fetchAll = (ctx: Ctx, form: string, dated = true): Promise<RecordItem[]> =>
  ctx.client.records(form, { all: '1', ...(dated ? { from: ctx.from, to: ctx.to } : {}) });
async function employeeNames(ctx: Ctx): Promise<Map<string, RecordData>> {
  return new Map((await fetchAll(ctx, 'employee', false)).map((e) => [e.id, e.data]));
}
const nameOf = (employees: Map<string, RecordData>, id: unknown): string => String(employees.get(String(id))?.fullName ?? '—');

/** Adds `amount` to `key` in a running total. */
const add = (map: Map<string, number>, key: string, amount: number): void => { map.set(key, (map.get(key) ?? 0) + amount) };

// ---- the reports -------------------------------------------------------------------

export const REPORTS: readonly ReportDef[] = [
  {
    key: 'payroll', group: 'hr', period: null, title: 'الموظفون والرواتب',
    description: 'الموظفون على رأس العمل برواتبهم وبدلاتهم، وإجمالي الرواتب لكل قسم، والهويات التي تنتهي خلال 60 يوماً.',
    async build(ctx) {
      const list = (await fetchAll(ctx, 'employee', false)).filter((e) => e.data.state !== 'منتهية خدمته')
        .sort((a, b) => String(a.data.department ?? '').localeCompare(String(b.data.department ?? ''), 'ar') || String(a.data.fullName).localeCompare(String(b.data.fullName), 'ar'));
      const parts = ['basicSalary', 'housingAllowance', 'transportAllowance', 'otherAllowances'] as const;
      const totals = parts.map((k) => list.reduce((a, e) => a + num(e.data[k]), 0));
      const grand = totals.reduce((a, b) => a + b, 0);
      const byDept = new Map<string, number>();
      const countDept = new Map<string, number>();
      for (const e of list) {
        const dept = String(e.data.department ?? 'غير محدد');
        add(byDept, dept, num(e.data.totalSalary));
        add(countDept, dept, 1);
      }
      const expiring = list.filter((e) => typeof e.data.idExpiry === 'string')
        .map((e) => ({ e, left: daysUntil(String(e.data.idExpiry)) }))
        .filter((x) => x.left <= 60).sort((a, b) => a.left - b.left);
      return {
        kpis: [
          { label: 'الموظفون على رأس العمل', value: String(list.length) },
          { label: 'إجمالي الرواتب الشهرية', value: money(grand) },
          { label: 'التكلفة السنوية التقديرية', value: money(grand * 12) },
          { label: 'هويات تنتهي خلال 60 يوماً', value: String(expiring.length) },
        ],
        tables: [
          {
            title: 'مسير الرواتب الشهري',
            columns: [{ label: 'الرقم' }, { label: 'الاسم' }, { label: 'المسمى' }, { label: 'القسم' },
              { label: 'الأساسي', kind: 'money' }, { label: 'السكن', kind: 'money' }, { label: 'النقل', kind: 'money' }, { label: 'أخرى', kind: 'money' }, { label: 'الإجمالي', kind: 'money' }],
            rows: list.map((e) => [e.number, String(e.data.fullName), String(e.data.jobTitle ?? '—'), String(e.data.department ?? '—'), ...parts.map((k) => num(e.data[k])), num(e.data.totalSalary)]),
            total: ['الإجمالي', '', '', '', ...totals, grand],
          },
          {
            title: 'الرواتب حسب القسم',
            columns: [{ label: 'القسم' }, { label: 'عدد الموظفين', kind: 'num' }, { label: 'إجمالي الرواتب', kind: 'money' }, { label: 'النسبة' }],
            rows: [...byDept].sort((a, b) => b[1] - a[1]).map(([dept, total]) => [dept, countDept.get(dept) ?? 0, total, grand ? `${Math.round((total / grand) * 100)}%` : '—']),
            total: ['الإجمالي', list.length, grand, '100%'],
          },
          {
            title: 'هويات وإقامات تنتهي قريباً',
            note: 'المنتهية والتي تنتهي خلال 60 يوماً.',
            columns: [{ label: 'الاسم' }, { label: 'رقم الهوية / الإقامة' }, { label: 'تاريخ الانتهاء' }, { label: 'المتبقي' }],
            rows: expiring.map(({ e, left }) => [String(e.data.fullName), String(e.data.idNumber ?? '—'), longDate(String(e.data.idExpiry)), left < 0 ? `منتهية منذ ${-left} يوماً` : `${left} يوماً`]),
          },
        ],
      };
    },
  },
  {
    key: 'leaves', group: 'hr', period: 'year', title: 'الإجازات',
    description: 'الإجازات المعتمدة لكل موظف حسب نوعها، وكل طلبات الفترة بحالاتها (حسب تاريخ بداية الإجازة).',
    async build(ctx) {
      const [list, employees] = await Promise.all([fetchAll(ctx, 'leave'), employeeNames(ctx)]);
      const approved = list.filter((r) => r.status === 'approved');
      const types = [...new Set(approved.map((r) => String(r.data.leaveType)))];
      const perEmployee = new Map<string, Map<string, number>>();
      for (const r of approved) {
        const id = String(r.data.employee);
        if (!perEmployee.has(id)) perEmployee.set(id, new Map());
        add(perEmployee.get(id)!, String(r.data.leaveType), num(r.data.days));
      }
      const totalDays = approved.reduce((a, r) => a + num(r.data.days), 0);
      return {
        kpis: [
          { label: 'إجازات معتمدة', value: String(approved.length) },
          { label: 'مجموع الأيام المعتمدة', value: String(totalDays) },
          { label: 'بانتظار الاعتماد', value: String(list.filter((r) => r.status === 'pending').length) },
          { label: 'مرفوضة أو ملغاة', value: String(list.filter((r) => r.status === 'rejected' || r.status === 'cancelled').length) },
        ],
        tables: [
          {
            title: 'الأيام المعتمدة لكل موظف',
            columns: [{ label: 'الموظف' }, ...types.map((t) => ({ label: t, kind: 'num' as const })), { label: 'الإجمالي', kind: 'num' }],
            rows: [...perEmployee].map(([id, m]) => [nameOf(employees, id), ...types.map((t) => m.get(t) ?? 0), [...m.values()].reduce((a, b) => a + b, 0)])
              .sort((a, b) => num(b[b.length - 1]) - num(a[a.length - 1])),
            total: ['الإجمالي', ...types.map((t) => approved.filter((r) => r.data.leaveType === t).reduce((a, r) => a + num(r.data.days), 0)), totalDays],
          },
          {
            title: 'طلبات الإجازة في الفترة',
            columns: [{ label: 'الرقم' }, { label: 'الموظف' }, { label: 'النوع' }, { label: 'من' }, { label: 'إلى' }, { label: 'الأيام', kind: 'num' }, { label: 'الحالة' }],
            rows: list.map((r) => [r.number, nameOf(employees, r.data.employee), String(r.data.leaveType), longDate(String(r.data.startDate)), longDate(String(r.data.endDate)), num(r.data.days), r.status ? STATUS_LABELS[r.status] : '—']),
          },
        ],
      };
    },
  },
  {
    key: 'warnings', group: 'hr', period: 'year', title: 'الإنذارات والجزاءات',
    description: 'الإنذارات ولفت النظر الصادرة في الفترة لكل موظف، ومجموع الحسومات.',
    async build(ctx) {
      const [list, employees] = await Promise.all([fetchAll(ctx, 'warning'), employeeNames(ctx)]);
      const issued = list.filter((r) => r.status !== 'cancelled');
      const kinds = ['لفت نظر', 'إنذار أول', 'إنذار ثانٍ', 'إنذار نهائي'];
      const per = new Map<string, Map<string, number>>();
      const deductions = new Map<string, number>();
      for (const r of issued) {
        const id = String(r.data.employee);
        if (!per.has(id)) per.set(id, new Map());
        add(per.get(id)!, String(r.data.kind), 1);
        add(deductions, id, num(r.data.deduction));
      }
      const totalDeduction = [...deductions.values()].reduce((a, b) => a + b, 0);
      return {
        kpis: [
          { label: 'عدد الإنذارات', value: String(issued.length) },
          { label: 'موظفون لديهم إنذارات', value: String(per.size) },
          { label: 'إنذارات نهائية', value: String(issued.filter((r) => r.data.kind === 'إنذار نهائي').length) },
          { label: 'مجموع الحسومات', value: money(totalDeduction) },
        ],
        tables: [
          {
            title: 'لكل موظف',
            columns: [{ label: 'الموظف' }, ...kinds.map((k) => ({ label: k, kind: 'num' as const })), { label: 'الحسومات', kind: 'money' }],
            rows: [...per].map(([id, m]) => [nameOf(employees, id), ...kinds.map((k) => m.get(k) ?? 0), deductions.get(id) ?? 0]),
            total: ['الإجمالي', ...kinds.map((k) => issued.filter((r) => r.data.kind === k).length), totalDeduction],
          },
          {
            title: 'السجل',
            columns: [{ label: 'الرقم' }, { label: 'التاريخ' }, { label: 'الموظف' }, { label: 'النوع' }, { label: 'المخالفة' }],
            rows: issued.map((r) => [r.number, longDate(r.date), nameOf(employees, r.data.employee), String(r.data.kind), String(r.data.violation ?? '')]),
          },
        ],
      };
    },
  },
  {
    key: 'cashflow', group: 'finance', period: 'month', title: 'المقبوضات والمصروفات',
    description: 'سندات القبض والصرف المعتمدة: الإجماليات لكل شهر، والتوزيع حسب طريقة الدفع وبند المصروف، وكشف الحركة بالرصيد التراكمي.',
    async build(ctx) {
      const [receipts, payments] = await Promise.all([fetchAll(ctx, 'receipt'), fetchAll(ctx, 'payment')]);
      const ins = receipts.filter((r) => r.status === 'approved');
      const outs = payments.filter((r) => r.status === 'approved');
      const totalIn = round(ins.reduce((a, r) => a + num(r.data.amount), 0));
      const totalOut = round(outs.reduce((a, r) => a + num(r.data.amount), 0));
      const months = new Map<string, [number, number]>();
      for (const r of ins) { const m = r.date.slice(0, 7); const v = months.get(m) ?? [0, 0]; v[0] += num(r.data.amount); months.set(m, v) }
      for (const r of outs) { const m = r.date.slice(0, 7); const v = months.get(m) ?? [0, 0]; v[1] += num(r.data.amount); months.set(m, v) }
      const byMethod = new Map<string, number>();
      for (const r of ins) add(byMethod, String(r.data.method ?? 'غير محدد'), num(r.data.amount));
      const byCategory = new Map<string, number>();
      for (const r of outs) add(byCategory, String(r.data.category ?? 'غير مصنف'), num(r.data.amount));
      const moves = [...ins.map((r) => ({ r, inAmt: num(r.data.amount), outAmt: 0, party: String(r.data.receivedFrom) })),
        ...outs.map((r) => ({ r, inAmt: 0, outAmt: num(r.data.amount), party: String(r.data.paidTo) }))]
        .sort((a, b) => a.r.date.localeCompare(b.r.date) || a.r.createdAt.localeCompare(b.r.createdAt));
      let balance = 0;
      return {
        kpis: [
          { label: 'المقبوضات', value: money(totalIn) },
          { label: 'المصروفات', value: money(totalOut) },
          { label: 'الصافي', value: money(round(totalIn - totalOut)) },
          { label: 'عدد السندات', value: String(ins.length + outs.length) },
        ],
        tables: [
          {
            title: 'حسب الشهر',
            columns: [{ label: 'الشهر' }, { label: 'المقبوضات', kind: 'money' }, { label: 'المصروفات', kind: 'money' }, { label: 'الصافي', kind: 'money' }],
            rows: [...months].sort((a, b) => a[0].localeCompare(b[0])).map(([m, [i, o]]) => [m, round(i), round(o), round(i - o)]),
            total: ['الإجمالي', totalIn, totalOut, round(totalIn - totalOut)],
          },
          {
            title: 'المقبوضات حسب طريقة الدفع', half: true,
            columns: [{ label: 'الطريقة' }, { label: 'المبلغ', kind: 'money' }],
            rows: [...byMethod].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, round(v)]),
            total: ['الإجمالي', totalIn],
          },
          {
            title: 'المصروفات حسب البند', half: true,
            columns: [{ label: 'البند' }, { label: 'المبلغ', kind: 'money' }],
            rows: [...byCategory].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, round(v)]),
            total: ['الإجمالي', totalOut],
          },
          {
            title: 'كشف الحركة',
            columns: [{ label: 'التاريخ' }, { label: 'الرقم' }, { label: 'الجهة' }, { label: 'البيان' }, { label: 'قبض', kind: 'money' }, { label: 'صرف', kind: 'money' }, { label: 'الرصيد', kind: 'money' }],
            rows: moves.map(({ r, inAmt, outAmt, party }) => {
              balance = round(balance + inAmt - outAmt);
              return [longDate(r.date), r.number, party, String(r.data.purpose ?? ''), inAmt || '', outAmt || '', balance];
            }),
            total: ['الإجمالي', '', '', '', totalIn, totalOut, round(totalIn - totalOut)],
          },
        ],
      };
    },
  },
  {
    key: 'expenses', group: 'finance', period: 'month', title: 'المصروفات حسب البند',
    description: 'كل المصروفات المعتمدة من سندات الصرف ومطالبات المصروفات والعهد النقدية، موزعة على البنود.',
    async build(ctx) {
      const [payments, claims, petty] = await Promise.all([fetchAll(ctx, 'payment'), fetchAll(ctx, 'expense'), fetchAll(ctx, 'pettycash')]);
      const sources = ['سندات الصرف', 'مطالبات المصروفات', 'العهد النقدية'];
      const table = new Map<string, number[]>();
      const put = (category: string, source: number, amount: number): void => {
        const row = table.get(category) ?? [0, 0, 0];
        row[source]! += amount;
        table.set(category, row);
      };
      for (const r of payments.filter((x) => x.status === 'approved')) put(String(r.data.category ?? 'غير مصنف'), 0, num(r.data.amount));
      for (const r of claims.filter((x) => x.status === 'approved')) {
        for (const line of (Array.isArray(r.data.items) ? r.data.items as Row[] : [])) put(String(line.category ?? 'أخرى'), 1, num(line.amount));
      }
      for (const r of petty.filter((x) => x.status === 'approved')) put('مصروفات نثرية (عهدة)', 2, num(r.data.spent));
      const sums = [0, 1, 2].map((i) => round([...table.values()].reduce((a, row) => a + row[i]!, 0)));
      const grand = round(sums.reduce((a, b) => a + b, 0));
      const rows = [...table].map(([k, v]) => [k, ...v.map(round), round(v.reduce((a, b) => a + b, 0))] as Cell[])
        .sort((a, b) => num(b[4]) - num(a[4]));
      return {
        kpis: [
          { label: 'إجمالي المصروفات', value: money(grand) },
          { label: 'أكبر بند', value: rows[0] ? String(rows[0][0]) : '—' },
          { label: 'عدد البنود', value: String(rows.length) },
          { label: 'مطالبات بانتظار الاعتماد', value: String(claims.filter((x) => x.status === 'pending').length) },
        ],
        tables: [{
          title: 'التوزيع حسب البند',
          note: 'إن كانت المطالبات أو العهد تُصرف لاحقاً بسند صرف فقد يتكرر المبلغ في عمودين؛ اعتمد العمود المناسب لطريقة عملك.',
          columns: [{ label: 'البند' }, ...sources.map((s) => ({ label: s, kind: 'money' as const })), { label: 'الإجمالي', kind: 'money' }, { label: 'النسبة' }],
          rows: rows.map((r) => [...r, grand ? `${Math.round((num(r[4]) / grand) * 100)}%` : '—']),
          total: ['الإجمالي', ...sums, grand, '100%'],
        }],
      };
    },
  },
  {
    key: 'pending', group: 'finance', period: null, title: 'الطلبات المعلقة',
    description: 'كل الطلبات والسندات التي تنتظر الاعتماد في الموارد البشرية والمالية، الأقدم أولاً.',
    async build(ctx) {
      const forms = FORMS.filter((f) => f.statuses?.includes('pending'));
      const [lists, employees] = await Promise.all([
        Promise.all(forms.map((f) => ctx.client.records(f.key, { status: 'pending', all: '1' }).then((l) => l.map((r) => ({ f, r }))))),
        employeeNames(ctx),
      ]);
      const items = lists.flat().sort((a, b) => a.r.createdAt.localeCompare(b.r.createdAt));
      const party = ({ f, r }: (typeof items)[number]): string => {
        const emp = f.fields.find((x) => x.type === 'employee');
        if (emp) return nameOf(employees, r.data[emp.key]);
        return String(r.data.paidTo ?? r.data.receivedFrom ?? '—');
      };
      const amountOf = ({ f, r }: (typeof items)[number]): number | '' => (f.amountField ? num(r.data[f.amountField]) : '');
      const total = round(items.reduce((a, x) => a + num(amountOf(x)), 0));
      return {
        kpis: [
          { label: 'طلبات معلقة', value: String(items.length) },
          { label: 'أقدم طلب منذ', value: items[0] ? `${daysSince(items[0].r.createdAt)} يوماً` : '—' },
          { label: 'مبالغ بانتظار الاعتماد', value: money(total) },
          { label: 'النماذج', value: String(new Set(items.map((x) => x.f.key)).size) },
        ],
        tables: [{
          title: 'بانتظار الاعتماد',
          columns: [{ label: 'النموذج' }, { label: 'الرقم' }, { label: 'التاريخ' }, { label: 'الموظف / الجهة' }, { label: 'المبلغ', kind: 'money' }, { label: 'منذ (يوم)', kind: 'num' }],
          rows: items.map((x) => [x.f.title, x.r.number, longDate(x.r.date), party(x), amountOf(x), daysSince(x.r.createdAt)]),
          total: ['الإجمالي', '', '', '', total, ''],
        }],
      };
    },
  },
];

// ---- periods -----------------------------------------------------------------------

const PRESETS = [
  ['month', 'هذا الشهر'], ['last-month', 'الشهر الماضي'], ['quarter', 'هذا الربع'],
  ['year', 'هذه السنة'], ['last-year', 'السنة الماضية'], ['custom', 'فترة مخصصة'],
] as const;

function presetRange(preset: string): [string, string] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case 'last-month': return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    case 'quarter': { const q = Math.floor(m / 3) * 3; return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))] }
    case 'year': return [`${y}-01-01`, `${y}-12-31`];
    case 'last-year': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    default: return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
  }
}

// ---- screens -----------------------------------------------------------------------

export function ReportsIndex(): HTMLElement {
  const group = (key: 'hr' | 'finance', title: string): HTMLElement => h('section', { class: 'office-group' },
    h('h2', {}, title),
    h('div', { class: 'report-cards' }, ...REPORTS.filter((r) => r.group === key).map((r) =>
      h('a', { class: 'report-card', href: `#reports/${r.key}` }, h('b', {}, r.title), h('span', {}, r.description)))));
  return h('div', { class: 'office' }, h('h1', {}, 'التقارير'),
    group('hr', 'تقارير الموارد البشرية'), group('finance', 'تقارير الإدارة المالية'),
    h('p', { class: 'hint' }, 'كل تقرير يُطبع بهوية المؤسسة أو يُحفظ PDF، ويُصدَّر إلى Excel.'));
}

const plain = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** On screen amounts carry "ر.س"; printed tables show bare amounts (the page says they are in riyals) to stay narrow. */
const formatCell = (value: Cell, col: Col, printed = false): string =>
  typeof value === 'number' ? (col.kind === 'money' ? (printed ? plain.format(value) : money(value)) : String(value)) : value;

function screenTable(t: Table): HTMLElement {
  const cls = (c: Col): string => (c.kind === 'money' || c.kind === 'num' ? 'num' : '');
  return h('section', { class: 'report-table' },
    h('h2', {}, t.title), t.note ? h('p', { class: 'hint' }, t.note) : null,
    t.rows.length ? h('div', { class: 'rec-table-wrap' }, h('table', { class: 'rec-table static' },
      h('thead', {}, h('tr', {}, ...t.columns.map((c) => h('th', {}, c.label)))),
      h('tbody', {}, ...t.rows.map((r) => h('tr', {}, ...r.map((v, i) => h('td', { class: cls(t.columns[i]!) }, formatCell(v, t.columns[i]!)))))),
      t.total ? h('tfoot', {}, h('tr', {}, ...t.total.map((v, i) => h('td', { class: cls(t.columns[i]!) }, formatCell(v, t.columns[i]!))))) : null))
      : h('p', { class: 'media-status' }, 'لا توجد بيانات في هذه الفترة.'));
}

function printTable(t: Table): HTMLElement[] {
  // Numbers and amounts stay on one line; so do record numbers (RV-2026-0001).
  const cls = (c: Col): string => (c.kind === 'money' || c.kind === 'num' ? 'num' : c.label === 'الرقم' ? 'ref' : '');
  return [h('h3', { class: 'ps-table-title' }, t.title), t.rows.length ? h('table', { class: 'ps-table' },
    h('thead', {}, h('tr', {}, ...t.columns.map((c) => h('th', {}, c.label)))),
    h('tbody', {}, ...t.rows.map((r) => h('tr', {}, ...r.map((v, i) => h('td', { class: cls(t.columns[i]!) }, formatCell(v, t.columns[i]!, true)))))),
    t.total ? h('tfoot', {}, h('tr', {}, ...t.total.map((v, i) => h('td', { class: cls(t.columns[i]!) }, formatCell(v, t.columns[i]!, true))))) : null)
    : h('p', { class: 'ps-empty' }, 'لا توجد بيانات.')];
}

/** Printed tables, with consecutive half tables placed side by side. */
function pairHalves(tables: Table[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let i = 0; i < tables.length; i++) {
    const t = tables[i]!;
    const next = tables[i + 1];
    if (t.half && next?.half) {
      out.push(h('div', { class: 'ps-pair' }, h('div', {}, ...printTable(t)), h('div', {}, ...printTable(next))));
      i++;
    } else {
      out.push(...printTable(t));
    }
  }
  return out;
}

export async function reportRoute(ctx: OfficeContext, path: string): Promise<HTMLElement> {
  const def = REPORTS.find((r) => r.key === path.split('/')[1]);
  if (!def) return h('p', { class: 'login-error' }, 'التقرير غير موجود');

  const preset = h('select', { class: 'fm-select', 'aria-label': 'الفترة' }, ...PRESETS.map(([k, label]) => h('option', { value: k }, label)));
  preset.value = def.period ?? 'month';
  const from = h('input', { type: 'date', class: 'fm-select', 'aria-label': 'من تاريخ' });
  const to = h('input', { type: 'date', class: 'fm-select', 'aria-label': 'إلى تاريخ' });
  const custom = h('span', { class: 'rec-filters', hidden: true }, h('label', { class: 'rec-date' }, h('span', {}, 'من'), from), h('label', { class: 'rec-date' }, h('span', {}, 'إلى'), to));
  const printBtn = h('button', { type: 'button', class: 'ed-btn primary', disabled: true }, 'طباعة / PDF');
  const csvBtn = h('button', { type: 'button', class: 'ed-btn quiet', disabled: true }, 'تصدير Excel (CSV)');
  const body = h('div', { class: 'report-body' });
  const status = h('p', { class: 'media-status', role: 'status' });
  let result: Result | null = null;

  const periodText = (): string => def.period ? `الفترة: من ${longDate(from.value)} إلى ${longDate(to.value)}` : `حتى ${longDate(todayIso())}`;

  const run = async (): Promise<void> => {
    if (def.period && preset.value !== 'custom') [from.value, to.value] = presetRange(preset.value);
    custom.hidden = preset.value !== 'custom';
    if (def.period && (!from.value || !to.value || to.value < from.value)) { status.textContent = 'اختر فترة صحيحة.'; return }
    status.textContent = 'جارٍ إعداد التقرير…';
    printBtn.disabled = csvBtn.disabled = true;
    try {
      result = await def.build({ client: ctx.client, from: from.value, to: to.value });
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'تعذّر إعداد التقرير';
      return;
    }
    status.textContent = periodText();
    printBtn.disabled = csvBtn.disabled = false;
    body.replaceChildren(
      h('div', { class: 'kpis' }, ...result.kpis.map((k) => h('div', { class: 'kpi' }, h('small', {}, k.label), h('b', {}, k.value)))),
      ...result.tables.map(screenTable));
  };

  printBtn.addEventListener('click', () => {
    if (!result) return;
    void ctx.client.documentSettings().then((org) => {
      const logo = org.logoUrl ? ctx.client.resolve(org.logoUrl) : `${ctx.siteUrl}assets/logo.png`;
      const today = todayIso();
      printSheet(h('article', { class: 'print-sheet report-sheet' },
        Letterhead(org, logo),
        h('h1', { class: 'ps-title' }, `تقرير ${def.title}`),
        h('p', { class: 'ps-period' }, periodText(), ' · ', `تاريخ الإعداد: ${longDate(today)} (${hijriDate(today)})`, ' · ', 'المبالغ بالريال السعودي'),
        h('div', { class: 'ps-kpis' }, ...result!.kpis.map((k) => h('div', {}, h('small', {}, k.label), h('b', {}, k.value)))),
        ...pairHalves(result!.tables),
        h('footer', { class: 'ps-foot' },
          h('div', { class: 'ps-signs' }, ...['أعدّه', 'راجعه', 'اعتمده'].map((s) => h('div', {}, h('span', {}, s), h('i', {}), h('small', {}, 'الاسم والتوقيع')))),
          ContactLine(org))));
    });
  });

  csvBtn.addEventListener('click', () => {
    if (!result) return;
    const esc = (v: Cell): string => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s };
    const lines: string[] = [esc(`تقرير ${def.title}`), esc(periodText()), ''];
    for (const k of result.kpis) lines.push([k.label, k.value].map(esc).join(','));
    for (const t of result.tables) {
      lines.push('', esc(t.title), t.columns.map((c) => esc(c.label)).join(','), ...t.rows.map((r) => r.map(esc).join(',')));
      if (t.total) lines.push(t.total.map(esc).join(','));
    }
    const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `report-${def.key}-${todayIso()}.csv`, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  preset.addEventListener('change', () => void run());
  for (const el of [from, to]) el.addEventListener('change', () => { if (preset.value === 'custom') void run() });
  void run();

  return h('div', { class: 'records' },
    h('div', { class: 'section-head' },
      h('div', {}, h('a', { class: 'back', href: '#reports' }, '‹ التقارير'), h('h1', {}, def.title)),
      h('div', { class: 'ed-row' }, csvBtn, printBtn)),
    h('p', { class: 'hint' }, def.description),
    def.period ? h('div', { class: 'rec-filters' }, preset, custom) : null,
    status, body);
}
