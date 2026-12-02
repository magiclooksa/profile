/** HR and finance in the dashboard: overview, record lists, the form editor, the record page and document settings. */
import {
  FORMS, MODULES, STATUS_LABELS, applyComputed, blankRecord, findForm,
  type Column, type Field, type FormDef, type RecordData, type Row, type Scalar, type Status,
} from '../domain/forms';
import { h } from '../presentation/dom';
import { ApiError, type AdminClient, type DocumentSettings, type RecordItem } from './client';
import { PrintSheet, display, money, printSheet } from './print';

export interface OfficeContext {
  client: AdminClient;
  /** Address of the site, for the default logo. */
  siteUrl: string;
  /** Called while a form has unsaved changes, and again when they are saved or left. */
  setDirty: (dirty: boolean) => void;
  /** Updates the pending-request badges in the menu. */
  refreshBadges: () => void;
}

const today = (): string => new Date().toISOString().slice(0, 10);
const errorText = (e: unknown): string => (e instanceof Error ? e.message : 'حدث خطأ');
const go = (hash: string): void => { location.hash = hash };

/** Employees by id (name, job, salary…), for pickers, lists and printed pages. */
async function loadEmployees(client: AdminClient): Promise<Map<string, RecordData>> {
  const list = await client.records('employee');
  return new Map(list.map((e) => [e.id, e.data]));
}

function statusBadge(status: Status | null): HTMLElement | null {
  return status ? h('span', { class: `st st-${status}` }, STATUS_LABELS[status]) : null;
}

// ---- overview ---------------------------------------------------------------------

export function OfficeOverview(ctx: OfficeContext): HTMLElement {
  const root = h('div', { class: 'office' }, h('h1', {}, 'الموارد البشرية والمالية'), h('p', { class: 'media-status' }, 'جارٍ التحميل…'));
  ctx.client.summary().then((s) => {
    const card = (label: string, value: string, hint: string, href: string): HTMLElement =>
      h('a', { class: 'kpi', href }, h('small', {}, label), h('b', {}, value), h('span', {}, hint));
    const pendingTotal = Object.values(s.pending).reduce((a, b) => a + b, 0);
    const net = s.month.receipts - s.month.payments;
    root.replaceChildren(
      h('h1', {}, 'الموارد البشرية والمالية'),
      h('div', { class: 'kpis' },
        card('الموظفون على رأس العمل', String(s.employees.active), `من أصل ${s.employees.total}`, '#records/employee'),
        card('طلبات بانتظار الاعتماد', String(pendingTotal), 'إجازات، مصروفات، مشتريات…', '#records/leave'),
        card(`المقبوضات (${s.month.label})`, money(s.month.receipts), 'سندات قبض معتمدة', '#records/receipt'),
        card(`المصروفات (${s.month.label})`, money(s.month.payments), `الصافي: ${money(net)}`, '#records/payment')),
      ...(Object.keys(MODULES) as (keyof typeof MODULES)[]).map((m) => h('section', { class: 'office-group' },
        h('h2', {}, MODULES[m]),
        h('div', { class: 'office-forms' }, ...FORMS.filter((f) => f.module === m).map((f) =>
          h('div', { class: 'office-form' },
            h('a', { href: `#records/${f.key}` }, h('b', {}, f.plural), s.pending[f.key] ? h('span', { class: 'badge' }, String(s.pending[f.key])) : null),
            h('a', { class: 'ed-btn quiet', href: `#records/${f.key}/new` }, `+ ${f.title}`)))))),
      h('p', { class: 'hint' }, 'بيانات المؤسسة التي تظهر في رأس المستندات المطبوعة (السجل التجاري، الرقم الضريبي، العنوان…) تُعدَّل من ', h('a', { href: '#documents' }, 'إعدادات المستندات'), '.'));
  }).catch((e: unknown) => root.replaceChildren(h('h1', {}, 'الموارد البشرية والمالية'), h('p', { class: 'login-error' }, errorText(e))));
  return root;
}

// ---- list -------------------------------------------------------------------------

