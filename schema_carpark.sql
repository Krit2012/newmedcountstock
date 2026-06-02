-- 1. Users Table (TRRP Car Park specific users)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  pin TEXT DEFAULT NULL
);

-- Seed Default Carpark Users
INSERT OR IGNORE INTO users (id, username, role, pin) VALUES (1, 'admin', 'admin', '1234');
INSERT OR IGNORE INTO users (id, username, role, pin) VALUES (2, 'user1', 'user', '1234');

-- 2. Settings Table
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Insert default settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('syncVersion', '1');

-- 3. Logs Table
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  action TEXT NOT NULL,
  timestamp TEXT NOT NULL
);

-- Insert Default Initial Log
INSERT INTO logs (username, action, timestamp) VALUES ('system', 'Initialize TRRP Carpark D1 database with sample data', datetime('now'));

-- 4. Monthly Vehicles Table (TRRP Car Park)
CREATE TABLE IF NOT EXISTS monthly_vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plate TEXT NOT NULL UNIQUE,
  owner TEXT NOT NULL,
  company TEXT NOT NULL,
  expMonth TEXT NOT NULL,
  isExecutive INTEGER DEFAULT 0
);

-- Seed Default Monthly Vehicles
INSERT OR IGNORE INTO monthly_vehicles (id, plate, owner, company, expMonth, isExecutive) VALUES
(1, '1กก1111', 'คุณเกียรติภูมิ มั่นคง', 'กลุ่มบริษัท แอดวานซ์', strftime('%Y-%m', datetime('now', '+1 month')), 1),
(2, '2กก2222', 'คุณวิชัย เลิศลอย', 'กลุ่มบริษัท บิลเดอร์', strftime('%Y-%m', datetime('now', '-1 month')), 0);

-- 5. Parking Logs Table (TRRP Car Park)
CREATE TABLE IF NOT EXISTS parking_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plate TEXT NOT NULL,
  timeIn TEXT NOT NULL,
  timeOut TEXT DEFAULT NULL,
  createdBy TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedBy TEXT DEFAULT NULL,
  updatedAt TEXT DEFAULT NULL,
  status TEXT NOT NULL,
  amount REAL NOT NULL,
  coupons INTEGER NOT NULL
);

-- Seed Default Parking Logs
INSERT OR IGNORE INTO parking_logs (id, plate, timeIn, timeOut, createdBy, createdAt, updatedBy, updatedAt, status, amount, coupons) VALUES
(10001, '1กก1111', datetime('now', 'start of day', '+9 hours', '+10 minutes'), NULL, 'admin', datetime('now'), NULL, NULL, 'parked', 0, 0),
(10002, '2กก2222', datetime('now', 'start of day', '+10 hours', '+15 minutes'), NULL, 'admin', datetime('now'), NULL, NULL, 'parked', 0, 0),
(10003, '3กก3333', datetime('now', 'start of day', '+11 hours', '+30 minutes'), NULL, 'admin', datetime('now'), NULL, NULL, 'parked', 0, 0);
