import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import fs from 'fs';
import { readDB, writeDB, logAction } from './db.js';
import { readCarparkDB, writeCarparkDB, logCarparkAction, bumpCarparkSyncVersion } from './trrp_db.js';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.static('public'));

// REST APIs
app.get('/api/data', (req, res) => {
  const db = readDB();
  res.json(db);
});

app.post('/api/products/update', (req, res) => {
  const { productNo, field, value, username } = req.body;
  if (!productNo || !field || username === undefined) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readDB();
  const productIndex = db.products.findIndex(p => p.productNo === Number(productNo));
  if (productIndex === -1) {
    return res.status(404).json({ error: "Product not found" });
  }

  const product = db.products[productIndex];
  
  // Validate if round is locked
  const isRound2 = field.endsWith('_l2') || field.endsWith('_a2');
  if (isRound2 && db.settings.round2Locked) {
    return res.status(403).json({ error: "Round 2 is locked" });
  }
  if (!isRound2 && db.settings.round1Locked) {
    return res.status(403).json({ error: "Round 1 is locked" });
  }

  // Update fields
  const numValue = value === "" || value === null ? null : Number(value);
  product[field] = numValue;
  
  // Derive prefix (l1, a1, l2, a2)
  const prefix = field.substring(6); // e.g. "count_l1" -> "l1"
  const userField = `user_${prefix}`;
  const dateField = `datetime_${prefix}`;

  if (numValue !== null) {
    product[userField] = username;
    product[dateField] = new Date().toISOString();
  } else {
    product[userField] = null;
    product[dateField] = null;
  }

  db.products[productIndex] = product;
  
  const actionText = numValue !== null 
    ? `นับสินค้า SKU ${product.productCode} (${field}) ได้ ${numValue} ${product.unit}`
    : `ยกเลิกการนับสินค้า SKU ${product.productCode} (${field})`;
    
  const log = logAction(username, actionText);
  writeDB(db);

  // Broadcast to all clients
  broadcast({
    type: "product_updated",
    product,
    log
  });

  res.json({ success: true, product, log });
});

app.post('/api/settings/update', (req, res) => {
  const { settings, username } = req.body;
  if (!settings || !username) {
    return res.status(400).json({ error: "Missing settings or username" });
  }

  const db = readDB();
  db.settings = { ...db.settings, ...settings };
  
  const log = logAction(username, `อัปเดตการตั้งค่าระบบ: Active Round = ${db.settings.activeRound}, R1 Locked = ${db.settings.round1Locked}, R2 Locked = ${db.settings.round2Locked}`);
  writeDB(db);

  broadcast({
    type: "settings_updated",
    settings: db.settings,
    log
  });

  res.json({ success: true, settings: db.settings, log });
});

app.post('/api/import', (req, res) => {
  const { products, username } = req.body;
  if (!products || !Array.isArray(products) || !username) {
    return res.status(400).json({ error: "Invalid product list or missing username" });
  }

  const db = readDB();
  
  // Map imported products to schema
  const mappedProducts = products.map((p, index) => {
    const sysQty = Number(p.systemQty || p['System Qty'] || 0);
    const avgPrice = Number(p.averagePrice || p['Average Price'] || 0);
    return {
      productNo: index + 1,
      productCode: String(p.productCode || p['Product Code'] || p['SKU'] || `SKU-${1000 + index}`),
      productName: String(p.productName || p['Product Name'] || 'Unknown Product'),
      location: String(p.location || p['Location'] || 'Zone-General'),
      systemQty: sysQty,
      unit: String(p.unit || p['Unit'] || 'Pcs'),
      averagePrice: avgPrice,
      totalAmount: Number(p.totalAmount || p['Total Amount'] || p['ราคารวม'] || (sysQty * avgPrice)),
      count_l1: null, user_l1: null, datetime_l1: null,
      count_a1: null, user_a1: null, datetime_a1: null,
      count_l2: null, user_l2: null, datetime_l2: null,
      count_a2: null, user_a2: null, datetime_a2: null
    };
  });

  db.products = mappedProducts;
  // Reset settings
  db.settings = {
    activeRound: 1,
    round1Locked: false,
    round2Locked: true
  };
  
  const log = logAction(username, `นำเข้าสินค้าใหม่จำนวน ${mappedProducts.length} รายการ จาก Excel`);
  writeDB(db);

  broadcast({
    type: "database_reset",
    products: db.products,
    settings: db.settings,
    log
  });

  res.json({ success: true, count: mappedProducts.length, log });
});

