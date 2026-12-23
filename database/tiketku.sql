-- TiketKu - skema database sesuai SRS Lampiran B (Kamus Data & RAT) + data contoh
-- Import lewat phpMyAdmin (XAMPP) atau: mysql -u root < tiketku.sql
-- Akun contoh: admin@tiketku.id / Admin12345  |  rika@mail.com / User12345  |  budi@mail.com / User12345

CREATE DATABASE IF NOT EXISTS tiketku CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE tiketku;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS refresh_token, refresh_tokens, pesanan, jadwal, rute, user, users;
SET FOREIGN_KEY_CHECKS = 1;

-- B.3.1 Tabel user
CREATE TABLE user (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  nama          VARCHAR(100) NOT NULL,
  email         VARCHAR(100) NOT NULL UNIQUE,
  no_hp         VARCHAR(20)  NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('admin','user') NOT NULL DEFAULT 'user',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- B.3.2 Tabel rute
CREATE TABLE rute (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  jenis        ENUM('bus','kereta') NOT NULL,
  `operator`   VARCHAR(100) NOT NULL,
  asal         VARCHAR(100) NOT NULL,
  tujuan       VARCHAR(100) NOT NULL,
  durasi_menit INT NOT NULL
) ENGINE=InnoDB;

-- B.3.3 Tabel jadwal
CREATE TABLE jadwal (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  rute_id       INT NOT NULL,
  tanggal       DATE NOT NULL,
  jam_berangkat TIME NOT NULL,
  jam_tiba      TIME NOT NULL,
  kelas         VARCHAR(30) NOT NULL,
  harga         DECIMAL(12,2) NOT NULL,
  kapasitas     INT NOT NULL,
  sisa_kursi    INT NOT NULL,
  INDEX idx_jadwal_tanggal (tanggal),
  CONSTRAINT fk_jadwal_rute FOREIGN KEY (rute_id) REFERENCES rute(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- B.3.4 Tabel pesanan
CREATE TABLE pesanan (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  user_id          INT NOT NULL,
  jadwal_id        INT NOT NULL,
  kode_booking     VARCHAR(20) NOT NULL UNIQUE,
  jumlah_penumpang INT NOT NULL,
  data_penumpang   TEXT NOT NULL,
  total_harga      DECIMAL(12,2) NOT NULL,
  status           ENUM('menunggu_pembayaran','dibayar','dibatalkan') NOT NULL DEFAULT 'menunggu_pembayaran',
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pesanan_user   FOREIGN KEY (user_id)   REFERENCES user(id)   ON DELETE CASCADE,
  CONSTRAINT fk_pesanan_jadwal FOREIGN KEY (jadwal_id) REFERENCES jadwal(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- B.3.5 Tabel refresh_token
CREATE TABLE refresh_token (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked    TINYINT(1) NOT NULL DEFAULT 0,
  INDEX idx_rt_hash (token_hash),
  CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------- Data contoh ----------
INSERT INTO user (nama, email, no_hp, password_hash, role) VALUES
 ('Admin TiketKu',  'admin@tiketku.id', '0811-0000-1111', '$2a$10$aRhTAUTtpCNHCR7f.rBIlu56Bju4UFVoMkWB.38.AaQz1Hwn8Ti7y', 'admin'),
 ('Rika Pamungkas', 'rika@mail.com',    '0812-3456-7890', '$2a$10$JqfLuurnMoV0tqI8nsrq2.JVXPUzRHer1fgPD4xGOj4rq21JTuN.y', 'user'),
 ('Budi Santoso',   'budi@mail.com',    '0857-1111-2222', '$2a$10$JqfLuurnMoV0tqI8nsrq2.JVXPUzRHer1fgPD4xGOj4rq21JTuN.y', 'user');

INSERT INTO rute (jenis, `operator`, asal, tujuan, durasi_menit) VALUES
 ('kereta','KAI Argo Lawu',  'Yogyakarta','Jakarta',   480),
 ('bus',   'Sinar Jaya',     'Yogyakarta','Jakarta',   600),
 ('kereta','KAI Taksaka',    'Yogyakarta','Bandung',   420),
 ('bus',   'Rosalia Indah',  'Surabaya',  'Yogyakarta',420),
 ('kereta','KAI Gajayana',   'Malang',    'Jakarta',   900);

INSERT INTO jadwal (rute_id, tanggal, jam_berangkat, jam_tiba, kelas, harga, kapasitas, sisa_kursi) VALUES
 (1,'2026-12-20','06:30','14:30','Eksekutif',  395000, 50, 12),
 (1,'2026-12-20','09:00','17:00','Bisnis',     285000, 60,  0),
 (2,'2026-12-20','07:00','17:00','Sleeper',    325000, 30,  6),
 (3,'2026-12-21','08:15','15:15','Eksekutif',  310000, 50, 21),
 (4,'2026-12-22','09:00','16:00','Royal Class',210000, 36, 14),
 (5,'2026-12-23','05:00','20:00','Eksekutif',  520000, 50, 30);

INSERT INTO pesanan (user_id, jadwal_id, kode_booking, jumlah_penumpang, data_penumpang, total_harga, status) VALUES
 (2, 3, 'TKU-8F2K9A', 1, '["Rika Pamungkas"]',                325000, 'dibayar'),
 (2, 4, 'TKU-3M7QZ1', 2, '["Rika Pamungkas","Dewi Lestari"]', 620000, 'menunggu_pembayaran');
