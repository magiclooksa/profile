import { Router, type RequestHandler, type Response } from 'express';
import { ObjectId, type Db } from 'mongodb';
import { FORMS, findForm, type FormDef, type RecordData, type Status } from '../../src/domain/forms';
import { FieldError, formatNumber, searchText, validateRecord } from '../records';

/** One saved form (a leave request, a voucher…). */
export interface RecordDoc {
  _id: ObjectId;
  form: string;
  number: string;
  status: Status | null;
  data: RecordData;
  /** The record's own date (YYYY-MM-DD), for sorting and the monthly summary. */
  date: string;
  search: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Company details printed on every document. */
export interface DocumentSettings {
  nameAr: string; nameEn: string; crNumber: string; vatNumber: string;
  address: string; phone: string; email: string; logoUrl: string; footer: string;
}
const SETTING_KEYS: readonly (keyof DocumentSettings)[] = ['nameAr', 'nameEn', 'crNumber', 'vatNumber', 'address', 'phone', 'email', 'logoUrl', 'footer'];
const DEFAULT_SETTINGS: DocumentSettings = {
  nameAr: 'مؤسسة النظرة الساحرة', nameEn: 'MAGIC LOOK', crNumber: '', vatNumber: '',
  address: '', phone: '', email: '', logoUrl: '', footer: 'للتصميم الداخلي والديكور والتأثيث',
};

const today = (): string => new Date().toISOString().slice(0, 10);
const bad = (res: Response, status: number, error: string, field?: string): void => void res.status(status).json({ error, field });

export function recordRoutes(db: Db, admin: RequestHandler): { records: Router; settings: Router } {
  const records = db.collection<RecordDoc>('records');
  const counters = db.collection<{ _id: string; seq: number }>('counters');
  const settings = db.collection<{ _id: string; value: DocumentSettings }>('settings');

  const describe = (r: RecordDoc) => ({
    id: r._id.toString(), form: r.form, number: r.number, status: r.status,
    data: r.data, date: r.date, createdAt: r.createdAt, updatedAt: r.updatedAt,
  });

  const recordDate = (def: FormDef, data: RecordData): string => {
    const v = def.dateField ? data[def.dateField] : null;
    return typeof v === 'string' ? v : today();
  };

  /** Employee names by id, so records can be searched by employee name. */
  async function names(data: RecordData, def: FormDef): Promise<Record<string, string>> {
    const ids = def.fields.filter((f) => f.type === 'employee').map((f) => data[f.key]).filter((v): v is string => typeof v === 'string');
    if (!ids.length) return {};
    const found = await records.find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, form: 'employee' }).toArray();
    const missing = ids.filter((id) => !found.some((e) => e._id.toString() === id));
    if (missing.length) throw new FieldError('employee', 'الموظف المختار غير موجود');
    return Object.fromEntries(found.map((e) => [e._id.toString(), String(e.data.fullName ?? '')]));
  }

  const parse = (def: FormDef, body: unknown, res: Response): RecordData | null => {
    try {
      return validateRecord(def, body);
    } catch (error) {
      if (error instanceof FieldError) { bad(res, 422, error.message, error.field); return null }
      throw error;
    }
  };

  const router = Router();
  router.use(admin);

  /** The forms, for the dashboard menu. */
  router.get('/forms', (_req, res) => {
    res.json(FORMS.map((f) => ({ key: f.key, module: f.module, title: f.title, plural: f.plural })));
  });

  /** Figures for the overview: staff, requests waiting, and this month's money in and out. */
  router.get('/summary', async (_req, res) => {
    const month = today().slice(0, 7);
    const [employees, pending, monthly] = await Promise.all([
      records.find({ form: 'employee' }, { projection: { 'data.state': 1 } }).toArray(),
      records.find({ status: 'pending' }, { projection: { form: 1 } }).toArray(),
      records.find({ form: { $in: ['receipt', 'payment'] }, status: 'approved', date: { $regex: `^${month}` } }, { projection: { form: 1, 'data.amount': 1 } }).toArray(),
    ]);
    const total = (form: string): number => Math.round(monthly.filter((r) => r.form === form)
      .reduce((a, r) => a + (typeof r.data.amount === 'number' ? r.data.amount : 0), 0) * 100) / 100;
    const waiting: Record<string, number> = {};
    for (const r of pending) waiting[r.form] = (waiting[r.form] ?? 0) + 1;
    res.json({
      employees: { total: employees.length, active: employees.filter((e) => e.data.state !== 'منتهية خدمته').length },
      pending: waiting,
      month: { label: month, receipts: total('receipt'), payments: total('payment') },
    });
  });

  /** A form's records, newest first. ?q= searches, ?status= and ?from= / ?to= (dates) filter. */
  router.get('/', async (req, res) => {
    const def = findForm(String(req.query.form ?? ''));
    if (!def) return bad(res, 400, 'النموذج غير معروف');
    const filter: Record<string, unknown> = { form: def.key };
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    if (q) filter.search = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
    if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status;
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';
    if (from || to) filter.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    // Reports ask for every record of the period (?all=1); lists show the latest 1000.
    const list = await records.find(filter).sort({ date: -1, createdAt: -1 }).limit(req.query.all === '1' ? 20_000 : 1000).toArray();
    res.json(list.map(describe));
  });

  router.get('/:id', async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return bad(res, 400, 'رقم السجل غير صحيح');
    const r = await records.findOne({ _id: new ObjectId(id) });
    if (!r) return bad(res, 404, 'السجل غير موجود');
    res.json(describe(r));
  });

  /** Creates a record and gives it the next number of its form for that year. */
  router.post('/', async (req, res) => {
    const def = findForm(String(req.body?.form ?? ''));
    if (!def) return bad(res, 400, 'النموذج غير معروف');
    const data = parse(def, req.body?.data, res);
    if (!data) return;
    let who: Record<string, string>;
    try { who = await names(data, def) } catch (e) { if (e instanceof FieldError) return bad(res, 422, e.message, e.field); throw e }
    const date = recordDate(def, data);
    const year = Number(date.slice(0, 4));
    const counter = await counters.findOneAndUpdate({ _id: `${def.key}-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
    const number = formatNumber(def.prefix, year, counter?.seq ?? 1);
    const status: Status | null = def.statuses ? (def.statuses.includes(req.body?.status) ? req.body.status : def.statuses[0]!) : null;
    const now = new Date();
    const doc: RecordDoc = {
      _id: new ObjectId(), form: def.key, number, status, data, date,
      search: searchText(number, data, who), createdAt: now, updatedAt: now,
    };
    await records.insertOne(doc);
    res.status(201).json(describe(doc));
  });

  router.put('/:id', async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return bad(res, 400, 'رقم السجل غير صحيح');
    const r = await records.findOne({ _id: new ObjectId(id) });
    if (!r) return bad(res, 404, 'السجل غير موجود');
    const def = findForm(r.form)!;
    const data = parse(def, req.body?.data, res);
    if (!data) return;
    let who: Record<string, string>;
    try { who = await names(data, def) } catch (e) { if (e instanceof FieldError) return bad(res, 422, e.message, e.field); throw e }
    const updatedAt = new Date();
    const changes = { data, date: recordDate(def, data), search: searchText(r.number, data, who), updatedAt };
    await records.updateOne({ _id: r._id }, { $set: changes });
    res.json(describe({ ...r, ...changes }));
  });

  /** Approve, reject, cancel or send back for review. */
  router.patch('/:id/status', async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return bad(res, 400, 'رقم السجل غير صحيح');
    const r = await records.findOne({ _id: new ObjectId(id) });
    if (!r) return bad(res, 404, 'السجل غير موجود');
    const def = findForm(r.form)!;
    const status = req.body?.status as Status;
    if (!def.statuses?.includes(status)) return bad(res, 400, 'الحالة غير صحيحة لهذا النموذج');
    const updatedAt = new Date();
    await records.updateOne({ _id: r._id }, { $set: { status, updatedAt } });
    res.json(describe({ ...r, status, updatedAt }));
  });

  router.delete('/:id', async (req, res) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return bad(res, 400, 'رقم السجل غير صحيح');
    const r = await records.findOne({ _id: new ObjectId(id) });
    if (!r) return bad(res, 404, 'السجل غير موجود');
    if (r.form === 'employee') {
      const refs = FORMS.flatMap((f) => f.fields.filter((x) => x.type === 'employee').map((x) => ({ form: f.key, [`data.${x.key}`]: id })));
      const used = await records.countDocuments({ $or: refs });
      if (used) return bad(res, 409, `لا يمكن حذف الموظف: مرتبط بـ ${used} سجل. غيّر حالته إلى «منتهية خدمته» بدلاً من الحذف.`);
    }
    await records.deleteOne({ _id: r._id });
    res.json({ ok: true });
  });

  // ---- document settings -----------------------------------------------------
  const settingsRouter = Router();
  settingsRouter.get('/documents', admin, async (_req, res) => {
    const doc = await settings.findOne({ _id: 'documents' });
    res.json({ ...DEFAULT_SETTINGS, ...doc?.value });
  });
  settingsRouter.put('/documents', admin, async (req, res) => {
    const value = { ...DEFAULT_SETTINGS };
    for (const k of SETTING_KEYS) {
      const v = req.body?.[k];
      if (v === undefined) continue;
      if (typeof v !== 'string' || v.length > 300) return bad(res, 400, 'قيمة غير صحيحة', k);
      value[k] = v.trim();
    }
    await settings.replaceOne({ _id: 'documents' }, { value }, { upsert: true });
    res.json(value);
  });

  return { records: router, settings: settingsRouter };
}
