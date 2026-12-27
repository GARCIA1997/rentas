const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 5;
// Holgado a propósito: varias personas pueden salir por la misma IP de una red móvil.
const MAX_PER_IP = 50;

// En memoria porque el backend corre como un solo proceso. Con réplicas habría que mover
// los contadores a la base.
export const createLoginLimiter = ({ now = Date.now } = {}) => {
  const failures = new Map();

  const activeEntry = (key) => {
    const entry = failures.get(key);
    if (entry && entry.resetAt <= now()) {
      failures.delete(key);
      return null;
    }
    return entry ?? null;
  };

  const addFailure = (key) => {
    const entry = activeEntry(key) ?? { count: 0, resetAt: now() + WINDOW_MS };
    entry.count += 1;
    failures.set(key, entry);
  };

  const cleanup = () => {
    for (const key of failures.keys()) activeEntry(key);
  };

  return (req, res, next) => {
    const accountKey = `${req.ip}|${String(req.body?.phone ?? '')}`;
    const ipKey = req.ip;
    const blocked = [
      [accountKey, MAX_PER_ACCOUNT],
      [ipKey, MAX_PER_IP],
    ]
      .map(([key, max]) => ({ entry: activeEntry(key), max }))
      .find(({ entry, max }) => entry && entry.count >= max);

    if (blocked) {
      const seconds = Math.ceil((blocked.entry.resetAt - now()) / 1000);
      res.setHeader('Retry-After', String(seconds));
      return res.status(429).json({
        error: `Demasiados intentos. Espera ${Math.ceil(seconds / 60)} min e inténtalo de nuevo.`,
      });
    }

    res.on('finish', () => {
      if (res.statusCode === 401) {
        cleanup();
        addFailure(accountKey);
        addFailure(ipKey);
      } else if (res.statusCode === 200) {
        failures.delete(accountKey);
      }
    });
    next();
  };
};
