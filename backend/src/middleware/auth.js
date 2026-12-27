import jwt from 'jsonwebtoken';

export const authenticateJWT = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Inicia sesión para continuar' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Tu sesión venció. Inicia sesión de nuevo' });
  }
};

export const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Sólo el administrador puede hacer esto' });
  }
  next();
};

export const requireTenant = (req, res, next) => {
  if (!['ADMIN', 'INQUILINO'].includes(req.user?.role)) {
    return res.status(403).json({ error: 'No tienes permiso' });
  }
  next();
};
