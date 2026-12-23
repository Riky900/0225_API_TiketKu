require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { authRequired, adminOnly } = require('./auth');
const { HttpError } = require('./utils');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => res.json({ app: 'TiketKu API', status: 'ok' }));
app.use('/auth', require('./routes/auth'));
app.use('/rute', authRequired, require('./routes/rute'));
app.use('/jadwal', authRequired, require('./routes/jadwal'));
app.use('/pesanan', authRequired, require('./routes/pesanan'));
app.use('/users', authRequired, require('./routes/users'));
app.use('/stats', authRequired, adminOnly, require('./routes/stats'));

app.use((req, res, next) => next(new HttpError(404, 'Endpoint tidak ditemukan')));

// Penanganan error terpusat (400/401/403/404/409/500)
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, errors: err.errors });
  if (err.code === 'ER_ROW_IS_REFERENCED_2') return res.status(409).json({ message: 'Data masih digunakan oleh data lain' });
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Data sudah ada' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Format JSON tidak valid' });
  console.error(err);
  res.status(500).json({ message: 'Terjadi kesalahan pada server' });
});

const port = process.env.PORT || 3000;
app.listen(port, '0.0.0.0', () => console.log(`TiketKu API berjalan di http://localhost:${port}`));
