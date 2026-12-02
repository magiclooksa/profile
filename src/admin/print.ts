/** The printed A4 page of a record: letterhead, title and number, the fields, tables, amount in words and signatures. */
import { STATUS_LABELS, type Field, type FormDef, type RecordData, type Row, type Scalar } from '../domain/forms';
import { amountInWords } from '../domain/tafqit';
import { h } from '../presentation/dom';
import type { DocumentSettings, RecordItem } from './client';

const moneyFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n: number): string => `${moneyFormat.format(n)} ر.س`;

/** "2 ديسمبر 2026" */
export function longDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso
    : d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
/** "11 جمادى الآخرة 1448 هـ" */
export function hijriDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? ''
    : d.toLocaleDateString('ar-SA-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** A value as text, for lists and printed pages. */
export function display(type: string, value: Scalar | Row[] | undefined, employees: Map<string, RecordData>, isMoney = false): string {
  if (value === null || value === undefined || value === '') return '—';
  if (type === 'employee') return String(employees.get(String(value))?.fullName ?? 'موظف محذوف');
  if (type === 'checkbox') return value ? '✓' : '—';
  if (type === 'date') return longDate(String(value));
  if (typeof value === 'number') return type === 'money' || isMoney ? money(value) : String(value);
  return String(value);
}

const fieldText = (f: Field, d: RecordData, employees: Map<string, RecordData>): string =>
  display(f.type, d[f.key], employees, f.type === 'computed' && f.money);

/** The organisation's name, registration numbers and logo at the top of every printed page. */
export function Letterhead(org: DocumentSettings, logo: string): HTMLElement {
  return h('header', { class: 'ps-head' },
    h('div', { class: 'ps-org' },
      h('b', {}, org.nameAr), org.nameEn ? h('span', { class: 'latin' }, org.nameEn) : null,
      org.footer ? h('small', {}, org.footer) : null,
      h('small', {}, [org.crNumber && `س.ت: ${org.crNumber}`, org.vatNumber && `الرقم الضريبي: ${org.vatNumber}`].filter(Boolean).join(' · '))),
    h('img', { class: 'ps-logo', src: logo, alt: '' }));
}

/** Address and contact line at the bottom of every printed page. */
export const ContactLine = (org: DocumentSettings): HTMLElement =>
  h('p', { class: 'ps-contact' }, [org.address, org.phone && `هاتف: ${org.phone}`, org.email].filter(Boolean).join(' · '));

export function PrintSheet(def: FormDef, record: RecordItem, org: DocumentSettings, employees: Map<string, RecordData>, logo: string): HTMLElement {
  const d = record.data;
  const employeeField = def.fields.find((f) => f.type === 'employee');
  const employee = employeeField ? employees.get(String(d[employeeField.key])) ?? null : null;
  const date = (def.dateField && typeof d[def.dateField] === 'string' ? d[def.dateField] as string : record.createdAt).slice(0, 10);

  const meta = h('div', { class: 'ps-meta' },
    h('div', {}, h('small', {}, 'الرقم'), h('b', { dir: 'ltr' }, record.number)),
    h('div', {}, h('small', {}, 'التاريخ'), h('b', {}, longDate(date)), h('small', {}, hijriDate(date))),
    record.status ? h('div', {}, h('small', {}, 'الحالة'), h('b', { class: `ps-status s-${record.status}` }, STATUS_LABELS[record.status])) : null);

  const body: HTMLElement[] = [];
  if (def.letter) {
    const addressed = typeof d.addressedTo === 'string' && d.addressedTo ? d.addressedTo : 'إلى من يهمه الأمر';
    body.push(h('p', { class: 'ps-to' }, `${addressed}،`), h('p', { class: 'ps-greeting' }, 'السلام عليكم ورحمة الله وبركاته، وبعد:'));
    const text = def.letter(d, { orgName: org.nameAr, employee, money, date: longDate });
    for (const para of text.split(/\n{2,}/)) body.push(h('p', { class: 'ps-letter' }, para));
  } else {
    // The amount and the date already appear above; empty notes are left out.
    const simple = def.fields.filter((f) => f.type !== 'table' && f.key !== def.amountField && f.key !== def.dateField && !(f.type === 'textarea' && !d[f.key]));
    body.push(h('dl', { class: 'ps-fields' }, ...simple.map((f) =>
      h('div', { class: f.wide || f.type === 'textarea' ? 'wide' : '' }, h('dt', {}, f.label), h('dd', {}, fieldText(f, d, employees))))));

    for (const t of def.fields) {
      if (t.type !== 'table') continue;
      const list = Array.isArray(d[t.key]) ? d[t.key] as Row[] : [];
      if (!list.length) continue;
      const totalField = t.total ? def.fields.find((f) => f.key === t.total) : undefined;
      body.push(h('h3', { class: 'ps-table-title' }, t.label), h('table', { class: 'ps-table' },
        h('thead', {}, h('tr', {}, h('th', { style: 'width:6%' }, '#'), ...t.columns.map((c) => h('th', c.width ? { style: `width:${c.width}` } : {}, c.label)))),
        h('tbody', {}, ...list.map((r, i) => h('tr', {}, h('td', {}, String(i + 1)),
          ...t.columns.map((c) => h('td', { class: c.type === 'money' || (c.type === 'computed' && c.money) ? 'num' : '' },
            display(c.type, r[c.key], employees, c.type === 'computed' && c.money)))))),
        totalField ? h('tfoot', {}, h('tr', {}, h('td', { colspan: String(t.columns.length) }, totalField.label),
          h('td', { class: 'num' }, fieldText(totalField, d, employees)))) : null));
    }
  }

  const amountField = def.amountField ? def.fields.find((f) => f.key === def.amountField) : undefined;
  const amount = amountField && typeof d[amountField.key] === 'number' ? d[amountField.key] as number : null;
  const amountBox = amountField && amount !== null ? h('div', { class: 'ps-amount' },
    h('div', {}, h('small', {}, amountField.label), h('b', { dir: 'ltr' }, money(amount))),
    h('p', {}, amountInWords(amount))) : null;

  return h('article', { class: 'print-sheet' },
    Letterhead(org, logo),
    h('h1', { class: 'ps-title' }, def.title),
    meta,
    amountBox && !def.letter ? amountBox : null,
    ...body,
    h('footer', { class: 'ps-foot' },
      h('div', { class: 'ps-signs' }, ...def.signatures.map((s) => h('div', {}, h('span', {}, s), h('i', {}), h('small', {}, 'الاسم والتوقيع')))),
      ContactLine(org)));
}

/** Prints only the given sheet (the rest of the dashboard is hidden while printing). */
export function printSheet(sheet: HTMLElement): void {
  const host = h('div', { id: 'print-root' }, sheet.cloneNode(true));
  document.body.append(host);
  document.body.classList.add('printing');
  const done = (): void => { host.remove(); document.body.classList.remove('printing'); window.removeEventListener('afterprint', done) };
  window.addEventListener('afterprint', done);
  // Wait for the logo to load in the copy before opening the print dialog.
  const img = host.querySelector('img');
  if (img && !img.complete) {
    const go = (): void => window.print();
    img.addEventListener('load', go, { once: true });
    img.addEventListener('error', go, { once: true });
  } else {
    window.print();
  }
}
