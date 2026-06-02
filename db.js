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
    count_l1: null, user_l1: null, datetime_l1: null,
    count_a1: null, user_a1: null, datetime_a1: null,
    count_l2: null, user_l2: null, datetime_l2: null,
    count_a2: null, user_a2: null, datetime_a2: null
  }
];

const defaultUsers = [
  { id: 1, username: "admin", role: "admin", pin: "1234" },
  { id: 2, username: "somchai", role: "user" },
  { id: 3, username: "kim", role: "user" }
];

function initDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = {
      products: defaultProducts,
      users: defaultUsers,
      settings: {
        activeRound: 1,
        round1Locked: false,
        round2Locked: true
      },
      logs: [
        {
          id: 1,
          username: "system",
          action: "Initialize database with sample data",
          timestamp: new Date().toISOString()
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
    
    if (!db.monthlyVehicles) {
      const now = new Date();
      const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 7);
      const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);
      db.monthlyVehicles = [
        { id: 1, plate: '1กก1111', owner: 'คุณเกียรติภูมิ มั่นคง', company: 'กลุ่มบริษัท แอดวานซ์', expMonth: nextMonth, isExecutive: true },
        { id: 2, plate: '2กก2222', owner: 'คุณวิชัย เลิศลอย', company: 'กลุ่มบริษัท บิลเดอร์', expMonth: prevMonth, isExecutive: false }
      ];
      migrated = true;
    }

    if (!db.parkingLogs) {
      const now = new Date();
      db.parkingLogs = [
        {
          id: 10001,
          plate: '1กก1111',
          timeIn: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 10).toISOString(),
          timeOut: null,
          createdBy: 'admin',
          createdAt: new Date().toISOString(),
          updatedBy: null,
          updatedAt: null,
          status: 'parked',
          amount: 0,
          coupons: 0
        },
        {
          id: 10002,
          plate: '2กก2222',
          timeIn: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 15).toISOString(),
          timeOut: null,
          createdBy: 'admin',
          createdAt: new Date().toISOString(),
          updatedBy: null,
          updatedAt: null,
          status: 'parked',
          amount: 0,
          coupons: 0
        },
        {
          id: 10003,
          plate: '3กก3333',
          timeIn: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11, 30).toISOString(),
          timeOut: null,
          createdBy: 'admin',
          createdAt: new Date().toISOString(),
          updatedBy: null,
          updatedAt: null,
          status: 'parked',
          amount: 0,
          coupons: 0
        }
      ];
      migrated = true;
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
      settings: { activeRound: 1, round1Locked: false, round2Locked: true }, 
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

export function logAction(username, action) {
  const db = readDB();
  const newLog = {
    id: db.logs.length > 0 ? Math.max(...db.logs.map(l => l.id)) + 1 : 1,
    username,
    action,
    timestamp: new Date().toISOString()
  };
  db.logs.push(newLog);
  // Keep only last 100 logs to prevent bloat
  if (db.logs.length > 100) {
    db.logs.shift();
  }
  writeDB(db);
  return newLog;
}
