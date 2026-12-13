const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

export const AI_RATE_LIMIT_MESSAGE = 'The AI provider limit was reached. Please wait before retrying.';

export interface ClientApiProblem {
  message: string;
  reason: string;
  steps: string;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly problem: ClientApiProblem;

  constructor(
    message: string,
    status: number,
    problem?: ClientApiProblem,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem ?? {
      message: 'The action was not completed.',
      reason: message,
      steps: 'Review the details and try again.',
    };
  }
}

async function getErrorInfo(response: Response): Promise<{ message: string; problem: ClientApiProblem }> {
  if (response.status === 429) {
    return {
      message: AI_RATE_LIMIT_MESSAGE,
      problem: {
        message: 'The AI provider limit was reached.',
        reason: AI_RATE_LIMIT_MESSAGE,
        steps: 'Wait a moment before retrying your request.',
      },
    };
  }

  const body = await response.text();
  if (!body) {
    const fallback = `Request failed with status ${response.status}`;
    return {
      message: fallback,
      problem: {
        message: 'The action was not completed.',
        reason: fallback,
        steps: 'Check your connection and permissions, then try again.',
      },
    };
  }

  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object') {
      const error = parsed as Record<string, unknown>;
      const msg = typeof error.message === 'string' && error.message.length > 0 ? error.message : undefined;
      const reason = typeof error.reason === 'string' && error.reason.length > 0 ? error.reason : undefined;
      const steps = typeof error.steps === 'string' && error.steps.length > 0 ? error.steps : undefined;
      if (msg || reason || steps) {
        const details = [msg, reason, steps].filter((value): value is string => Boolean(value));
        return {
          message: details.join(' '),
          problem: {
            message: msg ?? 'The action was not completed.',
            reason: reason ?? msg ?? `Request failed with status ${response.status}.`,
            steps: steps ?? 'Review the input values and try again.',
          },
        };
      }
      if (error.errors && typeof error.errors === 'object') {
        const first = Object.values(error.errors as Record<string, string[]>)[0]?.[0];
        const validationReason = first ?? 'One or more fields are invalid.';
        return {
          message: validationReason,
          problem: {
            message: 'Some fields are not valid.',
            reason: validationReason,
            steps: 'Fix the invalid field and try again.',
          },
        };
      }
      if (typeof error.detail === 'string' && error.detail.length > 0) {
        return {
          message: error.detail,
          problem: {
            message: typeof error.title === 'string' && error.title.length > 0 ? error.title : 'Request failed.',
            reason: error.detail,
            steps: 'Review the error details and try again.',
          },
        };
      }
      if (typeof error.title === 'string' && error.title.length > 0) {
        return {
          message: error.title,
          problem: {
            message: error.title,
            reason: `The server returned status ${response.status}.`,
            steps: 'Review the request and try again.',
          },
        };
      }
    }
  } catch {
    if (body.trimStart().startsWith('<')) {
      const htmlMsg = `Request failed with status ${response.status}.`;
      return {
        message: htmlMsg,
        problem: {
          message: 'The server returned an unexpected response.',
          reason: htmlMsg,
          steps: 'Verify the backend service is running cleanly and try again.',
        },
      };
    }
  }

  return {
    message: body,
    problem: {
      message: 'The action was not completed.',
      reason: body,
      steps: 'Review the details and try again.',
    },
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });

  if (!response.ok) {
    const info = await getErrorInfo(response);
    throw new ApiError(info.message, response.status, info.problem);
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
