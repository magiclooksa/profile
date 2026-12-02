/** Talks to the server on behalf of the dashboard, carrying the login token. */
import type { RecordData, Status } from '../domain/forms';

const TOKEN_KEY = 'ml-admin-token';

/** A saved HR or finance form. */
export interface RecordItem {
  id: string; form: string; number: string; status: Status | null;
  data: RecordData; date: string; createdAt: string; updatedAt: string;
}
export interface OfficeSummary {
  employees: { total: number; active: number };
  pending: Record<string, number>;
  month: { label: string; receipts: number; payments: number };
}
export interface DocumentSettings {
  nameAr: string; nameEn: string; crNumber: string; vatNumber: string;
  address: string; phone: string; email: string; logoUrl: string; footer: string;
}
export interface RecordFilter { q?: string; status?: string; from?: string; to?: string; all?: '1' }

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly path?: string, readonly field?: string) {
    super(message);
  }
}

const storage = {
  get: (): string | null => { try { return localStorage.getItem(TOKEN_KEY) } catch { return null } },
  set: (v: string): void => { try { localStorage.setItem(TOKEN_KEY, v) } catch { /* private mode */ } },
  clear: (): void => { try { localStorage.removeItem(TOKEN_KEY) } catch { /* private mode */ } },
};

export class AdminClient {
  private token = storage.get();
  /** Called when the server says the login has expired. */
  onLoggedOut: () => void = () => {};

  constructor(private readonly base: string) {}

  get loggedIn(): boolean { return this.token !== null }

  /** Turns a stored file URL into one the dashboard can show (relative URLs are relative to the server). */
  resolve(url: string): string {
    return /^(https?:|data:|blob:)/.test(url) ? url : `${this.base}${url.replace(/^\.?\//, '')}`;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }

    const response = await fetch(`${this.base}api/${path}`, { method, headers, ...(payload ? { body: payload } : {}) })
      .catch(() => { throw new ApiError('تعذّر الاتصال بالخادم', 0) });
    const data = await response.json().catch(() => ({})) as { error?: string; path?: string; field?: string };
    if (response.status === 401 && path !== 'auth/login') { this.logout(); this.onLoggedOut() }
    if (!response.ok) throw new ApiError(data.error ?? `خطأ ${response.status}`, response.status, data.path, data.field);
    return data as T;
  }

  async login(password: string): Promise<void> {
    const { token } = await this.request<{ token: string }>('POST', 'auth/login', { password });
    this.token = token;
    storage.set(token);
  }

  logout(): void {
    this.token = null;
    storage.clear();
  }

  check = (): Promise<unknown> => this.request('GET', 'auth/me');

  records = (form: string, f: RecordFilter = {}): Promise<RecordItem[]> => {
    const qs = new URLSearchParams({ form });
    for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
    return this.request('GET', `records?${qs}`);
  };
  record = (id: string): Promise<RecordItem> => this.request('GET', `records/${id}`);
  createRecord = (form: string, data: RecordData): Promise<RecordItem> => this.request('POST', 'records', { form, data });
  updateRecord = (id: string, data: RecordData): Promise<RecordItem> => this.request('PUT', `records/${id}`, { data });
  setStatus = (id: string, status: Status): Promise<RecordItem> => this.request('PATCH', `records/${id}/status`, { status });
  deleteRecord = (id: string): Promise<unknown> => this.request('DELETE', `records/${id}`);
  summary = (): Promise<OfficeSummary> => this.request('GET', 'records/summary');
  documentSettings = (): Promise<DocumentSettings> => this.request('GET', 'settings/documents');
  saveDocumentSettings = (v: DocumentSettings): Promise<DocumentSettings> => this.request('PUT', 'settings/documents', v);
}