app.post('/api/reset', (req, res) => {
  const { username, clearCountsOnly } = req.body;
  if (!username) {
    return res.status(400).json({ error: "Missing username" });
  }

  const db = readDB();
  
  if (clearCountsOnly) {
    db.products = db.products.map(p => ({
      ...p,
      count_l1: null, user_l1: null, datetime_l1: null,
      count_a1: null, user_a1: null, datetime_a1: null,
      count_l2: null, user_l2: null, datetime_l2: null,
      count_a2: null, user_a2: null, datetime_a2: null
    }));
    db.settings = {
      activeRound: 1,
      round1Locked: false,
      round2Locked: true
    };
    const log = logAction(username, "ล้างข้อมูลจำนวนการนับสต๊อกทั้งหมด");
    writeDB(db);
    broadcast({
      type: "database_reset",
      products: db.products,
      settings: db.settings,
      log
    });
  } else {
    // Complete database wipe and reset to sample data
    fs.unlinkSync(path.resolve('db.json'));
    // db.js imports will auto re-init
    const freshDb = readDB();
    const log = logAction(username, "ล้างระบบและคืนค่าโรงงานข้อมูลตัวอย่าง");
    broadcast({
      type: "database_reset",
      products: freshDb.products,
      settings: freshDb.settings,
      log
    });
  }

  res.json({ success: true });
});

app.post('/api/users/save', (req, res) => {
  const { id, username, role, pin, adminUsername } = req.body;
  if (!username || !role || !adminUsername) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readDB();
  
  // Check if username already exists for other users
  const lowercaseUsername = username.trim().toLowerCase();
  const duplicate = db.users.find(u => u.username.toLowerCase() === lowercaseUsername && u.id !== Number(id));
  if (duplicate) {
    return res.status(400).json({ error: "ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว" });
  }

  if (!pin || String(pin).trim() === "") {
    return res.status(400).json({ error: "กรุณาระบุรหัสผ่าน" });
  }

  const pinVal = String(pin).trim();
  let user;
  let actionText = "";

  if (id) {
    // Edit User
    const userIndex = db.users.findIndex(u => u.id === Number(id));
    if (userIndex === -1) {
      return res.status(404).json({ error: "ไม่พบผู้ใช้งานนี้" });
    }
    user = db.users[userIndex];
    user.username = username.trim();
    user.role = role;
    user.pin = pinVal;
    
    db.users[userIndex] = user;
    actionText = `แก้ไขข้อมูลผู้ใช้งาน: ${username} (Role: ${role})`;
  } else {
    // Add User
    const newId = db.users.length > 0 ? Math.max(...db.users.map(u => u.id)) + 1 : 1;
    user = {
      id: newId,
      username: username.trim(),
      role: role,
      pin: pinVal
    };
    
    db.users.push(user);
    actionText = `เพิ่มผู้ใช้งานใหม่: ${username} (Role: ${role})`;
  }

  const log = logAction(adminUsername, actionText);
  writeDB(db);

  broadcast({
    type: "users_updated",
    users: db.users,
    log
  });

  res.json({ success: true, user, log });
});

app.post('/api/users/delete', (req, res) => {
  const { id, adminUsername } = req.body;
  if (!id || !adminUsername) {
    return res.status(400).json({ error: "Missing id or adminUsername" });
  }

  const db = readDB();
  const userIndex = db.users.findIndex(u => u.id === Number(id));
  if (userIndex === -1) {
    return res.status(404).json({ error: "ไม่พบผู้ใช้งานนี้" });
  }

  const deletedUser = db.users[userIndex];
  
  // Prevent deleting the last admin
  if (deletedUser.role === 'admin') {
    const adminCount = db.users.filter(u => u.role === 'admin').length;
    if (adminCount <= 1) {
      return res.status(400).json({ error: "ไม่สามารถลบ Admin คนสุดท้ายของระบบได้" });
    }
  }

  db.users.splice(userIndex, 1);
  
  const log = logAction(adminUsername, `ลบผู้ใช้งาน: ${deletedUser.username}`);
  writeDB(db);

  broadcast({
    type: "users_updated",
    users: db.users,
    log
  });

  res.json({ success: true, log });
});

// TRRP Carpark APIs
app.get('/api/carpark/data', (req, res) => {
  const db = readCarparkDB();
  res.json(db);
});

