const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signAccess, newRefreshToken, hashToken } = require('../auth');
const { HttpError, asyncH, re, assertValid, str } = require('../utils');

const publicUser = (u) => ({ id: u.id, nama: u.nama, email: u.email, no_hp: u.no_hp, role: u.role });

async function issueTokens(user) {
  const refresh = newRefreshToken();
  const days = Number(process.env.REFRESH_DAYS || 7);
  await db.query(
    'INSERT INTO refresh_token (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))',
    [user.id, hashToken(refresh), days]
  );
  return { access_token: signAccess(user), refresh_token: refresh, user: publicUser(user) };
}

// REQ-AUTH-1..3
router.post('/register', asyncH(async (req, res) => {
  const nama = str(req.body.nama), email = str(req.body.email).toLowerCase();
  const noHp = str(req.body.no_hp), password = req.body.password || '';
  const errors = {};
  if (!nama) errors.nama = 'Nama wajib diisi';
  if (!re.email.test(email)) errors.email = 'Format email tidak valid';
  if (noHp.replace(/\D/g, '').length < 9) errors.no_hp = 'Nomor HP tidak valid';
  if (password.length < 8) errors.password = 'Password minimal 8 karakter';
  assertValid(errors);

  const [dup] = await db.query('SELECT id FROM user WHERE email = ?', [email]);
  if (dup.length) throw new HttpError(400, 'Data tidak valid', { email: 'Email sudah terdaftar' });

  const hash = await bcrypt.hash(password, 10);
  await db.query('INSERT INTO user (nama, email, no_hp, password_hash, role) VALUES (?, ?, ?, ?, "user")', [nama, email, noHp, hash]);
  res.status(201).json({ message: 'Registrasi berhasil' });
}));

// REQ-AUTH-4, REQ-AUTH-8 (pesan sama untuk email salah maupun password salah)
router.post('/login', asyncH(async (req, res) => {
  const email = str(req.body.email).toLowerCase(), password = req.body.password || '';
  const errors = {};
  if (!re.email.test(email)) errors.email = 'Format email tidak valid';
  if (!password) errors.password = 'Password wajib diisi';
  assertValid(errors);

  const [rows] = await db.query('SELECT * FROM user WHERE email = ?', [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Email atau password salah');
  }
  res.json(await issueTokens(user));
}));

// REQ-AUTH-6: refresh token dirotasi (token lama dicabut, token baru diterbitkan)
router.post('/refresh', asyncH(async (req, res) => {
  const token = str(req.body.refresh_token);
  if (!token) throw new HttpError(401, 'Refresh token tidak valid');
  const [rows] = await db.query(
    `SELECT rt.id AS rt_id, u.* FROM refresh_token rt JOIN user u ON u.id = rt.user_id
     WHERE rt.token_hash = ? AND rt.revoked = 0 AND rt.expires_at > NOW()`,
    [hashToken(token)]
  );
  if (!rows.length) throw new HttpError(401, 'Refresh token tidak valid atau kedaluwarsa');
  await db.query('UPDATE refresh_token SET revoked = 1 WHERE id = ?', [rows[0].rt_id]);
  res.json(await issueTokens(rows[0]));
}));

// REQ-AUTH-7
router.post('/logout', asyncH(async (req, res) => {
  const token = str(req.body.refresh_token);
  if (token) await db.query('UPDATE refresh_token SET revoked = 1 WHERE token_hash = ?', [hashToken(token)]);
  res.json({ message: 'Berhasil keluar' });
}));

module.exports = router;
