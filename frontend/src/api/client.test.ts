import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_RATE_LIMIT_MESSAGE, ApiError, apiGet } from './client';

describe('API rate-limit errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a concise message without parsing the provider response body', async () => {
    const responseText = vi.fn().mockResolvedValue(
      JSON.stringify({
        message: 'Provider request failed.',
        reason: 'Quota exceeded with a long provider diagnostic payload.',
      }),
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: responseText,
    }));

    const error = await apiGet('/curriculum-rag/test').catch((value: unknown) => value);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      message: AI_RATE_LIMIT_MESSAGE,
    });
    expect(responseText).not.toHaveBeenCalled();
  });
});
