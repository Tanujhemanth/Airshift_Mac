/**
 * Fetch JSON with explicit HTTP validation, cancellation
 * and a bounded timeout.
 */
export async function requestJson(
  base,
  params = {},
  signal,
  { timeoutMs = 15000, fetchImpl = globalThis.fetch } = {}
) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);

  if (signal?.aborted) {
    abort();
    throw controller.signal.reason;
  }

  signal?.addEventListener('abort', abort, { once: true });

  const timer = setTimeout(() => {
    controller.abort(new DOMException(
      'Provider request timed out.', 'TimeoutError'
    ));
  }, timeoutMs);

  try {
    const response = await fetchImpl(url, {
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(
        'Provider request failed: HTTP ' + response.status
      );
    }

    const result = await response.json();

    if (controller.signal.aborted) {
      throw controller.signal.reason;
    }

    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
