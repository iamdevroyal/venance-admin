const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  public status: number;
  public errors: Record<string, string[]>;
  public payload: unknown;

  constructor(message: string, status: number, errors: Record<string, string[]> = {}, payload: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.payload = payload;
  }

  public firstDetail(): string {
    const firstKey = Object.keys(this.errors)[0];
    if (firstKey && this.errors[firstKey]?.length) {
      return this.errors[firstKey][0] ?? this.message;
    }
    return this.message;
  }
}

let tokenGetter: (() => string | null) | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function configureAdminApi(getToken: () => string | null, onUnauthorized: () => void): void {
  tokenGetter = getToken;
  unauthorizedHandler = onUnauthorized;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  auth?: boolean;
}

export async function adminApi<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, idempotencyKey, auth = true } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (idempotencyKey) {
    headers['X-Idempotency-Key'] = idempotencyKey;
  }

  const token = auth ? tokenGetter?.() : null;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      unauthorizedHandler?.();
    }

    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const message = typeof obj.message === 'string' && obj.message ? obj.message : `Request failed (${response.status})`;
    const errors =
      obj.errors && typeof obj.errors === 'object' ? (obj.errors as Record<string, string[]>) : {};

    throw new ApiError(message, response.status, errors, parsed);
  }

  return parsed as T;
}
