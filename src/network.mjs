/**
 * Construct a provider URL while preserving its existing query parameters.
 */
function requestUrl(base, params) {
  const url = new URL(base);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  return url;
}

/** Manage cancellation and the lifetime of a bounded request. */
function requestLifetime(signal, timeoutMs) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);

  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });

  const timer = setTimeout(() => {
    controller.abort(new DOMException('Provider request timed out.', 'TimeoutError'));
  }, timeoutMs);

  function cleanup() {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }

  return { signal: controller.signal, cleanup };
}

/**
 * Fetch JSON with HTTP validation, cancellation and a bounded timeout.
 */
export async function requestJson(base, params = {}, signal, { timeoutMs = 15000, fetchImpl = globalThis.fetch } = {}) {
  const url = requestUrl(base, params);
  const lifetime = requestLifetime(signal, timeoutMs);

  try {
    const response = await fetchImpl(url, {
      signal: lifetime.signal,
    });

    if (!response.ok) {
      throw new Error('Provider request failed: HTTP ' + response.status);
    }

    const result = await response.json();
    lifetime.signal.throwIfAborted();

    return result;
  } finally {
    lifetime.cleanup();
  }
}