app.post('/api/carpark/users/save', (req, res) => {
  const { id, username, role, pin, adminUsername } = req.body;
  if (!username || !role || !adminUsername) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readCarparkDB();
  
  // Check if username already exists for other users
  const lowercaseUsername = username.trim().toLowerCase();
  const duplicate = db.users.find(u => u.username.toLowerCase() === lowercaseUsername && u.id !== Number(id));
  if (duplicate) {
    return res.status(400).json({ error: "ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว" });
  }

  if (!pin || String(pin).trim() === "") {
    return res.status(400).json({ error: "กรุณาระบุรหัสผ่าน" });
  }

  const pinVal = String(pin).trim();
  let user;
  let actionText = "";

  if (id) {
    // Edit User
    const userIndex = db.users.findIndex(u => u.id === Number(id));
    if (userIndex === -1) {
      return res.status(404).json({ error: "ไม่พบผู้ใช้งานนี้" });
    }
    user = db.users[userIndex];
    user.username = username.trim();
    user.role = role;
    user.pin = pinVal;
    
    db.users[userIndex] = user;
    actionText = `แก้ไขข้อมูลผู้ใช้งาน: ${username} (Role: ${role})`;
  } else {
    // Add User
    const newId = db.users.length > 0 ? Math.max(...db.users.map(u => u.id)) + 1 : 1;
    user = {
      id: newId,
      username: username.trim(),
      role: role,
      pin: pinVal
    };
    
    db.users.push(user);
    actionText = `เพิ่มผู้ใช้งานใหม่: ${username} (Role: ${role})`;
  }

  const log = logCarparkAction(adminUsername, actionText);
  bumpCarparkSyncVersion();
  writeCarparkDB(db);

  res.json({ success: true, user, log });
});

app.post('/api/carpark/users/delete', (req, res) => {
  const { id, adminUsername } = req.body;
  if (!id || !adminUsername) {
    return res.status(400).json({ error: "Missing id or adminUsername" });
  }

  const db = readCarparkDB();
  const userIndex = db.users.findIndex(u => u.id === Number(id));
  if (userIndex === -1) {
    return res.status(404).json({ error: "ไม่พบผู้ใช้งานนี้" });
  }

  const deletedUser = db.users[userIndex];
  
  // Prevent deleting the last admin
  if (deletedUser.role === 'admin') {
    const adminCount = db.users.filter(u => u.role === 'admin').length;
    if (adminCount <= 1) {
      return res.status(400).json({ error: "ไม่สามารถลบ Admin คนสุดท้ายของระบบได้" });
    }
  }

  db.users.splice(userIndex, 1);
  
  const log = logCarparkAction(adminUsername, `ลบผู้ใช้งาน: ${deletedUser.username}`);
  bumpCarparkSyncVersion();
  writeCarparkDB(db);

  res.json({ success: true, log });
});

app.post('/api/carpark/monthly/save', (req, res) => {
  const { id, plate, owner, company, expMonth, isExecutive, adminUsername } = req.body;
  if (!plate || !owner || !company || !expMonth || adminUsername === undefined) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readCarparkDB();
  const duplicate = db.monthlyVehicles.find(mv => mv.plate.toLowerCase() === plate.trim().toLowerCase() && mv.id !== Number(id));
  if (duplicate) {
    return res.status(400).json({ error: "ทะเบียนรถนี้ได้รับการลงทะเบียนรายเดือนไว้ในระบบแล้ว" });
  }

  let vehicle;
  let actionText = "";

  if (id) {
    const idx = db.monthlyVehicles.findIndex(mv => mv.id === Number(id));
    if (idx === -1) {
      return res.status(404).json({ error: "ไม่พบข้อมูลสมาชิกรายเดือนนี้" });
    }
    vehicle = db.monthlyVehicles[idx];
    vehicle.plate = plate.trim();
    vehicle.owner = owner.trim();
    vehicle.company = company.trim();
    vehicle.expMonth = expMonth;
    vehicle.isExecutive = !!isExecutive;
    
    db.monthlyVehicles[idx] = vehicle;
    actionText = `แก้ไขข้อมูลสิทธิ์สมาชิกรายเดือน: ${plate} (เจ้าของ: ${owner})`;
  } else {
    const newId = db.monthlyVehicles.length > 0 ? Math.max(...db.monthlyVehicles.map(m => m.id)) + 1 : 1;
    vehicle = {
      id: newId,
      plate: plate.trim(),
      owner: owner.trim(),
      company: company.trim(),
      expMonth,
      isExecutive: !!isExecutive
    };
    db.monthlyVehicles.push(vehicle);
    actionText = `ลงทะเบียนสมาชิกรายเดือนใหม่: ${plate} (เจ้าของ: ${owner})`;
  }

  const log = logCarparkAction(adminUsername, actionText);
  bumpCarparkSyncVersion();
  writeCarparkDB(db);

  res.json({ success: true, vehicle, log });
});

