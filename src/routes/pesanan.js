const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db');
const { HttpError, asyncH, assertValid, str } = require('../utils');

const SELECT = `SELECT p.id, p.user_id, u.nama AS user_nama, p.jadwal_id, p.kode_booking, p.jumlah_penumpang,
  p.data_penumpang, p.total_harga, CASE p.status WHEN 'menunggu_pembayaran' THEN 'Menunggu Pembayaran' WHEN 'dibayar' THEN 'Dibayar' ELSE 'Dibatalkan' END AS status, p.created_at,
  j.tanggal, TIME_FORMAT(j.jam_berangkat, '%H:%i') AS jam_berangkat, TIME_FORMAT(j.jam_tiba, '%H:%i') AS jam_tiba, j.kelas,
  CONCAT(UPPER(LEFT(r.jenis,1)),SUBSTRING(r.jenis,2)) AS jenis, r.\`operator\`, r.asal, r.tujuan
  FROM pesanan p JOIN user u ON u.id = p.user_id JOIN jadwal j ON j.id = p.jadwal_id JOIN rute r ON r.id = j.rute_id`;

// Status disimpan snake_case di database; API memakai label tampilan.
const STATUS_DB = { 'Menunggu Pembayaran': 'menunggu_pembayaran', Dibayar: 'dibayar', Dibatalkan: 'dibatalkan' };

const shape = (row) => ({ ...row, data_penumpang: JSON.parse(row.data_penumpang) });

/** REQ-ROLE-4: user hanya boleh mengakses pesanan miliknya; admin boleh semua. */
async function findOne(id, user, db_ = db) {
  const [rows] = await db_.query(`${SELECT} WHERE p.id = ?`, [id]);
  if (!rows.length || (user.role !== 'admin' && rows[0].user_id !== user.id)) throw new HttpError(404, 'Pesanan tidak ditemukan');
  return shape(rows[0]);
}

function cleanNames(list) {
  const names = Array.isArray(list) ? list.map(str) : [];
  const errors = {};
  if (!names.length) errors.penumpang = 'Minimal 1 penumpang';
  names.forEach((n, i) => { if (!n) errors[`penumpang_${i}`] = 'Nama penumpang wajib diisi'; });
  assertValid(errors);
  return names;
}

const kode = () => 'TKU-' + crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();

// REQ-PSN-4, REQ-PSN-7 (Read + Search: kode booking, kota, status, tanggal)
router.get('/', asyncH(async (req, res) => {
  const { q, status, tanggal } = req.query;
  const where = [], args = [];
  if (req.user.role !== 'admin') { where.push('p.user_id = ?'); args.push(req.user.id); }
  if (q) { where.push('(p.kode_booking LIKE ? OR r.asal LIKE ? OR r.tujuan LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status) { where.push('p.status = ?'); args.push(STATUS_DB[status] || status); }
  if (tanggal) { where.push('j.tanggal = ?'); args.push(tanggal); }
  const [rows] = await db.query(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC`, args);
  res.json(rows.map(shape));
}));

router.get('/:id', asyncH(async (req, res) => res.json(await findOne(req.params.id, req.user))));

// REQ-PSN-1..3 (Create): kursi dikunci & dikurangi atomik dalam satu transaksi
router.post('/', asyncH(async (req, res) => {
  const jadwalId = Number(req.body.jadwal_id);
  if (!Number.isInteger(jadwalId)) throw new HttpError(400, 'Data tidak valid', { jadwal_id: 'Jadwal wajib dipilih' });
  const names = cleanNames(req.body.penumpang);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [js] = await conn.query('SELECT id, harga, sisa_kursi FROM jadwal WHERE id = ? FOR UPDATE', [jadwalId]);
    if (!js.length) throw new HttpError(404, 'Jadwal tidak ditemukan');
    if (js[0].sisa_kursi < names.length) throw new HttpError(409, js[0].sisa_kursi === 0 ? 'Kursi sudah habis' : `Sisa kursi hanya ${js[0].sisa_kursi}`);
    await conn.query('UPDATE jadwal SET sisa_kursi = sisa_kursi - ? WHERE id = ?', [names.length, jadwalId]);

    let id = null;
    for (let i = 0; i < 5 && !id; i++) {
      try {
        const [r] = await conn.query(
          'INSERT INTO pesanan (user_id, jadwal_id, kode_booking, jumlah_penumpang, data_penumpang, total_harga) VALUES (?, ?, ?, ?, ?, ?)',
          [req.user.id, jadwalId, kode(), names.length, JSON.stringify(names), js[0].harga * names.length]);
        id = r.insertId;
      } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
    }
    if (!id) throw new HttpError(500, 'Gagal membuat kode booking');
    await conn.commit();
    res.status(201).json(await findOne(id, req.user));
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}));

// REQ-PSN-5 (Update): ubah data penumpang selama belum Dibayar
router.put('/:id', asyncH(async (req, res) => {
  const p = await findOne(req.params.id, req.user);
  if (p.user_id !== req.user.id) throw new HttpError(403, 'Hanya pemilik pesanan yang dapat mengubah');
  if (p.status !== 'Menunggu Pembayaran') throw new HttpError(409, 'Pesanan yang sudah dibayar atau dibatalkan tidak dapat diubah');
  const names = cleanNames(req.body.penumpang);
  if (names.length !== p.jumlah_penumpang) throw new HttpError(400, 'Data tidak valid', { penumpang: 'Jumlah penumpang tidak boleh berubah' });
  await db.query('UPDATE pesanan SET data_penumpang = ? WHERE id = ?', [JSON.stringify(names), p.id]);
  res.json(await findOne(p.id, req.user));
}));

// REQ-PSN-5: pembayaran simulasi
router.post('/:id/bayar', asyncH(async (req, res) => {
  const p = await findOne(req.params.id, req.user);
  if (p.user_id !== req.user.id) throw new HttpError(403, 'Hanya pemilik pesanan yang dapat membayar');
  if (p.status !== 'Menunggu Pembayaran') throw new HttpError(409, 'Pesanan tidak dalam status Menunggu Pembayaran');
  await db.query("UPDATE pesanan SET status = 'dibayar' WHERE id = ?", [p.id]);
  res.json(await findOne(p.id, req.user));
}));

// REQ-PSN-6 (Delete): pembatalan mengembalikan kursi dalam satu transaksi
router.delete('/:id', asyncH(async (req, res) => {
  const p = await findOne(req.params.id, req.user);
  if (p.user_id !== req.user.id) throw new HttpError(403, 'Hanya pemilik pesanan yang dapat membatalkan');
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT status, jumlah_penumpang FROM pesanan WHERE id = ? FOR UPDATE', [p.id]);
    if (rows[0].status !== 'menunggu_pembayaran') throw new HttpError(409, 'Hanya pesanan yang belum dibayar yang dapat dibatalkan');
    await conn.query("UPDATE pesanan SET status = 'dibatalkan' WHERE id = ?", [p.id]);
    await conn.query('UPDATE jadwal SET sisa_kursi = sisa_kursi + ? WHERE id = ?', [rows[0].jumlah_penumpang, p.jadwal_id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json(await findOne(p.id, req.user));
}));

module.exports = router;
