const retryableStatuses = new Set([429, 500, 502, 503, 504]);
const maxAttempts = 4;
const initialDelayMs = 2_000;
const maxRetryAfterMs = 60_000;

function getRetryDelay(response, attempt) {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    const requestedDelay = Number.isNaN(seconds)
      ? Date.parse(retryAfter) - Date.now()
      : seconds * 1000;

    if (Number.isFinite(requestedDelay)) {
      return Math.min(maxRetryAfterMs, Math.max(0, requestedDelay));
    }
  }

  return initialDelayMs * 2 ** (attempt - 1);
}

export async function requestWithRetry(request, { wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)) } = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await request();
    if (response.ok || !retryableStatuses.has(response.status) || attempt === maxAttempts) {
      return response;
    }

    const delayMs = getRetryDelay(response, attempt);
    await response.body?.cancel();
    console.warn(`Gemini returned HTTP ${response.status}; retrying in ${Math.ceil(delayMs / 1000)} seconds (attempt ${attempt}/${maxAttempts}).`);
    await wait(delayMs);
  }
}

export async function getApiErrorMessage(response) {
  try {
    const payload = await response.json();
    const message = payload?.error?.message;
    return typeof message === 'string'
      ? message.replace(/[\r\n\t]+/g, ' ').slice(0, 500)
      : '';
  } catch {
    return '';
  }
}