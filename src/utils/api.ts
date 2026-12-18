// Holds ephemeral bearer token in JS memory only (never localStorage/sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    isFormData?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ScienceOlympians',
  };
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }

  let bodyPayload: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      bodyPayload = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      bodyPayload = JSON.stringify(options.body);
    }
  }

  const response = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: bodyPayload,
    credentials: 'include',
  });

  const text = await response.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }

  if (!response.ok) {
    throw new ApiError(json?.error || json?.message || `Request failed (${response.status})`, response.status, json);
  }

  return json as T;
}

export async function downloadProtectedFile(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ScienceOlympians',
  };
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }
  const response = await fetch(path, {
    headers,
    credentials: 'include',
  });
  if (!response.ok) {
    const errText = await response.text();
    let msg = 'Download failed';
    try {
      msg = JSON.parse(errText)?.error || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatAnswerDisplay(val: unknown): string {
  if (val === null || val === undefined || val === '') {
    return 'Unattempted';
  }
  if (Array.isArray(val)) {
    return val.length > 0 ? val.map((item) => String(item)).join(', ') : 'Unattempted';
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('value' in obj) {
      const tol = obj.tolerance !== undefined && Number(obj.tolerance) > 0 ? ` (±${obj.tolerance})` : '';
      return `${obj.value}${tol}`;
    }
    const entries = Object.entries(obj);
    if (entries.length === 0) return 'Unattempted';
    return entries.map(([k, v]) => `${k} → ${String(v)}`).join(' · ');
  }
  if (typeof val === 'string' && val.includes('|')) {
    return val
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' / ');
  }
  return String(val);
}

