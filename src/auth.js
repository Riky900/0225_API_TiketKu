const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { HttpError } = require('./utils');

const secret = () => process.env.JWT_SECRET || 'dev-secret';

const signAccess = (user) =>
  jwt.sign({ id: user.id, role: user.role }, secret(), { expiresIn: process.env.ACCESS_TTL || '15m' });

const newRefreshToken = () => crypto.randomBytes(48).toString('hex');
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Token tidak ditemukan'));
  try {
    const p = jwt.verify(token, secret());
    req.user = { id: p.id, role: p.role };
    next();
  } catch {
    next(new HttpError(401, 'Token tidak valid atau kedaluwarsa'));
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Akses khusus admin'));
  next();
}

module.exports = { signAccess, newRefreshToken, hashToken, authRequired, adminOnly };