export function RecordList(ctx: OfficeContext, def: FormDef): HTMLElement {
  const search = h('input', { type: 'search', class: 'media-search', placeholder: 'بحث بالرقم أو الاسم أو أي نص' });
  const status = h('select', { class: 'fm-select' }, h('option', { value: '' }, 'كل الحالات'),
    ...(def.statuses ?? []).map((s) => h('option', { value: s }, STATUS_LABELS[s])));
  const from = h('input', { type: 'date', class: 'fm-select', 'aria-label': 'من تاريخ' });
  const to = h('input', { type: 'date', class: 'fm-select', 'aria-label': 'إلى تاريخ' });
  const exportBtn = h('button', { type: 'button', class: 'ed-btn quiet' }, 'تصدير Excel (CSV)');
  const table = h('div', { class: 'rec-table-wrap' });
  const info = h('p', { class: 'media-status', role: 'status' });
  let shown: RecordItem[] = [];
  let employees = new Map<string, RecordData>();

  const cols = def.listFields.map((k) => def.fields.find((f) => f.key === k)!);
  const cell = (f: Field, r: RecordItem): string => display(f.type, r.data[f.key], employees, f.type === 'computed' && f.money);

  const draw = (): void => {
    if (!shown.length) {
      table.replaceChildren();
      info.textContent = search.value || status.value || from.value || to.value ? 'لا توجد نتائج.' : `لا توجد ${def.plural} بعد.`;
      return;
    }
    info.textContent = `${shown.length} سجل`;
    const amount = def.amountField;
    const total = amount ? shown.filter((r) => r.status !== 'cancelled' && r.status !== 'rejected')
      .reduce((a, r) => a + (typeof r.data[amount] === 'number' ? r.data[amount] as number : 0), 0) : null;
    table.replaceChildren(h('table', { class: 'rec-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'الرقم'), ...cols.map((f) => h('th', {}, f.label)), def.statuses ? h('th', {}, 'الحالة') : null)),
      h('tbody', {}, ...shown.map((r) => {
        const tr = h('tr', { tabindex: '0' },
          h('td', { dir: 'ltr', class: 'rec-no' }, r.number),
          ...cols.map((f) => h('td', { class: f.type === 'money' || (f.type === 'computed' && f.money) ? 'num' : '' }, cell(f, r))),
          def.statuses ? h('td', {}, statusBadge(r.status)) : null);
        const open = (): void => go(`#records/${def.key}/${r.id}`);
        tr.addEventListener('click', open);
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open() });
        return tr;
      })),
      total !== null ? h('tfoot', {}, h('tr', {}, h('td', { colspan: String(cols.length) }, 'الإجمالي (دون الملغي والمرفوض)'),
        h('td', { class: 'num' }, money(total)), def.statuses ? h('td', {}) : null)) : null));
  };

  const load = async (): Promise<void> => {
    info.textContent = 'جارٍ التحميل…';
    try {
      [shown, employees] = await Promise.all([
        ctx.client.records(def.key, { q: search.value.trim(), status: status.value, from: from.value, to: to.value }),
        def.key === 'employee' ? Promise.resolve(new Map<string, RecordData>()) : loadEmployees(ctx.client),
      ]);
      draw();
    } catch (e) {
      info.textContent = errorText(e);
    }
  };

  exportBtn.addEventListener('click', () => {
    const fields = def.fields.filter((f) => f.type !== 'table');
    const esc = (v: string): string => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    const raw = (f: Field, r: RecordItem): string => {
      const v = r.data[f.key];
      if (f.type === 'employee') return String(employees.get(String(v))?.fullName ?? '');
      return v === null || v === undefined || Array.isArray(v) ? '' : String(v);
    };
    const lines = [['الرقم', ...fields.map((f) => f.label), ...(def.statuses ? ['الحالة'] : [])].map(esc).join(','),
      ...shown.map((r) => [r.number, ...fields.map((f) => raw(f, r)), ...(r.status ? [STATUS_LABELS[r.status]] : [])].map(esc).join(','))];
    // The BOM makes Excel read the Arabic text correctly.
    const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `${def.key}-${today()}.csv`, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  let timer = 0;
  search.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(() => void load(), 300) });
  for (const el of [status, from, to]) el.addEventListener('change', () => void load());
  void load();

  return h('div', { class: 'records' },
    h('div', { class: 'section-head' },
      h('div', {}, h('h1', {}, def.plural), h('small', { class: 'saved-at' }, MODULES[def.module])),
      h('div', { class: 'ed-row' }, exportBtn, h('a', { class: 'ed-btn primary', href: `#records/${def.key}/new` }, `+ ${def.title} جديد`))),
    h('div', { class: 'rec-filters' }, search, def.statuses ? status : null,
      h('label', { class: 'rec-date' }, h('span', {}, 'من'), from), h('label', { class: 'rec-date' }, h('span', {}, 'إلى'), to)),
    info, table);
}

