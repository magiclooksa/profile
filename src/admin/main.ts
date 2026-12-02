import '../styles/tokens.css';
import '../styles/admin.css';
import { FORMS, MODULES, type ModuleKey } from '../domain/forms';
import { apiBase } from '../infrastructure/api';
import { h } from '../presentation/dom';
import { AdminClient, ApiError } from './client';
import { DocumentSettingsView, OfficeOverview, officeRoute, type OfficeContext } from './records';
import { ReportsIndex, reportRoute } from './reports';

// Dashboard for HR and finance: forms, approvals, printed documents and reports.
const app = document.getElementById('admin');
if (!app) throw new Error('#admin not found');

const client = new AdminClient(apiBase());
const siteUrl = import.meta.env.BASE_URL;
const HOME = 'office';
let dirty = false;

window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault() });
client.onLoggedOut = () => { dirty = false; showLogin('انتهت الجلسة، سجّل الدخول من جديد.') };

function showLogin(note = ''): void {
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true, id: 'pw' });
  const error = h('p', { class: 'login-error', role: 'alert' }, note);
  const submit = h('button', { type: 'submit', class: 'ed-btn primary' }, 'دخول');
  const form = h('form', { class: 'login' },
    h('i', { class: 'login-mark', 'aria-hidden': 'true' }),
    h('h1', {}, 'الموارد البشرية والمالية'),
    h('p', {}, 'النظرة الساحرة · MAGIC LOOK'),
    h('label', { for: 'pw' }, 'كلمة المرور'), password, error, submit);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit.disabled = true;
    error.textContent = '';
    client.login(password.value)
      .then(() => { location.hash ||= `#${HOME}`; void showShell() })
      .catch((err: Error) => { error.textContent = err.message; submit.disabled = false; password.select() });
  });
  app!.replaceChildren(h('main', { class: 'login-page' }, form));
  password.focus();
}

async function showShell(): Promise<void> {
  try {
    await client.summary();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return;
    app!.replaceChildren(h('main', { class: 'login-page' }, h('div', { class: 'login' },
      h('h1', {}, 'تعذّر الاتصال بالخادم'), h('p', {}, (e as Error).message),
      h('p', {}, 'تأكد أن الخادم يعمل (npm start) وأن MONGODB_URI صحيح.'))));
    return;
  }

  const pendingBadges = new Map(FORMS.map((f) => [f.key, h('span', { class: 'badge', hidden: true })]));
  const nav = h('nav', { class: 'side-nav' },
    h('a', { href: `#${HOME}`, 'data-route': HOME }, 'نظرة عامة'),
    h('a', { href: '#reports', 'data-route': 'reports' }, 'التقارير'),
    ...(Object.keys(MODULES) as ModuleKey[]).flatMap((m) => [
      h('p', { class: 'side-title' }, MODULES[m]),
      ...FORMS.filter((f) => f.module === m).map((f) =>
        h('a', { href: `#records/${f.key}`, 'data-route': `records/${f.key}` }, f.plural, pendingBadges.get(f.key))),
    ]),
    h('p', { class: 'side-title' }, 'الإعدادات'),
    h('a', { href: '#documents', 'data-route': 'documents' }, 'إعدادات المستندات'));
  const logout = h('button', { type: 'button', class: 'ed-btn quiet' }, 'تسجيل الخروج');
  logout.addEventListener('click', () => {
    if (dirty && !confirm('لديك تعديلات غير محفوظة. الخروج على أي حال؟')) return;
    dirty = false; client.logout(); showLogin();
  });
  const menu = h('button', { type: 'button', class: 'ed-btn quiet menu-btn', 'aria-label': 'القائمة' }, '☰');
  const view = h('section', { class: 'view' });
  const shell = h('div', { class: 'shell' },
    h('header', { class: 'topbar' }, menu,
      h('a', { class: 'brand', href: `#${HOME}` }, h('i', { class: 'login-mark', 'aria-hidden': 'true' }),
        h('span', {}, h('b', {}, 'النظرة الساحرة'), h('small', {}, 'الموارد البشرية والمالية'))),
      h('div', { class: 'ed-row' }, logout)),
    h('aside', { class: 'side' }, nav),
    view);
  menu.addEventListener('click', () => shell.classList.toggle('nav-open'));
  app!.replaceChildren(shell);

  const refreshBadges = (): void => {
    client.summary().then((s) => {
      for (const [key, badge] of pendingBadges) {
        const n = s.pending[key] ?? 0;
        badge.hidden = n === 0;
        badge.textContent = String(n);
      }
    }).catch(() => {});
  };
  refreshBadges();
  const office: OfficeContext = { client, siteUrl, setDirty: (d) => { dirty = d }, refreshBadges };

  let current = '';
  const show = (el: HTMLElement | Promise<HTMLElement>, target: string): void => {
    if (el instanceof Promise) {
      view.replaceChildren(h('p', { class: 'media-status' }, 'جارٍ التحميل…'));
      void el.then((ready) => { if (current === target) view.replaceChildren(ready) });
    } else {
      view.replaceChildren(el);
    }
  };
  const route = (): void => {
    const target = location.hash.slice(1) || HOME;
    if (target === current) return;
    if (dirty && !confirm('لديك تعديلات غير محفوظة. تركها؟')) { location.hash = current; return }
    dirty = false;
    current = target;
    shell.classList.remove('nav-open');
    const routeKey = target.split(/[/?]/).slice(0, target.startsWith('records/') ? 2 : 1).join('/');
    nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.route === routeKey));
    if (target === 'documents') show(DocumentSettingsView(office), target);
    else if (target === 'reports') show(ReportsIndex(), target);
    else if (target.startsWith('reports/')) show(reportRoute(office, target), target);
    else if (target.startsWith('records/')) show(officeRoute(office, target), target);
    else show(OfficeOverview(office), target);
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', route);
  route();
}

if (client.loggedIn) {
  client.check().then(() => showShell()).catch(() => { if (client.loggedIn) void showShell() });
} else {
  showLogin();
}
