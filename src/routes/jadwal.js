const router = require('express').Router();
const db = require('../db');
const { adminOnly } = require('../auth');
const { HttpError, asyncH, re, assertValid, str } = require('../utils');

const SELECT = `SELECT j.id, j.rute_id, j.tanggal, TIME_FORMAT(j.jam_berangkat, '%H:%i') AS jam_berangkat,
  TIME_FORMAT(j.jam_tiba, '%H:%i') AS jam_tiba, j.kelas, j.harga, j.kapasitas, j.sisa_kursi,
  CONCAT(UPPER(LEFT(r.jenis,1)),SUBSTRING(r.jenis,2)) AS jenis, r.\`operator\`, r.asal, r.tujuan, r.durasi_menit
  FROM jadwal j JOIN rute r ON r.id = j.rute_id`;

function validate(b) {
  const o = {
    rute_id: Number(b.rute_id), tanggal: str(b.tanggal), jam_berangkat: str(b.jam_berangkat),
    jam_tiba: str(b.jam_tiba), kelas: str(b.kelas), harga: Number(b.harga), kapasitas: Number(b.kapasitas),
  };
  const errors = {};
  if (!Number.isInteger(o.rute_id) || o.rute_id <= 0) errors.rute_id = 'Rute wajib dipilih';
  if (!re.date.test(o.tanggal)) errors.tanggal = 'Tanggal wajib diisi (YYYY-MM-DD)';
  if (!re.time.test(o.jam_berangkat)) errors.jam_berangkat = 'Format jam HH:MM';
  if (!re.time.test(o.jam_tiba)) errors.jam_tiba = 'Format jam HH:MM';
  if (!errors.jam_berangkat && !errors.jam_tiba && o.jam_tiba <= o.jam_berangkat) errors.jam_tiba = 'Jam tiba harus setelah jam berangkat';
  if (!o.kelas) errors.kelas = 'Kelas wajib diisi';
  if (!Number.isInteger(o.harga) || o.harga <= 0) errors.harga = 'Harga harus lebih dari 0';
  if (!Number.isInteger(o.kapasitas) || o.kapasitas <= 0) errors.kapasitas = 'Kapasitas harus lebih dari 0';
  assertValid(errors);
  return o;
}

const findOne = async (id) => {
  const [rows] = await db.query(`${SELECT} WHERE j.id = ?`, [id]);
  if (!rows.length) throw new HttpError(404, 'Jadwal tidak ditemukan');
  return rows[0];
};

// REQ-JDW-2, REQ-JDW-5 (Read + Search: asal, tujuan, tanggal, jenis, rentang harga)
router.get('/', asyncH(async (req, res) => {
  const { q, asal, tujuan, tanggal, jenis, min_harga, max_harga, rute_id } = req.query;
  const where = [], args = [];
  if (q) { where.push('(r.asal LIKE ? OR r.tujuan LIKE ? OR r.`operator` LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (asal) { where.push('r.asal LIKE ?'); args.push(`%${asal}%`); }
  if (tujuan) { where.push('r.tujuan LIKE ?'); args.push(`%${tujuan}%`); }
  if (tanggal) { where.push('j.tanggal = ?'); args.push(tanggal); }
  if (jenis) { where.push('r.jenis = ?'); args.push(String(jenis).toLowerCase()); }
  if (rute_id) { where.push('j.rute_id = ?'); args.push(rute_id); }
  if (min_harga) { where.push('j.harga >= ?'); args.push(Number(min_harga)); }
  if (max_harga) { where.push('j.harga <= ?'); args.push(Number(max_harga)); }
  const [rows] = await db.query(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY j.tanggal, j.jam_berangkat`, args);
  res.json(rows);
}));

router.get('/:id', asyncH(async (req, res) => res.json(await findOne(req.params.id))));

async function assertRuteExists(id) {
  const [r] = await db.query('SELECT id FROM rute WHERE id = ?', [id]);
  if (!r.length) throw new HttpError(400, 'Data tidak valid', { rute_id: 'Rute tidak ditemukan' });
}

// REQ-JDW-1 (Create): sisa kursi awal = kapasitas
router.post('/', adminOnly, asyncH(async (req, res) => {
  const o = validate(req.body);
  await assertRuteExists(o.rute_id);
  const [r] = await db.query(
    'INSERT INTO jadwal (rute_id, tanggal, jam_berangkat, jam_tiba, kelas, harga, kapasitas, sisa_kursi) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [o.rute_id, o.tanggal, o.jam_berangkat, o.jam_tiba, o.kelas, o.harga, o.kapasitas, o.kapasitas]);
  res.status(201).json(await findOne(r.insertId));
}));

// REQ-JDW-3 (Update): perubahan kapasitas menggeser sisa kursi dengan selisih yang sama
router.put('/:id', adminOnly, asyncH(async (req, res) => {
  const old = await findOne(req.params.id);
  const o = validate(req.body);
  await assertRuteExists(o.rute_id);
  const sisa = old.sisa_kursi + (o.kapasitas - old.kapasitas);
  if (sisa < 0) throw new HttpError(400, 'Data tidak valid', { kapasitas: 'Kapasitas lebih kecil dari jumlah kursi yang sudah terpesan' });
  await db.query(
    'UPDATE jadwal SET rute_id=?, tanggal=?, jam_berangkat=?, jam_tiba=?, kelas=?, harga=?, kapasitas=?, sisa_kursi=? WHERE id=?',
    [o.rute_id, o.tanggal, o.jam_berangkat, o.jam_tiba, o.kelas, o.harga, o.kapasitas, sisa, req.params.id]);
  res.json(await findOne(req.params.id));
}));

// REQ-JDW-4 (Delete): hanya jika belum ada pesanan aktif
router.delete('/:id', adminOnly, asyncH(async (req, res) => {
  await findOne(req.params.id);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [a] = await conn.query("SELECT COUNT(*) AS n FROM pesanan WHERE jadwal_id = ? AND status <> 'dibatalkan'", [req.params.id]);
    if (a[0].n > 0) throw new HttpError(409, 'Jadwal masih memiliki pesanan aktif dan tidak dapat dihapus.');
    await conn.query("DELETE FROM pesanan WHERE jadwal_id = ? AND status = 'dibatalkan'", [req.params.id]);
    await conn.query('DELETE FROM jadwal WHERE id = ?', [req.params.id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ message: 'Jadwal dihapus' });
}));

module.exports = router;
