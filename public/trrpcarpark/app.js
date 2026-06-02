// Application State
let slots = [];
let history = [];
let revenue = 0.0;
let currentZoneFilter = 'all';
let selectedCheckoutVehicle = null;

// Slots setup parameters
const ZONE_A_COUNT = 25; // General Slots A01 - A25
const ZONE_B_COUNT = 25; // VIP/Large Slots B01 - B25

// Rates (THB per hour)
const RATES = {
  moto: 10,
  car: 30,
  truck: 60
};

// Initialize Application
window.addEventListener('DOMContentLoaded', () => {
  initClock();
  initTheme();
  loadData();
  
  // Default Check-in date time field value to current local time
  resetCheckInTimeField();
  
  // Tab click bindings
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);
  
  // Initial render
  updateUI();
});

// Clock ticking
function initClock() {
  const timeEl = document.getElementById('currentTime');
  const dateEl = document.getElementById('currentDate');
  
  function tick() {
    const now = new Date();
    
    // Formatting date (TH)
    const options = { day: '2-digit', month: '2-digit', year: 'numeric' };
    dateEl.textContent = now.toLocaleDateString('th-TH', options);
    
    // Formatting time
    timeEl.textContent = now.toLocaleTimeString('th-TH', { hour12: false });
  }
  
  tick();
  setInterval(tick, 1000);
}

