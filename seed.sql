-- Seed script for local D1 test data
-- Safe to run multiple times due to OR IGNORE / UPSERT style statements

-- Settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('activeRound', '1');
INSERT OR IGNORE INTO settings (key, value) VALUES ('round1Locked', 'false');
INSERT OR IGNORE INTO settings (key, value) VALUES ('round2Locked', 'true');

-- Users
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('admin', 'admin', '1234');
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('somchai', 'user', '1234');
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('kim', 'user', '1234');
INSERT OR IGNORE INTO users (username, role, pin) VALUES ('tester', 'user', '1234');

-- Products
INSERT OR IGNORE INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount, book) VALUES
('MED-0001', 'Paracetamol 500mg (ยาพาราเซตามอล)', 'Zone-A1', 500, 'Box', 120.00, 60000.00, 'CW'),
('MED-0002', 'Amoxicillin 500mg (ยาอะม็อกซีซิลลิน)', 'Zone-A1', 300, 'Box', 250.00, 75000.00, 'CW'),
('MED-0003', 'Chlorpheniramine 4mg (ยาแก้แพ้ CPM)', 'Zone-A2', 1000, 'Bottle', 15.00, 15000.00, 'CW'),
('MED-0004', 'Ibuprofen 400mg (ยาไอบูโพรเฟน)', 'Zone-B1', 200, 'Box', 180.00, 36000.00, 'CW'),
('MED-0005', 'ORACIN Throat Lozenges (ยาอมโอราซิน)', 'Zone-B2', 800, 'Sachet', 10.00, 8000.00, 'CW'),
('MED-0006', 'Salbutamol Inhaler (ยาพ่นขยายหลอดลม)', 'Zone-C1', 150, 'Piece', 320.00, 48000.00, 'CW'),
('MED-0007', 'Gaviscon Suspension (ยาลดกรดกาวิสคอน)', 'Zone-C1', 120, 'Box', 420.00, 50400.00, 'CW'),
('MED-0008', 'Cetirizine 10mg (ยาเซทิริซีน)', 'Zone-C2', 250, 'Box', 95.00, 23750.00, 'CW');

-- Example counts to simulate in-progress stock count workflow
UPDATE products
SET
  count_l1 = COALESCE(count_l1, systemQty - 2),
  user_l1 = COALESCE(user_l1, 'somchai'),
  datetime_l1 = COALESCE(datetime_l1, datetime('now'))
WHERE productCode IN ('MED-0001', 'MED-0003');

UPDATE products
SET
  count_a1 = COALESCE(count_a1, systemQty - 1),
  user_a1 = COALESCE(user_a1, 'kim'),
  datetime_a1 = COALESCE(datetime_a1, datetime('now'))
WHERE productCode = 'MED-0001';

-- Log
INSERT INTO logs (username, action, timestamp)
VALUES ('system', 'Seed local D1 database with initial test data', datetime('now'));