// ---- editor -----------------------------------------------------------------------

export async function RecordEditor(ctx: OfficeContext, def: FormDef, id: string | null, copyFrom: string | null): Promise<HTMLElement> {
  const [employees, existing, source] = await Promise.all([
    def.fields.some((f) => f.type === 'employee') ? loadEmployees(ctx.client) : Promise.resolve(new Map<string, RecordData>()),
    id ? ctx.client.record(id) : Promise.resolve(null),
    copyFrom ? ctx.client.record(copyFrom) : Promise.resolve(null),
  ]);
  let data: RecordData = structuredClone(existing?.data ?? source?.data ?? blankRecord(def, today()));
  if (source && def.dateField) data[def.dateField] = today();

  const message = h('p', { class: 'save-msg', role: 'status', 'aria-live': 'polite' });
  const save = h('button', { type: 'button', class: 'ed-btn primary' }, existing ? 'حفظ التعديلات' : 'حفظ');
  const cancel = h('a', { class: 'ed-btn quiet', href: existing ? `#records/${def.key}/${existing.id}` : `#records/${def.key}` }, 'إلغاء');
  const computedEls = new Map<string, HTMLElement>();
  const refreshComputed = (): void => {
    // Copy the worked-out values into the objects being edited (inputs keep references to them).
    const computed = applyComputed(def, data);
    for (const f of def.fields) {
      if (f.type === 'computed') data[f.key] = computed[f.key] ?? null;
      if (f.type === 'table' && Array.isArray(data[f.key])) {
        (data[f.key] as Row[]).forEach((row, i) => Object.assign(row, (computed[f.key] as Row[])[i]));
      }
    }
    for (const [key, el] of computedEls) {
      const [field, row, col] = key.split('|');
      const f = def.fields.find((x) => x.key === field)!;
      if (row !== undefined && col !== undefined) {
        const c = (f as Extract<Field, { type: 'table' }>).columns.find((x) => x.key === col)!;
        el.textContent = display(c.type, (data[field!] as Row[])[Number(row)]?.[col] ?? null, employees, c.type === 'computed' && c.money);
      } else {
        el.textContent = display(f.type, data[field!], employees, f.type === 'computed' && f.money);
      }
    }
  };
  const changed = (): void => { ctx.setDirty(true); message.textContent = ''; message.className = 'save-msg'; refreshComputed() };

  /** An input for one value; `set` stores what was typed. */
  function control(type: string, value: Scalar, set: (v: Scalar) => void, options?: readonly string[], label = ''): HTMLElement {
    if (type === 'textarea') {
      const area = h('textarea', { rows: 3, 'aria-label': label });
      area.value = String(value ?? '');
      area.addEventListener('input', () => { set(area.value); changed() });
      return area;
    }
    if (type === 'select' || type === 'employee') {
      const items = type === 'employee'
        ? [...employees].filter(([eid, e]) => e.state !== 'منتهية خدمته' || eid === value)
          .map(([eid, e]) => [eid, `${String(e.fullName)}${e.jobTitle ? ` · ${String(e.jobTitle)}` : ''}`] as const)
        : (options ?? []).map((o) => [o, o] as const);
      const select = h('select', { 'aria-label': label }, h('option', { value: '' }, type === 'employee' ? 'اختر الموظف' : '—'),
        ...items.map(([v, text]) => {
          const o = h('option', { value: v }, text);
          o.selected = v === value;
          return o;
        }));
      select.addEventListener('change', () => { set(select.value || null); changed() });
      return select;
    }
    if (type === 'checkbox') {
      const box = h('input', { type: 'checkbox', 'aria-label': label });
      box.checked = value === true;
      box.addEventListener('change', () => { set(box.checked); changed() });
      return box;
    }
    const numeric = type === 'number' || type === 'money';
    const input = h('input', {
      type: type === 'date' ? 'date' : numeric ? 'number' : 'text', 'aria-label': label,
      ...(numeric ? { step: type === 'money' ? '0.01' : 'any', min: type === 'money' ? '0' : null, inputmode: 'decimal', dir: 'ltr' } : {}),
    });
    input.value = value === null || value === undefined ? '' : String(value);
    input.addEventListener('input', () => {
      set(numeric ? (input.value === '' ? null : Number(input.value)) : input.value);
      changed();
    });
    return input;
  }

  function tableEditor(f: Extract<Field, { type: 'table' }>): HTMLElement {
    const body = h('tbody', {});
    const rows = (): Row[] => (Array.isArray(data[f.key]) ? data[f.key] as Row[] : (data[f.key] = []) as Row[]);
    const blankRow = (): Row => Object.fromEntries(f.columns.map((c: Column) =>
      [c.key, f.defaultRows?.length === 1 ? f.defaultRows[0]?.[c.key] ?? null : c.type === 'checkbox' ? false : null]));
    const draw = (): void => {
      for (const k of [...computedEls.keys()]) if (k.startsWith(`${f.key}|`)) computedEls.delete(k);
      body.replaceChildren(...rows().map((r, i) => {
        const remove = h('button', { type: 'button', class: 'ed-icon', title: 'حذف السطر', 'aria-label': 'حذف السطر' }, '✕');
        remove.addEventListener('click', () => { rows().splice(i, 1); changed(); draw() });
        return h('tr', {}, h('td', { class: 'rec-no' }, String(i + 1)), ...f.columns.map((c) => {
          if (c.type === 'computed') {
            const out = h('output', {});
            computedEls.set(`${f.key}|${i}|${c.key}`, out);
            return h('td', { class: 'num' }, out);
          }
          return h('td', {}, control(c.type, r[c.key] ?? null, (v) => { r[c.key] = v }, c.type === 'select' ? c.options : undefined, `${c.label} ${i + 1}`));
        }), h('td', {}, remove));
      }));
      refreshComputed();
    };
    const add = h('button', { type: 'button', class: 'ed-btn add' }, '+ سطر');
    add.addEventListener('click', () => { rows().push(blankRow()); changed(); draw(); body.lastElementChild?.querySelector<HTMLElement>('input, select')?.focus() });
    draw();
    return h('div', { class: 'rec-lines' },
      h('table', { class: 'rec-edit-table' },
        h('thead', {}, h('tr', {}, h('th', { style: 'width:36px' }, '#'), ...f.columns.map((c) => h('th', c.width ? { style: `width:${c.width}` } : {}, c.label)), h('th', { style: 'width:40px' }))),
        body),
      add);
  }

  const form = h('div', { class: 'rec-form' }, ...def.fields.map((f) => {
    let input: HTMLElement;
    if (f.type === 'computed') {
      input = h('output', { class: 'rec-computed' });
      computedEls.set(f.key, input);
    } else if (f.type === 'table') {
      input = tableEditor(f);
    } else {
      input = control(f.type, (data[f.key] ?? null) as Scalar, (v) => { data[f.key] = v }, f.type === 'select' ? f.options : undefined, f.label);
    }
    const wide = f.wide || f.type === 'textarea' || f.type === 'table';
    return h('div', { class: `ed-field${wide ? ' wide' : ''}`, 'data-field': f.key },
      h('span', { class: 'ed-label' }, f.label, f.required ? h('b', { class: 'req', 'aria-label': 'مطلوب' }, ' *') : null), input,
      f.type === 'employee' && !employees.size ? h('small', { class: 'hint' }, 'لا يوجد موظفون بعد. ', h('a', { href: '#records/employee/new' }, 'أضف موظفاً'), ' أولاً.') : null);
  }));
  refreshComputed();

  save.addEventListener('click', () => {
    save.disabled = true;
    message.className = 'save-msg';
    message.textContent = 'جارٍ الحفظ…';
    form.querySelectorAll('.ed-invalid').forEach((el) => el.classList.remove('ed-invalid'));
    (existing ? ctx.client.updateRecord(existing.id, data) : ctx.client.createRecord(def.key, data)).then((r) => {
      ctx.setDirty(false);
      ctx.refreshBadges();
      go(`#records/${def.key}/${r.id}`);
    }).catch((e: unknown) => {
      save.disabled = false;
      message.className = 'save-msg err';
      message.textContent = errorText(e);
      if (e instanceof ApiError && e.field) {
        const el = form.querySelector(`[data-field="${CSS.escape(e.field.split('.')[0]!)}"]`);
        el?.classList.add('ed-invalid');
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  });

  return h('div', { class: 'records' },
    h('div', { class: 'section-head' },
      h('div', {}, h('h1', {}, existing ? `${def.title} ${existing.number}` : `${def.title} جديد`),
        h('small', { class: 'saved-at' }, existing ? 'تعديل' : 'يُعطى رقماً تلقائياً عند الحفظ')),
      h('div', { class: 'ed-row' }, cancel, save)),
    message, form);
}

// ---- record page ------------------------------------------------------------------

export async function RecordPage(ctx: OfficeContext, def: FormDef, id: string): Promise<HTMLElement> {
  const [record, employees, org] = await Promise.all([ctx.client.record(id), loadEmployees(ctx.client), ctx.client.documentSettings()]);
  const logo = org.logoUrl ? ctx.client.resolve(org.logoUrl) : `${ctx.siteUrl}assets/logo.png`;
  let sheet = PrintSheet(def, record, org, employees, logo);
  const preview = h('div', { class: 'sheet-preview' }, sheet);
  const message = h('p', { class: 'save-msg', role: 'status' });
  const statusBox = h('span', {});

  const btn = (label: string, action: () => void, cls = 'ed-btn quiet'): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: cls }, label);
    b.addEventListener('click', action);
    return b;
  };
  const setStatus = (s: Status): void => {
    ctx.client.setStatus(record.id, s).then((r) => {
      record.status = r.status;
      sheet = PrintSheet(def, record, org, employees, logo);
      preview.replaceChildren(sheet);
      drawStatus();
      ctx.refreshBadges();
      message.className = 'save-msg ok';
      message.textContent = `تم تغيير الحالة إلى «${STATUS_LABELS[s]}»`;
    }).catch((e: unknown) => { message.className = 'save-msg err'; message.textContent = errorText(e) });
  };
  const drawStatus = (): void => {
    if (!def.statuses) return;
    const actions: [Status, string, string][] = [
      ['approved', 'اعتماد', 'ed-btn ok'], ['rejected', 'رفض', 'ed-btn quiet danger'],
      ['pending', 'إعادة للمراجعة', 'ed-btn quiet'], ['cancelled', 'إلغاء', 'ed-btn quiet danger'],
    ];
    statusBox.replaceChildren(statusBadge(record.status) ?? '', ...actions
      .filter(([s]) => def.statuses!.includes(s) && s !== record.status)
      .map(([s, label, cls]) => btn(label, () => { if (s === 'approved' || confirm(`${label} ${def.title} ${record.number}؟`)) setStatus(s) }, cls)));
  };
  drawStatus();

  const remove = btn('حذف', () => {
    if (!confirm(`حذف ${def.title} ${record.number} نهائياً؟`)) return;
    ctx.client.deleteRecord(record.id).then(() => { ctx.refreshBadges(); go(`#records/${def.key}`) })
      .catch((e: unknown) => { message.className = 'save-msg err'; message.textContent = errorText(e) });
  }, 'ed-btn quiet danger');

  // An employee's page also lists their requests and documents.
  let related: HTMLElement | null = null;
  if (def.key === 'employee') {
    related = h('section', { class: 'related' }, h('h2', {}, 'سجلات الموظف'));
    const forms = FORMS.filter((f) => f.fields.some((x) => x.type === 'employee'));
    Promise.all(forms.map((f) => ctx.client.records(f.key).then((list) => list
      .filter((r) => f.fields.some((x) => x.type === 'employee' && r.data[x.key] === record.id))
      .map((r) => ({ f, r }))))).then((groups) => {
      const items = groups.flat().sort((a, b) => b.r.date.localeCompare(a.r.date));
      related!.append(items.length ? h('ul', { class: 'related-list' }, ...items.map(({ f, r }) =>
        h('li', {}, h('a', { href: `#records/${f.key}/${r.id}` }, h('b', {}, f.title), h('span', { dir: 'ltr' }, r.number), h('span', {}, display('date', r.date, employees))), statusBadge(r.status))))
        : h('p', { class: 'hint' }, 'لا توجد سجلات لهذا الموظف بعد.'));
    }).catch(() => {});
  }

  return h('div', { class: 'records' },
    h('div', { class: 'section-head' },
      h('div', {}, h('a', { class: 'back', href: `#records/${def.key}` }, `‹ ${def.plural}`), h('h1', {}, `${def.title} ${record.number}`)),
      h('div', { class: 'ed-row' },
        btn('طباعة / PDF', () => printSheet(sheet), 'ed-btn primary'),
        h('a', { class: 'ed-btn quiet', href: `#records/${def.key}/${record.id}/edit` }, 'تعديل'),
        h('a', { class: 'ed-btn quiet', href: `#records/${def.key}/new?copy=${record.id}` }, 'نسخ كسجل جديد'),
        remove)),
    def.statuses ? h('div', { class: 'status-bar ed-row' }, h('span', { class: 'ed-label' }, 'الحالة:'), statusBox) : null,
    message, preview, related);
}

