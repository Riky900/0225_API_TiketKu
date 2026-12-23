const router = require('express').Router();
const db = require('../db');
const { adminOnly } = require('../auth');
const { HttpError, asyncH, assertValid, str } = require('../utils');

// jenis disimpan huruf kecil di database (bus/kereta) dan ditampilkan Bus/Kereta pada API
const COLS = 'id, CONCAT(UPPER(LEFT(jenis,1)),SUBSTRING(jenis,2)) AS jenis, `operator`, asal, tujuan, durasi_menit';

function validate(b) {
  const o = { jenis: str(b.jenis), operator: str(b.operator), asal: str(b.asal), tujuan: str(b.tujuan), durasi_menit: Number(b.durasi_menit) };
  const errors = {};
  if (!['Bus', 'Kereta'].includes(o.jenis)) errors.jenis = 'Jenis harus Bus atau Kereta';
  if (!o.operator) errors.operator = 'Operator wajib diisi';
  if (!o.asal) errors.asal = 'Asal wajib diisi';
  if (!o.tujuan) errors.tujuan = 'Tujuan wajib diisi';
  if (o.asal && o.asal.toLowerCase() === o.tujuan.toLowerCase()) errors.tujuan = 'Asal dan tujuan tidak boleh sama';
  if (!Number.isInteger(o.durasi_menit) || o.durasi_menit <= 0) errors.durasi_menit = 'Durasi harus lebih dari 0';
  assertValid(errors);
  return o;
}

const findOne = async (id) => {
  const [rows] = await db.query(`SELECT ${COLS} FROM rute WHERE id = ?`, [id]);
  if (!rows.length) throw new HttpError(404, 'Rute tidak ditemukan');
  return rows[0];
};

// REQ-RUTE-2, REQ-RUTE-5 (Read + Search)
router.get('/', asyncH(async (req, res) => {
  const where = [], args = [];
  if (req.query.q) {
    where.push('(asal LIKE ? OR tujuan LIKE ? OR `operator` LIKE ?)');
    const k = `%${req.query.q}%`;
    args.push(k, k, k);
  }
  if (req.query.jenis) { where.push('jenis = ?'); args.push(String(req.query.jenis).toLowerCase()); }
  const [rows] = await db.query(`SELECT ${COLS} FROM rute ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY asal, tujuan`, args);
  res.json(rows);
}));

router.get('/:id', asyncH(async (req, res) => res.json(await findOne(req.params.id))));

// REQ-RUTE-1 (Create)
router.post('/', adminOnly, asyncH(async (req, res) => {
  const o = validate(req.body);
  const [r] = await db.query('INSERT INTO rute (jenis, `operator`, asal, tujuan, durasi_menit) VALUES (?, ?, ?, ?, ?)',
    [o.jenis.toLowerCase(), o.operator, o.asal, o.tujuan, o.durasi_menit]);
  res.status(201).json(await findOne(r.insertId));
}));

// REQ-RUTE-3 (Update)
router.put('/:id', adminOnly, asyncH(async (req, res) => {
  await findOne(req.params.id);
  const o = validate(req.body);
  await db.query('UPDATE rute SET jenis = ?, `operator` = ?, asal = ?, tujuan = ?, durasi_menit = ? WHERE id = ?',
    [o.jenis.toLowerCase(), o.operator, o.asal, o.tujuan, o.durasi_menit, req.params.id]);
  res.json(await findOne(req.params.id));
}));

// REQ-RUTE-4 (Delete): ditolak jika masih punya jadwal
router.delete('/:id', adminOnly, asyncH(async (req, res) => {
  await findOne(req.params.id);
  const [j] = await db.query('SELECT COUNT(*) AS n FROM jadwal WHERE rute_id = ?', [req.params.id]);
  if (j[0].n > 0) throw new HttpError(409, 'Rute masih memiliki jadwal. Hapus jadwalnya terlebih dahulu.');
  await db.query('DELETE FROM rute WHERE id = ?', [req.params.id]);
  res.json({ message: 'Rute dihapus' });
}));

module.exports = router;
