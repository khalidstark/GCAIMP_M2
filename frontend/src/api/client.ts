const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

export const AI_RATE_LIMIT_MESSAGE = 'The AI provider limit was reached. Please wait before retrying.';

export class ApiError extends Error {
  public readonly status: number;

  constructor(
    message: string,
    status: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function getErrorMessage(response: Response): Promise<string> {
  if (response.status === 429) return AI_RATE_LIMIT_MESSAGE;

  const body = await response.text();
  if (!body) return `Request failed with status ${response.status}`;

  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object') {
      const error = parsed as Record<string, unknown>;
      const details = [error.message, error.reason, error.steps]
        .filter((value): value is string => typeof value === 'string' && value.length > 0);
      if (details.length > 0) return details.join(' ');
      if (typeof error.detail === 'string' && error.detail.length > 0) return error.detail;
      if (typeof error.title === 'string' && error.title.length > 0) return error.title;
    }
  } catch {
    if (body.trimStart().startsWith('<')) {
      return `Request failed with status ${response.status}.`;
    }
  }

  return body;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    throw new ApiError(await getErrorMessage(response), response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>(path, { method: 'GET' });
}

export function apiPost<TResponse, TBody>(path: string, body: TBody): Promise<TResponse> {
  return request<TResponse>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function apiPostForm<TResponse>(path: string, body: FormData): Promise<TResponse> {
  return request<TResponse>(path, {
    method: 'POST',
    body,
  });
}

export function apiDelete(path: string): Promise<void> {
  return request<void>(path, { method: 'DELETE' });
}