app.post('/api/carpark/monthly/delete', (req, res) => {
  const { id, adminUsername } = req.body;
  if (!id || adminUsername === undefined) {
    return res.status(400).json({ error: "Missing id or adminUsername" });
  }

  const db = readCarparkDB();
  const idx = db.monthlyVehicles.findIndex(mv => mv.id === Number(id));
  if (idx === -1) {
    return res.status(404).json({ error: "ไม่พบข้อมูลสมาชิกรายเดือนนี้" });
  }

  const deleted = db.monthlyVehicles[idx];
  db.monthlyVehicles.splice(idx, 1);

  const log = logCarparkAction(adminUsername, `ลบสิทธิ์สมาชิกรายเดือน: ${deleted.plate} (เจ้าของ: ${deleted.owner})`);
  bumpCarparkSyncVersion();
  writeCarparkDB(db);

  res.json({ success: true, log });
});

app.post('/api/carpark/parking/save', (req, res) => {
  const { id, plate, timeIn, timeOut, createdBy, updatedBy, status, amount, coupons } = req.body;
  if (!plate || !timeIn || !status || createdBy === undefined) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readCarparkDB();
  let logRecord;
  let actionText = "";

  if (id) {
    const idx = db.parkingLogs.findIndex(l => l.id === Number(id));
    if (idx === -1) {
      return res.status(404).json({ error: "ไม่พบข้อมูลรายการจอดรถนี้" });
    }
    logRecord = db.parkingLogs[idx];
    logRecord.plate = plate.trim();
    logRecord.timeIn = timeIn;
    logRecord.timeOut = timeOut || null;
    logRecord.status = status;
    logRecord.amount = Number(amount || 0);
    logRecord.coupons = Number(coupons || 0);
    if (updatedBy) {
      logRecord.updatedBy = updatedBy;
      logRecord.updatedAt = new Date().toISOString();
    }
    
    db.parkingLogs[idx] = logRecord;
    actionText = status === 'checked_out'
      ? `บันทึกรถออก: ${plate} (ยอดชำระ: ฿${amount})`
      : `แก้ไขประวัติจอดรถ: ${plate}`;
  } else {
    const newId = db.parkingLogs.length > 0 ? Math.max(...db.parkingLogs.map(l => l.id)) + 1 : 10001;
    logRecord = {
      id: newId,
      plate: plate.trim(),
      timeIn,
      timeOut: timeOut || null,
      createdBy,
      createdAt: new Date().toISOString(),
      updatedBy: null,
      updatedAt: null,
      status,
      amount: Number(amount || 0),
      coupons: Number(coupons || 0)
    };
    db.parkingLogs.push(logRecord);
    actionText = `บันทึกรถเข้า: ${plate}`;
  }

  const log = logCarparkAction(updatedBy || createdBy, actionText);
  bumpCarparkSyncVersion();
  writeCarparkDB(db);

  res.json({ success: true, logRecord, log });
});

app.post('/api/carpark/parking/delete', (req, res) => {
  const { id, adminUsername } = req.body;
  if (!id || adminUsername === undefined) {
    return res.status(400).json({ error: "Missing id or adminUsername" });
  }

  const db = readCarparkDB();
  const idx = db.parkingLogs.findIndex(l => l.id === Number(id));
  if (idx === -1) {
    return res.status(404).json({ error: "ไม่พบข้อมูลรายการจอดรถนี้" });
  }

  const deleted = db.parkingLogs[idx];
  db.parkingLogs.splice(idx, 1);

  const log = logCarparkAction(adminUsername, `ลบรายการจอดรถ: ${deleted.plate}`);
  bumpCarparkSyncVersion();
  writeCarparkDB(db);

  res.json({ success: true, log });
});

// WebSocket Server Handler
wss.on('connection', (ws) => {
  console.log('Client connected to WebSocket');
  
  // Send current data on connect
  const db = readDB();
  ws.send(JSON.stringify({
    type: "init",
    products: db.products,
    users: db.users,
    settings: db.settings,
    logs: db.logs,
    monthlyVehicles: db.monthlyVehicles,
    parkingLogs: db.parkingLogs
  }));

  ws.on('message', (message) => {
    try {
      const parsed = JSON.parse(message);
      
      if (parsed.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      }
      
      // We process real-time updates via API, and broadcast via WS to keep things extremely clean.
      // But we can also handle WS incoming messages if needed.
    } catch (e) {
      console.error("Error processing WS message:", e);
    }
  });

  ws.on('close', () => {
    console.log('Client disconnected from WebSocket');
  });
});

function broadcast(data) {
  wss.clients.forEach(client => {
    if (client.readyState === 1) { // Open
      client.send(JSON.stringify(data));
    }
  });
}

// Redirect all root requests to index.html
app.get('/', (req, res) => {
  res.sendFile(path.resolve('public', 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`NewMed Stock Count Server running at http://localhost:${PORT}`);
  console.log(`For mobile devices, connect to http://[YOUR-LOCAL-IP]:${PORT}`);
});
