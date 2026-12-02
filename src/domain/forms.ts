/**
 * HR and finance forms. Each definition describes the fields of one form; the server uses it to check
 * and number records, the dashboard uses it to build the form, the list and the printed page.
 * To add a form, add a definition to FORMS: no other code is needed.
 */

export type ModuleKey = 'hr' | 'finance';

export type Scalar = string | number | boolean | null;
export type Row = Record<string, Scalar>;
export type RecordData = Record<string, Scalar | Row[]>;

interface Base {
  key: string;
  label: string;
  required?: boolean;
  /** Takes the full width in the form and on the printed page. */
  wide?: boolean;
  hint?: string;
}

export type Field =
  | Base & { type: 'text' | 'textarea' | 'date'; default?: string }
  | Base & { type: 'number' | 'money'; default?: number }
  | Base & { type: 'select'; options: readonly string[]; default?: string }
  | Base & { type: 'checkbox'; default?: boolean }
  /** A record of the "employee" form. */
  | Base & { type: 'employee' }
  /** Worked out from the other fields; saved by the server, never typed. */
  | Base & { type: 'computed'; money?: boolean; compute: (d: RecordData) => number }
  | Base & { type: 'table'; columns: readonly Column[]; defaultRows?: readonly Row[]; total?: string };

export type Column =
  | { key: string; label: string; type: 'text' | 'date'; width?: string }
  | { key: string; label: string; type: 'number' | 'money'; width?: string }
  | { key: string; label: string; type: 'checkbox'; width?: string }
  | { key: string; label: string; type: 'select'; options: readonly string[]; width?: string }
  | { key: string; label: string; type: 'computed'; money?: boolean; compute: (r: Row) => number; width?: string };

export interface FormDef {
  key: string;
  module: ModuleKey;
  /** Name of one record, e.g. "سند قبض". */
  title: string;
  /** Name in the menu and on the list, e.g. "سندات القبض". */
  plural: string;
  /** Record numbers look like RV-2026-0001. */
  prefix: string;
  fields: readonly Field[];
  /** Columns shown in the list (field keys). */
  listFields: readonly string[];
  /** Field shown as the record's main amount (totals in the list, amount in words when printed). */
  amountField?: string;
  /** Field holding the record's date (defaults to the creation date). */
  dateField?: string;
  /** Approval flow; leave out for records that need none (e.g. an employee file). */
  statuses?: readonly Status[];
  /** Signature boxes at the bottom of the printed page. */
  signatures: readonly string[];
  /** Letter text for the printed page, for forms that read as a letter (certificates). */
  letter?: (d: RecordData, ctx: LetterContext) => string;
}

export type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
export const STATUS_LABELS: Record<Status, string> = {
  pending: 'قيد المراجعة', approved: 'معتمد', rejected: 'مرفوض', cancelled: 'ملغي',
};
const APPROVAL: readonly Status[] = ['pending', 'approved', 'rejected', 'cancelled'];
const ISSUED: readonly Status[] = ['approved', 'cancelled'];

export interface LetterContext {
  orgName: string;
  /** The employee the record is about, if any. */
  employee: RecordData | null;
  money: (n: number) => string;
  date: (iso: string) => string;
}

// ---- helpers -------------------------------------------------------------------

export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v as Row[] : []);
const sum = (list: Row[], key: string): number => list.reduce((a, r) => a + num(r[key]), 0);
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Whole days from start to end, both included (0 if either date is missing or the order is wrong). */
export function daysBetween(start: unknown, end: unknown): number {
  if (typeof start !== 'string' || typeof end !== 'string' || !start || !end) return 0;
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 86_400_000) + 1 : 0;
}

const PAYMENT_METHODS = ['نقداً', 'تحويل بنكي', 'شيك', 'مدى / بطاقة'] as const;
const EXPENSE_CATEGORIES = ['مشتريات مواد', 'رواتب وأجور', 'إيجار', 'كهرباء ومياه واتصالات', 'نقل ومواصلات', 'صيانة', 'تسويق وإعلان', 'رسوم حكومية', 'ضيافة', 'أخرى'] as const;

