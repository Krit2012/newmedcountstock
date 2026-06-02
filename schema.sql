-- 1. Products Table
CREATE TABLE IF NOT EXISTS products (
  productNo INTEGER PRIMARY KEY AUTOINCREMENT,
  productCode TEXT NOT NULL UNIQUE,
  productName TEXT NOT NULL,
  location TEXT NOT NULL,
  systemQty INTEGER NOT NULL,
  unit TEXT NOT NULL,
  averagePrice REAL NOT NULL,
  totalAmount REAL NOT NULL,
  count_l1 INTEGER DEFAULT NULL,
  user_l1 TEXT DEFAULT NULL,
  datetime_l1 TEXT DEFAULT NULL,
  count_a1 INTEGER DEFAULT NULL,
  user_a1 TEXT DEFAULT NULL,
  datetime_a1 TEXT DEFAULT NULL,
  count_l2 INTEGER DEFAULT NULL,
  user_l2 TEXT DEFAULT NULL,
  datetime_l2 TEXT DEFAULT NULL,
  count_a2 INTEGER DEFAULT NULL,
  user_a2 TEXT DEFAULT NULL,
  datetime_a2 TEXT DEFAULT NULL
);

-- 2. Users Table
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  pin TEXT DEFAULT NULL
);

-- 3. Settings Table
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 4. Logs Table
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  action TEXT NOT NULL,
  timestamp TEXT NOT NULL
);

-- Insert Default Settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('activeRound', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('round1Locked', 'false');
INSERT OR IGNORE INTO settings (key, value) VALUES ('round2Locked', 'true');

-- Insert Default Users
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('admin', 'admin', '1234');
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('somchai', 'user', '1234');
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('kim', 'user', '1234');

-- Insert Default Medicine Products (matching db.js)
INSERT OR IGNORE INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount) VALUES
('MED-0001', 'Paracetamol 500mg (ยาพาราเซตามอล)', 'Zone-A1', 500, 'Box', 120.00, 60000.00),
('MED-0002', 'Amoxicillin 500mg (ยาอะม็อกซีซิลลิน)', 'Zone-A1', 300, 'Box', 250.00, 75000.00),
('MED-0003', 'Chlorpheniramine 4mg (ยาแก้แพ้ CPM)', 'Zone-A2', 1000, 'Bottle', 15.00, 15000.00),
('MED-0004', 'Ibuprofen 400mg (ยาไอบูโพรเฟน)', 'Zone-B1', 200, 'Box', 180.00, 36000.00),
('MED-0005', 'ORACIN Throat Lozenges (ยาอมโอราซิน)', 'Zone-B2', 800, 'Sachet', 10.00, 8000.00),
('MED-0006', 'Salbutamol Inhaler (ยาพ่นขยายหลอดลม)', 'Zone-C1', 150, 'Piece', 320.00, 48000.00),
('MED-0007', 'Gaviscon Suspension (ยาลดกรดกาวิสคอน)', 'Zone-C1', 120, 'Box', 420.00, 50400.00);

-- Insert Default Initial Log
INSERT INTO logs (username, action, timestamp) VALUES ('system', 'Initialize D1 database with sample data', datetime('now'));

-- 5. Monthly Vehicles Table (TRRP Car Park)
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

-- 6. Parking Logs Table (TRRP Car Park)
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