// ---- document settings ------------------------------------------------------------

export function DocumentSettingsView(ctx: OfficeContext): HTMLElement {
  const fields: [keyof DocumentSettings, string, string?][] = [
    ['nameAr', 'اسم المنشأة بالعربية'], ['nameEn', 'الاسم بالإنجليزية'], ['footer', 'سطر تحت الاسم (النشاط)'],
    ['crNumber', 'رقم السجل التجاري'], ['vatNumber', 'الرقم الضريبي'], ['phone', 'الهاتف'], ['email', 'البريد الإلكتروني'],
    ['address', 'العنوان'], ['logoUrl', 'رابط الشعار', 'اتركه فارغاً لاستخدام شعار الموقع، أو انسخ رابط صورة من صفحة «الملفات»'],
  ];
  const message = h('p', { class: 'save-msg', role: 'status' });
  const save = h('button', { type: 'button', class: 'ed-btn primary' }, 'حفظ');
  const inputs = new Map<keyof DocumentSettings, HTMLInputElement>();
  const form = h('div', { class: 'rec-form' }, ...fields.map(([k, label, hint]) => {
    const input = h('input', { type: 'text', dir: ['crNumber', 'vatNumber', 'phone', 'email', 'logoUrl'].includes(k) ? 'ltr' : null });
    inputs.set(k, input);
    input.addEventListener('input', () => ctx.setDirty(true));
    return h('div', { class: `ed-field${k === 'address' || k === 'logoUrl' ? ' wide' : ''}` }, h('span', { class: 'ed-label' }, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
  }));
  ctx.client.documentSettings().then((v) => { for (const [k, el] of inputs) el.value = v[k] }).catch((e: unknown) => { message.textContent = errorText(e) });
  save.addEventListener('click', () => {
    const value = Object.fromEntries([...inputs].map(([k, el]) => [k, el.value])) as unknown as DocumentSettings;
    ctx.client.saveDocumentSettings(value).then(() => {
      ctx.setDirty(false);
      message.className = 'save-msg ok';
      message.textContent = 'تم الحفظ ✓ تظهر في المستندات المطبوعة من الآن.';
    }).catch((e: unknown) => { message.className = 'save-msg err'; message.textContent = errorText(e) });
  });
  return h('div', { class: 'records' },
    h('div', { class: 'section-head' }, h('div', {}, h('h1', {}, 'إعدادات المستندات'), h('small', { class: 'saved-at' }, 'تظهر في رأس وتذييل كل مستند مطبوع')), save),
    message, form);
}

/** Routes "#records/<form>[/new|/<id>[/edit]]" to the right screen. */
export async function officeRoute(ctx: OfficeContext, path: string): Promise<HTMLElement> {
  const [route, query = ''] = path.split('?');
  const [formKey, id, action] = route!.split('/').slice(1);
  const def = findForm(formKey ?? '');
  if (!def) return h('p', { class: 'login-error' }, 'النموذج غير موجود');
  try {
    if (!id) return RecordList(ctx, def);
    if (id === 'new') return await RecordEditor(ctx, def, null, new URLSearchParams(query).get('copy'));
    if (action === 'edit') return await RecordEditor(ctx, def, id, null);
    return await RecordPage(ctx, def, id);
  } catch (e) {
    return h('div', {}, h('h1', {}, def.plural), h('p', { class: 'login-error' }, errorText(e)));
  }
}
