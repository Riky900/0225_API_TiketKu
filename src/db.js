require('dotenv').config();
const mysql = require('mysql2/promise');

// dateStrings: DATE/TIME/DATETIME dikembalikan sebagai string agar JSON konsisten.
module.exports = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'tiketku',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
  decimalNumbers: true, // DECIMAL (harga) dikembalikan sebagai angka, bukan string
});
