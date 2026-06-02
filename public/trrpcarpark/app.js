// Core State Models
let slots = [];
let logs = [];
let monthlyVehicles = [];
let users = [];
let session = null;
let activeScreen = 'checkin'; // Defaults to checkin (first menu option)

// Selected date for dashboard filter (defaults to today)
let selectedDashDate = new Date().toISOString().split('T')[0];

// Rate Configuration
const HOURLY_RATE = 20; // 20 THB/hr
const FREE_HOURS = 1;   // 1 Hour Free

// Screen ID casing mapping to resolve case-sensitivity bug
const screenMap = {
  checkin: 'scrCheckIn',
  checkout: 'scrCheckOut',
  dashboard: 'scrDashboard',
  monthly: 'scrMonthly',
  users: 'scrUsers'
};

// Tab button ID mapping
const tabButtonMap = {
  checkin: 'navTabCheckIn',
  checkout: 'navTabCheckOut',
  dashboard: 'navTabDashboard',
  monthly: 'navTabMonthly',
  users: 'navTabUsers'
};

// Initialisation
window.addEventListener('DOMContentLoaded', () => {
  initClock();
  initTheme();
  loadData();
  
  // Setup forms default timestamps
  resetCheckInTimeField();
  
  // Check session
  checkSession();
});

// Clock Manager
function initClock() {
  const ticker = document.getElementById('tickerText');
  function tick() {
    if (!ticker) return;
    const now = new Date();
    const dateStr = now.toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('th-TH', { hour12: false });
    ticker.textContent = `ข้อมูลระบบ: ${dateStr} เวลา: ${timeStr}`;
  }
  tick();
  setInterval(tick, 1000);
}

