CREATE TABLE IF NOT EXISTS products (
  productNo INTEGER PRIMARY KEY AUTOINCREMENT,
  productCode TEXT NOT NULL,
  productName TEXT NOT NULL,
  location TEXT NOT NULL,
  systemQty INTEGER NOT NULL,
  unit TEXT NOT NULL,
  averagePrice REAL NOT NULL,
  totalAmount REAL NOT NULL,
  book TEXT,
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
  datetime_a2 TEXT DEFAULT NULL,
  UNIQUE(productCode, book)
);

-- 1b. Product Barcode Mapping Table
CREATE TABLE IF NOT EXISTS product_barcode (
  productCode TEXT NOT NULL,
  barcode TEXT NOT NULL,
  book TEXT,
  PRIMARY KEY (productCode, barcode, book)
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
  timestamp TEXT NOT NULL,
  book TEXT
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

