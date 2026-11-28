// Typed API client — owned by the Lead. Matches docs/CONTRACT.md.
import type {
  CommandRequest,
  CommandResponse,
  CreatePatientRequest,
  ExtractRequest,
  ExtractResponse,
  HealthResponse,
  Patient,
  PatientDetail,
  SaveVisitRequest,
  Visit,
} from '../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Cannot reach the ClinicScribe server. Is it running?', 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

const serverApi = {
  health: () => request<HealthResponse>('GET', '/api/health'),
  listPatients: (q?: string) =>
    request<Patient[]>('GET', q ? `/api/patients?q=${encodeURIComponent(q)}` : '/api/patients'),
  createPatient: (body: CreatePatientRequest) => request<Patient>('POST', '/api/patients', body),
  getPatient: (id: string) => request<PatientDetail>('GET', `/api/patients/${encodeURIComponent(id)}`),
  saveVisit: (body: SaveVisitRequest) => request<Visit>('POST', '/api/visits', body),
  getVisit: (id: string) => request<Visit>('GET', `/api/visits/${encodeURIComponent(id)}`),
  extract: (body: ExtractRequest) => request<ExtractResponse>('POST', '/api/extract', body),
  command: (body: CommandRequest) => request<CommandResponse>('POST', '/api/command', body),
};

/** True in the browser-only public demo build (see static/staticApi.ts). */
export const IS_STATIC = import.meta.env.VITE_STATIC === '1';

async function viaStatic<K extends keyof typeof serverApi>(name: K, args: unknown[]): Promise<unknown> {
  const { staticApi } = await import('./static/staticApi.ts');
  return (staticApi[name] as (...a: unknown[]) => Promise<unknown>)(...args);
}

export const api: typeof serverApi = IS_STATIC
  ? (Object.fromEntries(
      (Object.keys(serverApi) as Array<keyof typeof serverApi>).map((k) => [k, (...args: unknown[]) => viaStatic(k, args)]),
    ) as unknown as typeof serverApi)
  : serverApi;

/** Public demo only: deletes the records kept in this browser. */
export async function clearDemoData(): Promise<void> {
  if (!IS_STATIC) return;
  const m = await import('./static/staticApi.ts');
  m.clearDemoData();
}
