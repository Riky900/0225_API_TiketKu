const router = require('express').Router();
const db = require('../db');
const { asyncH } = require('../utils');

// Ringkasan untuk Dashboard Admin
router.get('/', asyncH(async (req, res) => {
  const [[s]] = await db.query(`SELECT
    (SELECT COUNT(*) FROM rute) AS rute, (SELECT COUNT(*) FROM jadwal) AS jadwal,
    (SELECT COUNT(*) FROM user) AS users, (SELECT COUNT(*) FROM pesanan) AS pesanan,
    (SELECT COALESCE(SUM(total_harga), 0) FROM pesanan WHERE status = 'dibayar') AS pendapatan`);
  res.json({ rute: s.rute, jadwal: s.jadwal, users: s.users, pesanan: s.pesanan, pendapatan: Number(s.pendapatan) });
}));

module.exports = router;
