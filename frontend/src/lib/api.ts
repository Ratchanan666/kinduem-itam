export interface UserProfile {
  id: number;
  username: string;
  role: string;
  roleName: string;
  mustChangePassword: boolean;
  employee: { id: number; code: string; firstName: string; lastName: string } | null;
  permissions: string[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: { field: string; message: string }[]) {
    super(message);
  }
}

// Access token is kept in memory only (never localStorage) to limit XSS exposure.
// The refresh token lives in an httpOnly cookie managed by the server.
let accessToken: string | null = null;
let onUnauthorized: () => void = () => {};
export const setAccessToken = (t: string | null) => { accessToken = t; };
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

// Each refresh token works only once; sending the same one twice makes the server revoke every session.
// So concurrent callers in this tab share one request, and other tabs wait their turn (Web Locks).
let refreshing: Promise<UserProfile | null> | null = null;
export function refreshSession(): Promise<UserProfile | null> {
  const run = async (): Promise<UserProfile | null> => {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
      if (!res.ok) return null;
      const data = await res.json();
      accessToken = data.accessToken;
      return data.user;
    } catch {
      return null;
    }
  };
  refreshing ??= (async () => {
    try {
      return await (navigator.locks ? navigator.locks.request('kinduem-refresh', run) : run());
    } finally {
      setTimeout(() => { refreshing = null; }, 0);
    }
  })();
  return refreshing;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; _retried?: boolean } = {}): Promise<T> {
  let res: Response;
  const isForm = opts.body instanceof FormData;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(opts.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบเครือข่าย');
  }
  if (res.status === 401 && !opts._retried && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    if (await refreshSession()) return api<T>(path, { ...opts, _retried: true });
    onUnauthorized();
  }
  const ct = res.headers.get('content-type') ?? '';
  if (res.ok && (ct.includes('spreadsheetml') || ct.includes('application/pdf') || ct.startsWith('image/'))) return (await res.blob()) as T;
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(res.status, e?.message ?? 'เกิดข้อผิดพลาด', e?.code, e?.details);
  }
  return data as T;
}

