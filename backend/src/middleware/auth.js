import jwt from 'jsonwebtoken';
import { findSessionUser } from '../services/authService.js';
import { runAsActor } from '../services/auditService.js';

// El token sólo prueba quién inició sesión; si la cuenta sigue activa y la sesión no se ha
// cerrado se revisa contra la base en cada petición (una lectura por llave primaria).
export const authenticateJWT = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'No token provided' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Tu sesión venció. Inicia sesión de nuevo.' });
  }

  try {
    const user = await findSessionUser(decoded);
    if (!user) {
      return res.status(401).json({ error: 'Tu sesión se cerró. Inicia sesión de nuevo.' });
    }
    req.user = user;
    runAsActor(user, next);
  } catch (error) {
    // Una falla de la base no es un token inválido: responder 401 sacaría a todos de la app.
    next(error);
  }
};

export const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

export const requireTenant = (req, res, next) => {
  if (!['ADMIN', 'INQUILINO'].includes(req.user?.role)) {
    return res.status(403).json({ error: 'Unauthorized' });
  }
  next();
};
