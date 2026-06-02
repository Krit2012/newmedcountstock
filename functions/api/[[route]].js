export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Set up response helper to avoid CORS / standard errors
  const resJson = (data, status = 200) => {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      }
    });
  };

  // Handle Options preflight requests
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      }
    });
  }

  try {
    // Safety check for D1 Database binding configuration
    if (!env || !env.DB) {
      return resJson({
        error: "Cloudflare D1 Database binding 'DB' is missing or not configured. If running locally, please ensure you execute wrangler with: 'npx wrangler pages dev public --d1=DB'",
        tip: "If running local dev, make sure to execute: 'npx wrangler d1 execute newmed-stock-db --local --file=./schema.sql' to create the local tables!"
      }, 500);
    }

    // ----------------------------------------------------
    // API GET /api/data
    // ----------------------------------------------------
    if (path === "/api/data" && method === "GET") {
      // 1. Fetch Products
      const productsRes = await env.DB.prepare("SELECT * FROM products ORDER BY productNo ASC").all();
      const products = productsRes.results.map(p => {
        // Map null fields and numbers appropriately
        return {
          ...p,
          productNo: Number(p.productNo),
          systemQty: Number(p.systemQty),
          averagePrice: Number(p.averagePrice),
          totalAmount: Number(p.totalAmount),
          count_l1: p.count_l1 === null ? null : Number(p.count_l1),
          count_a1: p.count_a1 === null ? null : Number(p.count_a1),
          count_l2: p.count_l2 === null ? null : Number(p.count_l2),
          count_a2: p.count_a2 === null ? null : Number(p.count_a2),
        };
      });

      // 2. Fetch Users
      const usersRes = await env.DB.prepare("SELECT * FROM users ORDER BY id ASC").all();
      const users = usersRes.results.map(u => ({
        ...u,
        id: Number(u.id)
      }));
      
      // 3. Fetch Settings
      const settingsRes = await env.DB.prepare("SELECT * FROM settings").all();
      const settings = {};
      settingsRes.results.forEach(s => {
        if (s.key === "activeRound") settings.activeRound = Number(s.value);
        if (s.key === "round1Locked") settings.round1Locked = s.value === "true";
        if (s.key === "round2Locked") settings.round2Locked = s.value === "true";
      });

      // Fallback defaults if settings database is empty
      if (settings.activeRound === undefined) {
        settings.activeRound = 1;
        settings.round1Locked = false;
        settings.round2Locked = true;
      }

      // 4. Fetch Logs
      const logsRes = await env.DB.prepare("SELECT * FROM logs ORDER BY id DESC LIMIT 100").all();
      const logs = logsRes.results.map(l => ({
        ...l,
        id: Number(l.id)
      }));

      // 5. Fetch Monthly Vehicles
      const monthlyRes = await env.DB.prepare("SELECT * FROM monthly_vehicles ORDER BY id ASC").all();
      const monthlyVehicles = monthlyRes.results.map(m => ({
        ...m,
        id: Number(m.id),
        isExecutive: m.isExecutive === 1 || m.isExecutive === true
      }));

      // 6. Fetch Parking Logs
      const parkingRes = await env.DB.prepare("SELECT * FROM parking_logs ORDER BY id ASC").all();
      const parkingLogs = parkingRes.results.map(l => ({
        ...l,
        id: Number(l.id),
        amount: Number(l.amount || 0),
        coupons: Number(l.coupons || 0)
      }));

      return resJson({
        products,
        users,
        settings,
        logs: logs.reverse(), // Keep cron order for log feed
        monthlyVehicles,
        parkingLogs
      });
    }

    // ----------------------------------------------------
    // API POST /api/products/update
    // ----------------------------------------------------
    if (path === "/api/products/update" && method === "POST") {
      const { productNo, field, value, username } = await request.json();
      if (!productNo || !field || username === undefined) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      // Check if product exists
      const product = await env.DB.prepare("SELECT * FROM products WHERE productNo = ?").bind(productNo).first();
      if (!product) {
        return resJson({ error: "Product not found" }, 404);
      }

      // Validate if round is locked
      const isRound2 = field.endsWith('_l2') || field.endsWith('_a2');
      const r1Row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'round1Locked'").first();
      const r2Row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'round2Locked'").first();
      const round1LockedVal = r1Row ? r1Row.value : "false";
      const round2LockedVal = r2Row ? r2Row.value : "true";

      if (isRound2 && round2LockedVal === "true") {
        return resJson({ error: "Round 2 is locked" }, 403);
      }
      if (!isRound2 && round1LockedVal === "true") {
        return resJson({ error: "Round 1 is locked" }, 403);
      }

      const numValue = value === "" || value === null ? null : Number(value);
      const prefix = field.substring(6); // e.g. "count_l1" -> "l1"
      const userField = `user_${prefix}`;
      const dateField = `datetime_${prefix}`;

      const userVal = numValue !== null ? username : null;
      const dateVal = numValue !== null ? new Date().toISOString() : null;

      // Update in D1 SQLite
      await env.DB.prepare(
        `UPDATE products SET ${field} = ?, ${userField} = ?, ${dateField} = ? WHERE productNo = ?`
      ).bind(numValue, userVal, dateVal, productNo).run();

      // Retrieve updated product
      const p = await env.DB.prepare("SELECT * FROM products WHERE productNo = ?").bind(productNo).first();
      const updatedProduct = {
        ...p,
        productNo: Number(p.productNo),
        systemQty: Number(p.systemQty),
        averagePrice: Number(p.averagePrice),
        totalAmount: Number(p.totalAmount),
        count_l1: p.count_l1 === null ? null : Number(p.count_l1),
        count_a1: p.count_a1 === null ? null : Number(p.count_a1),
        count_l2: p.count_l2 === null ? null : Number(p.count_l2),
        count_a2: p.count_a2 === null ? null : Number(p.count_a2),
      };

      const actionText = numValue !== null
        ? `นับสินค้า SKU ${product.productCode} (${field}) ได้ ${numValue} ${product.unit}`
        : `ยกเลิกการนับสินค้า SKU ${product.productCode} (${field})`;

      // Log action
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
      ).bind(username, actionText, logTime).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: actionText, timestamp: logTime };

      // Broadcast version trigger
      await bumpSyncVersion(env);

      return resJson({ success: true, product: updatedProduct, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/settings/update
    // ----------------------------------------------------
    if (path === "/api/settings/update" && method === "POST") {
      const { settings, username } = await request.json();
      if (!settings || !username) {
        return resJson({ error: "Missing settings or username" }, 400);
      }

      // Ensure keys exist in settings
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('activeRound', '1')").run();
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('round1Locked', 'false')").run();
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('round2Locked', 'true')").run();

      // Update settings in D1
      if (settings.activeRound !== undefined) {
        await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'activeRound'").bind(String(settings.activeRound)).run();
      }
      if (settings.round1Locked !== undefined) {
        await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'round1Locked'").bind(String(settings.round1Locked)).run();
      }
      if (settings.round2Locked !== undefined) {
        await env.DB.prepare("UPDATE settings SET value = ? WHERE key = 'round2Locked'").bind(String(settings.round2Locked)).run();
      }

      const logText = `อัปเดตการตั้งค่าระบบ: Active Round = ${settings.activeRound}, R1 Locked = ${settings.round1Locked}, R2 Locked = ${settings.round2Locked}`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
      ).bind(username, logText, logTime).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

      await bumpSyncVersion(env);

      return resJson({ success: true, settings, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/import
    // ----------------------------------------------------
    if (path === "/api/import" && method === "POST") {
      const { products, username } = await request.json();
      if (!products || !Array.isArray(products) || !username) {
        return resJson({ error: "Invalid product list or missing username" }, 400);
      }

      // Filter out empty rows
      const validProducts = products.filter(p => {
        const hasCode = p.productCode || p['Product Code'] || p['SKU'] || p['รหัสสินค้า'] || p['รหัส'];
        const hasName = p.productName || p['Product Name'] || p['ชื่อสินค้า'] || p['รายการสินค้า'] || p['ชื่อ'];
        return hasCode || hasName;
      });

      // Clean products table
      await env.DB.prepare("DELETE FROM products").run();

      // Helper functions for safe type conversion and column name fallback
      const getNum = (obj, keys, defaultVal = 0) => {
        for (const key of keys) {
          if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== "") {
            const val = Number(obj[key]);
            if (!isNaN(val)) return val;
          }
        }
        return defaultVal;
      };

      const getStr = (obj, keys, defaultVal = "") => {
        for (const key of keys) {
          if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== "") {
            return String(obj[key]).trim();
          }
        }
        return defaultVal;
      };

      // Insert products in batch statements
      const stmts = validProducts.map((p, index) => {
        const sysQty = getNum(p, ['systemQty', 'System Qty', 'จำนวนระบบ', 'จำนวนตามระบบ', 'Qty', 'จำนวน'], 0);
        const avgPrice = getNum(p, ['averagePrice', 'Average Price', 'ราคาเฉลี่ย', 'ราคา', 'Price'], 0);
        const totalVal = getNum(p, ['totalAmount', 'Total Amount', 'ราคารวม', 'มูลค่ารวม', 'Amount'], sysQty * avgPrice);
        
        const code = getStr(p, ['productCode', 'Product Code', 'SKU', 'รหัสสินค้า', 'รหัส'], `SKU-${1000 + index}`);
        const name = getStr(p, ['productName', 'Product Name', 'ชื่อสินค้า', 'รายการสินค้า', 'ชื่อ'], 'Unknown Product');
        const loc = getStr(p, ['location', 'Location', 'สถานที่จัดเก็บ', 'สถานที่เก็บ', 'ชั้นวาง'], 'Zone-General');
        const unitVal = getStr(p, ['unit', 'Unit', 'หน่วย', 'หน่วยนับ'], 'Pcs');

        return env.DB.prepare(
          `INSERT INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount) 
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).bind(code, name, loc, sysQty, unitVal, avgPrice, totalVal);
      });

      // Execute batch insert in Cloudflare D1
      await env.DB.batch(stmts);

      // Reset settings
      await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = 'activeRound'").run();
      await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = 'round1Locked'").run();
      await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = 'round2Locked'").run();

      const logText = `นำเข้าสินค้าใหม่จำนวน ${validProducts.length} รายการ จาก Excel`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
      ).bind(username, logText, logTime).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

      await bumpSyncVersion(env);

      return resJson({ success: true, count: validProducts.length, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/reset
    // ----------------------------------------------------
    if (path === "/api/reset" && method === "POST") {
      const { username, clearCountsOnly } = await request.json();
      if (!username) {
        return resJson({ error: "Missing username" }, 400);
      }

      if (clearCountsOnly) {
        await env.DB.prepare(
          `UPDATE products SET 
           count_l1 = NULL, user_l1 = NULL, datetime_l1 = NULL,
           count_a1 = NULL, user_a1 = NULL, datetime_a1 = NULL,
           count_l2 = NULL, user_l2 = NULL, datetime_l2 = NULL,
           count_a2 = NULL, user_a2 = NULL, datetime_a2 = NULL`
        ).run();

        // Reset Settings
        await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = 'activeRound'").run();
        await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = 'round1Locked'").run();
        await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = 'round2Locked'").run();

        const logText = "ล้างข้อมูลจำนวนการนับสต๊อกทั้งหมด";
        const logTime = new Date().toISOString();
        const logRes = await env.DB.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
        ).bind(username, logText, logTime).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

        await bumpSyncVersion(env);
        return resJson({ success: true, log: returnLog });
      } else {
        // Complete Database Reset (Drop and restore sample data)
        await env.DB.prepare("DELETE FROM products").run();
        await env.DB.prepare("DELETE FROM users").run();
        await env.DB.prepare("DELETE FROM logs").run();

        // Re-insert settings
        await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = 'activeRound'").run();
        await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = 'round1Locked'").run();
        await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = 'round2Locked'").run();

        // Re-insert users
        await env.DB.prepare("INSERT INTO users (username, role, pin) VALUES ('admin', 'admin', '1234')").run();
        await env.DB.prepare("INSERT INTO users (username, role, pin) VALUES ('somchai', 'user', '1234')").run();
        await env.DB.prepare("INSERT INTO users (username, role, pin) VALUES ('kim', 'user', '1234')").run();

        // Re-insert sample products
        const sampleProducts = [
          ['MED-0001', 'Paracetamol 500mg (ยาพาราเซตามอล)', 'Zone-A1', 500, 'Box', 120.00, 60000.00],
          ['MED-0002', 'Amoxicillin 500mg (ยาอะม็อกซีซิลลิน)', 'Zone-A1', 300, 'Box', 250.00, 75000.00],
          ['MED-0003', 'Chlorpheniramine 4mg (ยาแก้แพ้ CPM)', 'Zone-A2', 1000, 'Bottle', 15.00, 15000.00],
          ['MED-0004', 'Ibuprofen 400mg (ยาไอบูโพรเฟน)', 'Zone-B1', 200, 'Box', 180.00, 36000.00],
          ['MED-0005', 'ORACIN Throat Lozenges (ยาอมโอราซิน)', 'Zone-B2', 800, 'Sachet', 10.00, 8000.00],
          ['MED-0006', 'Salbutamol Inhaler (ยาพ่นขยายหลอดลม)', 'Zone-C1', 150, 'Piece', 320.00, 48000.00],
          ['MED-0007', 'Gaviscon Suspension (ยาลดกรดกาวิสคอน)', 'Zone-C1', 120, 'Box', 420.00, 50400.00]
        ];

        const stmts = sampleProducts.map(p => {
          return env.DB.prepare(
            `INSERT INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount) 
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(p[0], p[1], p[2], p[3], p[4], p[5], p[6]);
        });
        await env.DB.batch(stmts);

        const logText = "ล้างระบบและคืนค่าโรงงานข้อมูลตัวอย่าง";
        const logTime = new Date().toISOString();
        const logRes = await env.DB.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
        ).bind(username, logText, logTime).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

        await bumpSyncVersion(env);
        return resJson({ success: true, log: returnLog });
      }
    }

    // ----------------------------------------------------
    // API POST /api/users/save
    // ----------------------------------------------------
    if (path === "/api/users/save" && method === "POST") {
      const { id, username, role, pin, adminUsername } = await request.json();
      if (!username || !role || !adminUsername) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      if (!pin || String(pin).trim() === "") {
        return resJson({ error: "กรุณาระบุรหัสผ่าน" }, 400);
      }

      const lowercaseUsername = username.trim().toLowerCase();
      
      // Check duplicate
      const duplicate = await env.DB.prepare(
        "SELECT * FROM users WHERE LOWER(username) = ? AND id != ?"
      ).bind(lowercaseUsername, id ? Number(id) : -1).first();

      if (duplicate) {
        return resJson({ error: "ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว" }, 400);
      }

      let actionText = "";
      let savedUser;
      const pinVal = String(pin).trim();

      if (id) {
        // Edit User
        const userExists = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(Number(id)).first();
        if (!userExists) {
          return resJson({ error: "ไม่พบผู้ใช้งานนี้" }, 404);
        }

        await env.DB.prepare(
          "UPDATE users SET username = ?, role = ?, pin = ? WHERE id = ?"
        ).bind(username.trim(), role, pinVal, Number(id)).run();

        savedUser = { id: Number(id), username: username.trim(), role, pin: pinVal };
        actionText = `แก้ไขข้อมูลผู้ใช้งาน: ${username} (Role: ${role})`;
      } else {
        // Add User
        const insertRes = await env.DB.prepare(
          "INSERT INTO users (username, role, pin) VALUES (?, ?, ?) RETURNING *"
        ).bind(username.trim(), role, pinVal).first();

        savedUser = {
          ...insertRes,
          id: Number(insertRes.id)
        };
        actionText = `เพิ่มผู้ใช้งานใหม่: ${username} (Role: ${role})`;
      }

      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
      ).bind(adminUsername, actionText, logTime).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: actionText, timestamp: logTime };

      await bumpSyncVersion(env);
      return resJson({ success: true, user: savedUser, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/users/delete
    // ----------------------------------------------------
    if (path === "/api/users/delete" && method === "POST") {
      const { id, adminUsername } = await request.json();
      if (!id || !adminUsername) {
        return resJson({ error: "Missing id or adminUsername" }, 400);
      }

      const deletedUser = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(Number(id)).first();
      if (!deletedUser) {
        return resJson({ error: "ไม่พบผู้ใช้งานนี้" }, 404);
      }

      // Prevent deleting last admin
      if (deletedUser.role === 'admin') {
        const adminRes = await env.DB.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").first();
        if (adminRes.count <= 1) {
          return resJson({ error: "ไม่สามารถลบ Admin คนสุดท้ายของระบบได้" }, 400);
        }
      }

      await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(Number(id)).run();

      const logText = `ลบผู้ใช้งาน: ${deletedUser.username}`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
      ).bind(adminUsername, logText, logTime).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

      await bumpSyncVersion(env);
      return resJson({ success: true, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/monthly/save
    // ----------------------------------------------------
    if (path === "/api/monthly/save" && method === "POST") {
      const { id, plate, owner, company, expMonth, isExecutive, adminUsername } = await request.json();
      if (!plate || !owner || !company || !expMonth || adminUsername === undefined) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      const lowercasePlate = plate.trim().toLowerCase();
      const duplicate = await env.DB.prepare(
        "SELECT * FROM monthly_vehicles WHERE LOWER(plate) = ? AND id != ?"
      ).bind(lowercasePlate, id ? Number(id) : -1).first();

      if (duplicate) {
        return resJson({ error: "ทะเบียนรถนี้ได้รับการลงทะเบียนรายเดือนไว้ในระบบแล้ว" }, 400);
      }

      let actionText = "";
      let vehicle;
      const isExecVal = isExecutive ? 1 : 0;

      if (id) {
        const exists = await env.DB.prepare("SELECT * FROM monthly_vehicles WHERE id = ?").bind(Number(id)).first();
        if (!exists) {
          return resJson({ error: "ไม่พบข้อมูลสมาชิกรายเดือนนี้" }, 404);
        }

        await env.DB.prepare(
          "UPDATE monthly_vehicles SET plate = ?, owner = ?, company = ?, expMonth = ?, isExecutive = ? WHERE id = ?"
        ).bind(plate.trim(), owner.trim(), company.trim(), expMonth, isExecVal, Number(id)).run();

        vehicle = { id: Number(id), plate: plate.trim(), owner: owner.trim(), company: company.trim(), expMonth, isExecutive: !!isExecutive };
        actionText = `แก้ไขข้อมูลสิทธิ์สมาชิกรายเดือน: ${plate} (เจ้าของ: ${owner})`;
      } else {
        const insertRes = await env.DB.prepare(
          "INSERT INTO monthly_vehicles (plate, owner, company, expMonth, isExecutive) VALUES (?, ?, ?, ?, ?) RETURNING *"
        ).bind(plate.trim(), owner.trim(), company.trim(), expMonth, isExecVal).first();

        vehicle = {
          ...insertRes,
          id: Number(insertRes.id),
          isExecutive: insertRes.isExecutive === 1
        };
        actionText = `ลงทะเบียนสมาชิกรายเดือนใหม่: ${plate} (เจ้าของ: ${owner})`;
      }

      const logTime = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
      ).bind(adminUsername, actionText, logTime).run();

      await bumpSyncVersion(env);
      return resJson({ success: true, vehicle });
    }

    // ----------------------------------------------------
    // API POST /api/monthly/delete
    // ----------------------------------------------------
    if (path === "/api/monthly/delete" && method === "POST") {
      const { id, adminUsername } = await request.json();
      if (!id || adminUsername === undefined) {
        return resJson({ error: "Missing id or adminUsername" }, 400);
      }

      const deleted = await env.DB.prepare("SELECT * FROM monthly_vehicles WHERE id = ?").bind(Number(id)).first();
      if (!deleted) {
        return resJson({ error: "ไม่พบข้อมูลสมาชิกรายเดือนนี้" }, 404);
      }

      await env.DB.prepare("DELETE FROM monthly_vehicles WHERE id = ?").bind(Number(id)).run();

      const logText = `ลบสิทธิ์สมาชิกรายเดือน: ${deleted.plate} (เจ้าของ: ${deleted.owner})`;
      const logTime = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
      ).bind(adminUsername, logText, logTime).run();

      await bumpSyncVersion(env);
      return resJson({ success: true });
    }

    // ----------------------------------------------------
    // API POST /api/parking/save
    // ----------------------------------------------------
    if (path === "/api/parking/save" && method === "POST") {
      const { id, plate, timeIn, timeOut, createdBy, updatedBy, status, amount, coupons } = await request.json();
      if (!plate || !timeIn || !status || createdBy === undefined) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      let actionText = "";
      let logRecord;

      if (id) {
        const exists = await env.DB.prepare("SELECT * FROM parking_logs WHERE id = ?").bind(Number(id)).first();
        if (!exists) {
          return resJson({ error: "ไม่พบข้อมูลรายการจอดรถนี้" }, 404);
        }

        const outVal = timeOut || null;
        const amtVal = Number(amount || 0);
        const cpVal = Number(coupons || 0);
        const upUser = updatedBy || null;
        const upTime = updatedBy ? new Date().toISOString() : null;

        await env.DB.prepare(
          `UPDATE parking_logs SET plate = ?, timeIn = ?, timeOut = ?, status = ?, amount = ?, coupons = ?, updatedBy = ?, updatedAt = ? WHERE id = ?`
        ).bind(plate.trim(), timeIn, outVal, status, amtVal, cpVal, upUser, upTime, Number(id)).run();

        logRecord = { id: Number(id), plate: plate.trim(), timeIn, timeOut: outVal, status, amount: amtVal, coupons: cpVal, createdBy: exists.createdBy, createdAt: exists.createdAt, updatedBy: upUser, updatedAt: upTime };
        actionText = status === 'checked_out'
          ? `บันทึกรถออก: ${plate} (ยอดชำระ: ฿${amount})`
          : `แก้ไขประวัติจอดรถ: ${plate}`;
      } else {
        const insTime = new Date().toISOString();
        const amtVal = Number(amount || 0);
        const cpVal = Number(coupons || 0);
        
        const insertRes = await env.DB.prepare(
          `INSERT INTO parking_logs (plate, timeIn, timeOut, createdBy, createdAt, status, amount, coupons) 
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?) RETURNING *`
        ).bind(plate.trim(), timeIn, createdBy, insTime, status, amtVal, cpVal).first();

        logRecord = {
          ...insertRes,
          id: Number(insertRes.id)
        };
        actionText = `บันทึกรถเข้า: ${plate}`;
      }

      const logTime = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
      ).bind(updatedBy || createdBy, actionText, logTime).run();

      await bumpSyncVersion(env);
      return resJson({ success: true, logRecord });
    }

    // ----------------------------------------------------
    // API POST /api/parking/delete
    // ----------------------------------------------------
    if (path === "/api/parking/delete" && method === "POST") {
      const { id, adminUsername } = await request.json();
      if (!id || adminUsername === undefined) {
        return resJson({ error: "Missing id or adminUsername" }, 400);
      }

      const deleted = await env.DB.prepare("SELECT * FROM parking_logs WHERE id = ?").bind(Number(id)).first();
      if (!deleted) {
        return resJson({ error: "ไม่พบข้อมูลรายการจอดรถนี้" }, 404);
      }

      await env.DB.prepare("DELETE FROM parking_logs WHERE id = ?").bind(Number(id)).run();

      const logText = `ลบรายการจอดรถ: ${deleted.plate}`;
      const logTime = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
      ).bind(adminUsername, logText, logTime).run();

      await bumpSyncVersion(env);
      return resJson({ success: true });
    }

    // ----------------------------------------------------
    // API GET /api/updates (Short Polling Sync Endpoint)
    // ----------------------------------------------------
    if (path === "/api/updates" && method === "GET") {
      // Returns the current DB sync version
      const syncVal = await env.DB.prepare("SELECT value FROM settings WHERE key = 'syncVersion'").first();
      const version = syncVal ? Number(syncVal.value || 0) : 0;
      return resJson({ version });
    }

    // ----------------------------------------------------
    // TRRP Carpark Endpoints
    // ----------------------------------------------------
    if (path.startsWith("/api/carpark/")) {
      let targetDb = env.CARPARK_DB;
      let usingFallback = false;
      if (!targetDb) {
        targetDb = env.DB;
        usingFallback = true;
      }

      const addWarning = (obj) => {
        if (usingFallback) {
          obj.warning = "CARPARK_DB binding is missing, falling back to DB.";
        }
        return obj;
      };

      // GET /api/carpark/data
      if (path === "/api/carpark/data" && method === "GET") {
        // 1. Fetch Users
        const usersRes = await targetDb.prepare("SELECT * FROM users ORDER BY id ASC").all();
        const users = usersRes.results.map(u => ({
          ...u,
          id: Number(u.id)
        }));
        
        // 2. Fetch Settings
        const settingsRes = await targetDb.prepare("SELECT * FROM settings").all();
        const settings = {};
        settingsRes.results.forEach(s => {
          if (s.key === "syncVersion") settings.syncVersion = Number(s.value);
        });

        // 3. Fetch Logs
        const logsRes = await targetDb.prepare("SELECT * FROM logs ORDER BY id DESC LIMIT 100").all();
        const logs = logsRes.results.map(l => ({
          ...l,
          id: Number(l.id)
        }));

        // 4. Fetch Monthly Vehicles
        const monthlyRes = await targetDb.prepare("SELECT * FROM monthly_vehicles ORDER BY id ASC").all();
        const monthlyVehicles = monthlyRes.results.map(m => ({
          ...m,
          id: Number(m.id),
          isExecutive: m.isExecutive === 1 || m.isExecutive === true
        }));

        // 5. Fetch Parking Logs
        const parkingRes = await targetDb.prepare("SELECT * FROM parking_logs ORDER BY id ASC").all();
        const parkingLogs = parkingRes.results.map(l => ({
          ...l,
          id: Number(l.id),
          amount: Number(l.amount || 0),
          coupons: Number(l.coupons || 0)
        }));

        return resJson(addWarning({
          users,
          settings,
          logs: logs.reverse(),
          monthlyVehicles,
          parkingLogs
        }));
      }

      // POST /api/carpark/users/save
      if (path === "/api/carpark/users/save" && method === "POST") {
        const { id, username, role, pin, adminUsername } = await request.json();
        if (!username || !role || !adminUsername) {
          return resJson({ error: "Missing required fields" }, 400);
        }

        if (!pin || String(pin).trim() === "") {
          return resJson({ error: "กรุณาระบุรหัสผ่าน" }, 400);
        }

        const lowercaseUsername = username.trim().toLowerCase();
        
        // Check duplicate
        const duplicate = await targetDb.prepare(
          "SELECT * FROM users WHERE LOWER(username) = ? AND id != ?"
        ).bind(lowercaseUsername, id ? Number(id) : -1).first();

        if (duplicate) {
          return resJson({ error: "ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว" }, 400);
        }

        let actionText = "";
        let savedUser;
        const pinVal = String(pin).trim();

        if (id) {
          // Edit User
          const userExists = await targetDb.prepare("SELECT * FROM users WHERE id = ?").bind(Number(id)).first();
          if (!userExists) {
            return resJson({ error: "ไม่พบผู้ใช้งานนี้" }, 404);
          }

          await targetDb.prepare(
            "UPDATE users SET username = ?, role = ?, pin = ? WHERE id = ?"
          ).bind(username.trim(), role, pinVal, Number(id)).run();

          savedUser = { id: Number(id), username: username.trim(), role, pin: pinVal };
          actionText = `แก้ไขข้อมูลผู้ใช้งาน: ${username} (Role: ${role})`;
        } else {
          // Add User
          const insertRes = await targetDb.prepare(
            "INSERT INTO users (username, role, pin) VALUES (?, ?, ?) RETURNING *"
          ).bind(username.trim(), role, pinVal).first();

          savedUser = {
            ...insertRes,
            id: Number(insertRes.id)
          };
          actionText = `เพิ่มผู้ใช้งานใหม่: ${username} (Role: ${role})`;
        }

        const logTime = new Date().toISOString();
        const logRes = await targetDb.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
        ).bind(adminUsername, actionText, logTime).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: actionText, timestamp: logTime };

        await bumpCarparkSyncVersionD1(targetDb);
        return resJson(addWarning({ success: true, user: savedUser, log: returnLog }));
      }

      // POST /api/carpark/users/delete
      if (path === "/api/carpark/users/delete" && method === "POST") {
        const { id, adminUsername } = await request.json();
        if (!id || !adminUsername) {
          return resJson({ error: "Missing id or adminUsername" }, 400);
        }

        const deletedUser = await targetDb.prepare("SELECT * FROM users WHERE id = ?").bind(Number(id)).first();
        if (!deletedUser) {
          return resJson({ error: "ไม่พบผู้ใช้งานนี้" }, 404);
        }

        // Prevent deleting last admin
        if (deletedUser.role === 'admin') {
          const adminRes = await targetDb.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").first();
          if (adminRes.count <= 1) {
            return resJson({ error: "ไม่สามารถลบ Admin คนสุดท้ายของระบบได้" }, 400);
          }
        }

        await targetDb.prepare("DELETE FROM users WHERE id = ?").bind(Number(id)).run();

        const logText = `ลบผู้ใช้งาน: ${deletedUser.username}`;
        const logTime = new Date().toISOString();
        const logRes = await targetDb.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?) RETURNING *"
        ).bind(adminUsername, logText, logTime).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

        await bumpCarparkSyncVersionD1(targetDb);
        return resJson(addWarning({ success: true, log: returnLog }));
      }

      // POST /api/carpark/monthly/save
      if (path === "/api/carpark/monthly/save" && method === "POST") {
        const { id, plate, owner, company, expMonth, isExecutive, adminUsername } = await request.json();
        if (!plate || !owner || !company || !expMonth || adminUsername === undefined) {
          return resJson({ error: "Missing required fields" }, 400);
        }

        const lowercasePlate = plate.trim().toLowerCase();
        const duplicate = await targetDb.prepare(
          "SELECT * FROM monthly_vehicles WHERE LOWER(plate) = ? AND id != ?"
        ).bind(lowercasePlate, id ? Number(id) : -1).first();

        if (duplicate) {
          return resJson({ error: "ทะเบียนรถนี้ได้รับการลงทะเบียนรายเดือนไว้ในระบบแล้ว" }, 400);
        }

        let actionText = "";
        let vehicle;
        const isExecVal = isExecutive ? 1 : 0;

        if (id) {
          const exists = await targetDb.prepare("SELECT * FROM monthly_vehicles WHERE id = ?").bind(Number(id)).first();
          if (!exists) {
            return resJson({ error: "ไม่พบข้อมูลสมาชิกรายเดือนนี้" }, 404);
          }

          await targetDb.prepare(
            "UPDATE monthly_vehicles SET plate = ?, owner = ?, company = ?, expMonth = ?, isExecutive = ? WHERE id = ?"
          ).bind(plate.trim(), owner.trim(), company.trim(), expMonth, isExecVal, Number(id)).run();

          vehicle = { id: Number(id), plate: plate.trim(), owner: owner.trim(), company: company.trim(), expMonth, isExecutive: !!isExecutive };
          actionText = `แก้ไขข้อมูลสิทธิ์สมาชิกรายเดือน: ${plate} (เจ้าของ: ${owner})`;
        } else {
          const insertRes = await targetDb.prepare(
            "INSERT INTO monthly_vehicles (plate, owner, company, expMonth, isExecutive) VALUES (?, ?, ?, ?, ?) RETURNING *"
          ).bind(plate.trim(), owner.trim(), company.trim(), expMonth, isExecVal).first();

          vehicle = {
            ...insertRes,
            id: Number(insertRes.id),
            isExecutive: insertRes.isExecutive === 1
          };
          actionText = `ลงทะเบียนสมาชิกรายเดือนใหม่: ${plate} (เจ้าของ: ${owner})`;
        }

        const logTime = new Date().toISOString();
        await targetDb.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
        ).bind(adminUsername, actionText, logTime).run();

        await bumpCarparkSyncVersionD1(targetDb);
        return resJson(addWarning({ success: true, vehicle }));
      }

      // POST /api/carpark/monthly/delete
      if (path === "/api/carpark/monthly/delete" && method === "POST") {
        const { id, adminUsername } = await request.json();
        if (!id || adminUsername === undefined) {
          return resJson({ error: "Missing id or adminUsername" }, 400);
        }

        const deleted = await targetDb.prepare("SELECT * FROM monthly_vehicles WHERE id = ?").bind(Number(id)).first();
        if (!deleted) {
          return resJson({ error: "ไม่พบข้อมูลสมาชิกรายเดือนนี้" }, 404);
        }

        await targetDb.prepare("DELETE FROM monthly_vehicles WHERE id = ?").bind(Number(id)).run();

        const logText = `ลบสิทธิ์สมาชิกรายเดือน: ${deleted.plate} (เจ้าของ: ${deleted.owner})`;
        const logTime = new Date().toISOString();
        await targetDb.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
        ).bind(adminUsername, logText, logTime).run();

        await bumpCarparkSyncVersionD1(targetDb);
        return resJson(addWarning({ success: true }));
      }

      // POST /api/carpark/parking/save
      if (path === "/api/carpark/parking/save" && method === "POST") {
        const { id, plate, timeIn, timeOut, createdBy, updatedBy, status, amount, coupons } = await request.json();
        if (!plate || !timeIn || !status || createdBy === undefined) {
          return resJson({ error: "Missing required fields" }, 400);
        }

        let actionText = "";
        let logRecord;

        if (id) {
          const exists = await targetDb.prepare("SELECT * FROM parking_logs WHERE id = ?").bind(Number(id)).first();
          if (!exists) {
            return resJson({ error: "ไม่พบข้อมูลรายการจอดรถนี้" }, 404);
          }

          const outVal = timeOut || null;
          const amtVal = Number(amount || 0);
          const cpVal = Number(coupons || 0);
          const upUser = updatedBy || null;
          const upTime = updatedBy ? new Date().toISOString() : null;

          await targetDb.prepare(
            `UPDATE parking_logs SET plate = ?, timeIn = ?, timeOut = ?, status = ?, amount = ?, coupons = ?, updatedBy = ?, updatedAt = ? WHERE id = ?`
          ).bind(plate.trim(), timeIn, outVal, status, amtVal, cpVal, upUser, upTime, Number(id)).run();

          logRecord = { id: Number(id), plate: plate.trim(), timeIn, timeOut: outVal, status, amount: amtVal, coupons: cpVal, createdBy: exists.createdBy, createdAt: exists.createdAt, updatedBy: upUser, updatedAt: upTime };
          actionText = status === 'checked_out'
            ? `บันทึกรถออก: ${plate} (ยอดชำระ: ฿${amount})`
            : `แก้ไขประวัติจอดรถ: ${plate}`;
        } else {
          const insTime = new Date().toISOString();
          const amtVal = Number(amount || 0);
          const cpVal = Number(coupons || 0);
          
          const insertRes = await targetDb.prepare(
            `INSERT INTO parking_logs (plate, timeIn, timeOut, createdBy, createdAt, status, amount, coupons) 
             VALUES (?, ?, NULL, ?, ?, ?, ?, ?) RETURNING *`
          ).bind(plate.trim(), timeIn, createdBy, insTime, status, amtVal, cpVal).first();

          logRecord = {
            ...insertRes,
            id: Number(insertRes.id)
          };
          actionText = `บันทึกรถเข้า: ${plate}`;
        }

        const logTime = new Date().toISOString();
        await targetDb.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
        ).bind(updatedBy || createdBy, actionText, logTime).run();

        await bumpCarparkSyncVersionD1(targetDb);
        return resJson(addWarning({ success: true, logRecord }));
      }

      // POST /api/carpark/parking/delete
      if (path === "/api/carpark/parking/delete" && method === "POST") {
        const { id, adminUsername } = await request.json();
        if (!id || adminUsername === undefined) {
          return resJson({ error: "Missing id or adminUsername" }, 400);
        }

        const deleted = await targetDb.prepare("SELECT * FROM parking_logs WHERE id = ?").bind(Number(id)).first();
        if (!deleted) {
          return resJson({ error: "ไม่พบข้อมูลรายการจอดรถนี้" }, 404);
        }

        await targetDb.prepare("DELETE FROM parking_logs WHERE id = ?").bind(Number(id)).run();

        const logText = `ลบรายการจอดรถ: ${deleted.plate}`;
        const logTime = new Date().toISOString();
        await targetDb.prepare(
          "INSERT INTO logs (username, action, timestamp) VALUES (?, ?, ?)"
        ).bind(adminUsername, logText, logTime).run();

        await bumpCarparkSyncVersionD1(targetDb);
        return resJson(addWarning({ success: true }));
      }
    }

    return resJson({ error: "Endpoint not found" }, 404);

  } catch (error) {
    return resJson({ error: error.message, stack: error.stack }, 500);
  }
}

// Helpers
async function bumpSyncVersion(env) {
  // Ensure syncVersion setting key exists
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('syncVersion', '0')").run();
  await env.DB.prepare("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'syncVersion'").run();
}

async function bumpCarparkSyncVersionD1(targetDb) {
  await targetDb.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('syncVersion', '0')").run();
  await targetDb.prepare("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'syncVersion'").run();
}
