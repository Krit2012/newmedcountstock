import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import fs from 'fs';
import { readDB, writeDB, logAction } from './db.js';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.static('public'));

// REST APIs
app.get('/api/data', (req, res) => {
  const book = req.query.book || "CW";
  const db = readDB();
  
  // Filter products, barcodes, logs by book
  const filteredProducts = db.products.filter(p => p.book === book);
  const filteredBarcodes = (db.barcodes || []).filter(b => b.book === book);
  const filteredLogs = (db.logs || []).filter(l => l.book === book);
  
  // Extract and format settings for that book
  const settingsObj = {
    activeRound: Number(db.settings[`activeRound_${book}`] !== undefined ? db.settings[`activeRound_${book}`] : 1),
    round1Locked: db.settings[`round1Locked_${book}`] === true,
    round2Locked: db.settings[`round2Locked_${book}`] === true
  };

  res.json({
    products: filteredProducts,
    users: db.users,
    settings: settingsObj,
    logs: filteredLogs,
    barcodes: filteredBarcodes
  });
});

// Short Polling Sync Version Endpoint (used by app.js every 3s)
let syncVersion = {}; // Map of book to sync version
app.get('/api/updates', (req, res) => {
  const book = req.query.book || "CW";
  if (syncVersion[book] === undefined) syncVersion[book] = 0;
  res.json({ version: syncVersion[book] });
});

