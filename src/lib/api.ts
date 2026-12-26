import { auth } from './firebase.ts';

// Keep custom session token strictly in JS memory (never in localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;
let authMode: 'session' | 'firebase' | null = null;

export function setInMemorySessionToken(token: string | null, mode: 'session' | 'firebase' | null) {
  inMemorySessionToken = token;
  authMode = mode;
}

export function getAuthMode() {
  return authMode;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  permissionCode?: string;
  accessLevel?: string;

  constructor(
    message: string,
    status: number,
    extra?: { code?: string; permissionCode?: string; accessLevel?: string },
  ) {
    super(message);
    this.status = status;
    this.code = extra?.code;
    this.permissionCode = extra?.permissionCode;
    this.accessLevel = extra?.accessLevel;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let bearer = inMemorySessionToken;
  if (!bearer && authMode === 'firebase') {
    await auth.authStateReady();
    if (auth.currentUser) {
      bearer = await auth.currentUser.getIdToken();
    }
  }

  if (bearer) {
    headers.set('Authorization', `Bearer ${bearer}`);
  }

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!response.ok) {
    throw new ApiError(
      String(parsed.error ?? `Request failed (${response.status})`),
      response.status,
      {
        code: typeof parsed.code === 'string' ? parsed.code : undefined,
        permissionCode:
          typeof parsed.permissionCode === 'string' ? parsed.permissionCode : undefined,
        accessLevel: typeof parsed.accessLevel === 'string' ? parsed.accessLevel : undefined,
      },
    );
  }

  return parsed as T;
}

export function formatPeso(amount: string | number): string {
  const val = typeof amount === 'string' ? Number(amount) : amount;
  return `₱${(Number.isFinite(val) ? val : 0).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