// Light-Dark Theme Manager
function initTheme() {
  document.getElementById('themeToggle').addEventListener('click', () => {
    const isDark = document.body.classList.toggle('dark-mode');
    localStorage.setItem('trrp_theme_dark', isDark);
  });
  
  const savedDark = localStorage.getItem('trrp_theme_dark') === 'true';
  if (savedDark || (localStorage.getItem('trrp_theme_dark') === null && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.body.classList.add('dark-mode');
  }
}

// Load and Seed Database
function loadData() {
  // 1. Users
  const storedUsers = localStorage.getItem('trrp_db_users');
  if (storedUsers) {
    users = JSON.parse(storedUsers);
  } else {
    users = [
      { id: 1, username: 'admin', role: 'admin', pass: '1234' },
      { id: 2, username: 'user1', role: 'user', pass: '1234' }
    ];
    localStorage.setItem('trrp_db_users', JSON.stringify(users));
  }

  // 2. Monthly Vehicles
  const storedMonthly = localStorage.getItem('trrp_db_monthly');
  if (storedMonthly) {
    monthlyVehicles = JSON.parse(storedMonthly);
  } else {
    const now = new Date();
    // Expiration months setup
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 7); // Expiration: next month
    const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7); // Expiration: previous month (expired)
    
    monthlyVehicles = [
      { id: 1, plate: '1กก1111', owner: 'คุณเกียรติภูมิ มั่นคง', company: 'กลุ่มบริษัท แอดวานซ์', expMonth: nextMonth, isExecutive: true },
      { id: 2, plate: '2กก2222', owner: 'คุณวิชัย เลิศลอย', company: 'กลุ่มบริษัท บิลเดอร์', expMonth: prevMonth, isExecutive: false }
    ];
    localStorage.setItem('trrp_db_monthly', JSON.stringify(monthlyVehicles));
  }

  // 3. Slots (50 Parking Slots: A01-A25, B01-B25)
  slots = [];
  // Zone A (General slots)
  for (let i = 1; i <= 25; i++) {
    slots.push({ id: `A${String(i).padStart(2, '0')}`, zone: 'A', isVip: false });
  }
  // Zone B (VIP/Large vehicle slots)
  for (let i = 1; i <= 25; i++) {
    slots.push({ id: `B${String(i).padStart(2, '0')}`, zone: 'B', isVip: i <= 5 });
  }

  // 4. Logs (Check-in & Check-out records)
  const storedLogs = localStorage.getItem('trrp_db_logs');
  if (storedLogs) {
    logs = JSON.parse(storedLogs);
  } else {
    const now = new Date();
    // Seed some mock parked cars
    logs = [
      {
        id: 10001,
        plate: '1กก1111',
        slotId: 'A03',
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
        slotId: 'A07',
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
        slotId: 'B02',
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
    localStorage.setItem('trrp_db_logs', JSON.stringify(logs));
  }
}

// Session Check
function checkSession() {
  const storedSession = localStorage.getItem('trrp_session');
  if (storedSession) {
    session = JSON.parse(storedSession);
    document.getElementById('sessionUserDisplay').textContent = session.username;
    
    const roleBadge = document.getElementById('sessionRoleBadge');
    roleBadge.textContent = session.role === 'admin' ? 'แอดมิน' : 'ผู้ใช้งาน';
    roleBadge.className = `role-badge ${session.role}`;
    
    // Role Restrictions: Toggle visibility of Admin/Dashboard/Monthly pages
    const navTabDashboard = document.getElementById('navTabDashboard');
    const navTabMonthly = document.getElementById('navTabMonthly');
    const navTabUsers = document.getElementById('navTabUsers');
    
    if (session.role === 'admin') {
      navTabDashboard.style.display = 'block';
      navTabMonthly.style.display = 'block';
      navTabUsers.style.display = 'block';
      
      // Admin starts at Dashboard
      switchMainScreen('dashboard');
    } else {
      // General User (Staff) can ONLY access Check-in and Check-out
      navTabDashboard.style.display = 'none';
      navTabMonthly.style.display = 'none';
      navTabUsers.style.display = 'none';
      
      // User starts at Check-in
      switchMainScreen('checkin');
    }
    
    // Show Main app
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('appScreen').style.display = 'flex';
  } else {
    session = null;
    document.getElementById('loginScreen').style.display = 'flex';
    document.getElementById('appScreen').style.display = 'none';
  }
}

// User Actions: Login
function handleLogin() {
  const userVal = document.getElementById('loginUser').value.trim();
  const passVal = document.getElementById('loginPass').value;
  const errMsg = document.getElementById('loginErrorMsg');
  
  errMsg.style.display = 'none';
  
  const matchedUser = users.find(u => u.username.toLowerCase() === userVal.toLowerCase() && u.pass === passVal);
  if (matchedUser) {
    const sessionObj = {
      username: matchedUser.username,
      role: matchedUser.role
    };
    localStorage.setItem('trrp_session', JSON.stringify(sessionObj));
    
    // Clear inputs
    document.getElementById('loginUser').value = '';
    document.getElementById('loginPass').value = '';
    
    checkSession();
  } else {
    errMsg.style.display = 'block';
  }
}

// User Actions: Logout
function handleLogout() {
  if (confirm("คุณต้องการออกจากระบบหรือไม่?")) {
    localStorage.removeItem('trrp_session');
    checkSession();
  }
}

// Reset date selector fields
function resetCheckInTimeField() {
  const now = new Date();
  const tzOffset = now.getTimezoneOffset() * 60000;
  const localISOTime = new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  document.getElementById('chkInTime').value = localISOTime;
}

// Screen Switcher
function switchMainScreen(screenId) {
  activeScreen = screenId;

  // Toggle active-screen class on panels
  Object.keys(screenMap).forEach(key => {
    const panelId = screenMap[key];
    const el = document.getElementById(panelId);
    if (el) el.classList.remove('active-screen');
  });

  // Toggle active class on tab buttons
  Object.keys(tabButtonMap).forEach(key => {
    const btnId = tabButtonMap[key];
    const el = document.getElementById(btnId);
    if (el) el.classList.remove('active');
  });
  
  // Activate selected screen & tab button
  const activePanelId = screenMap[screenId];
  const activePanel = document.getElementById(activePanelId);
  if (activePanel) activePanel.classList.add('active-screen');
  
  const activeBtnId = tabButtonMap[screenId];
  const activeBtn = document.getElementById(activeBtnId);
  if (activeBtn) activeBtn.classList.add('active');

  // Trigger UI renders specific to screen
  if (screenId === 'dashboard') {
    renderDashboard();
  } else if (screenId === 'checkin') {
    populateCheckInSlotsDropdown();
  } else if (screenId === 'monthly') {
    renderMonthlyTable();
  } else if (screenId === 'users') {
    renderUsersTable();
  }
}

// ==========================================
// 📊 SCREEN 3: DASHBOARD
// ==========================================
function handleDashDateChange() {
  selectedDashDate = document.getElementById('dashDateSelector').value;
  renderDashboard();
}

function renderDashboard() {
  // Synchronize date picker input value
  document.getElementById('dashDateSelector').value = selectedDashDate;

  // Calculate stats
  // 1. Cars currently parked (status === 'parked', always live)
  const activeParked = logs.filter(l => l.status === 'parked');
  const occupiedNowCount = activeParked.length;
  
  // Update slots map occupied properties (used in check-in calculations)
  slots.forEach(slot => {
    const activeLog = activeParked.find(l => l.slotId === slot.id);
    if (activeLog) {
      slot.occupied = true;
      slot.vehicle = { plate: activeLog.plate, timeIn: activeLog.timeIn };
    } else {
      slot.occupied = false;
      slot.vehicle = null;
    }
  });
  
  // 2. Cars checked out on selected date
  const selectedDateLogs = logs.filter(l => {
    if (l.status !== 'checked_out') return false;
    const timeOutDate = l.timeOut.split('T')[0];
    return timeOutDate === selectedDashDate;
  });
  
  const checkedOutCount = selectedDateLogs.length;
  const revenueTotal = selectedDateLogs.reduce((sum, log) => sum + (log.amount || 0), 0);

  // Update top KPI cards
  document.getElementById('statOccupiedNow').textContent = occupiedNowCount;
  document.getElementById('statCheckedOutToday').textContent = checkedOutCount;
  document.getElementById('statRevenueAmount').textContent = `฿${revenueTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}`;

  // Render Date Logs table
  renderDailyLogsTable();
}

function renderDailyLogsTable() {
  const tbody = document.getElementById('dashLogsTableBody');
  tbody.innerHTML = '';

  // Filter logs for selected date (matching check-in OR check-out date)
  const filtered = logs.filter(l => {
    const timeInDate = l.timeIn.split('T')[0];
    const timeOutDate = l.timeOut ? l.timeOut.split('T')[0] : null;
    return timeInDate === selectedDashDate || timeOutDate === selectedDashDate;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-state">ไม่มีกิจกรรมประวัติรถจอดในวันที่ ${selectedDashDate}</td></tr>`;
    return;
  }

  // Sort logs by timeIn descending
  const sorted = [...filtered].sort((a, b) => new Date(b.timeIn) - new Date(a.timeIn));

  sorted.forEach(log => {
    const tr = document.createElement('tr');
    
    const timeIn = new Date(log.timeIn);
    const timeInStr = timeIn.toLocaleString('th-TH', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
    
    const timeOutStr = log.timeOut 
      ? new Date(log.timeOut).toLocaleString('th-TH', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
      : `<span style="color: var(--warning); font-weight:600;">ยังไม่บันทึกเวลาออก</span>`;

    // Duration calculation
    let elapsedStr = '-';
    if (log.timeOut) {
      const diffMs = new Date(log.timeOut) - timeIn;
      const elapsedMinutes = Math.floor(diffMs / (60 * 1000));
      const hours = Math.floor(elapsedMinutes / 60);
      const mins = elapsedMinutes % 60;
      elapsedStr = `${hours}:${String(mins).padStart(2, '0')} ชั่วโมง`;
    }

    // Lookup monthly membership status
    const isMonthly = monthlyVehicles.some(mv => mv.plate === log.plate);
    const statusBadge = isMonthly 
      ? `<span class="badge-type moto" style="font-size:10px;">รถรายเดือน</span>`
      : `<span class="badge-type car" style="font-size:10px;">รถทั่วไป</span>`;

    const userIn = log.createdBy || 'System';
    const userOut = log.updatedBy || '-';
    const usersMeta = `In: ${userIn} / Out: ${userOut}`;

    tr.innerHTML = `
      <td class="td-slot">${log.slotId}</td>
      <td class="td-plate">${log.plate}</td>
      <td>${statusBadge}</td>
      <td>${timeInStr}</td>
      <td>${timeOutStr}</td>
      <td>${elapsedStr}</td>
      <td style="font-weight: 700; color: var(--primary)">${log.timeOut ? '฿' + log.amount.toFixed(2) : '-'}</td>
      <td style="font-size: 11.5px; color: var(--text-muted);">${usersMeta}</td>
      <td style="text-align: center;">
        <button class="btn-action-checkout" onclick="deleteParkingLog(${log.id})">ลบรายการ</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

// Delete parking record log (to correct typos)
function deleteParkingLog(logId) {
  const log = logs.find(l => l.id === logId);
  if (!log) return;

  if (confirm(`คุณแน่ใจว่าต้องการลบรายการจอดรถของทะเบียน "${log.plate}" หรือไม่?\n(ข้อมูลช่องจอด ${log.slotId} จะถูกคืนสถานะให้ว่างลง)`)) {
    logs = logs.filter(l => l.id !== logId);
    localStorage.setItem('trrp_db_logs', JSON.stringify(logs));
    
    // If active checkout was loaded with this log, clear it
    if (activeSelectedLog && activeSelectedLog.id === logId) {
      cancelCheckoutBill();
    }
    
    renderDashboard();
    alert("ลบประวัติรายการจอดรถเรียบร้อย!");
  }
}

// Export Daily Logs to CSV
function exportDailyLogsToCSV() {
  const filtered = logs.filter(l => {
    const timeInDate = l.timeIn.split('T')[0];
    const timeOutDate = l.timeOut ? l.timeOut.split('T')[0] : null;
    return timeInDate === selectedDashDate || timeOutDate === selectedDashDate;
  });

  if (filtered.length === 0) {
    alert(`ไม่มีข้อมูลรายการจอดรถในวันที่ ${selectedDashDate} ที่จะทำการส่งออกได้`);
    return;
  }

  // Build CSV body (using UTF-8 BOM to prevent MS Excel Thai encoding issue)
  let csvContent = "\uFEFF"; // UTF-8 BOM
  csvContent += "ช่องจอด,ทะเบียนรถ,สถานะสมาชิก,วันเวลาเข้า,วันเวลาออก,ระยะเวลาจอด (ชั่วโมง),ค่าบริการ (บาท),ผู้เช็คอิน,ผู้เช็คเอาท์\n";

  filtered.forEach(log => {
    const timeIn = new Date(log.timeIn).toLocaleString('th-TH');
    const timeOut = log.timeOut ? new Date(log.timeOut).toLocaleString('th-TH') : "ยังไม่เช็คเอาท์";
    
    let elapsedStr = '-';
    if (log.timeOut) {
      const diffMs = new Date(log.timeOut) - new Date(log.timeIn);
      const elapsedMinutes = Math.floor(diffMs / (60 * 1000));
      const hours = Math.floor(elapsedMinutes / 60);
      const mins = elapsedMinutes % 60;
      elapsedStr = `${hours}:${String(mins).padStart(2, '0')}`;
    }

    const isMonthly = monthlyVehicles.some(mv => mv.plate === log.plate);
    const memberType = isMonthly ? "รถรายเดือน" : "รถทั่วไป";
    const amountStr = log.timeOut ? log.amount.toString() : "-";
    const userIn = log.createdBy || 'System';
    const userOut = log.updatedBy || '-';

    // Escape license plates just in case
    const safePlate = `"${log.plate.replace(/"/g, '""')}"`;

    csvContent += `${log.slotId},${safePlate},${memberType},${timeIn},${timeOut},${elapsedStr},${amountStr},${userIn},${userOut}\n`;
  });

  // Create file download link
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `parking_report_${selectedDashDate}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// ==========================================
// 📥 SCREEN 2: CHECK-IN
// ==========================================
function populateCheckInSlotsDropdown() {
  const dropdown = document.getElementById('chkInSlot');
  const currentVal = dropdown.value;
  dropdown.innerHTML = '';

  // Get active occupied slots from logs
  const activeParked = logs.filter(l => l.status === 'parked');
  
  // Find free slots
  const freeSlots = slots.filter(s => !activeParked.some(p => p.slotId === s.id));
  
  if (freeSlots.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '-- ที่จอดเต็มทุกช่อง --';
    dropdown.appendChild(opt);
  } else {
    freeSlots.forEach(slot => {
      const opt = document.createElement('option');
      opt.value = slot.id;
      opt.textContent = `${slot.id} ${slot.isVip ? '(★ VIP)' : ''}`;
      dropdown.appendChild(opt);
    });

    if (freeSlots.some(s => s.id === currentVal)) {
      dropdown.value = currentVal;
    }
  }
}

function submitCheckIn() {
  const plate = document.getElementById('chkInPlate').value.trim();
  const slotId = document.getElementById('chkInSlot').value;
  const customTime = document.getElementById('chkInTime').value;

  if (!plate || !slotId || !customTime) {
    alert("กรุณากรอกข้อมูลทะเบียนรถและเลือกช่องจอดให้ครบถ้วน!");
    return;
  }

  // Create new active parking log
  const newId = logs.length > 0 ? Math.max(...logs.map(l => l.id)) + 1 : 10001;
  const newCheckIn = {
    id: newId,
    plate,
    slotId,
    timeIn: new Date(customTime).toISOString(),
    timeOut: null,
    createdBy: session.username,
    createdAt: new Date().toISOString(),
    updatedBy: null,
    updatedAt: null,
    status: 'parked',
    amount: 0,
    coupons: 0
  };

  logs.push(newCheckIn);
  
  // Save to database
  localStorage.setItem('trrp_db_logs', JSON.stringify(logs));
  
  // Reset Form
  document.getElementById('chkInPlate').value = '';
  resetCheckInTimeField();
  
  // Notify and Redirect to default main screen based on role
  alert(`เช็คอินนำรถเข้าจอดสำเร็จ! ทะเบียน: ${plate} ในช่องจอด ${slotId}`);
  if (session.role === 'admin') {
    switchMainScreen('dashboard');
  } else {
    switchMainScreen('checkin');
  }
}

// ==========================================
// 📤 SCREEN 3: CHECK-OUT (WITH BILL CALCULATIONS)
// ==========================================
let activeSelectedLog = null;
let currentPayableBaseAmount = 0;

function handlePlateSearchInput() {
  const input = document.getElementById('chkOutSearchPlate').value.trim().toLowerCase();
  const dropdown = document.getElementById('autocompleteList');
  dropdown.innerHTML = '';
  
  if (input.length === 0) {
    dropdown.style.display = 'none';
    return;
  }

  // Search active parked vehicles matching input plate partially
  const activeParked = logs.filter(l => l.status === 'parked' && l.plate.toLowerCase().includes(input));
  
  if (activeParked.length === 0) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'autocomplete-item';
    emptyDiv.style.color = 'var(--text-muted)';
    emptyDiv.style.cursor = 'default';
    emptyDiv.textContent = 'ไม่พบทะเบียนรถที่จอดในขณะนี้';
    dropdown.appendChild(emptyDiv);
  } else {
    activeParked.forEach(log => {
      const item = document.createElement('div');
      item.className = 'autocomplete-item';
      
      const isMonthly = monthlyVehicles.some(mv => mv.plate === log.plate);
      const tagText = isMonthly ? 'รายเดือน' : 'รถทั่วไป';
      
      item.innerHTML = `
        <span><strong>${log.plate}</strong> (ช่องจอด: ${log.slotId})</span>
        <span class="autocomplete-meta">${tagText}</span>
      `;
      
      item.addEventListener('click', () => {
        document.getElementById('chkOutSearchPlate').value = log.plate;
        dropdown.style.display = 'none';
        selectAutocompleteVehicle(log.plate);
      });
      
      dropdown.appendChild(item);
    });
  }
  
  dropdown.style.display = 'block';
}

// Load vehicle properties and process billing layout options
function selectAutocompleteVehicle(plate) {
  const matchedLog = logs.find(l => l.plate.toLowerCase() === plate.toLowerCase() && l.status === 'parked');
  
  if (!matchedLog) {
    alert("ไม่พบข้อมูลทะเบียนรถนี้จอดในระบบ!");
    cancelCheckoutBill();
    return;
  }

  activeSelectedLog = matchedLog;
  
  // Calculate billing parameters
  const now = new Date();
  const timeIn = new Date(matchedLog.timeIn);
  let timeOut = now;
  if (timeOut < timeIn) {
    timeOut = timeIn;
  }

  const diffMs = timeOut - timeIn;
  const diffMins = Math.floor(diffMs / (60 * 1000));
  
  // Convert minutes into decimal hours and display string
  const hrsPart = Math.floor(diffMins / 60);
  const minsPart = diffMins % 60;
  const durationStr = `${hrsPart}:${String(minsPart).padStart(2, '0')}`;

  // Reset Warnings and display cards
  const warningBox = document.getElementById('chkOutWarningBox');
  warningBox.style.display = 'none';
  
  const detailsBox = document.getElementById('checkoutDetailsBox');
  const placeholder = document.getElementById('checkoutPlaceholder');
  
  // 1. LOOKUP MONTHLY MEMBER RECORD
  const monthlyMember = monthlyVehicles.find(mv => mv.plate.toLowerCase() === plate.toLowerCase());
  
  if (monthlyMember) {
    // Member Found!
    document.getElementById('chkOutMemberBadge').textContent = monthlyMember.isExecutive ? 'VIP/ผู้บริหาร' : 'สมาชิกรายเดือน';
    document.getElementById('chkOutMemberBadge').className = 'role-badge success';
    
    // Check if subscription has expired
    const currentMonthString = now.toISOString().slice(0, 7); // e.g. "2026-06"
    
    if (currentMonthString > monthlyMember.expMonth) {
      // Expired!
      warningBox.style.display = 'block';
      document.getElementById('chkOutWarningText').textContent = 'กรุณาชำระค่าจอดรถรายเดือน (หมดอายุ ณ สิ้นเดือน ' + monthlyMember.expMonth + ')';
    }
    
    // Display Monthly details
    document.getElementById('chkOutMonthlyCalcBlock').style.display = 'block';
    document.getElementById('chkOutRegularCalcBlock').style.display = 'none';
    
    // Populate details
    document.getElementById('chkOutOwnerDisplay').textContent = monthlyMember.owner;
    document.getElementById('chkOutCompanyDisplay').textContent = monthlyMember.company;
    document.getElementById('chkOutExpDisplay').textContent = monthlyMember.expMonth;
    
    currentPayableBaseAmount = 0;
    document.getElementById('chkOutCoupons').value = 0;
  } else {
    // 2. REGULAR TICKET CALCULATOR
    document.getElementById('chkOutMemberBadge').textContent = 'รถทั่วไป';
    document.getElementById('chkOutMemberBadge').className = 'role-badge';
    
    document.getElementById('chkOutMonthlyCalcBlock').style.display = 'none';
    document.getElementById('chkOutRegularCalcBlock').style.display = 'block';
    
    // Calculate chargeable hours:
    // - Free first hour (60 minutes)
    // - Fraction of subsequently elapsed hours: e.g. 1 hour 1 minute -> 2 hours.
    const totalRoundedHours = Math.ceil(diffMins / 60);
    const payableHours = Math.max(0, totalRoundedHours - FREE_HOURS);
    
    currentPayableBaseAmount = payableHours * HOURLY_RATE;
    
    // Setup default coupon value: amount / 20 (worth 20 THB each)
    const defaultCoupons = Math.floor(currentPayableBaseAmount / 20);
    document.getElementById('chkOutCoupons').value = defaultCoupons;
    
    // Populate text details
    document.getElementById('chkOutDurationDisplay').textContent = `${durationStr} ชั่วโมง`;
    document.getElementById('chkOutFreeDisplay').textContent = `${FREE_HOURS} ชั่วโมง`;
    document.getElementById('chkOutPayableHoursDisplay').textContent = `${payableHours}:00 ชั่วโมง`;
    
    // Render initial amount
    recalculateCoupons();
  }

  // Populate general UI fields
  document.getElementById('chkOutPlateDisplay').textContent = matchedLog.plate;
  document.getElementById('chkOutSlotDisplay').textContent = matchedLog.slotId;
  document.getElementById('chkOutTimeInDisplay').textContent = timeIn.toLocaleString('th-TH');
  document.getElementById('chkOutTimeOutDisplay').textContent = timeOut.toLocaleString('th-TH');
  
  detailsBox.style.display = 'block';
  placeholder.style.display = 'none';
}

function recalculateCoupons() {
  if (!activeSelectedLog) return;
  
  let coupons = parseInt(document.getElementById('chkOutCoupons').value);
  if (isNaN(coupons) || coupons < 0) {
    coupons = 0;
    document.getElementById('chkOutCoupons').value = 0;
  }

  // Maximum deduction is the base amount
  const maxCoupons = Math.floor(currentPayableBaseAmount / 20);
  if (coupons > maxCoupons) {
    coupons = maxCoupons;
    document.getElementById('chkOutCoupons').value = maxCoupons;
  }

  const finalAmount = Math.max(0, currentPayableBaseAmount - (coupons * 20));
  document.getElementById('chkOutTotalAmount').textContent = `฿${finalAmount.toFixed(2)}`;
}

function cancelCheckoutBill() {
  activeSelectedLog = null;
  currentPayableBaseAmount = 0;
  document.getElementById('chkOutSearchPlate').value = '';
  document.getElementById('checkoutDetailsBox').style.display = 'none';
  document.getElementById('checkoutPlaceholder').style.display = 'flex';
}

// Save Check-Out logs
function submitCheckOut() {
  if (!activeSelectedLog) return;

  const now = new Date();
  const timeOutISO = now.toISOString();

  // Find index in logs array
  const logIndex = logs.findIndex(l => l.id === activeSelectedLog.id);
  if (logIndex === -1) return;

  // Calculate final numbers
  const isMonthly = monthlyVehicles.some(mv => mv.plate.toLowerCase() === activeSelectedLog.plate.toLowerCase());
  let coupons = 0;
  let finalAmount = 0;

  if (!isMonthly) {
    coupons = parseInt(document.getElementById('chkOutCoupons').value) || 0;
    finalAmount = Math.max(0, currentPayableBaseAmount - (coupons * 20));
  }

  // Update record metadata
  logs[logIndex].status = 'checked_out';
  logs[logIndex].timeOut = timeOutISO;
  logs[logIndex].amount = finalAmount;
  logs[logIndex].coupons = coupons;
  logs[logIndex].updatedBy = session.username;
  logs[logIndex].updatedAt = now.toISOString();

  // Save database
  localStorage.setItem('trrp_db_logs', JSON.stringify(logs));

  const successPlate = activeSelectedLog.plate;
  const successSlot = activeSelectedLog.slotId;
  
  // Clear bill panel
  cancelCheckoutBill();
  
  // Alert and render
  alert(`เช็คเอาท์ออกอาคารสำเร็จ! ทะเบียน: ${successPlate} ปล่อยช่องจอด ${successSlot} เรียบร้อยแล้ว (ยอดคิดเงิน: ฿${finalAmount.toFixed(2)})`);
  
  // Switch to default start screen
  if (session.role === 'admin') {
    selectedDashDate = now.toISOString().split('T')[0];
    switchMainScreen('dashboard');
  } else {
    switchMainScreen('checkin');
  }
}

// ==========================================
// 💳 SCREEN 4: MONTHLY REGISTERED CRUD
// ==========================================
function renderMonthlyTable() {
  const tbody = document.getElementById('monthlyTableBody');
  tbody.innerHTML = '';

  if (monthlyVehicles.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">ไม่มีข้อมูลสมาชิกรถรายเดือน</td></tr>`;
    return;
  }

  monthlyVehicles.forEach(mv => {
    const tr = document.createElement('tr');
    const statusText = mv.isExecutive ? '👑 ผู้บริหาร' : 'ทั่วไป';
    const statusClass = mv.isExecutive ? 'role-badge admin' : 'role-badge';
    
    // Expiry check
    const now = new Date();
    const currentMonthString = now.toISOString().slice(0, 7);
    const isExpired = currentMonthString > mv.expMonth;
    const expiryStyle = isExpired ? 'color: var(--danger); font-weight:700;' : '';
    const expiryText = isExpired ? `${mv.expMonth} (หมดอายุ)` : mv.expMonth;

    tr.innerHTML = `
      <td class="td-plate">${mv.plate}</td>
      <td>${mv.owner}</td>
      <td>${mv.company}</td>
      <td style="${expiryStyle}">${expiryText}</td>
      <td><span class="${statusClass}">${statusText}</span></td>
      <td style="text-align: center;">
        <button class="btn-action-edit" onclick="editMonthlyVehicle(${mv.id})">แก้ไข</button>
        <button class="btn-action-checkout" onclick="deleteMonthlyVehicle(${mv.id})">ลบ</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function saveMonthlyVehicle() {
  const id = document.getElementById('monthlyId').value;
  const plate = document.getElementById('monPlate').value.trim();
  const owner = document.getElementById('monOwner').value.trim();
  const company = document.getElementById('monCompany').value.trim();
  const expMonth = document.getElementById('monExpMonth').value;
  const isExecutive = document.getElementById('monIsExecutive').checked;

  if (!plate || !owner || !company || !expMonth) {
    alert("กรุณากรอกข้อมูลที่มีเครื่องหมาย * ให้ครบถ้วน!");
    return;
  }

  if (id) {
    // Edit member
    const idx = monthlyVehicles.findIndex(mv => mv.id === parseInt(id));
    if (idx !== -1) {
      monthlyVehicles[idx] = { id: parseInt(id), plate, owner, company, expMonth, isExecutive };
    }
  } else {
    // Add member
    const newId = monthlyVehicles.length > 0 ? Math.max(...monthlyVehicles.map(m => m.id)) + 1 : 1;
    // Check if plate already registered
    if (monthlyVehicles.some(m => m.plate.toLowerCase() === plate.toLowerCase())) {
      alert("ทะเบียนรถนี้ได้รับการลงทะเบียนรายเดือนไว้ในระบบแล้ว!");
      return;
    }
    monthlyVehicles.push({ id: newId, plate, owner, company, expMonth, isExecutive });
  }

  // Save to DB
  localStorage.setItem('trrp_db_monthly', JSON.stringify(monthlyVehicles));
  
  // Refresh and reset
  renderMonthlyTable();
  resetMonthlyForm();
  
  alert("บันทึกสิทธิ์รถรายเดือนเรียบร้อย!");
}

function editMonthlyVehicle(id) {
  const mv = monthlyVehicles.find(m => m.id === id);
  if (!mv) return;

  document.getElementById('monthlyId').value = mv.id;
  document.getElementById('monPlate').value = mv.plate;
  document.getElementById('monOwner').value = mv.owner;
  document.getElementById('monCompany').value = mv.company;
  document.getElementById('monExpMonth').value = mv.expMonth;
  document.getElementById('monIsExecutive').checked = mv.isExecutive;

  document.getElementById('monthlyFormTitle').textContent = '✏️ แก้ไขสิทธิ์สมาชิกรายเดือน';
  document.getElementById('btnCancelMonEdit').style.display = 'inline-flex';
}

function deleteMonthlyVehicle(id) {
  if (confirm("คุณแน่ใจว่าต้องการลบสิทธิ์สมาชิกรายเดือนคันนี้ใช่หรือไม่?")) {
    monthlyVehicles = monthlyVehicles.filter(m => m.id !== id);
    localStorage.setItem('trrp_db_monthly', JSON.stringify(monthlyVehicles));
    renderMonthlyTable();
  }
}

function resetMonthlyForm() {
  document.getElementById('monthlyId').value = '';
  document.getElementById('monPlate').value = '';
  document.getElementById('monOwner').value = '';
  document.getElementById('monCompany').value = '';
  document.getElementById('monExpMonth').value = '';
  document.getElementById('monIsExecutive').checked = false;

  document.getElementById('monthlyFormTitle').textContent = '💳 เพิ่มสมาชิกรายเดือนใหม่ (Register Monthly Pass)';
  document.getElementById('btnCancelMonEdit').style.display = 'none';
}

// ==========================================
// 👥 SCREEN 5: USER MANAGEMENT CRUD
// ==========================================
function renderUsersTable() {
  const tbody = document.getElementById('usersTableBody');
  tbody.innerHTML = '';

  users.forEach(u => {
    const tr = document.createElement('tr');
    
    // Mask password
    const passDisplay = `<span class="pin-masked" title="ชี้เพื่อดูรหัสผ่าน" style="cursor:help;">****</span>`;

    const isSelf = u.username.toLowerCase() === session.username.toLowerCase();
    const isAdmin = u.role === 'admin';
    const roleText = isAdmin ? 'ผู้ดูแลระบบ (Admin)' : 'พนักงานทั่วไป (Staff)';
    
    // Disable delete on self or on the last admin
    const canDelete = !isSelf && !(isAdmin && users.filter(usr => usr.role === 'admin').length === 1);
    
    const deleteButton = canDelete
      ? `<button class="btn-action-checkout" onclick="deleteUserAccount(${u.id})">ลบ</button>`
      : `<button class="btn-action-checkout" disabled style="opacity:0.3; cursor:not-allowed;">ลบ</button>`;

    tr.innerHTML = `
      <td><strong>${u.username}</strong> ${isSelf ? '(ตัวเอง)' : ''}</td>
      <td><span class="role-badge ${u.role}">${u.role === 'admin' ? 'แอดมิน' : 'พนักงาน'}</span></td>
      <td onmouseenter="this.querySelector('.pin-masked').textContent='${u.pass}'"
          onmouseleave="this.querySelector('.pin-masked').textContent='****'">
        ${passDisplay}
      </td>
      <td style="text-align: center;">
        <button class="btn-action-edit" onclick="editUserAccount(${u.id})">แก้ไข</button>
        ${deleteButton}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function saveUserAccount() {
  const id = document.getElementById('userId').value;
  const username = document.getElementById('usrUsername').value.trim();
  const role = document.getElementById('usrRole').value;
  const pass = document.getElementById('usrPassword').value;

  if (!username || !role || !pass) {
    alert("กรุณากรอกข้อมูลที่สำคัญให้ครบถ้วน!");
    return;
  }

  if (id) {
    // Edit User
    const idx = users.findIndex(u => u.id === parseInt(id));
    if (idx !== -1) {
      users[idx] = { id: parseInt(id), username, role, pass };
    }
  } else {
    // Add User
    // Check duplicate
    if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) {
      alert("ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว!");
      return;
    }
    const newId = users.length > 0 ? Math.max(...users.map(u => u.id)) + 1 : 1;
    users.push({ id: newId, username, role, pass });
  }

  // Save to DB
  localStorage.setItem('trrp_db_users', JSON.stringify(users));
  
  // Refresh and reset
  renderUsersTable();
  resetUserForm();
  
  // Refresh session info in header if self edited
  if (id && parseInt(id) === users.find(u => u.username.toLowerCase() === session.username.toLowerCase()).id) {
    const sessionObj = { username, role };
    localStorage.setItem('trrp_session', JSON.stringify(sessionObj));
    checkSession();
  }
  
  alert("บันทึกข้อมูลผู้ใช้งานระบบเรียบร้อย!");
}

function editUserAccount(id) {
  const u = users.find(usr => usr.id === id);
  if (!u) return;

  document.getElementById('userId').value = u.id;
  document.getElementById('usrUsername').value = u.username;
  document.getElementById('usrRole').value = u.role;
  document.getElementById('usrPassword').value = u.pass;

  document.getElementById('userFormTitle').textContent = '✏️ แก้ไขบัญชีผู้ใช้ระบบ';
  document.getElementById('btnCancelUsrEdit').style.display = 'inline-flex';
}

function deleteUserAccount(id) {
  if (confirm("คุณแน่ใจว่าต้องการลบบัญชีผู้ใช้งานระบบรายนี้ใช่หรือไม่?")) {
    users = users.filter(u => u.id !== id);
    localStorage.setItem('trrp_db_users', JSON.stringify(users));
    renderUsersTable();
  }
}

function resetUserForm() {
  document.getElementById('userId').value = '';
  document.getElementById('usrUsername').value = '';
  document.getElementById('usrRole').value = 'user';
  document.getElementById('usrPassword').value = '';

  document.getElementById('userFormTitle').textContent = '👥 เพิ่มผู้ใช้งานระบบใหม่ (Add User Accounts)';
  document.getElementById('btnCancelUsrEdit').style.display = 'none';
}