app.post('/api/products/update', (req, res) => {
  const { productNo, field, value, username, book = "CW" } = req.body;
  if (!productNo || !field || username === undefined) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readDB();
  const productIndex = db.products.findIndex(p => p.productNo === Number(productNo) && p.book === book);
  if (productIndex === -1) {
    return res.status(404).json({ error: "Product not found" });
  }

  const product = db.products[productIndex];
  
  // Validate if round is locked
  const isRound2 = field.endsWith('_l2') || field.endsWith('_a2');
  const r1Locked = db.settings[`round1Locked_${book}`] === true;
  const r2Locked = db.settings[`round2Locked_${book}`] === true;
  if (isRound2 && r2Locked) {
    return res.status(403).json({ error: "Round 2 is locked" });
  }
  if (!isRound2 && r1Locked) {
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
    
  const log = logAction(db, username, actionText, book);
  if (syncVersion[book] === undefined) syncVersion[book] = 0;
  syncVersion[book]++;
  writeDB(db);

  // Broadcast to all clients
  broadcast({
    type: "product_updated",
    product,
    log
  });

  res.json({ success: true, product, log });
});

app.post('/api/products/add-excess', (req, res) => {
  const { productName, location, unit, countVal, username, book = "CW" } = req.body;
  if (!productName || !location || !unit || countVal === undefined || !username) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readDB();
  const activeRound = Number(db.settings[`activeRound_${book}`] !== undefined ? db.settings[`activeRound_${book}`] : 1);
  const isLocked = activeRound === 1 ? (db.settings[`round1Locked_${book}`] === true) : (db.settings[`round2Locked_${book}`] === true);
  if (isLocked) {
    return res.status(403).json({ error: `รอบการนับที่ ${activeRound} ถูกล็อกแล้ว` });
  }

  const newProductNo = db.products.length > 0 ? Math.max(...db.products.map(p => p.productNo)) + 1 : 1;
  const productCode = `EXCESS-${Date.now()}`;

  const targetField = activeRound === 1 ? 'count_a1' : 'count_a2';
  const prefix = targetField.substring(6); // "a1" or "a2"
  const userField = `user_${prefix}`;
  const dateField = `datetime_${prefix}`;

  const newProduct = {
    productNo: newProductNo,
    productCode: productCode,
    productName: productName,
    location: location,
    systemQty: 0,
    unit: unit,
    averagePrice: 0,
    totalAmount: 0,
    book: book,
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  };

  newProduct[targetField] = Number(countVal);
  newProduct[userField] = username;
  newProduct[dateField] = new Date().toISOString();

  db.products.push(newProduct);
  
  const actionText = `บันทึกสินค้าเกินชื่อ "${productName}" (SKU: ${productCode}) ที่ Location ${location} จำนวน ${countVal} ${unit}`;
  const log = logAction(db, username, actionText, book);
  if (syncVersion[book] === undefined) syncVersion[book] = 0;
  syncVersion[book]++;
  writeDB(db);

  broadcast({
    type: "database_reset",
    products: db.products.filter(p => p.book === book),
    log
  });

  res.json({ success: true, product: newProduct, log });
});

app.post('/api/products/bulk-update', (req, res) => {
  const { updates, username, book = "CW" } = req.body;
  if (!updates || !Array.isArray(updates) || !username) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const db = readDB();
  let updatedCount = 0;
  const logDetails = [];
  const r1Locked = db.settings[`round1Locked_${book}`] === true;
  const r2Locked = db.settings[`round2Locked_${book}`] === true;

  for (const update of updates) {
    const { productNo, field, value } = update;
    const productIndex = db.products.findIndex(p => p.productNo === Number(productNo) && p.book === book);
    if (productIndex !== -1) {
      const product = db.products[productIndex];
      
      const isRound2 = field.endsWith('_l2') || field.endsWith('_a2');
      if (isRound2 && r2Locked) continue;
      if (!isRound2 && r1Locked) continue;

      const numValue = value === "" || value === null ? null : Number(value);
      product[field] = numValue;

      const prefix = field.substring(6);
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
      updatedCount++;
      logDetails.push(`${product.productCode} (${field}) = ${numValue !== null ? numValue : 'ยกเลิก'}`);
    }
  }

  if (updatedCount > 0) {
    const actionText = `บันทึกข้อมูลการนับสต๊อกแบบกลุ่ม ${updatedCount} รายการ: ` + logDetails.slice(0, 5).join(', ') + (logDetails.length > 5 ? '...' : '');
    const log = logAction(db, username, actionText, book);
    if (syncVersion[book] === undefined) syncVersion[book] = 0;
    syncVersion[book]++;
    writeDB(db);

    broadcast({
      type: "database_reset",
      products: db.products.filter(p => p.book === book),
      log
    });

    res.json({ success: true, count: updatedCount, log });
  } else {
    res.json({ success: true, count: 0 });
  }
});

app.post('/api/settings/update', (req, res) => {
  const { settings, username, book = "CW" } = req.body;
  if (!settings || !username) {
    return res.status(400).json({ error: "Missing settings or username" });
  }

  const db = readDB();
  if (settings.activeRound !== undefined) {
    db.settings[`activeRound_${book}`] = Number(settings.activeRound);
  }
  if (settings.round1Locked !== undefined) {
    db.settings[`round1Locked_${book}`] = settings.round1Locked === true || settings.round1Locked === "true";
  }
  if (settings.round2Locked !== undefined) {
    db.settings[`round2Locked_${book}`] = settings.round2Locked === true || settings.round2Locked === "true";
  }
  
  const settingsObj = {
    activeRound: Number(db.settings[`activeRound_${book}`] !== undefined ? db.settings[`activeRound_${book}`] : 1),
    round1Locked: db.settings[`round1Locked_${book}`] === true,
    round2Locked: db.settings[`round2Locked_${book}`] === true
  };

  const log = logAction(db, username, `อัปเดตการตั้งค่าระบบ: Active Round = ${settingsObj.activeRound}, R1 Locked = ${settingsObj.round1Locked}, R2 Locked = ${settingsObj.round2Locked}`, book);
  if (syncVersion[book] === undefined) syncVersion[book] = 0;
  syncVersion[book]++;
  writeDB(db);

  broadcast({
    type: "settings_updated",
    settings: settingsObj,
    log
  });

  res.json({ success: true, settings: settingsObj, log });
});

app.post('/api/import', (req, res) => {
  const { products, username, book = "CW" } = req.body;
  if (!products || !Array.isArray(products) || !username) {
    return res.status(400).json({ error: "Invalid product list or missing username" });
  }

  const db = readDB();

  const otherBooksProducts = db.products.filter(p => p.book !== book);

  // Excel: =LEFT(TEXTAFTER(TRIM(name)," "),1) — first char of the word after first space.
  // Robust to multiple/leading spaces (split on any whitespace run).
  const deriveLocation = (name) => {
    const parts = String(name || "").trim().split(/\s+/);
    if (parts.length < 2 || !parts[1]) return "Zone-General";
    return parts[1].charAt(0) || "Zone-General";
  };

  // Map imported products to schema
  const mappedProducts = products.map((p, index) => {
    // Convert systemQty to number - parse string values and handle invalid data
    let sysQty = p.systemQty || p['System Qty'] || 0;
    sysQty = Number(String(sysQty).trim()) || 0;
    if (isNaN(sysQty)) sysQty = 0;
    
    // Convert totalAmount to number
    let totalAmount = p.totalAmount || p['Total Amount'] || p['ราคารวม'] || 0;
    totalAmount = Number(String(totalAmount).trim()) || 0;
    if (isNaN(totalAmount)) totalAmount = 0;
    
    // Calculate Average Price from Total Amount / System Qty, rounded to 2 decimal places
    let avgPrice = 0;
    if (totalAmount > 0 && sysQty > 0) {
      avgPrice = Math.round((totalAmount / sysQty) * 100) / 100;
    } else {
      // Fallback: try to parse averagePrice from input if calculation fails
      let inputAvgPrice = p.averagePrice || p['Average Price'] || 0;
      inputAvgPrice = Number(String(inputAvgPrice).trim()) || 0;
      if (isNaN(inputAvgPrice)) inputAvgPrice = 0;
      avgPrice = Math.round(inputAvgPrice * 100) / 100;
    }
    
    return {
      productNo: index + 1,
      productCode: String(p.productCode || p['Product Code'] || p['SKU'] || `SKU-${1000 + index}`),
      productName: String(p.productName || p['Product Name'] || 'Unknown Product'),
      location: book === "CW"
        ? String(p.location || p['Location'] || p['ที่จัดเก็บ'] || p['ตำแหน่ง'] || p['โลเคชั่น'] || 'Zone-General').trim()
        : deriveLocation(String(p.productName || p['Product Name'] || 'Unknown Product')),
      systemQty: sysQty,
      unit: String(p.unit || p['Unit'] || 'Pcs'),
      averagePrice: avgPrice,
      totalAmount: totalAmount,
      book: book,
      count_l1: null, user_l1: null, datetime_l1: null,
      count_a1: null, user_a1: null, datetime_a1: null,
      count_l2: null, user_l2: null, datetime_l2: null,
      count_a2: null, user_a2: null, datetime_a2: null
    };
  });

  let nextProductNo = otherBooksProducts.length > 0 ? Math.max(...otherBooksProducts.map(p => p.productNo)) + 1 : 1;
  mappedProducts.forEach(p => {
    p.productNo = nextProductNo++;
  });

  db.products = [...otherBooksProducts, ...mappedProducts];

  // Reset settings
  db.settings[`activeRound_${book}`] = 1;
  db.settings[`round1Locked_${book}`] = false;
  db.settings[`round2Locked_${book}`] = true;
  
  const log = logAction(db, username, `นำเข้าสินค้าใหม่จำนวน ${mappedProducts.length} รายการ จาก Excel`, book);
  if (syncVersion[book] === undefined) syncVersion[book] = 0;
  syncVersion[book]++;
  writeDB(db);

  broadcast({
    type: "database_reset",
    products: db.products.filter(p => p.book === book),
    settings: {
      activeRound: 1,
      round1Locked: false,
      round2Locked: true
    },
    log
  });

  res.json({ success: true, count: mappedProducts.length, log });
});

app.post('/api/reset', (req, res) => {
  const { username, clearCountsOnly, clearAllProducts, book = "CW" } = req.body;
  if (!username) {
    return res.status(400).json({ error: "Missing username" });
  }

  const db = readDB();

  if (clearAllProducts) {
    // Delete every product (and its barcodes) for this book, reset settings
    db.products = db.products.filter(p => p.book !== book);
    db.barcodes = (db.barcodes || []).filter(b => b.book !== book);

    db.settings[`activeRound_${book}`] = 1;
    db.settings[`round1Locked_${book}`] = false;
    db.settings[`round2Locked_${book}`] = true;

    const settingsObj = { activeRound: 1, round1Locked: false, round2Locked: true };

    const log = logAction(db, username, `ล้างข้อมูลสินค้าทั้งหมดของ Book ${book}`, book);
    if (syncVersion[book] === undefined) syncVersion[book] = 0;
    syncVersion[book]++;
    writeDB(db);

    broadcast({
      type: "database_reset",
      products: db.products.filter(p => p.book === book),
      settings: settingsObj,
      log
    });

    return res.json({ success: true, log });
  }

  if (clearCountsOnly) {
    db.products = db.products.map(p => {
      if (p.book === book) {
        return {
          ...p,
          count_l1: null, user_l1: null, datetime_l1: null,
          count_a1: null, user_a1: null, datetime_a1: null,
          count_l2: null, user_l2: null, datetime_l2: null,
          count_a2: null, user_a2: null, datetime_a2: null
        };
      }
      return p;
    });
    db.settings[`activeRound_${book}`] = 1;
    db.settings[`round1Locked_${book}`] = false;
    db.settings[`round2Locked_${book}`] = true;
    
    const settingsObj = {
      activeRound: 1,
      round1Locked: false,
      round2Locked: true
    };

    const log = logAction(db, username, "ล้างข้อมูลจำนวนการนับสต๊อกทั้งหมด", book);
    if (syncVersion[book] === undefined) syncVersion[book] = 0;
    syncVersion[book]++;
    writeDB(db);

    broadcast({
      type: "database_reset",
      products: db.products.filter(p => p.book === book),
      settings: settingsObj,
      log
    });
  } else {
    // Complete database reset for this book
    db.products = db.products.filter(p => p.book !== book);
    db.barcodes = (db.barcodes || []).filter(b => b.book !== book);
    db.logs = (db.logs || []).filter(l => l.book !== book);

    // Re-insert sample products for this book
    let nextProductNo = db.products.length > 0 ? Math.max(...db.products.map(p => p.productNo)) + 1 : 1;
    const freshSampleProducts = defaultProducts.map(p => ({
      ...p,
      productNo: nextProductNo++,
      book: book
    }));
    db.products.push(...freshSampleProducts);

    // Reset settings for this book
    db.settings[`activeRound_${book}`] = 1;
    db.settings[`round1Locked_${book}`] = false;
    db.settings[`round2Locked_${book}`] = true;

    const settingsObj = {
      activeRound: 1,
      round1Locked: false,
      round2Locked: true
    };

    const log = logAction(db, username, "ล้างระบบและคืนค่าโรงงานข้อมูลตัวอย่าง", book);
    if (syncVersion[book] === undefined) syncVersion[book] = 0;
    syncVersion[book]++;
    writeDB(db);

    broadcast({
      type: "database_reset",
      products: db.products.filter(p => p.book === book),
      settings: settingsObj,
      log
    });
  }

  res.json({ success: true });
});

app.post('/api/barcodes/import', (req, res) => {
  const { barcodes, username, book = "CW" } = req.body;
  if (!barcodes || !Array.isArray(barcodes) || !username) {
    return res.status(400).json({ error: "Invalid barcode list or missing username" });
  }

  const db = readDB();
  
  const otherBarcodes = (db.barcodes || []).filter(b => b.book !== book);

  const mappedBarcodes = barcodes.map(b => {
    return {
      productCode: String(b.productCode || b['SKU Code'] || b['skuCode'] || b['SKU'] || b['รหัสสินค้า'] || ''),
      barcode: String(b.barcode || b['Barcode'] || b['บาร์โค้ด'] || ''),
      book: book
    };
  }).filter(b => b.productCode && b.barcode);

  db.barcodes = [...otherBarcodes, ...mappedBarcodes];
  
  const log = logAction(db, username, `นำเข้าข้อมูลบาร์โค้ดใหม่จำนวน ${mappedBarcodes.length} รายการ จาก Excel`, book);
  if (syncVersion[book] === undefined) syncVersion[book] = 0;
  syncVersion[book]++;
  writeDB(db);

  broadcast({
    type: "barcodes_updated",
    barcodes: mappedBarcodes,
    log
  });

  res.json({ success: true, count: mappedBarcodes.length, log });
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

  const log = logAction(db, adminUsername, actionText);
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
  
  const log = logAction(db, adminUsername, `ลบผู้ใช้งาน: ${deletedUser.username}`);
  writeDB(db);

  broadcast({
    type: "users_updated",
    users: db.users,
    log
  });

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
    logs: db.logs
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