// Dark/Light Theme Handler
function initTheme() {
  const isDark = localStorage.getItem('theme-dark') === 'true';
  if (isDark || (localStorage.getItem('theme-dark') === null && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.body.classList.add('dark-mode');
  }
}

function toggleTheme() {
  const isDark = document.body.classList.toggle('dark-mode');
  localStorage.setItem('theme-dark', isDark);
}

// Load data from LocalStorage
function loadData() {
  const storedSlots = localStorage.getItem('trrp_carpark_slots');
  const storedHistory = localStorage.getItem('trrp_carpark_history');
  const storedRevenue = localStorage.getItem('trrp_carpark_revenue');
  
  if (storedSlots) {
    slots = JSON.parse(storedSlots);
  } else {
    // Generate fresh parking spots layout (Seeded with sample active cars on first load)
    slots = [];
    
    // Zone A
    for (let i = 1; i <= ZONE_A_COUNT; i++) {
      const slotId = `A${String(i).padStart(2, '0')}`;
      slots.push({
        id: slotId,
        zone: 'A',
        isVip: i <= 5, // A01 - A05 are VIP spots
        occupied: false,
        vehicle: null
      });
    }
    
    // Zone B
    for (let i = 1; i <= ZONE_B_COUNT; i++) {
      const slotId = `B${String(i).padStart(2, '0')}`;
      slots.push({
        id: slotId,
        zone: 'B',
        isVip: i <= 5, // B01 - B05 are VIP spots
        occupied: false,
        vehicle: null
      });
    }

    // Seed sample active cars for demonstration
    seedSampleData();
  }
  
  if (storedHistory) {
    history = JSON.parse(storedHistory);
  } else {
    // Seed sample checkout logs
    seedSampleLogs();
  }
  
  if (storedRevenue) {
    revenue = parseFloat(storedRevenue);
  } else {
    // Calculated based on seeded logs
    revenue = history.reduce((sum, log) => sum + log.amount, 0);
  }
}

function seedSampleData() {
  // Let's seed 4 cars currently parked
  const now = new Date();
  
  // A03 (Personal Car, entered 2 hours 15 mins ago)
  const timeA03 = new Date(now.getTime() - (2 * 60 * 60 * 1000 + 15 * 60 * 1000));
  const slotA03 = slots.find(s => s.id === 'A03');
  if (slotA03) {
    slotA03.occupied = true;
    slotA03.vehicle = { plate: 'กข 9999 กรุงเทพฯ', type: 'car', timeIn: timeA03.toISOString() };
  }
  
  // A07 (Motorcycle, entered 45 mins ago)
  const timeA07 = new Date(now.getTime() - (45 * 60 * 1000));
  const slotA07 = slots.find(s => s.id === 'A07');
  if (slotA07) {
    slotA07.occupied = true;
    slotA07.vehicle = { plate: 'สวม 500 เชียงใหม่', type: 'moto', timeIn: timeA07.toISOString() };
  }

  // B01 (VIP Truck/Big Van, entered 4 hours ago)
  const timeB01 = slots.find(s => s.id === 'B01');
  if (timeB01) {
    timeB01.occupied = true;
    timeB01.vehicle = { plate: 'นข 777 ชลบุรี', type: 'truck', timeIn: new Date(now.getTime() - (4 * 60 * 60 * 1000)).toISOString() };
  }

  // B04 (VIP Car, entered 1 hour 10 mins ago)
  const slotB04 = slots.find(s => s.id === 'B04');
  if (slotB04) {
    slotB04.occupied = true;
    slotB04.vehicle = { plate: 'รล 1111 กรุงเทพฯ', type: 'car', timeIn: new Date(now.getTime() - (70 * 60 * 1000)).toISOString() };
  }
}

function seedSampleLogs() {
  const now = new Date();
  history = [
    {
      id: 1001,
      plate: 'ฌห 5432 นนทบุรี',
      slotId: 'A12',
      type: 'car',
      timeIn: new Date(now.getTime() - (5 * 60 * 60 * 1000)).toISOString(),
      timeOut: new Date(now.getTime() - (2 * 60 * 60 * 1000)).toISOString(),
      durationStr: '3 ชั่วโมง',
      amount: 90,
      timestamp: new Date(now.getTime() - (2 * 60 * 60 * 1000)).toISOString()
    },
    {
      id: 1002,
      plate: 'มค 432 เชียงราย',
      slotId: 'A20',
      type: 'moto',
      timeIn: new Date(now.getTime() - (2 * 60 * 60 * 1000)).toISOString(),
      timeOut: new Date(now.getTime() - (1 * 60 * 60 * 1000)).toISOString(),
      durationStr: '1 ชั่วโมง',
      amount: 10,
      timestamp: new Date(now.getTime() - (1 * 60 * 60 * 1000)).toISOString()
    }
  ];
}

// Save data to LocalStorage
function saveState() {
  localStorage.setItem('trrp_carpark_slots', JSON.stringify(slots));
  localStorage.setItem('trrp_carpark_history', JSON.stringify(history));
  localStorage.setItem('trrp_carpark_revenue', revenue.toFixed(2));
}

// Reset datetime local checkin field to 'now'
function resetCheckInTimeField() {
  const now = new Date();
  // Adjust for timezone offset to match input datetime-local format
  const tzOffset = now.getTimezoneOffset() * 60000; 
  const localISOTime = new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  document.getElementById('inputTimeIn').value = localISOTime;
}

// Primary Render Control
function updateUI() {
  renderMap();
  renderActiveTable();
  renderHistoryTable();
  updateStats();
  populateDropdowns();
}

// Render Space Map Grid
function renderMap() {
  const gridEl = document.getElementById('parkingSlotsGrid');
  gridEl.innerHTML = '';
  
  const filteredSlots = slots.filter(slot => {
    if (currentZoneFilter === 'all') return true;
    return slot.zone === currentZoneFilter;
  });
  
  filteredSlots.forEach(slot => {
    const slotCard = document.createElement('div');
    slotCard.className = `parking-slot ${slot.occupied ? 'slot-taken' : 'slot-free'} ${slot.isVip ? 'slot-vip' : ''}`;
    
    let vehicleTag = '';
    let statusText = 'ว่าง';
    
    if (slot.occupied && slot.vehicle) {
      statusText = slot.vehicle.type === 'moto' ? 'มอเตอร์ไซค์' : slot.vehicle.type === 'truck' ? 'รถบรรทุก' : 'รถยนต์';
      vehicleTag = `<div class="slot-car-plate">${slot.vehicle.plate}</div>`;
    }
    
    slotCard.innerHTML = `
      <span class="slot-id">${slot.id}</span>
      <span class="slot-status-text" style="color: ${slot.occupied ? 'var(--danger)' : 'var(--success)'}">${statusText}</span>
      ${vehicleTag}
    `;
    
    // Add Click listener for quick interactives
    slotCard.addEventListener('click', () => {
      if (slot.occupied) {
        // Quick checkout
        quickTriggerCheckout(slot.id);
      } else {
        // Quick checkin
        quickTriggerCheckIn(slot.id);
      }
    });
    
    gridEl.appendChild(slotCard);
  });
}

// Quick triggers
function quickTriggerCheckIn(slotId) {
  switchActionTab('checkin');
  const selectSlot = document.getElementById('selectSlot');
  selectSlot.value = slotId;
  document.getElementById('inputPlate').focus();
}

function quickTriggerCheckout(slotId) {
  switchActionTab('checkout');
  const selectActiveCar = document.getElementById('selectActiveCar');
  
  // Find vehicle corresponding to this slot
  const slot = slots.find(s => s.id === slotId);
  if (slot && slot.occupied && slot.vehicle) {
    selectActiveCar.value = slotId;
    calculateBill();
  }
}

// Render Stats Panels
function updateStats() {
  const total = slots.length;
  const occupied = slots.filter(s => s.occupied).length;
  const available = total - occupied;
  const percent = total > 0 ? Math.round((occupied / total) * 100) : 0;
  
  document.getElementById('statTotalSpots').textContent = total;
  document.getElementById('statOccupiedSpots').textContent = occupied;
  document.getElementById('statOccupiedPercent').textContent = percent;
  document.getElementById('statAvailableSpots').textContent = available;
  document.getElementById('statRevenue').textContent = `฿${revenue.toLocaleString('th-TH', { minimumFractionDigits: 2 })}`;
}

// Populate drop-down inputs dynamically
function populateDropdowns() {
  // 1. Check-in Slot Select options (only free slots)
  const slotSelect = document.getElementById('selectSlot');
  const currentVal = slotSelect.value;
  slotSelect.innerHTML = '';
  
  const freeSlots = slots.filter(s => !s.occupied);
  if (freeSlots.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '-- ช่องจอดรถเต็ม --';
    slotSelect.appendChild(opt);
  } else {
    freeSlots.forEach(slot => {
      const opt = document.createElement('option');
      opt.value = slot.id;
      opt.textContent = `${slot.id} ${slot.isVip ? '(★ VIP)' : ''}`;
      slotSelect.appendChild(opt);
    });
    
    // Retain previous value if still free, otherwise select first available
    if (freeSlots.some(s => s.id === currentVal)) {
      slotSelect.value = currentVal;
    }
  }

  // 2. Active Cars Select for Checkouts (only occupied slots)
  const activeCarSelect = document.getElementById('selectActiveCar');
  const currentActiveCarVal = activeCarSelect.value;
  activeCarSelect.innerHTML = '<option value="">-- เลือกทะเบียนรถที่กำลังจอด --</option>';
  
  const occupiedSlots = slots.filter(s => s.occupied && s.vehicle);
  occupiedSlots.forEach(slot => {
    const opt = document.createElement('option');
    opt.value = slot.id; // Store slotId to fetch details easily
    opt.textContent = `ทะเบียน: ${slot.vehicle.plate} (ช่องจอด: ${slot.id})`;
    activeCarSelect.appendChild(opt);
  });
  
  if (occupiedSlots.some(s => s.id === currentActiveCarVal)) {
    activeCarSelect.value = currentActiveCarVal;
  }
}

// Render active parked cars list table
function renderActiveTable() {
  const tbody = document.getElementById('activeParkingTableBody');
  tbody.innerHTML = '';
  
  const occupiedSlots = slots.filter(s => s.occupied && s.vehicle);
  
  if (occupiedSlots.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">ไม่มีรถจอดอยู่ในขณะนี้</td></tr>`;
    return;
  }
  
  occupiedSlots.forEach(slot => {
    const tr = document.createElement('tr');
    
    const timeIn = new Date(slot.vehicle.timeIn);
    const dateStr = timeIn.toLocaleString('th-TH', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    
    // Calculate live dynamic elapsed time
    const elapsedMinutes = Math.floor((new Date() - timeIn) / (60 * 1000));
    const hours = Math.floor(elapsedMinutes / 60);
    const mins = elapsedMinutes % 60;
    const elapsedStr = `${hours > 0 ? hours + ' ชั่วโมง ' : ''}${mins} นาที`;
    
    const vehicleTypeBadge = slot.vehicle.type === 'moto' ? 'moto' : slot.vehicle.type === 'truck' ? 'truck' : 'car';
    const vehicleTypeText = slot.vehicle.type === 'moto' ? 'จักรยานยนต์' : slot.vehicle.type === 'truck' ? 'รถบรรทุก/VIP' : 'รถยนต์ส่วนบุคคล';
    
    tr.innerHTML = `
      <td class="td-slot">${slot.id} ${slot.isVip ? '<span style="color:var(--warning)">★</span>' : ''}</td>
      <td class="td-plate">${slot.vehicle.plate}</td>
      <td><span class="badge-type ${vehicleTypeBadge}">${vehicleTypeText}</span></td>
      <td>${dateStr}</td>
      <td>${elapsedStr}</td>
      <td style="text-align: center;">
        <button class="btn-action-checkout" onclick="quickTriggerCheckout('${slot.id}')">เช็คเอาท์</button>
      </td>
    `;
    
    tbody.appendChild(tr);
  });
}

// Render transaction log table
function renderHistoryTable() {
  const tbody = document.getElementById('historyParkingTableBody');
  tbody.innerHTML = '';
  
  if (history.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">ไม่มีประวัติการเช็คเอาท์ในวันนี้</td></tr>`;
    return;
  }
  
  // Display latest transactions on top
  const sortedHistory = [...history].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  
  sortedHistory.forEach(log => {
    const tr = document.createElement('tr');
    
    const timeOut = new Date(log.timestamp);
    const timeStr = timeOut.toLocaleString('th-TH', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    
    const typeClass = log.type === 'moto' ? 'moto' : log.type === 'truck' ? 'truck' : 'car';
    const typeText = log.type === 'moto' ? 'จักรยานยนต์' : log.type === 'truck' ? 'รถบรรทุก/VIP' : 'รถยนต์';
    
    tr.innerHTML = `
      <td>${timeStr}</td>
      <td class="td-slot">${log.slotId}</td>
      <td class="td-plate">${log.plate}</td>
      <td><span class="badge-type ${typeClass}">${typeText}</span></td>
      <td>${log.durationStr}</td>
      <td style="font-weight: 700; color: var(--primary)">฿${log.amount.toFixed(2)}</td>
      <td><span class="badge-status success">สำเร็จ</span></td>
    `;
    
    tbody.appendChild(tr);
  });
}

// Update label matching rates in checkin form
function updateRateEstimate() {
  const type = document.getElementById('selectType').value;
  const rate = RATES[type] || 30;
  document.getElementById('rateLabel').textContent = `${rate} บาท/ชั่วโมง`;
}

// Action Tab Switcher (Check-in / Check-out tabs)
function switchActionTab(tabName) {
  const checkInTab = document.getElementById('tabCheckIn');
  const checkOutTab = document.getElementById('tabCheckOut');
  const checkInPanel = document.getElementById('checkInPanel');
  const checkOutPanel = document.getElementById('checkOutPanel');
  
  if (tabName === 'checkin') {
    checkInTab.classList.add('active');
    checkOutTab.classList.remove('active');
    checkInPanel.classList.add('active');
    checkOutPanel.classList.remove('active');
  } else {
    checkInTab.classList.remove('active');
    checkOutTab.classList.add('active');
    checkInPanel.classList.remove('active');
    checkOutPanel.classList.add('active');
    
    // Clear bill estimate if no car is selected
    if (!document.getElementById('selectActiveCar').value) {
      cancelCheckoutBill();
    }
  }
}

// Zone map switcher
function switchZone(zone) {
  currentZoneFilter = zone;
  
  // Toggle active class on zone buttons
  const buttons = document.querySelectorAll('.zone-switch .zone-btn');
  buttons.forEach(btn => {
    const btnText = btn.textContent;
    if (zone === 'all' && btnText.includes('ทั้งหมด')) btn.classList.add('active');
    else if (zone === 'A' && btnText.includes('โซน A')) btn.classList.add('active');
    else if (zone === 'B' && btnText.includes('โซน B')) btn.classList.add('active');
    else btn.classList.remove('active');
  });
  
  renderMap();
}

// Input Check-in Actions
function handleCheckIn() {
  const plate = document.getElementById('inputPlate').value.trim();
  const slotId = document.getElementById('selectSlot').value;
  const type = document.getElementById('selectType').value;
  const customTimeIn = document.getElementById('inputTimeIn').value;
  
  if (!plate || !slotId || !type) {
    alert("กรุณากรอกข้อมูลทะเบียนรถและช่องจอดให้ครบถ้วน!");
    return;
  }
  
  const slotIndex = slots.findIndex(s => s.id === slotId);
  if (slotIndex === -1 || slots[slotIndex].occupied) {
    alert("ช่องจอดนี้ไม่ว่างในขณะนี้!");
    return;
  }
  
  const timeIn = customTimeIn ? new Date(customTimeIn).toISOString() : new Date().toISOString();
  
  // Set occupied
  slots[slotIndex].occupied = true;
  slots[slotIndex].vehicle = {
    plate,
    type,
    timeIn
  };
  
  // Save & Reset UI
  saveState();
  updateUI();
  
  // Reset Form inputs
  document.getElementById('inputPlate').value = '';
  resetCheckInTimeField();
  
  // UI Feedbacks
  alert(`เช็คอินเข้าสำเร็จ: ทะเบียน ${plate} เข้าช่องจอด ${slotId}`);
}

// Calculate Bill Logic
function calculateBill() {
  const slotId = document.getElementById('selectActiveCar').value;
  const billBox = document.getElementById('billBox');
  const noBillMessage = document.getElementById('noBillMessage');
  
  if (!slotId) {
    cancelCheckoutBill();
    return;
  }
  
  const slot = slots.find(s => s.id === slotId);
  if (!slot || !slot.occupied || !slot.vehicle) {
    cancelCheckoutBill();
    return;
  }
  
  // Calculate rates
  const now = new Date();
  const timeIn = new Date(slot.vehicle.timeIn);
  
  // Ensure check-out time is not before check-in time
  let timeOut = now;
  if (timeOut < timeIn) {
    timeOut = timeIn;
  }
  
  const diffMs = timeOut - timeIn;
  const diffMins = Math.floor(diffMs / (60 * 1000));
  
  // Hourly Calculation Policy:
  // - First 15 minutes is free
  // - Over 15 mins starts counting hour.
  // - Fractions of subsequent hours: if excess exceeds 15 mins, round up to next full hour.
  let billHours = 0;
  let amount = 0;
  
  if (diffMins > 15) {
    const hoursPart = Math.floor(diffMins / 60);
    const minsPart = diffMins % 60;
    
    billHours = hoursPart;
    if (minsPart > 15) {
      billHours += 1;
    }
    
    // Ensure at least 1 hour is billed if total elapsed time exceeds 15 mins
    if (billHours === 0) {
      billHours = 1;
    }
    
    const ratePerHour = RATES[slot.vehicle.type] || 30;
    amount = billHours * ratePerHour;
  }
  
  // Compute text descriptors
  const hrText = Math.floor(diffMins / 60);
  const minText = diffMins % 60;
  const durationString = `${hrText > 0 ? hrText + ' ชั่วโมง ' : ''}${minText} นาที`;
  
  // Save calculation info locally for checkout confirmation
  selectedCheckoutVehicle = {
    slotId,
    plate: slot.vehicle.plate,
    type: slot.vehicle.type,
    timeIn: slot.vehicle.timeIn,
    timeOut: timeOut.toISOString(),
    durationStr: durationString,
    amount
  };
  
  // Populate UI
  document.getElementById('billVehicleType').textContent = slot.vehicle.type.toUpperCase();
  document.getElementById('billPlate').textContent = slot.vehicle.plate;
  document.getElementById('billSlot').textContent = slot.id;
  document.getElementById('billTimeIn').textContent = timeIn.toLocaleString('th-TH');
  document.getElementById('billTimeOut').textContent = timeOut.toLocaleString('th-TH');
  document.getElementById('billDuration').textContent = `${durationString} (คิดเงิน ${billHours} ชม.)`;
  document.getElementById('billRate').textContent = `${RATES[slot.vehicle.type]} บาท/ชม. (ฟรี 15 นาทีแรก)`;
  document.getElementById('billTotalAmount').textContent = `฿${amount.toFixed(2)}`;
  
  // Animate toggle
  billBox.style.display = 'block';
  noBillMessage.style.display = 'none';
}

function confirmCheckOut() {
  if (!selectedCheckoutVehicle) return;
  
  const { slotId, plate, type, timeIn, timeOut, durationStr, amount } = selectedCheckoutVehicle;
  
  // 1. Write to history
  const logId = history.length > 0 ? Math.max(...history.map(h => h.id)) + 1 : 1001;
  const newLog = {
    id: logId,
    plate,
    slotId,
    type,
    timeIn,
    timeOut,
    durationStr,
    amount,
    timestamp: timeOut
  };
  history.push(newLog);
  
  // 2. Increment Daily Revenue
  revenue += amount;
  
  // 3. Clear slot occupancy
  const slotIndex = slots.findIndex(s => s.id === slotId);
  if (slotIndex !== -1) {
    slots[slotIndex].occupied = false;
    slots[slotIndex].vehicle = null;
  }
  
  // 4. Save & Refresh
  saveState();
  updateUI();
  cancelCheckoutBill();
  
  // Switch back to checkin for convenience
  switchActionTab('checkin');
  
  alert(`เช็คเอาท์สำเร็จ! ป้ายทะเบียน: ${plate} จ่ายค่าบริการ ฿${amount.toFixed(2)} ยืนยันปล่อยช่องจอด ${slotId}`);
}

function cancelCheckoutBill() {
  selectedCheckoutVehicle = null;
  document.getElementById('selectActiveCar').value = '';
  document.getElementById('billBox').style.display = 'none';
  document.getElementById('noBillMessage').style.display = 'flex';
}

// Clear transaction logs
function clearParkingHistory() {
  if (confirm("คุณแน่ใจหรือไม่ว่าต้องการล้างประวัติการทำรายการจอดรถทั้งหมด? (ยอดรายได้สะสมจะยังคงอยู่)")) {
    history = [];
    saveState();
    renderHistoryTable();
  }
}