// ---- the forms -----------------------------------------------------------------

export const FORMS: readonly FormDef[] = [
  // Human resources
  {
    key: 'employee', module: 'hr', title: 'ملف موظف', plural: 'الموظفون', prefix: 'EMP',
    listFields: ['fullName', 'jobTitle', 'department', 'phone', 'state'],
    signatures: ['الموارد البشرية', 'المدير العام'],
    fields: [
      { key: 'fullName', label: 'الاسم الكامل', type: 'text', required: true },
      { key: 'nationality', label: 'الجنسية', type: 'text' },
      { key: 'idNumber', label: 'رقم الهوية / الإقامة', type: 'text', required: true },
      { key: 'idExpiry', label: 'تاريخ انتهاء الهوية', type: 'date' },
      { key: 'birthDate', label: 'تاريخ الميلاد', type: 'date' },
      { key: 'phone', label: 'الجوال', type: 'text' },
      { key: 'email', label: 'البريد الإلكتروني', type: 'text' },
      { key: 'jobTitle', label: 'المسمى الوظيفي', type: 'text', required: true },
      { key: 'department', label: 'القسم', type: 'select', options: ['الإدارة', 'التصميم', 'المبيعات', 'المشاريع والتنفيذ', 'المعرض', 'المستودع', 'المالية', 'أخرى'] },
      { key: 'hireDate', label: 'تاريخ المباشرة', type: 'date', required: true },
      { key: 'contractType', label: 'نوع العقد', type: 'select', options: ['دوام كامل', 'دوام جزئي', 'مؤقت', 'تدريب'], default: 'دوام كامل' },
      { key: 'basicSalary', label: 'الراتب الأساسي', type: 'money' },
      { key: 'housingAllowance', label: 'بدل السكن', type: 'money' },
      { key: 'transportAllowance', label: 'بدل النقل', type: 'money' },
      { key: 'otherAllowances', label: 'بدلات أخرى', type: 'money' },
      { key: 'totalSalary', label: 'إجمالي الراتب', type: 'computed', money: true,
        compute: (d) => num(d.basicSalary) + num(d.housingAllowance) + num(d.transportAllowance) + num(d.otherAllowances) },
      { key: 'bank', label: 'البنك', type: 'text' },
      { key: 'iban', label: 'رقم الآيبان', type: 'text' },
      { key: 'state', label: 'الحالة الوظيفية', type: 'select', options: ['على رأس العمل', 'في إجازة', 'منتهية خدمته'], default: 'على رأس العمل' },
      { key: 'notes', label: 'ملاحظات', type: 'textarea', wide: true },
    ],
  },
  {
    key: 'leave', module: 'hr', title: 'طلب إجازة', plural: 'طلبات الإجازة', prefix: 'LV',
    listFields: ['employee', 'leaveType', 'startDate', 'days'], dateField: 'startDate',
    statuses: APPROVAL,
    signatures: ['الموظف', 'المدير المباشر', 'الموارد البشرية'],
    fields: [
      { key: 'employee', label: 'الموظف', type: 'employee', required: true },
      { key: 'leaveType', label: 'نوع الإجازة', type: 'select', required: true, options: ['سنوية', 'مرضية', 'اضطرارية', 'بدون راتب', 'زواج', 'وفاة', 'أمومة', 'أخرى'], default: 'سنوية' },
      { key: 'startDate', label: 'من تاريخ', type: 'date', required: true },
      { key: 'endDate', label: 'إلى تاريخ', type: 'date', required: true },
      { key: 'days', label: 'عدد الأيام', type: 'computed', compute: (d) => daysBetween(d.startDate, d.endDate) },
      { key: 'substitute', label: 'البديل أثناء الإجازة', type: 'text' },
      { key: 'contact', label: 'رقم التواصل أثناء الإجازة', type: 'text' },
      { key: 'reason', label: 'السبب / ملاحظات', type: 'textarea', wide: true },
    ],
  },
  {
    key: 'certificate', module: 'hr', title: 'تعريف / شهادة', plural: 'التعريفات والشهادات', prefix: 'CRT',
    listFields: ['employee', 'certType', 'addressedTo'], statuses: ISSUED,
    signatures: ['الموارد البشرية', 'المدير العام'],
    fields: [
      { key: 'employee', label: 'الموظف', type: 'employee', required: true },
      { key: 'certType', label: 'النوع', type: 'select', required: true, options: ['تعريف بالراتب', 'تعريف بدون راتب', 'شهادة خبرة'], default: 'تعريف بالراتب' },
      { key: 'addressedTo', label: 'موجّه إلى', type: 'text', default: 'إلى من يهمه الأمر' },
      { key: 'endDate', label: 'تاريخ انتهاء الخدمة (لشهادة الخبرة)', type: 'date' },
      { key: 'extra', label: 'نص إضافي', type: 'textarea', wide: true },
    ],
    letter: (d, { orgName, employee: e, money, date }) => {
      const name = String(e?.fullName ?? '…');
      const who = `${name}${e?.nationality ? ` (${String(e.nationality)} الجنسية)` : ''}، ويحمل هوية / إقامة رقم ${String(e?.idNumber ?? '…')}`;
      const since = e?.hireDate ? date(String(e.hireDate)) : '…';
      const job = String(e?.jobTitle ?? '…');
      let text: string;
      if (d.certType === 'شهادة خبرة') {
        text = `تشهد ${orgName} بأن ${who}، قد عمل لديها بوظيفة «${job}» خلال الفترة من ${since} إلى ${d.endDate ? date(String(d.endDate)) : '…'}، وكان خلال فترة عمله مثالاً للجدية والالتزام وحسن الخلق.\n\nوقد أُعطي هذه الشهادة بناءً على طلبه دون أدنى مسؤولية على المؤسسة، مع تمنياتنا له بالتوفيق.`;
      } else {
        text = `تشهد ${orgName} بأن ${who}، يعمل لديها بوظيفة «${job}» منذ ${since} وما زال على رأس العمل حتى تاريخه.`;
        if (d.certType === 'تعريف بالراتب') {
          const parts: [string, number][] = [
            ['الراتب الأساسي', num(e?.basicSalary)], ['بدل السكن', num(e?.housingAllowance)],
            ['بدل النقل', num(e?.transportAllowance)], ['بدلات أخرى', num(e?.otherAllowances)],
          ];
          const total = parts.reduce((a, [, v]) => a + v, 0);
          const detail = parts.filter(([, v]) => v > 0).map(([label, v]) => `${label} ${money(v)}`).join('، و');
          text += `\n\nويتقاضى راتباً شهرياً إجمالياً قدره ${money(total)}${detail ? `، تفصيله: ${detail}` : ''}.`;
        }
        text += '\n\nوقد أُعطي هذا التعريف بناءً على طلبه دون أدنى مسؤولية على المؤسسة.';
      }
      return d.extra ? `${text}\n\n${String(d.extra)}` : text;
    },
  },
  {
    key: 'warning', module: 'hr', title: 'إنذار / لفت نظر', plural: 'الإنذارات', prefix: 'WRN',
    listFields: ['employee', 'kind', 'incidentDate'], dateField: 'incidentDate', statuses: ISSUED,
    signatures: ['الموظف (بالاستلام)', 'المدير المباشر', 'الموارد البشرية'],
    fields: [
      { key: 'employee', label: 'الموظف', type: 'employee', required: true },
      { key: 'kind', label: 'النوع', type: 'select', required: true, options: ['لفت نظر', 'إنذار أول', 'إنذار ثانٍ', 'إنذار نهائي'], default: 'لفت نظر' },
      { key: 'incidentDate', label: 'تاريخ المخالفة', type: 'date', required: true },
      { key: 'violation', label: 'وصف المخالفة', type: 'textarea', required: true, wide: true },
      { key: 'action', label: 'الإجراء المتخذ', type: 'textarea', wide: true },
      { key: 'deduction', label: 'الحسم من الراتب (إن وجد)', type: 'money' },
    ],
  },
  {
    key: 'clearance', module: 'hr', title: 'إخلاء طرف ومخالصة', plural: 'إخلاء الطرف', prefix: 'CLR',
    listFields: ['employee', 'lastDay', 'reason', 'net'], dateField: 'lastDay', amountField: 'net', statuses: APPROVAL,
    signatures: ['الموظف', 'المالية', 'الموارد البشرية', 'المدير العام'],
    fields: [
      { key: 'employee', label: 'الموظف', type: 'employee', required: true },
      { key: 'lastDay', label: 'آخر يوم عمل', type: 'date', required: true },
      { key: 'reason', label: 'سبب انتهاء الخدمة', type: 'select', required: true, options: ['استقالة', 'انتهاء العقد', 'إنهاء من المؤسسة', 'أخرى'] },
      { key: 'checklist', label: 'إخلاء الطرف من الأقسام', type: 'table', wide: true,
        columns: [
          { key: 'item', label: 'البند', type: 'text' },
          { key: 'department', label: 'الجهة', type: 'text', width: '22%' },
          { key: 'cleared', label: 'تم', type: 'checkbox', width: '10%' },
          { key: 'notes', label: 'ملاحظات', type: 'text' },
        ],
        defaultRows: [
          { item: 'العُهد والأدوات والأجهزة', department: 'المستودع', cleared: false, notes: '' },
          { item: 'السيارة والمفاتيح', department: 'الإدارة', cleared: false, notes: '' },
          { item: 'السُّلف والقروض', department: 'المالية', cleared: false, notes: '' },
          { item: 'الحسابات والبريد والصلاحيات', department: 'الإدارة', cleared: false, notes: '' },
          { item: 'المستندات والملفات', department: 'الموارد البشرية', cleared: false, notes: '' },
        ] },
      { key: 'endOfService', label: 'مكافأة نهاية الخدمة', type: 'money' },
      { key: 'leaveBalance', label: 'بدل رصيد الإجازات', type: 'money' },
      { key: 'otherDues', label: 'مستحقات أخرى', type: 'money' },
      { key: 'deductions', label: 'الحسومات (سلف، عُهد…)', type: 'money' },
      { key: 'net', label: 'صافي المستحق', type: 'computed', money: true,
        compute: (d) => num(d.endOfService) + num(d.leaveBalance) + num(d.otherDues) - num(d.deductions) },
      { key: 'notes', label: 'ملاحظات', type: 'textarea', wide: true },
    ],
  },

  // Finance
  {
    key: 'receipt', module: 'finance', title: 'سند قبض', plural: 'سندات القبض', prefix: 'RV',
    listFields: ['date', 'receivedFrom', 'method', 'amount'], dateField: 'date', amountField: 'amount', statuses: ISSUED,
    signatures: ['المستلم', 'المحاسب', 'المدير'],
    fields: [
      { key: 'date', label: 'التاريخ', type: 'date', required: true },
      { key: 'receivedFrom', label: 'استلمنا من', type: 'text', required: true },
      { key: 'amount', label: 'المبلغ', type: 'money', required: true },
      { key: 'method', label: 'طريقة الدفع', type: 'select', required: true, options: PAYMENT_METHODS, default: 'تحويل بنكي' },
      { key: 'reference', label: 'رقم الشيك / الحوالة', type: 'text' },
      { key: 'bank', label: 'البنك', type: 'text' },
      { key: 'project', label: 'المشروع', type: 'text' },
      { key: 'purpose', label: 'وذلك عن', type: 'textarea', required: true, wide: true },
    ],
  },
  {
    key: 'payment', module: 'finance', title: 'سند صرف', plural: 'سندات الصرف', prefix: 'PV',
    listFields: ['date', 'paidTo', 'category', 'amount'], dateField: 'date', amountField: 'amount', statuses: APPROVAL,
    signatures: ['المستلم', 'المحاسب', 'المدير'],
    fields: [
      { key: 'date', label: 'التاريخ', type: 'date', required: true },
      { key: 'paidTo', label: 'اصرفوا إلى', type: 'text', required: true },
      { key: 'amount', label: 'المبلغ', type: 'money', required: true },
      { key: 'method', label: 'طريقة الصرف', type: 'select', required: true, options: PAYMENT_METHODS, default: 'تحويل بنكي' },
      { key: 'category', label: 'بند المصروف', type: 'select', options: EXPENSE_CATEGORIES },
      { key: 'reference', label: 'رقم الشيك / الحوالة', type: 'text' },
      { key: 'bank', label: 'البنك', type: 'text' },
      { key: 'project', label: 'المشروع', type: 'text' },
      { key: 'purpose', label: 'وذلك عن', type: 'textarea', required: true, wide: true },
    ],
  },
  {
    key: 'expense', module: 'finance', title: 'مطالبة مصروفات', plural: 'مطالبات المصروفات', prefix: 'EXP',
    listFields: ['employee', 'date', 'total'], dateField: 'date', amountField: 'total', statuses: APPROVAL,
    signatures: ['مقدم المطالبة', 'المدير المباشر', 'المالية'],
    fields: [
      { key: 'employee', label: 'مقدم المطالبة', type: 'employee', required: true },
      { key: 'date', label: 'تاريخ المطالبة', type: 'date', required: true },
      { key: 'project', label: 'المشروع', type: 'text' },
      { key: 'items', label: 'المصروفات', type: 'table', wide: true, total: 'total',
        columns: [
          { key: 'date', label: 'التاريخ', type: 'date', width: '16%' },
          { key: 'description', label: 'البيان', type: 'text' },
          { key: 'category', label: 'البند', type: 'select', options: EXPENSE_CATEGORIES, width: '18%' },
          { key: 'invoice', label: 'رقم الفاتورة', type: 'text', width: '14%' },
          { key: 'amount', label: 'المبلغ', type: 'money', width: '14%' },
        ],
        defaultRows: [{ date: '', description: '', category: 'أخرى', invoice: '', amount: 0 }] },
      { key: 'total', label: 'الإجمالي', type: 'computed', money: true, compute: (d) => sum(rows(d.items), 'amount') },
      { key: 'notes', label: 'ملاحظات', type: 'textarea', wide: true },
    ],
  },
  {
    key: 'pettycash', module: 'finance', title: 'تسوية عهدة نقدية', plural: 'العهد النقدية', prefix: 'PC',
    listFields: ['custodian', 'periodTo', 'spent', 'balance'], dateField: 'periodTo', amountField: 'spent', statuses: APPROVAL,
    signatures: ['أمين العهدة', 'المحاسب', 'المدير'],
    fields: [
      { key: 'custodian', label: 'أمين العهدة', type: 'employee', required: true },
      { key: 'periodFrom', label: 'الفترة من', type: 'date', required: true },
      { key: 'periodTo', label: 'إلى', type: 'date', required: true },
      { key: 'opening', label: 'رصيد العهدة', type: 'money', required: true },
      { key: 'items', label: 'المصروفات من العهدة', type: 'table', wide: true, total: 'spent',
        columns: [
          { key: 'date', label: 'التاريخ', type: 'date', width: '16%' },
          { key: 'description', label: 'البيان', type: 'text' },
          { key: 'receipt', label: 'رقم الإيصال', type: 'text', width: '16%' },
          { key: 'amount', label: 'المبلغ', type: 'money', width: '16%' },
        ],
        defaultRows: [{ date: '', description: '', receipt: '', amount: 0 }] },
      { key: 'spent', label: 'إجمالي المصروف', type: 'computed', money: true, compute: (d) => sum(rows(d.items), 'amount') },
      { key: 'balance', label: 'الرصيد المتبقي', type: 'computed', money: true, compute: (d) => num(d.opening) - sum(rows(d.items), 'amount') },
      { key: 'notes', label: 'ملاحظات', type: 'textarea', wide: true },
    ],
  },
  {
    key: 'purchase', module: 'finance', title: 'طلب شراء', plural: 'طلبات الشراء', prefix: 'PR',
    listFields: ['requestedBy', 'date', 'project', 'total'], dateField: 'date', amountField: 'total', statuses: APPROVAL,
    signatures: ['مقدم الطلب', 'المدير المباشر', 'المالية', 'المدير العام'],
    fields: [
      { key: 'requestedBy', label: 'مقدم الطلب', type: 'employee', required: true },
      { key: 'date', label: 'تاريخ الطلب', type: 'date', required: true },
      { key: 'neededBy', label: 'مطلوب قبل', type: 'date' },
      { key: 'project', label: 'المشروع', type: 'text' },
      { key: 'supplier', label: 'المورّد المقترح', type: 'text' },
      { key: 'items', label: 'الأصناف', type: 'table', wide: true, total: 'total',
        columns: [
          { key: 'description', label: 'الصنف / الوصف', type: 'text' },
          { key: 'quantity', label: 'الكمية', type: 'number', width: '11%' },
          { key: 'unit', label: 'الوحدة', type: 'text', width: '11%' },
          { key: 'price', label: 'سعر الوحدة', type: 'money', width: '14%' },
          { key: 'lineTotal', label: 'الإجمالي', type: 'computed', money: true, width: '14%', compute: (r) => round2(num(r.quantity) * num(r.price)) },
        ],
        defaultRows: [{ description: '', quantity: 1, unit: 'قطعة', price: 0 }] },
      { key: 'total', label: 'الإجمالي التقديري', type: 'computed', money: true,
        compute: (d) => rows(d.items).reduce((a, r) => a + num(r.quantity) * num(r.price), 0) },
      { key: 'justification', label: 'مبررات الطلب', type: 'textarea', wide: true },
    ],
  },
];

