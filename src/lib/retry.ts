// Calls `fn` again when it throws an error `retryOn` accepts, at most `retries` more times, then rethrows the last
// error. Any other error is rethrown at once.
export async function withRetry<T>(fn: () => Promise<T>, options: { retries: number; retryOn: (error: unknown) => boolean }): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= options.retries || !options.retryOn(error)) throw error;
    }
  }
}
