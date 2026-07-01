import fs from 'fs';
import path from 'path';

const DB_FILE = path.resolve('db.json');

const defaultProducts = [
  {
    productNo: 1,
    productCode: "MED-0001",
    productName: "Paracetamol 500mg (ยาพาราเซตามอล)",
    location: "Zone-A1",
    systemQty: 500,
    unit: "Box",
    averagePrice: 120.00,
    totalAmount: 60000.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  },
  {
    productNo: 2,
    productCode: "MED-0002",
    productName: "Amoxicillin 500mg (ยาอะม็อกซีซิลลิน)",
    location: "Zone-A1",
    systemQty: 300,
    unit: "Box",
    averagePrice: 250.00,
    totalAmount: 75000.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  },
  {
    productNo: 3,
    productCode: "MED-0003",
    productName: "Chlorpheniramine 4mg (ยาแก้แพ้ CPM)",
    location: "Zone-A2",
    systemQty: 1000,
    unit: "Bottle",
    averagePrice: 15.00,
    totalAmount: 15000.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  },
  {
    productNo: 4,
    productCode: "MED-0004",
    productName: "Ibuprofen 400mg (ยาไอบูโพรเฟน)",
    location: "Zone-B1",
    systemQty: 200,
    unit: "Box",
    averagePrice: 180.00,
    totalAmount: 36000.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  },
  {
    productNo: 5,
    productCode: "MED-0005",
    productName: "ORACIN Throat Lozenges (ยาอมโอราซิน)",
    location: "Zone-B2",
    systemQty: 800,
    unit: "Sachet",
    averagePrice: 10.00,
    totalAmount: 8000.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  },
  {
    productNo: 6,
    productCode: "MED-0006",
    productName: "Salbutamol Inhaler (ยาพ่นขยายหลอดลม)",
    location: "Zone-C1",
    systemQty: 150,
    unit: "Piece",
    averagePrice: 320.00,
    totalAmount: 48000.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  },
  {
    productNo: 7,
    productCode: "MED-0007",
    productName: "Gaviscon Suspension (ยาลดกรดกาวิสคอน)",
    location: "Zone-C1",
    systemQty: 120,
    unit: "Box",
    averagePrice: 420.00,
    totalAmount: 50400.00,
    book: "CW",
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  }
];

const defaultUsers = [
  { id: 1, username: "admin", role: "admin", pin: "1234" },
  { id: 2, username: "somchai", role: "user", pin: "1234" },
  { id: 3, username: "kim", role: "user", pin: "1234" }
];

function initDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = {
      products: defaultProducts,
      users: defaultUsers,
      settings: {
        activeRound_CW: 1,
        round1Locked_CW: false,
        round2Locked_CW: true
      },
      barcodes: [],
      logs: [
        {
          id: 1,
          username: "system",
          action: "Initialize database with sample data",
          timestamp: new Date().toISOString(),
          book: "CW"
        }
      ]
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2), 'utf-8');
  }
}

// Initialise DB
initDB();

export function readDB() {
  try {
    const data = fs.readFileSync(DB_FILE, 'utf-8');
    const db = JSON.parse(data);
    
    // Auto-migration for existing files missing the 'users' array
    let migrated = false;
    if (!db.users) {
      db.users = defaultUsers;
      migrated = true;
    }
    
    if (!db.barcodes) {
      db.barcodes = [];
      migrated = true;
    }
    
    if (db.products) {
      db.products.forEach(p => {
        if (!p.book) {
          p.book = "CW";
          migrated = true;
        }
      });
    }

    if (db.barcodes) {
      db.barcodes.forEach(b => {
        if (!b.book) {
          b.book = "CW";
          migrated = true;
        }
      });
    }

    if (db.logs) {
      db.logs.forEach(l => {
        if (!l.book) {
          l.book = "CW";
          migrated = true;
        }
      });
    }

    if (db.settings) {
      if (db.settings.activeRound !== undefined) {
        db.settings.activeRound_CW = Number(db.settings.activeRound);
        delete db.settings.activeRound;
        migrated = true;
      }
      if (db.settings.round1Locked !== undefined) {
        db.settings.round1Locked_CW = db.settings.round1Locked === true || db.settings.round1Locked === "true";
        delete db.settings.round1Locked;
        migrated = true;
      }
      if (db.settings.round2Locked !== undefined) {
        db.settings.round2Locked_CW = db.settings.round2Locked === true || db.settings.round2Locked === "true";
        delete db.settings.round2Locked;
        migrated = true;
      }
    }

    if (migrated) {
      writeDB(db);
    }
    
    return db;
  } catch (error) {
    console.error("Error reading database file:", error);
    return { 
      products: [], 
      users: defaultUsers, 
      settings: { activeRound_CW: 1, round1Locked_CW: false, round2Locked_CW: true }, 
      logs: [] 
    };
  }
}

export function writeDB(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (error) {
    console.error("Error writing database file:", error);
    return false;
  }
}

// Append a log entry to the caller's in-memory db. Caller is responsible for
// persisting via writeDB(db). (Does NOT read/write the DB itself — doing so
// would clobber the caller's pending changes, or be clobbered by them.)
export function logAction(db, username, action, book = "CW") {
  if (!db.logs) db.logs = [];
  const newLog = {
    id: db.logs.length > 0 ? Math.max(...db.logs.map(l => l.id)) + 1 : 1,
    username,
    action,
    timestamp: new Date().toISOString(),
    book
  };
  db.logs.push(newLog);
  // Keep only last 100 logs to prevent bloat
  if (db.logs.length > 100) {
    db.logs.shift();
  }
  return newLog;
}