export const MODULES: Record<ModuleKey, string> = { hr: 'الموارد البشرية', finance: 'الإدارة المالية' };

export const findForm = (key: string): FormDef | undefined => FORMS.find((f) => f.key === key);

/** Fills computed fields and table columns from the rest of the data (rounded to halalas). */
export function applyComputed(def: FormDef, data: RecordData): RecordData {
  const out: RecordData = { ...data };
  for (const f of def.fields) {
    if (f.type === 'table') {
      out[f.key] = rows(out[f.key]).map((r) => {
        const row = { ...r };
        for (const c of f.columns) if (c.type === 'computed') row[c.key] = round2(c.compute(row));
        return row;
      });
    }
  }
  for (const f of def.fields) if (f.type === 'computed') out[f.key] = round2(f.compute(out));
  return out;
}

/** A new record's starting values. */
export function blankRecord(def: FormDef, today: string): RecordData {
  const data: RecordData = {};
  for (const f of def.fields) {
    if (f.type === 'table') data[f.key] = (f.defaultRows ?? []).map((r) => ({ ...r }));
    else if (f.type === 'checkbox') data[f.key] = f.default ?? false;
    else if (f.type === 'number' || f.type === 'money') data[f.key] = f.default ?? null;
    else if (f.type === 'date') data[f.key] = f.required && f.key === def.dateField ? today : null;
    else if (f.type === 'text' || f.type === 'textarea' || f.type === 'select') data[f.key] = f.default ?? null;
    else data[f.key] = null;
  }
  return applyComputed(def, data);
}
