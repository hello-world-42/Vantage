export interface ProviderHttpOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** One bounded request, including the body. Providers validate the returned JSON themselves. */
export async function fetchProviderJson(url: URL, options: ProviderHttpOptions = {}): Promise<unknown> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new Error("Invalid provider timeout.");
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    const response = await (options.fetch ?? fetch)(url, { signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}.`);
    return await response.json();
  } catch {
    // Never propagate upstream bodies or URLs into logs/client messages.
    throw new Error(signal.aborted ? "Provider request timed out or was cancelled." : "Provider data could not be loaded.");
  }
}
