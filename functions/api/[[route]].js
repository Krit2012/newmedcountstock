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
      const book = url.searchParams.get("book") || "CW";

      // 1. Fetch Products for this book
      const productsRes = await env.DB.prepare("SELECT * FROM products WHERE book = ? ORDER BY productNo ASC").bind(book).all();
      const products = productsRes.results.map(p => {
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
      
      // 3. Fetch Settings for this book
      const settingsRes = await env.DB.prepare("SELECT * FROM settings WHERE key LIKE ?").bind(`%_${book}`).all();
      const settings = {};
      settingsRes.results.forEach(s => {
        if (s.key === `activeRound_${book}`) settings.activeRound = Number(s.value);
        if (s.key === `round1Locked_${book}`) settings.round1Locked = s.value === "true";
        if (s.key === `round2Locked_${book}`) settings.round2Locked = s.value === "true";
      });

      // Fallback defaults if settings database is empty
      if (settings.activeRound === undefined) settings.activeRound = 1;
      if (settings.round1Locked === undefined) settings.round1Locked = false;
      if (settings.round2Locked === undefined) settings.round2Locked = true;

      // 4. Fetch Logs for this book
      const logsRes = await env.DB.prepare("SELECT * FROM logs WHERE book = ? ORDER BY id DESC LIMIT 100").bind(book).all();
      const logs = logsRes.results.map(l => ({
        ...l,
        id: Number(l.id)
      }));

      // 5. Fetch Barcodes for this book
      let barcodes = [];
      try {
        const barcodesRes = await env.DB.prepare("SELECT * FROM product_barcode WHERE book = ?").bind(book).all();
        barcodes = barcodesRes.results || [];
      } catch (err) {
        console.warn("Table product_barcode may not exist yet:", err);
      }

      return resJson({
        products,
        users,
        settings,
        logs: logs.reverse(), // Keep cron order for log feed
        barcodes
      });
    }

    // ----------------------------------------------------
    // API POST /api/products/update
    // ----------------------------------------------------
    if (path === "/api/products/update" && method === "POST") {
      const { productNo, field, value, username, book = "CW" } = await request.json();
      if (!productNo || !field || username === undefined) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      // Check if product exists
      const product = await env.DB.prepare("SELECT * FROM products WHERE productNo = ? AND book = ?").bind(productNo, book).first();
      if (!product) {
        return resJson({ error: "Product not found" }, 404);
      }

      // Validate if round is locked
      const isRound2 = field.endsWith('_l2') || field.endsWith('_a2');
      const r1Row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`round1Locked_${book}`).first();
      const r2Row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`round2Locked_${book}`).first();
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
        `UPDATE products SET ${field} = ?, ${userField} = ?, ${dateField} = ? WHERE productNo = ? AND book = ?`
      ).bind(numValue, userVal, dateVal, productNo, book).run();

      // Retrieve updated product
      const p = await env.DB.prepare("SELECT * FROM products WHERE productNo = ? AND book = ?").bind(productNo, book).first();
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
        "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(username, actionText, logTime, book).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: actionText, timestamp: logTime };

      // Broadcast version trigger
      await bumpSyncVersion(env, book);

      return resJson({ success: true, product: updatedProduct, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/products/add-excess
    // ----------------------------------------------------
    if (path === "/api/products/add-excess" && method === "POST") {
      const { productName, location, unit, countVal, username, book = "CW" } = await request.json();
      if (!productName || !location || !unit || countVal === undefined || !username) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      // Check active round lock
      const rActive = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`activeRound_${book}`).first();
      const activeRound = rActive ? Number(rActive.value) : 1;
      const lockKey = activeRound === 1 ? `round1Locked_${book}` : `round2Locked_${book}`;
      const lockRow = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(lockKey).first();
      const isLocked = lockRow ? lockRow.value === "true" : (activeRound === 1 ? false : true);

      if (isLocked) {
        return resJson({ error: `รอบการนับที่ ${activeRound} ถูกล็อกแล้ว` }, 403);
      }

      const productCode = `EXCESS-${Date.now()}`;
      const targetField = activeRound === 1 ? 'count_a1' : 'count_a2';
      const userField = activeRound === 1 ? 'user_a1' : 'user_a2';
      const dateField = activeRound === 1 ? 'datetime_a1' : 'datetime_a2';
      const nowStr = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount, book, ${targetField}, ${userField}, ${dateField})
         VALUES (?, ?, ?, 0, ?, 0, 0, ?, ?, ?, ?)`
      ).bind(productCode, productName, location, unit, book, Number(countVal), username, nowStr).run();

      const actionText = `บันทึกสินค้าเกินชื่อ "${productName}" (SKU: ${productCode}) ที่ Location ${location} จำนวน ${countVal} ${unit}`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(username, actionText, logTime, book).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: actionText, timestamp: logTime };

      await bumpSyncVersion(env, book);
      return resJson({ success: true, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/products/bulk-update
    // ----------------------------------------------------
    if (path === "/api/products/bulk-update" && method === "POST") {
      const { updates, username, book = "CW" } = await request.json();
      if (!updates || !Array.isArray(updates) || !username) {
        return resJson({ error: "Missing required fields" }, 400);
      }

      const r1Row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`round1Locked_${book}`).first();
      const r2Row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`round2Locked_${book}`).first();
      const round1LockedVal = r1Row ? r1Row.value : "false";
      const round2LockedVal = r2Row ? r2Row.value : "true";

      const stmts = [];
      const logDetails = [];

      for (const update of updates) {
        const { productNo, field, value } = update;
        const isRound2 = field.endsWith('_l2') || field.endsWith('_a2');
        if (isRound2 && round2LockedVal === "true") continue;
        if (!isRound2 && round1LockedVal === "true") continue;

        const numValue = value === "" || value === null ? null : Number(value);
        const prefix = field.substring(6);
        const userField = `user_${prefix}`;
        const dateField = `datetime_${prefix}`;

        const userVal = numValue !== null ? username : null;
        const dateVal = numValue !== null ? new Date().toISOString() : null;

        stmts.push(
          env.DB.prepare(
            `UPDATE products SET ${field} = ?, ${userField} = ?, ${dateField} = ? WHERE productNo = ? AND book = ?`
          ).bind(numValue, userVal, dateVal, productNo, book)
        );

        logDetails.push(`No ${productNo} (${field}) = ${numValue !== null ? numValue : 'ยกเลิก'}`);
      }

      if (stmts.length > 0) {
        await env.DB.batch(stmts);

        const actionText = `บันทึกข้อมูลการนับสต๊อกแบบกลุ่ม ${stmts.length} รายการ: ` + logDetails.slice(0, 5).join(', ') + (logDetails.length > 5 ? '...' : '');
        const logTime = new Date().toISOString();
        const logRes = await env.DB.prepare(
          "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
        ).bind(username, actionText, logTime, book).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: actionText, timestamp: logTime };

        await bumpSyncVersion(env, book);
        return resJson({ success: true, count: stmts.length, log: returnLog });
      }

      return resJson({ success: true, count: 0 });
    }

    // ----------------------------------------------------
    // API POST /api/settings/update
    // ----------------------------------------------------
    if (path === "/api/settings/update" && method === "POST") {
      const { settings, username, book = "CW" } = await request.json();
      if (!settings || !username) {
        return resJson({ error: "Missing settings or username" }, 400);
      }

      // Ensure keys exist in settings
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").bind(`activeRound_${book}`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'false')").bind(`round1Locked_${book}`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'true')").bind(`round2Locked_${book}`).run();

      // Update settings in D1
      if (settings.activeRound !== undefined) {
        await env.DB.prepare("UPDATE settings SET value = ? WHERE key = ?").bind(String(settings.activeRound), `activeRound_${book}`).run();
      }
      if (settings.round1Locked !== undefined) {
        await env.DB.prepare("UPDATE settings SET value = ? WHERE key = ?").bind(String(settings.round1Locked), `round1Locked_${book}`).run();
      }
      if (settings.round2Locked !== undefined) {
        await env.DB.prepare("UPDATE settings SET value = ? WHERE key = ?").bind(String(settings.round2Locked), `round2Locked_${book}`).run();
      }

      const logText = `อัปเดตการตั้งค่าระบบ: Active Round = ${settings.activeRound}, R1 Locked = ${settings.round1Locked}, R2 Locked = ${settings.round2Locked}`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(username, logText, logTime, book).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

      await bumpSyncVersion(env, book);

      const settingsObj = {
        activeRound: Number(settings.activeRound),
        round1Locked: settings.round1Locked === true || settings.round1Locked === "true",
        round2Locked: settings.round2Locked === true || settings.round2Locked === "true"
      };

      return resJson({ success: true, settings: settingsObj, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/import
    // ----------------------------------------------------
    if (path === "/api/import" && method === "POST") {
      const { products, username, book = "CW" } = await request.json();
      if (!products || !Array.isArray(products) || !username) {
        return resJson({ error: "Invalid product list or missing username" }, 400);
      }

      // Filter out empty rows
      const validProducts = products.filter(p => {
        const hasCode = p.productCode || p['Product Code'] || p['SKU'] || p['รหัสสินค้า'] || p['รหัส'];
        const hasName = p.productName || p['Product Name'] || p['ชื่อสินค้า'] || p['รายการสินค้า'] || p['ชื่อ'];
        return hasCode || hasName;
      });

      // Clean products table for this book
      await env.DB.prepare("DELETE FROM products WHERE book = ?").bind(book).run();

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

      // Excel: =LEFT(TEXTAFTER(TRIM(name)," "),1) — first char of the word after first space.
      // Robust to multiple/leading spaces (split on any whitespace run).
      const deriveLocation = (name) => {
        const parts = String(name || "").trim().split(/\s+/);
        if (parts.length < 2 || !parts[1]) return "Zone-General";
        return parts[1].charAt(0) || "Zone-General";
      };

      // Insert products in batch statements
      const stmts = validProducts.map((p, index) => {
        const sysQty = getNum(p, ['systemQty', 'System Qty', 'จำนวนระบบ', 'จำนวนตามระบบ', 'Qty', 'จำนวน'], 0);
        const avgPrice = getNum(p, ['averagePrice', 'Average Price', 'ราคาเฉลี่ย', 'ราคา', 'Price'], 0);
        const totalVal = getNum(p, ['totalAmount', 'Total Amount', 'ราคารวม', 'มูลค่ารวม', 'Amount'], sysQty * avgPrice);
        
        const code = getStr(p, ['productCode', 'Product Code', 'SKU', 'รหัสสินค้า', 'รหัส'], `SKU-${1000 + index}`);
        const name = getStr(p, ['productName', 'Product Name', 'ชื่อสินค้า', 'รายการสินค้า', 'ชื่อ'], 'Unknown Product');
        // Location: CW -> use Excel "location" column as-is. CD (and others) -> derive from name.
        // Derived: =LEFT(TEXTAFTER(TRIM(name)," "),1) — text after first space, first char.
        const loc = book === "CW"
          ? getStr(p, ['location', 'Location', 'ที่จัดเก็บ', 'ตำแหน่ง', 'โลเคชั่น'], "Zone-General")
          : deriveLocation(name);
        const unitVal = getStr(p, ['unit', 'Unit', 'หน่วย', 'หน่วยนับ'], 'Pcs');

        return env.DB.prepare(
          `INSERT INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount, book) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(code, name, loc, sysQty, unitVal, avgPrice, totalVal, book);
      });

      // Execute batch insert in Cloudflare D1
      await env.DB.batch(stmts);

      // Reset settings for this book
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").bind(`activeRound_${book}`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'false')").bind(`round1Locked_${book}`).run();
      await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'true')").bind(`round2Locked_${book}`).run();
      await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = ?").bind(`activeRound_${book}`).run();
      await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = ?").bind(`round1Locked_${book}`).run();
      await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = ?").bind(`round2Locked_${book}`).run();

      const logText = `นำเข้าสินค้าใหม่จำนวน ${validProducts.length} รายการ จาก Excel`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(username, logText, logTime, book).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

      await bumpSyncVersion(env, book);

      return resJson({ success: true, count: validProducts.length, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/barcodes/import
    // ----------------------------------------------------
    if (path === "/api/barcodes/import" && method === "POST") {
      const { barcodes, username, book = "CW" } = await request.json();
      if (!barcodes || !Array.isArray(barcodes) || !username) {
        return resJson({ error: "Invalid barcode list or missing username" }, 400);
      }

      // Filter and clean rows
      const validBarcodes = barcodes.map(b => {
        const getStr = (obj, keys) => {
          for (const key of keys) {
            if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== "") {
              return String(obj[key]).trim();
            }
          }
          return "";
        };

        return {
          productCode: getStr(b, ['productCode', 'SKU Code', 'skuCode', 'SKU', 'รหัสสินค้า', 'รหัส']),
          barcode: getStr(b, ['barcode', 'Barcode', 'บาร์โค้ด'])
        };
      }).filter(b => b.productCode !== "" && b.barcode !== "");

      // Clean product_barcode table for this book
      await env.DB.prepare("DELETE FROM product_barcode WHERE book = ?").bind(book).run();

      if (validBarcodes.length > 0) {
        // Insert product_barcode in batch statements
        const stmts = validBarcodes.map(b => {
          return env.DB.prepare(
            `INSERT OR IGNORE INTO product_barcode (productCode, barcode, book) VALUES (?, ?, ?)`
          ).bind(b.productCode, b.barcode, book);
        });

        // Execute batch insert in Cloudflare D1
        await env.DB.batch(stmts);
      }

      const logText = `นำเข้าข้อมูลบาร์โค้ดใหม่จำนวน ${validBarcodes.length} รายการ จาก Excel`;
      const logTime = new Date().toISOString();
      const logRes = await env.DB.prepare(
        "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
      ).bind(username, logText, logTime, book).first();
      const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

      await bumpSyncVersion(env, book);

      return resJson({ success: true, count: validBarcodes.length, log: returnLog });
    }

    // ----------------------------------------------------
    // API POST /api/reset
    // ----------------------------------------------------
    if (path === "/api/reset" && method === "POST") {
      const { username, clearCountsOnly, clearAllProducts, book = "CW" } = await request.json();
      if (!username) {
        return resJson({ error: "Missing username" }, 400);
      }

      if (clearAllProducts) {
        // Delete every product (and its barcodes) for this book, reset settings
        await env.DB.prepare("DELETE FROM products WHERE book = ?").bind(book).run();
        await env.DB.prepare("DELETE FROM product_barcode WHERE book = ?").bind(book).run();

        await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").bind(`activeRound_${book}`).run();
        await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'false')").bind(`round1Locked_${book}`).run();
        await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'true')").bind(`round2Locked_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = ?").bind(`activeRound_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = ?").bind(`round1Locked_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = ?").bind(`round2Locked_${book}`).run();

        const logText = `ล้างข้อมูลสินค้าทั้งหมดของ Book ${book}`;
        const logTime = new Date().toISOString();
        const logRes = await env.DB.prepare(
          "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
        ).bind(username, logText, logTime, book).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

        await bumpSyncVersion(env, book);
        return resJson({ success: true, log: returnLog });
      }

      if (clearCountsOnly) {
        await env.DB.prepare(
          `UPDATE products SET 
           count_l1 = NULL, user_l1 = NULL, datetime_l1 = NULL,
           count_a1 = NULL, user_a1 = NULL, datetime_a1 = NULL,
           count_l2 = NULL, user_l2 = NULL, datetime_l2 = NULL,
           count_a2 = NULL, user_a2 = NULL, datetime_a2 = NULL
           WHERE book = ?`
        ).bind(book).run();

        // Reset Settings for this book
        await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = ?").bind(`activeRound_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = ?").bind(`round1Locked_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = ?").bind(`round2Locked_${book}`).run();

        const logText = "ล้างข้อมูลจำนวนการนับสต๊อกทั้งหมด";
        const logTime = new Date().toISOString();
        const logRes = await env.DB.prepare(
          "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
        ).bind(username, logText, logTime, book).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

        await bumpSyncVersion(env, book);
        return resJson({ success: true, log: returnLog });
      } else {
        // Complete Database Reset for this book
        await env.DB.prepare("DELETE FROM products WHERE book = ?").bind(book).run();
        await env.DB.prepare("DELETE FROM logs WHERE book = ?").bind(book).run();
        await env.DB.prepare("DELETE FROM product_barcode WHERE book = ?").bind(book).run();

        // Re-insert settings
        await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").bind(`activeRound_${book}`).run();
        await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'false')").bind(`round1Locked_${book}`).run();
        await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, 'true')").bind(`round2Locked_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = '1' WHERE key = ?").bind(`activeRound_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = 'false' WHERE key = ?").bind(`round1Locked_${book}`).run();
        await env.DB.prepare("UPDATE settings SET value = 'true' WHERE key = ?").bind(`round2Locked_${book}`).run();

        // Re-insert sample products for this book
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
            `INSERT INTO products (productCode, productName, location, systemQty, unit, averagePrice, totalAmount, book) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(p[0], p[1], p[2], p[3], p[4], p[5], p[6], book);
        });
        await env.DB.batch(stmts);

        const logText = "ล้างระบบและคืนค่าโรงงานข้อมูลตัวอย่าง";
        const logTime = new Date().toISOString();
        const logRes = await env.DB.prepare(
          "INSERT INTO logs (username, action, timestamp, book) VALUES (?, ?, ?, ?) RETURNING *"
        ).bind(username, logText, logTime, book).first();
        const returnLog = logRes ? { ...logRes, id: Number(logRes.id) } : { id: 999, username, action: logText, timestamp: logTime };

        await bumpSyncVersion(env, book);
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

      // Bumping version for all books so users view updates immediately
      await bumpSyncVersion(env, "CW");
      await bumpSyncVersion(env, "CD");
      await bumpSyncVersion(env, "CR");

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

      await bumpSyncVersion(env, "CW");
      await bumpSyncVersion(env, "CD");

      return resJson({ success: true, log: returnLog });
    }

    // ----------------------------------------------------
    // API GET /api/updates (Short Polling Sync Endpoint)
    // ----------------------------------------------------
    if (path === "/api/updates" && method === "GET") {
      const book = url.searchParams.get("book") || "CW";
      const syncVal = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`syncVersion_${book}`).first();
      const version = syncVal ? Number(syncVal.value || 0) : 0;
      return resJson({ version });
    }

    return resJson({ error: "Endpoint not found" }, 404);

  } catch (error) {
    return resJson({ error: error.message, stack: error.stack }, 500);
  }
}

// Helpers
async function bumpSyncVersion(env, book) {
  const syncKey = `syncVersion_${book}`;
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '0')").bind(syncKey).run();
  await env.DB.prepare("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = ?").bind(syncKey).run();
}
