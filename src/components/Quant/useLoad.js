import { useCallback, useEffect, useState } from 'react';

const errorText = (e, fallback) => {
  const detail = e?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (detail?.message) return detail.message;
  return fallback;
};

/**
 * Loads data with `fetcher` (async, returns the value) and optionally refreshes it every `refreshMs`.
 * Returns [{ loading, error, data }, reload].
 */
const useLoad = (fetcher, deps, { refreshMs = 0, fallbackError = 'Nie udało się wczytać danych' } = {}) => {
  const [state, setState] = useState({ loading: true, error: null, data: null });
  // deps are the caller's: the fetcher closes over them
  const load = useCallback(fetcher, deps);

  const reload = useCallback(async () => {
    try {
      const data = await load();
      setState({ loading: false, error: null, data });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: errorText(e, fallbackError) }));
    }
  }, [load, fallbackError]);

  useEffect(() => {
    reload();
    if (!refreshMs) return undefined;
    const timer = setInterval(reload, refreshMs);
    return () => clearInterval(timer);
  }, [reload, refreshMs]);

  return [state, reload];
};

export { errorText };
export default useLoad;
