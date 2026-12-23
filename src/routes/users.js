const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { adminOnly } = require('../auth');
const { HttpError, asyncH, re, assertValid, str } = require('../utils');

const COLS = 'id, nama, email, no_hp, role, created_at'; // password_hash tidak pernah dikirim (REQ-USR-2)

const findOne = async (id) => {
  const [rows] = await db.query(`SELECT ${COLS} FROM user WHERE id = ?`, [id]);
  if (!rows.length) throw new HttpError(404, 'Pengguna tidak ditemukan');
  return rows[0];
};

async function validate(b, { id = 0, withRole = false, passwordRequired = false } = {}) {
  const o = { nama: str(b.nama), email: str(b.email).toLowerCase(), no_hp: str(b.no_hp), password: b.password || '' };
  const errors = {};
  if (!o.nama) errors.nama = 'Nama wajib diisi';
  if (!re.email.test(o.email)) errors.email = 'Format email tidak valid';
  if (o.no_hp.replace(/\D/g, '').length < 9) errors.no_hp = 'Nomor HP tidak valid';
  if ((passwordRequired || o.password) && o.password.length < 8) errors.password = 'Password minimal 8 karakter';
  if (withRole) {
    o.role = str(b.role);
    if (!['admin', 'user'].includes(o.role)) errors.role = 'Peran harus admin atau user';
  }
  if (!errors.email) {
    const [dup] = await db.query('SELECT id FROM user WHERE email = ? AND id <> ?', [o.email, id]);
    if (dup.length) errors.email = 'Email sudah terdaftar';
  }
  assertValid(errors);
  return o;
}

// Profil sendiri (REQ-USR-3). Harus didefinisikan sebelum '/:id'.
router.get('/me', asyncH(async (req, res) => res.json(await findOne(req.user.id))));
router.put('/me', asyncH(async (req, res) => {
  const o = await validate(req.body, { id: req.user.id });
  await db.query('UPDATE user SET nama = ?, email = ?, no_hp = ? WHERE id = ?', [o.nama, o.email, o.no_hp, req.user.id]);
  res.json(await findOne(req.user.id));
}));

// REQ-USR-2, REQ-USR-5
router.get('/', adminOnly, asyncH(async (req, res) => {
  const k = `%${req.query.q || ''}%`;
  const [rows] = await db.query(`SELECT ${COLS} FROM user WHERE nama LIKE ? OR email LIKE ? ORDER BY id`, [k, k]);
  res.json(rows);
}));
router.get('/:id', adminOnly, asyncH(async (req, res) => res.json(await findOne(req.params.id))));

// REQ-USR-1
router.post('/', adminOnly, asyncH(async (req, res) => {
  const o = await validate(req.body, { withRole: true, passwordRequired: true });
  const [r] = await db.query('INSERT INTO user (nama, email, no_hp, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    [o.nama, o.email, o.no_hp, await bcrypt.hash(o.password, 10), o.role]);
  res.status(201).json(await findOne(r.insertId));
}));

// REQ-USR-3
router.put('/:id', adminOnly, asyncH(async (req, res) => {
  const id = Number(req.params.id);
  await findOne(id);
  const o = await validate(req.body, { id, withRole: true });
  if (id === req.user.id && o.role !== 'admin') throw new HttpError(400, 'Data tidak valid', { role: 'Admin tidak dapat menurunkan perannya sendiri' });
  await db.query('UPDATE user SET nama = ?, email = ?, no_hp = ?, role = ? WHERE id = ?', [o.nama, o.email, o.no_hp, o.role, id]);
  if (o.password) await db.query('UPDATE user SET password_hash = ? WHERE id = ?', [await bcrypt.hash(o.password, 10), id]);
  res.json(await findOne(id));
}));

// REQ-USR-4 + RAT: pesanan ikut terhapus (CASCADE); kursi pesanan aktif dikembalikan ke jadwal
router.delete('/:id', adminOnly, asyncH(async (req, res) => {
  const id = Number(req.params.id);
  await findOne(id);
  if (id === req.user.id) throw new HttpError(400, 'Admin tidak dapat menghapus akunnya sendiri');
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `UPDATE jadwal j JOIN (SELECT jadwal_id, SUM(jumlah_penumpang) AS n FROM pesanan
         WHERE user_id = ? AND status <> 'dibatalkan' GROUP BY jadwal_id) x ON x.jadwal_id = j.id
       SET j.sisa_kursi = j.sisa_kursi + x.n`, [id]);
    await conn.query('DELETE FROM user WHERE id = ?', [id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ message: 'Pengguna dihapus' });
}));

module.exports = router;
