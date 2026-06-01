// State Variables
let currentUser = "";
let currentRole = "user";
let products = [];
let settings = {
  activeRound: 1,
  round1Locked: false,
  round2Locked: true
};
let logs = [];
let filterMode = "location"; // "location" or "alphabet"
let selectedFilterValue = "";
let searchQuery = "";
let ws = null;
let html5QrScanner = null;
let dashCardFilter = "all";
let users = [];

// Audio Feedback for scans (synthesized via Web Audio API - no external assets needed!)
function playScanSound(success = true) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    if (success) {
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1200, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } else {
      osc.frequency.setValueAtTime(150, ctx.currentTime);
      osc.frequency.linearRampToValueAtTime(80, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    }
  } catch (e) {
    console.warn("Audio context not supported or blocked by user gesture:", e);
  }
}

// Check session on page load
window.addEventListener('DOMContentLoaded', () => {
  // Always connect WebSocket first so we get the users list immediately!
  initWebSocket();

  // Load saved credentials if any
  const savedUser = localStorage.getItem('newmed_user');
  const savedRole = localStorage.getItem('newmed_role');
  
  if (savedUser && savedRole) {
    currentUser = savedUser;
    currentRole = savedRole;
    loginSuccess();
  }
  
  // Set up Drag and Drop event listeners
  const dropZone = document.getElementById('dropZone');
  if (dropZone) {
    ['dragenter', 'dragover'].forEach(eventName => {
      dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--primary)';
        dropZone.style.backgroundColor = 'var(--primary-light)';
      }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
      dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        dropZone.style.borderColor = 'var(--border-focus)';
        dropZone.style.backgroundColor = 'var(--bg-app)';
      }, false);
    });

    dropZone.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      const files = dt.files;
      if (files.length > 0) {
        document.getElementById('excelFileInput').files = files;
        handleExcelImport({ target: { files: files } });
      }
    }, false);
  }
});

// Role Switcher on Login Page
function setLoginRole(role) {
  currentRole = role;
  document.getElementById('roleUserBtn').classList.toggle('active', role === 'user');
  document.getElementById('roleAdminBtn').classList.toggle('active', role === 'admin');
  document.getElementById('pinCodeGroup').style.display = role === 'admin' ? 'block' : 'none';
  if (role === 'admin') {
    document.getElementById('pinInput').setAttribute('required', 'true');
  } else {
    document.getElementById('pinInput').removeAttribute('required');
  }
}

// Form login submit
document.getElementById('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const usernameVal = document.getElementById('usernameInput').value.trim().toLowerCase();
  
  // Find user in database users
  const userRecord = users.find(u => u.username.toLowerCase() === usernameVal);
  if (!userRecord) {
    alert("⚠️ ไม่พบชื่อผู้ใช้งานนี้ในระบบ! โปรดให้ผู้ดูแลระบบ (Admin) เพิ่มชื่อของคุณก่อนเข้าใช้งาน");
    return;
  }
  
  if (userRecord.role !== currentRole) {
    alert(`⚠️ บทบาทไม่ตรงกัน! บัญชี ${userRecord.username} คือบทบาท ${userRecord.role === 'admin' ? 'Admin' : 'User'}`);
    return;
  }
  
  if (currentRole === 'admin') {
    const pinVal = document.getElementById('pinInput').value;
    if (pinVal !== userRecord.pin) {
      alert("⚠️ รหัสผ่านสำหรับ Admin ไม่ถูกต้อง!");
      return;
    }
  }
  
  currentUser = userRecord.username; // Keep original casing
  localStorage.setItem('newmed_user', currentUser);
  localStorage.setItem('newmed_role', currentRole);
  
  loginSuccess();
});

function loginSuccess() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appScreen').style.display = 'block';
  
  // Render user information
  document.getElementById('headerUserDisplay').textContent = `พนักงาน: ${currentUser}`;
  const roleBadge = document.getElementById('headerRoleBadge');
  roleBadge.textContent = currentRole === 'admin' ? 'Admin / ผู้ดูแล' : 'Staff / พนักงาน';
  roleBadge.style.backgroundColor = currentRole === 'admin' ? 'var(--secondary-light)' : 'var(--primary-light)';
  roleBadge.style.color = currentRole === 'admin' ? 'var(--secondary)' : 'var(--primary-hover)';
  
  // Show admin navigation tab if admin
  document.getElementById('tabAdminPanel').style.display = currentRole === 'admin' ? 'block' : 'none';
  
  // Connect to Real-time WebSockets if not already connected
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    initWebSocket();
  }
}

function logout() {
  localStorage.removeItem('newmed_user');
  localStorage.removeItem('newmed_role');
  currentUser = "";
  currentRole = "user";
  
  if (ws) {
    ws.close();
  }
  
  // Reset form inputs
  document.getElementById('usernameInput').value = "";
  document.getElementById('pinInput').value = "";
  
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('appScreen').style.display = 'none';
}

// Serverless Short Polling Synchronization Bridge
let syncIntervalId = null;
let currentSyncVersion = 0;
let isSyncing = false;

async function fetchInitialData() {
  if (isSyncing) return;
  isSyncing = true;
  try {
    const response = await fetch('/api/data');
    if (!response.ok) throw new Error("Failed to fetch initial data");
    const data = await response.json();
    
    products = data.products || [];
    users = data.users || [];
    settings = data.settings || { activeRound: 1, round1Locked: false, round2Locked: true };
    logs = data.logs || [];
    
    // Populate inputs in Admin Settings
    if (currentRole === 'admin') {
      const activeRoundEl = document.getElementById('adminActiveRound');
      const r1LockEl = document.getElementById('lockRound1Check');
      const r2LockEl = document.getElementById('lockRound2Check');
      if (activeRoundEl) activeRoundEl.value = settings.activeRound;
      if (r1LockEl) r1LockEl.checked = settings.round1Locked;
      if (r2LockEl) r2LockEl.checked = settings.round2Locked;
    }
    
    rebuildFilters();
    rebuildDashFilters();
    renderProducts();
    renderDashboard();
    renderAuditLogs();
    renderUsers();
  } catch (e) {
    console.error("Error loading sync data:", e);
  } finally {
    isSyncing = false;
  }
}

function initWebSocket() {
  console.log("Initializing Cloudflare Serverless Sync Bridge...");
  
  // Pull initial data instantly
  fetchInitialData();
  
  // Display client local IP in admin panel if accessible, else default host
  const lanEl = document.getElementById('lanIpAddress');
  if (lanEl) {
    lanEl.textContent = `${window.location.protocol}//${window.location.host}`;
  }
  
  if (syncIntervalId) clearInterval(syncIntervalId);
  
  // Start the 3-second sync polling loop
  syncIntervalId = setInterval(async () => {
    try {
      const res = await fetch('/api/updates');
      if (res.ok) {
        const data = await res.json();
        const serverVersion = Number(data.version || 0);
        if (serverVersion > currentSyncVersion) {
          currentSyncVersion = serverVersion;
          await fetchInitialData();
        }
      }
    } catch (e) {
      console.warn("Polling sync error, retrying...", e);
    }
  }, 3000);
  
  // Mock ws object to prevent errors on global ws references
  ws = {
    readyState: 1, // WebSocket.OPEN
    close: () => {
      if (syncIntervalId) {
        clearInterval(syncIntervalId);
        syncIntervalId = null;
      }
      console.log("Cloudflare sync loop stopped.");
    }
  };
}

// Update Active Round layout and headers
function updateActiveRoundUI() {
  const activeLabel = document.getElementById('activePhaseDisplay');
  const activeLock = document.getElementById('activePhaseLockBadge');
  
  const isLocked = settings.activeRound === 1 ? settings.round1Locked : settings.round2Locked;
  
  activeLabel.textContent = `นับครั้งที่ ${settings.activeRound}`;
  activeLabel.style.backgroundColor = settings.activeRound === 1 ? 'var(--primary)' : 'var(--secondary)';
  
  if (isLocked) {
    activeLock.className = "lock-badge locked";
    activeLock.innerHTML = `<svg style="width: 14.5px; height:14.5px; fill:currentColor" viewBox="0 0 24 24"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg> ปิดระบบ (Locked)`;
  } else {
    activeLock.className = "lock-badge unlocked";
    activeLock.innerHTML = `<svg style="width: 14.5px; height:14.5px; fill:currentColor" viewBox="0 0 24 24"><path d="M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6-5c1.66 0 3 1.34 3 3v2H9V6c0-1.66 1.34-3 3-3zm6 15H6V10h12v10z"/></svg> เปิดให้นับสต๊อก (Active)`;
  }
}

// Build Filter Dropdowns dynamically
function rebuildFilters() {
  const dropdown = document.getElementById('locFilterDropdown');
  
  if (filterMode === 'location') {
    // Collect unique locations sorted
    const locations = [...new Set(products.map(p => p.location))].filter(Boolean).sort();
    
    dropdown.innerHTML = '<option value="">-- เลือก Location --</option>';
    locations.forEach(loc => {
      const opt = document.createElement('option');
      opt.value = loc;
      opt.textContent = `${loc} (${products.filter(p => p.location === loc).length} รายการ)`;
      dropdown.appendChild(opt);
    });
    
    // Restore previous selection if valid
    if (locations.includes(selectedFilterValue)) {
      dropdown.value = selectedFilterValue;
    } else {
      selectedFilterValue = "";
      dropdown.value = "";
    }
  } else if (filterMode === 'alphabet') {
    // Generate unique first letters
    const letters = [...new Set(products.map(p => {
      const char = p.productName ? p.productName.trim().charAt(0) : '';
      return char.toUpperCase();
    }))].filter(char => char && char.match(/[a-zA-Z\u0e01-\u0e2e]/)).sort(); // Thai A-Z, CPM etc.
    
    const container = document.getElementById('filterSelectionArea');
    container.innerHTML = '';
    
    if (letters.length === 0) {
      container.innerHTML = '<p style="color:var(--text-muted)">ไม่พบอักษรนำแรกของชื่อสินค้า</p>';
      return;
    }
    
    const label = document.createElement('label');
    label.style.fontWeight = "600";
    label.style.width = "100%";
    label.style.marginBottom = "6px";
    label.textContent = "เลือกตัวอักษรแรกของสินค้าเพื่อคัดกรอง:";
    container.appendChild(label);
    
    const grid = document.createElement('div');
    grid.className = 'letter-grid';
    
    letters.forEach(letter => {
      const btn = document.createElement('button');
      btn.className = `letter-btn ${selectedFilterValue === letter ? 'active' : ''}`;
      btn.textContent = letter;
      btn.onclick = () => selectAlphabetFilter(letter, btn);
      grid.appendChild(btn);
    });
    
    container.appendChild(grid);
  }
}

// Build Dashboard Filters dynamically
function rebuildDashFilters() {
  const locDropdown = document.getElementById('dashLocDropdown');
  const alphaDropdown = document.getElementById('dashAlphaDropdown');
  
  if (!locDropdown || !alphaDropdown) return;
  
  // 1. Rebuild Location Dropdown
  const currentLocVal = locDropdown.value;
  const locations = [...new Set(products.map(p => p.location))].filter(Boolean).sort();
  
  locDropdown.innerHTML = '<option value="">-- แสดงทั้งหมด --</option>';
  locations.forEach(loc => {
    const opt = document.createElement('option');
    opt.value = loc;
    opt.textContent = loc;
    locDropdown.appendChild(opt);
  });
  
  if (locations.includes(currentLocVal)) {
    locDropdown.value = currentLocVal;
  } else {
    locDropdown.value = "";
  }
  
  // 2. Rebuild Alphabet Dropdown
  const currentAlphaVal = alphaDropdown.value;
  const letters = [...new Set(products.map(p => {
    const char = p.productName ? p.productName.trim().charAt(0) : '';
    return char.toUpperCase();
  }))].filter(char => char && char.match(/[a-zA-Z\u0e01-\u0e2e]/)).sort();
  
  alphaDropdown.innerHTML = '<option value="">-- แสดงทั้งหมด --</option>';
  letters.forEach(letter => {
    const opt = document.createElement('option');
    opt.value = letter;
    opt.textContent = letter;
    alphaDropdown.appendChild(opt);
  });
  
  if (letters.includes(currentAlphaVal)) {
    alphaDropdown.value = currentAlphaVal;
  } else {
    alphaDropdown.value = "";
  }
}

function handleDashFilterChange() {
  renderDashboard();
}

function setDashCardFilter(filterValue) {
  dashCardFilter = filterValue;
  
  if (filterValue === "all") {
    // Reset other inputs to clean state for a full show all!
    if (document.getElementById('dashSearchInput')) document.getElementById('dashSearchInput').value = "";
    if (document.getElementById('dashLocDropdown')) document.getElementById('dashLocDropdown').value = "";
    if (document.getElementById('dashAlphaDropdown')) document.getElementById('dashAlphaDropdown').value = "";
  }
  
  renderDashboard();
}

function selectAlphabetFilter(letter, element) {
  document.querySelectorAll('.letter-btn').forEach(btn => btn.classList.remove('active'));
  
  if (selectedFilterValue === letter) {
    selectedFilterValue = ""; // toggle off
  } else {
    selectedFilterValue = letter;
    element.classList.add('active');
  }
  
  renderProducts();
}

function setFilterMode(mode) {
  filterMode = mode;
  selectedFilterValue = "";
  
  document.getElementById('filterModeLoc').classList.toggle('active', mode === 'location');
  document.getElementById('filterModeAlpha').classList.toggle('active', mode === 'alphabet');
  
  const container = document.getElementById('filterSelectionArea');
  container.innerHTML = '';
  
  if (mode === 'location') {
    container.innerHTML = `
      <label for="locFilterDropdown" id="locFilterLabel" style="font-weight: 600;">เลือกสถานที่คลังสินค้า (Location):</label>
      <select id="locFilterDropdown" class="input-field" style="max-width:360px;" onchange="handleFilterChange()">
        <option value="">-- เลือก Location --</option>
      </select>
    `;
    rebuildFilters();
  } else {
    rebuildFilters();
  }
  
  renderProducts();
}

function handleFilterChange() {
  const dropdown = document.getElementById('locFilterDropdown');
  selectedFilterValue = dropdown.value;
  renderProducts();
}

// Search functionality
function handleSearch() {
  searchQuery = document.getElementById('skuSearchField').value.trim().toLowerCase();
  renderProducts();
}

// Render product list based on filters
function renderProducts() {
  const listContainer = document.getElementById('productList');
  listContainer.innerHTML = '';
  
  // Apply filtering rules
  let filtered = products;
  
  // 1. Text Search override / combine
  if (searchQuery !== "") {
    filtered = filtered.filter(p => 
      p.productCode.toLowerCase().includes(searchQuery) || 
      p.productName.toLowerCase().includes(searchQuery)
    );
  } else {
    // If no search query, filter by selected Location or Alphabet
    if (selectedFilterValue === "") {
      listContainer.innerHTML = `
        <div class="panel-card" style="text-align: center; color: var(--text-muted); padding: 40px 20px;">
          <svg style="width: 48px; height: 48px; margin-bottom: 12px; opacity:0.5; color: var(--text-muted)" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
          <div style="font-size: 16px; font-weight:600; color:var(--text-main); margin-bottom:4px;">กรุณาเลือกเงื่อนไขคัดกรอง</div>
          เลือกสถานที่ (Location) หรือตัวอักษรด้านบนเพื่อเริ่มทำการป้อนข้อมูลนับสต๊อก
        </div>
      `;
      return;
    }
    
    if (filterMode === 'location') {
      filtered = filtered.filter(p => p.location === selectedFilterValue);
    } else {
      filtered = filtered.filter(p => p.productName && p.productName.trim().charAt(0).toUpperCase() === selectedFilterValue);
    }
  }
  
  if (filtered.length === 0) {
    listContainer.innerHTML = `
      <div class="panel-card" style="text-align: center; color: var(--text-muted); padding: 32px 20px;">
        🔍 ไม่พบรายการสินค้าตามเงื่อนไขที่เลือก
      </div>
    `;
    return;
  }
  
  // Decide which input field is editable in UI based on active round and filter mode
  const activeRound = settings.activeRound;
  const isRound1 = activeRound === 1;
  const isLocked = isRound1 ? settings.round1Locked : settings.round2Locked;
  const targetField = isRound1 
    ? (filterMode === 'location' ? 'count_l1' : 'count_a1')
    : (filterMode === 'location' ? 'count_l2' : 'count_a2');
    
  filtered.forEach(p => {
    const card = document.createElement('div');
    card.className = 'product-card slide-up';
    card.id = `prodCard-${p.productNo}`;
    
    const countVal = p[targetField];
    const displayCountVal = countVal === null ? "" : countVal;
    
    // Prefix stamp variables
    const prefix = targetField.substring(6); // "l1", "a1", "l2", "a2"
    const userStamped = p[`user_${prefix}`];
    const dateStamped = p[`datetime_${prefix}`];
    
    let stampText = `<span style="color:var(--text-muted);">ยังไม่ถูกบันทึก</span>`;
    if (userStamped && dateStamped) {
      const dt = new Date(dateStamped);
      const timeStr = `${dt.getHours().toString().padStart(2, '0')}:${dt.getMinutes().toString().padStart(2, '0')}`;
      stampText = `ผู้บันทึก: <span class="stamp-user">${userStamped}</span> (${timeStr})`;
    }
    
    card.innerHTML = `
      <div class="product-info-column">
        <div class="product-meta">
          <span class="sku-badge">${p.productCode}</span>
          <span class="loc-badge">${p.location}</span>
          <span style="background-color: var(--primary-light); color: var(--primary-hover); padding: 2px 6px; border-radius: 4px;">${p.unit}</span>
        </div>
        <div class="product-title">${p.productName}</div>
        <div class="product-stock-reference">
          <span>สต๊อกในระบบ: <strong class="stock-value">${p.systemQty} ${p.unit}</strong></span>
          ${currentRole === 'admin' ? `<span>ราคาเฉลี่ย: ฿${p.averagePrice.toFixed(2)}</span>` : ''}
        </div>
      </div>
      
      <div class="product-count-area">
        <div class="counter-control">
          <button class="counter-btn" onclick="adjustCount(${p.productNo}, '${targetField}', -1)" ${isLocked ? 'disabled' : ''}>-</button>
          <input type="number" 
                 id="input-${p.productNo}" 
                 class="counter-input" 
                 placeholder="-" 
                 value="${displayCountVal}" 
                 onblur="saveCount(${p.productNo}, '${targetField}', this.value)"
                 onkeydown="if(event.key==='Enter') this.blur()"
                 inputmode="numeric"
                 ${isLocked ? 'disabled' : ''}>
          <button class="counter-btn" onclick="adjustCount(${p.productNo}, '${targetField}', 1)" ${isLocked ? 'disabled' : ''}>+</button>
        </div>
        
        <div class="saved-indicator" id="saved-${p.productNo}">
          <svg fill="currentColor" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"></path></svg>
          <span>บันทึกแล้ว</span>
        </div>
        
        <div class="stamp-info" id="stamp-${p.productNo}">${stampText}</div>
      </div>
    `;
    
    listContainer.appendChild(card);
  });
}

// Single card real-time flash update
function updateProductUIItem(product) {
  const card = document.getElementById(`prodCard-${product.productNo}`);
  if (!card) return; // Not in currently rendered filter view, skip UI flash
  
  // Decide active field
  const activeRound = settings.activeRound;
  const isRound1 = activeRound === 1;
  const targetField = isRound1 
    ? (filterMode === 'location' ? 'count_l1' : 'count_a1')
    : (filterMode === 'location' ? 'count_l2' : 'count_a2');
    
  const input = document.getElementById(`input-${product.productNo}`);
  const stamp = document.getElementById(`stamp-${product.productNo}`);
  const saved = document.getElementById(`saved-${product.productNo}`);
  
  const value = product[targetField];
  
  if (input && document.activeElement !== input) {
    input.value = value === null ? "" : value;
  }
  
  // Update timestamp stamp
  const prefix = targetField.substring(6); // "l1", "a1", etc
  const userStamped = product[`user_${prefix}`];
  const dateStamped = product[`datetime_${prefix}`];
  
  if (userStamped && dateStamped) {
    const dt = new Date(dateStamped);
    const timeStr = `${dt.getHours().toString().padStart(2, '0')}:${dt.getMinutes().toString().padStart(2, '0')}`;
    stamp.innerHTML = `ผู้บันทึก: <span class="stamp-user">${userStamped}</span> (${timeStr})`;
  } else {
    stamp.innerHTML = `<span style="color:var(--text-muted);">ยังไม่ถูกบันทึก</span>`;
  }
  
  // micro-animation checking effect
  if (saved) {
    saved.classList.add('show');
    saved.style.animation = 'glowCheck 0.6s ease-out';
    setTimeout(() => {
      saved.classList.remove('show');
      saved.style.animation = '';
    }, 1500);
  }
  
  // Subtle card background flash
  card.style.transition = 'none';
  card.style.backgroundColor = 'var(--primary-light)';
  setTimeout(() => {
    card.style.transition = 'background-color 0.8s ease';
    card.style.backgroundColor = 'var(--bg-card)';
  }, 100);
}

// Adjust Count buttons
function adjustCount(productNo, field, amount) {
  const input = document.getElementById(`input-${productNo}`);
  if (!input) return;
  
  let currentVal = input.value === "" ? 0 : Number(input.value);
  let newVal = Math.max(0, currentVal + amount);
  input.value = newVal;
  
  saveCount(productNo, field, newVal);
}

// Save count API trigger
function saveCount(productNo, field, value) {
  // If empty input or invalid character, set to null
  const cleanedVal = value === "" || isNaN(value) ? null : Number(value);
  
  // Optimistically flash save checkmark
  const indicator = document.getElementById(`saved-${productNo}`);
  if (indicator) indicator.classList.add('show');
  
  fetch('/api/products/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productNo,
      field,
      value: cleanedVal,
      username: currentUser
    })
  })
  .then(res => res.json())
  .then(data => {
    if (data.error) {
      alert("⚠️ บันทึกข้อมูลล้มเหลว: " + data.error);
      if (indicator) indicator.classList.remove('show');
      renderProducts(); // refresh UI to original values
    } else {
      // WebSocket will broadcast and handle stamp update for all, including us!
      setTimeout(() => {
        if (indicator) indicator.classList.remove('show');
      }, 1000);
    }
  })
  .catch(err => {
    console.error("Save API failed:", err);
    if (indicator) indicator.classList.remove('show');
  });
}

// Render Dashboard reports
function renderDashboard() {
  const activeRound = settings.activeRound;
  
  // 1. We count overall progress cards based on the entire products list
  let overallCounted = 0;
  let overallRemaining = 0;
  let overallDiscrepancy = 0;
  let overallDiffQty = 0;
  let overallDiffValue = 0;
  
  products.forEach(p => {
    const qtyR1 = (p.count_l1 || 0) + (p.count_a1 || 0);
    const qtyR2 = (p.count_l2 || 0) + (p.count_a2 || 0);
    const isCountedR1 = p.count_l1 !== null || p.count_a1 !== null;
    const isCountedR2 = p.count_l2 !== null || p.count_a2 !== null;
    
    let netCount = 0;
    let isActiveCounted = false;
    
    if (isCountedR2) {
      netCount = qtyR2;
      isActiveCounted = true;
    } else if (isCountedR1) {
      netCount = qtyR1;
      isActiveCounted = true;
    }
    
    if (isActiveCounted) {
      overallCounted++;
    } else {
      overallRemaining++;
    }
    
    const variance = netCount - p.systemQty;
    const monetaryDiff = variance * p.averagePrice;
    
    if (isActiveCounted && variance !== 0) {
      overallDiscrepancy++;
      overallDiffQty += Math.abs(variance);
      overallDiffValue += Math.abs(monetaryDiff);
    }
  });
  
  // Set overall stats values on dashboard cards
  const totalCount = products.length;
  document.getElementById('dashCountedUnique').textContent = `${overallCounted} / ${totalCount}`;
  const pct = totalCount > 0 ? Math.round((overallCounted / totalCount) * 100) : 0;
  document.getElementById('dashCountedPercent').textContent = pct;
  document.getElementById('dashRemainingUnique').textContent = overallRemaining;
  document.getElementById('dashDiscrepancyCount').textContent = overallDiscrepancy;
  document.getElementById('dashTotalDiffQty').textContent = overallDiffQty;
  document.getElementById('dashTotalDiffVal').textContent = `฿${overallDiffValue.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;

  // Update card active styles visually
  const cardCounted = document.getElementById('cardCounted');
  const cardRemaining = document.getElementById('cardRemaining');
  const cardDiscrepancy = document.getElementById('cardDiscrepancy');
  const cardVariance = document.getElementById('cardVariance');
  
  if (cardCounted) cardCounted.classList.toggle('active-card', dashCardFilter === 'counted');
  if (cardRemaining) cardRemaining.classList.toggle('active-card', dashCardFilter === 'remaining');
  if (cardDiscrepancy) cardDiscrepancy.classList.toggle('active-card', dashCardFilter === 'discrepancy');
  if (cardVariance) cardVariance.classList.toggle('active-card', dashCardFilter === 'variance');

  // 2. Read filter inputs for dashboard table filtering
  const searchVal = document.getElementById('dashSearchInput') ? document.getElementById('dashSearchInput').value.trim().toLowerCase() : "";
  const locVal = document.getElementById('dashLocDropdown') ? document.getElementById('dashLocDropdown').value : "";
  const alphaVal = document.getElementById('dashAlphaDropdown') ? document.getElementById('dashAlphaDropdown').value : "";
  
  // 3. Filter products for the table
  let filtered = products;
  
  // Apply card filter first
  if (dashCardFilter === "counted") {
    filtered = filtered.filter(p => {
      return p.count_l1 !== null || p.count_a1 !== null || p.count_l2 !== null || p.count_a2 !== null;
    });
  } else if (dashCardFilter === "remaining") {
    filtered = filtered.filter(p => {
      return p.count_l1 === null && p.count_a1 === null && p.count_l2 === null && p.count_a2 === null;
    });
  } else if (dashCardFilter === "discrepancy" || dashCardFilter === "variance") {
    filtered = filtered.filter(p => {
      const isCountedR1 = p.count_l1 !== null || p.count_a1 !== null;
      const isCountedR2 = p.count_l2 !== null || p.count_a2 !== null;
      const isActiveCounted = isCountedR2 || isCountedR1;
      if (!isActiveCounted) return false;
      
      const qtyR1 = (p.count_l1 || 0) + (p.count_a1 || 0);
      const qtyR2 = (p.count_l2 || 0) + (p.count_a2 || 0);
      const netCount = isCountedR2 ? qtyR2 : qtyR1;
      return netCount - p.systemQty !== 0;
    });
  }
  
  if (searchVal !== "") {
    filtered = filtered.filter(p => 
      p.productCode.toLowerCase().includes(searchVal) || 
      p.productName.toLowerCase().includes(searchVal) || 
      p.location.toLowerCase().includes(searchVal)
    );
  }
  
  if (locVal !== "") {
    filtered = filtered.filter(p => p.location === locVal);
  }
  
  if (alphaVal !== "") {
    filtered = filtered.filter(p => p.productName && p.productName.trim().charAt(0).toUpperCase() === alphaVal);
  }
  
  // 4. Render filtered rows in table tbody
  const reportBody = document.getElementById('discrepancyTableBody');
  reportBody.innerHTML = '';
  
  // Columns sums for filtered rows
  let sumSysQty = 0;
  let sumL1 = 0; let hasL1 = false;
  let sumA1 = 0; let hasA1 = false;
  let sumR1 = 0; let hasR1 = false;
  let sumL2 = 0; let hasL2 = false;
  let sumA2 = 0; let hasA2 = false;
  let sumR2 = 0; let hasR2 = false;
  let sumNet = 0; let hasNet = false;
  let sumVar = 0;
  let sumValVar = 0;

  filtered.forEach((p, idx) => {
    const qtyR1 = (p.count_l1 || 0) + (p.count_a1 || 0);
    const qtyR2 = (p.count_l2 || 0) + (p.count_a2 || 0);
    const isCountedR1 = p.count_l1 !== null || p.count_a1 !== null;
    const isCountedR2 = p.count_l2 !== null || p.count_a2 !== null;
    
    let netCount = 0;
    let isActiveCounted = false;
    
    if (isCountedR2) {
      netCount = qtyR2;
      isActiveCounted = true;
    } else if (isCountedR1) {
      netCount = qtyR1;
      isActiveCounted = true;
    }
    
    const variance = netCount - p.systemQty;
    const monetaryDiff = variance * p.averagePrice;
    
    // Accumulate sums
    sumSysQty += p.systemQty;
    if (p.count_l1 !== null) { sumL1 += p.count_l1; hasL1 = true; }
    if (p.count_a1 !== null) { sumA1 += p.count_a1; hasA1 = true; }
    if (isCountedR1) { sumR1 += qtyR1; hasR1 = true; }
    
    if (p.count_l2 !== null) { sumL2 += p.count_l2; hasL2 = true; }
    if (p.count_a2 !== null) { sumA2 += p.count_a2; hasA2 = true; }
    if (isCountedR2) { sumR2 += qtyR2; hasR2 = true; }
    
    if (isActiveCounted) {
      sumNet += netCount;
      hasNet = true;
      sumVar += variance;
      sumValVar += monetaryDiff;
    }
    
    const tr = document.createElement('tr');
    
    if (!isActiveCounted) {
      tr.style.opacity = 0.65;
    } else if (variance === 0) {
      tr.className = 'row-match';
    } else if (Math.abs(variance) >= 50) {
      tr.className = 'row-diff-major';
    } else {
      tr.className = 'row-diff-minor';
    }
    
    let statusBadge = `<span style="color:var(--text-muted); font-weight:600;">ยังไม่นับ</span>`;
    if (isActiveCounted) {
      if (variance === 0) {
        statusBadge = `<span style="color:var(--success); font-weight:700;">🟢 ยอดตรง</span>`;
      } else if (variance > 0) {
        statusBadge = `<span style="color:var(--warning); font-weight:700;">📈 เกิน (+${variance})</span>`;
      } else {
        statusBadge = `<span style="color:var(--danger); font-weight:700;">📉 ขาด (${variance})</span>`;
      }
    }
    
    tr.innerHTML = `
      <td>${p.productNo}</td>
      <td><strong>${p.productCode}</strong></td>
      <td>${p.productName}</td>
      <td><span class="loc-badge">${p.location}</span></td>
      <td><strong>${p.systemQty}</strong></td>
      <!-- Round 1 detailed sums -->
      <td>${p.count_l1 !== null ? p.count_l1 : '-'}</td>
      <td>${p.count_a1 !== null ? p.count_a1 : '-'}</td>
      <td style="font-weight:600;">${isCountedR1 ? qtyR1 : '-'}</td>
      <!-- Round 2 detailed sums -->
      <td>${p.count_l2 !== null ? p.count_l2 : '-'}</td>
      <td>${p.count_a2 !== null ? p.count_a2 : '-'}</td>
      <td style="font-weight:600;">${isCountedR2 ? qtyR2 : '-'}</td>
      
      <td><strong style="color:var(--primary-hover); font-size:14.5px;">${isActiveCounted ? netCount : '-'}</strong></td>
      <td style="font-weight:700;">${isActiveCounted ? (variance > 0 ? `+${variance}` : variance) : '-'}</td>
      <td>${isActiveCounted ? `฿${monetaryDiff.toLocaleString('th-TH', {minimumFractionDigits:2, maximumFractionDigits:2})}` : '-'}</td>
      <td>${statusBadge}</td>
    `;
    
    reportBody.appendChild(tr);
  });
  
  if (filtered.length === 0) {
    reportBody.innerHTML = '<tr><td colspan="15" style="text-align: center; color: var(--text-muted); padding: 24px 0;">ไม่พบข้อมูลสินค้าตามคัดกรอง หรือยังไม่มีสินค้าถูกนำเข้า</td></tr>';
  }
  
  // 5. Render foot totals row inside discrepancyTableFoot
  const reportFoot = document.getElementById('discrepancyTableFoot');
  if (reportFoot) {
    reportFoot.innerHTML = '';
    
    if (filtered.length > 0) {
      const footTr = document.createElement('tr');
      footTr.innerHTML = `
        <td colspan="4" style="text-align: right; padding: 12px 16px;">ผลรวมของข้อมูลที่กรอง (Total Sum):</td>
        <td><strong>${sumSysQty}</strong></td>
        <td>${hasL1 ? sumL1 : '-'}</td>
        <td>${hasA1 ? sumA1 : '-'}</td>
        <td style="font-weight:700;">${hasR1 ? sumR1 : '-'}</td>
        <td>${hasL2 ? sumL2 : '-'}</td>
        <td>${hasA2 ? sumA2 : '-'}</td>
        <td style="font-weight:700;">${hasR2 ? sumR2 : '-'}</td>
        <td><strong>${hasNet ? sumNet : '-'}</strong></td>
        <td style="font-weight:700; color:${sumVar === 0 ? 'var(--text-main)' : (sumVar > 0 ? 'var(--warning)' : 'var(--danger)')}">${sumVar > 0 ? `+${sumVar}` : sumVar}</td>
        <td style="font-weight:700; color:${sumValVariance === 0 ? 'var(--text-main)' : (sumValVariance > 0 ? 'var(--warning)' : 'var(--danger)')}">฿${sumValVariance.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
        <td></td>
      `;
      reportFoot.appendChild(footTr);
    }
  }
}

// Render Audit log events
function renderAuditLogs() {
  const container = document.getElementById('auditLogContainer');
  if (!container) return;
  
  container.innerHTML = '';
  
  if (logs.length === 0) {
    container.innerHTML = '<div class="audit-item">ไม่มีกิจกรรมความเคลื่อนไหวในประวัติ</div>';
    return;
  }
  
  logs.forEach(log => {
    const item = document.createElement('div');
    
    // Choose styling based on action contents
    let levelClass = '';
    if (log.action.includes('อัปเดต') || log.action.includes('ล็อก')) {
      levelClass = 'warning';
    } else if (log.action.includes('นับสินค้า')) {
      levelClass = 'success';
    }
    
    item.className = `audit-item ${levelClass}`;
    
    const dt = new Date(log.timestamp);
    const dateStr = `${dt.getDate()}/${dt.getMonth()+1} ${dt.getHours().toString().padStart(2, '0')}:${dt.getMinutes().toString().padStart(2, '0')}:${dt.getSeconds().toString().padStart(2, '0')}`;
    
    item.innerHTML = `
      <div>
        <span class="audit-user">${log.username}</span>
        <span>${log.action}</span>
      </div>
      <span class="audit-time">${dateStr}</span>
    `;
    
    container.appendChild(item);
  });
}

// Tab switcher logic
function switchTab(tabId) {
  // Toggle Nav active state
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  document.getElementById(`tab${tabId.charAt(0).toUpperCase() + tabId.slice(1)}`).classList.add('active');
  
  // Hide all sections
  document.getElementById('sectStockCount').style.display = 'none';
  document.getElementById('sectDashboard').style.display = 'none';
  document.getElementById('sectAdminPanel').style.display = 'none';
  
  // Show active
  document.getElementById(`sect${tabId.charAt(0).toUpperCase() + tabId.slice(1)}`).style.display = 'block';
  
  // Auto recalculate or refresh when switching to dashboard
  if (tabId === 'dashboard') {
    renderDashboard();
  }
}

// Admin settings updates
function updateAdminSettings() {
  const activeRound = Number(document.getElementById('adminActiveRound').value);
  const round1Locked = document.getElementById('lockRound1Check').checked;
  const round2Locked = document.getElementById('lockRound2Check').checked;
  
  fetch('/api/settings/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: currentUser,
      settings: {
        activeRound,
        round1Locked,
        round2Locked
      }
    })
  })
  .then(res => res.json())
  .then(data => {
    if (data.error) {
      alert("⚠️ บันทึกการตั้งค่าล้มเหลว: " + data.error);
    }
  });
}

// Reset stock counts or rebuild entire system
function triggerSystemReset() {
  const confirmWipe = confirm("⚠️ คุณแน่ใจหรือไม่ว่าต้องการรีเซ็ตข้อมูลระบบ?\n\n- กด 'ตกลง' เพื่อรีเซ็ตค่ากลับเป็นสินค้าทดลองตัวอย่างจากระบบ\n- กด 'ยกเลิก' เพื่อล้างข้อมูลตัวเลขนับสินค้าเท่านั้น แต่คงรายการสินค้าที่อิมพอร์ตไว้");
  
  fetch('/api/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: currentUser,
      clearCountsOnly: !confirmWipe
    })
  })
  .then(res => res.json())
  .then(data => {
    alert("🟢 ดำเนินการรีเซ็ตระบบและซิงโครไนซ์ข้อมูลเรียบร้อยแล้ว!");
  });
}

// Excel Import parsing using SheetJS
function handleExcelImport(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;
  
  const file = files[0];
  const reader = new FileReader();
  
  reader.onload = (e) => {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      
      // Parse first sheet
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const jsonRaw = XLSX.utils.sheet_to_json(worksheet);
      
      if (jsonRaw.length === 0) {
        alert("⚠️ ไฟล์ Excel ว่างเปล่า หรือไม่ถูกต้อง");
        return;
      }
      
      // Send raw records to server api for standardization
      fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: currentUser,
          products: jsonRaw
        })
      })
      .then(res => res.json())
      .then(resData => {
        if (resData.error) {
          alert("⚠️ นำเข้าไฟล์ Excel ล้มเหลว: " + resData.error);
        } else {
          alert(`🟢 นำเข้าสินค้าใหม่สำเร็จจำนวน ${resData.count} รายการ เรียบร้อยแล้ว!`);
          document.getElementById('excelFileInput').value = '';
          switchTab('stockCount'); // return to counter
        }
      });
      
    } catch (err) {
      console.error(err);
      alert("⚠️ เกิดข้อผิดพลาดในการวิเคราะห์ไฟล์ Excel โปรดตรวจสอบรูปแบบให้ถูกต้อง");
    }
  };
  
  reader.readAsArrayBuffer(file);
}

// Excel export generator using SheetJS in browser
function exportToExcel() {
  if (products.length === 0) {
    alert("⚠️ ไม่มีข้อมูลสินค้าในการจัดส่งออกไฟล์ Excel");
    return;
  }
  
  // Map our database schema into an elegant layout for the audit report
  const exportData = products.map(p => {
    // Round 1 sum
    const isCountedR1 = p.count_l1 !== null || p.count_a1 !== null;
    const r1Sum = isCountedR1 ? (p.count_l1 || 0) + (p.count_a1 || 0) : null;
    
    // Round 2 sum
    const isCountedR2 = p.count_l2 !== null || p.count_a2 !== null;
    const r2Sum = isCountedR2 ? (p.count_l2 || 0) + (p.count_a2 || 0) : null;
    
    // Final Net evaluated count based on hierarchy
    let netCount = null;
    let activeSource = "ไม่ได้นับ";
    
    if (isCountedR2) {
      netCount = r2Sum;
      activeSource = "นับรอบที่ 2 (หลัก)";
    } else if (isCountedR1) {
      netCount = r1Sum;
      activeSource = "นับรอบที่ 1";
    }
    
    const variance = netCount !== null ? netCount - p.systemQty : null;
    const monetaryDiff = variance !== null ? variance * p.averagePrice : null;
    
    let resultStatus = "ยังไม่ได้นับ";
    if (netCount !== null) {
      if (variance === 0) resultStatus = "ยอดตรง (Matched)";
      else if (variance > 0) resultStatus = "ยอดเกิน (Excess)";
      else resultStatus = "ยอดขาด (Shortage)";
    }
    
    return {
      "ลำดับ (No)": p.productNo,
      "รหัสสินค้า (Product Code / SKU)": p.productCode,
      "ชื่อสินค้า (Product Name)": p.productName,
      "สถานที่เก็บ (Location)": p.location,
      "สต๊อกตามระบบ (System Qty)": p.systemQty,
      "หน่วยนับ (Unit)": p.unit,
      "ราคาเฉลี่ย (Average Price)": p.averagePrice,
      "ราคารวมในระบบ (Total Amount)": p.totalAmount,
      "นับครั้งที่ 1: Location (count_l1)": p.count_l1 !== null ? p.count_l1 : "-",
      "ผู้บันทึกรอบ 1 (Location)": p.user_l1 || "-",
      "นับครั้งที่ 1: อักษร (count_a1)": p.count_a1 !== null ? p.count_a1 : "-",
      "ผู้บันทึกรอบ 1 (อักษร)": p.user_a1 || "-",
      "นับครั้งที่ 2: Location (count_l2)": p.count_l2 !== null ? p.count_l2 : "-",
      "ผู้บันทึกรอบ 2 (Location)": p.user_l2 || "-",
      "นับครั้งที่ 2: อักษร (count_a2)": p.count_a2 !== null ? p.count_a2 : "-",
      "ผู้บันทึกรอบ 2 (อักษร)": p.user_a2 || "-",
      "ยอดนับสุทธิ (Net Counted Qty)": netCount !== null ? netCount : "-",
      "ส่วนต่างสต๊อก (Variance Qty)": variance !== null ? variance : "-",
      "ผลต่างราคา (Value Variance)": monetaryDiff !== null ? monetaryDiff : "-",
      "สรุปผลการตรวจสอบ (Audit Result)": resultStatus
    };
  });
  
  // Create XLSX Worksheet & Workbook
  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Stock Count Audit Report");
  
  // Apply visual styling properties or column widths automatically
  const cols = [
    { wch: 8 },  // No
    { wch: 22 }, // SKU
    { wch: 35 }, // Name
    { wch: 15 }, // Loc
    { wch: 18 }, // Sys Qty
    { wch: 10 }, // Unit
    { wch: 14 }, // Avg Price
    { wch: 16 }, // Tot Amt
    { wch: 15 }, // L1 Count
    { wch: 16 }, // L1 User
    { wch: 15 }, // A1 Count
    { wch: 16 }, // A1 User
    { wch: 15 }, // L2 Count
    { wch: 16 }, // L2 User
    { wch: 15 }, // A2 Count
    { wch: 16 }, // A2 User
    { wch: 18 }, // Net Count
    { wch: 16 }, // Variance Qty
    { wch: 18 }, // Val Variance
    { wch: 22 }  // Audit Result
  ];
  worksheet['!cols'] = cols;
  
  // Export binary structure and download file
  const today = new Date();
  const dateStr = `${today.getFullYear()}-${(today.getMonth()+1).toString().padStart(2,'0')}-${today.getDate().toString().padStart(2,'0')}`;
  const filename = `NewMed_Stock_Report_${dateStr}.xlsx`;
  
  XLSX.writeFile(workbook, filename);
  playScanSound(true);
}

// Camera Scanner operations using html5-qrcode library
function openScanner() {
  const modal = document.getElementById('scannerModal');
  const feedback = document.getElementById('scannerFeedback');
  modal.style.display = 'flex';
  feedback.textContent = "กำลังค้นหากล้องและเปิดใช้งาน...";
  
  // Start html5 QR scanner
  try {
    html5QrScanner = new Html5Qrcode("reader");
    const config = { fps: 10, qrbox: { width: 250, height: 180 } };
    
    html5QrScanner.start(
      { facingMode: "environment" }, // back camera prefer
      config,
      onScanSuccess,
      onScanFailure
    ).then(() => {
      feedback.textContent = "กล้องพร้อมสแกน! จ่อบาร์โค้ดหน้าสินค้าได้เลย...";
    }).catch(err => {
      console.error("Camera open error:", err);
      feedback.innerHTML = `<span style="color:var(--danger)">⚠️ เปิดกล้องไม่สำเร็จ: โปรดอนุญาตสิทธิ์การเข้าถึงกล้องถ่ายภาพ</span>`;
    });
  } catch (e) {
    console.error(e);
    feedback.innerHTML = `<span style="color:var(--danger)">⚠️ ข้อผิดพลาดสแกนเนอร์</span>`;
  }
}

function closeScanner() {
  const modal = document.getElementById('scannerModal');
  modal.style.display = 'none';
  
  if (html5QrScanner) {
    html5QrScanner.stop().then(() => {
      console.log("Scanner stopped.");
    }).catch(err => {
      console.warn("Scanner stop warning:", err);
    });
    html5QrScanner = null;
  }
}

function onScanSuccess(decodedText, decodedResult) {
  const feedback = document.getElementById('scannerFeedback');
  const skuQuery = decodedText.trim();
  
  feedback.innerHTML = `<span style="color:var(--success)">🎯 สแกนสำเร็จ: ${skuQuery}</span>`;
  playScanSound(true);
  
  // Search product in database matching SKU
  const matched = products.find(p => p.productCode.toLowerCase() === skuQuery.toLowerCase());
  
  if (matched) {
    feedback.innerHTML += `<br><span style="color:var(--success)">พบสินค้า: ${matched.productName}</span>`;
    
    // Clear normal searching input
    document.getElementById('skuSearchField').value = matched.productCode;
    searchQuery = matched.productCode.toLowerCase();
    
    // Turn off filters so we display search overrides
    selectedFilterValue = ""; 
    
    setTimeout(() => {
      closeScanner();
      renderProducts();
      
      // Auto-focus the input of matched product card for quick typing!
      setTimeout(() => {
        const input = document.getElementById(`input-${matched.productNo}`);
        if (input) {
          input.focus();
          input.select();
        }
      }, 300);
      
    }, 1200);
  } else {
    feedback.innerHTML += `<br><span style="color:var(--danger)">❌ ไม่พบสินค้ารหัส ${skuQuery} ในระบบ</span>`;
    playScanSound(false);
  }
}

function onScanFailure(error) {
  // This fails silently on frame decoding issues, no need to spam logs.
}

// ==========================================
// 👥 USER MANAGEMENT FUNCTIONALITIES (ADMIN)
// ==========================================

function toggleManageRolePin() {
  const role = document.getElementById('manageRole').value;
  const pinGroup = document.getElementById('managePinGroup');
  const pinInput = document.getElementById('managePin');
  
  if (role === 'admin') {
    pinGroup.style.display = 'block';
    pinInput.setAttribute('required', 'true');
  } else {
    pinGroup.style.display = 'none';
    pinInput.removeAttribute('required');
    pinInput.value = '';
  }
}

function renderUsers() {
  const tableBody = document.getElementById('usersTableBody');
  if (!tableBody) return;
  
  tableBody.innerHTML = '';
  
  if (users.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">ไม่พบข้อมูลผู้ใช้ในระบบ</td></tr>';
    return;
  }
  
  users.forEach((user, idx) => {
    const tr = document.createElement('tr');
    
    // Disable delete button for the currently logged-in user OR if there's only 1 admin left
    const isSelf = user.username.toLowerCase() === currentUser.toLowerCase();
    const isAdmin = user.role === 'admin';
    const totalAdmins = users.filter(u => u.role === 'admin').length;
    const canDelete = !isSelf && (!isAdmin || totalAdmins > 1);
    
    // PIN display masking (hover to reveal)
    const pinDisplay = user.pin 
      ? `<span class="pin-masked" title="ชี้เพื่อดู PIN" style="letter-spacing:2px; font-weight:600; cursor:help;">****</span>` 
      : `<span style="color:var(--text-muted); font-style:italic;">-</span>`;
      
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><strong>${user.username}</strong> ${isSelf ? '<span class="user-badge" style="padding:1px 6px; font-size:10px;">คุณ</span>' : ''}</td>
      <td>
        <span class="user-badge" style="background-color: ${user.role === 'admin' ? 'var(--secondary-light)' : 'var(--primary-light)'}; color: ${user.role === 'admin' ? 'var(--secondary)' : 'var(--primary-hover)'}">
          ${user.role === 'admin' ? '⚙️ Admin' : '👥 User'}
        </span>
      </td>
      <td onmouseenter="this.querySelector('.pin-masked') ? this.querySelector('.pin-masked').textContent='${user.pin}' : null"
          onmouseleave="this.querySelector('.pin-masked') ? this.querySelector('.pin-masked').textContent='****' : null">
        ${pinDisplay}
      </td>
      <td style="text-align: center;">
        <button class="btn btn-outline" onclick="editUser(${user.id})" style="padding: 4px 10px; font-size: 12.5px; margin-right:4px;">✏️ แก้ไข</button>
        <button class="btn btn-danger" onclick="deleteUser(${user.id})" style="padding: 4px 10px; font-size: 12.5px;" ${canDelete ? '' : 'disabled'}>🗑️ ลบ</button>
      </td>
    `;
    
    tableBody.appendChild(tr);
  });
}

function handleUserFormSubmit() {
  const id = document.getElementById('manageUserId').value;
  const username = document.getElementById('manageUsername').value.trim();
  const role = document.getElementById('manageRole').value;
  const pin = document.getElementById('managePin').value;
  
  if (!username) {
    alert("โปรดกรอกชื่อผู้ใช้งาน");
    return;
  }
  
  fetch('/api/users/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: id ? Number(id) : null,
      username,
      role,
      pin: role === 'admin' ? pin : null,
      adminUsername: currentUser
    })
  })
  .then(res => res.json())
  .then(data => {
    if (data.error) {
      alert("⚠️ บันทึกผู้ใช้ไม่สำเร็จ: " + data.error);
    } else {
      alert("🟢 บันทึกข้อมูลผู้ใช้งานเรียบร้อยแล้ว!");
      resetUserForm();
    }
  })
  .catch(err => {
    console.error("User save error:", err);
  });
}

function editUser(userId) {
  const user = users.find(u => u.id === userId);
  if (!user) return;
  
  document.getElementById('manageUserId').value = user.id;
  document.getElementById('manageUsername').value = user.username;
  document.getElementById('manageRole').value = user.role;
  document.getElementById('managePin').value = user.pin || '';
  
  document.getElementById('userFormTitle').innerHTML = `✏️ แก้ไขผู้ใช้งาน: ${user.username}`;
  document.getElementById('cancelUserEditBtn').style.display = 'inline-flex';
  
  toggleManageRolePin();
}

function deleteUser(userId) {
  const user = users.find(u => u.id === userId);
  if (!user) return;
  
  const confirmDel = confirm(`⚠️ คุณแน่ใจหรือไม่ว่าต้องการลบผู้ใช้งาน: ${user.username}?`);
  if (!confirmDel) return;
  
  fetch('/api/users/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: userId,
      adminUsername: currentUser
    })
  })
  .then(res => res.json())
  .then(data => {
    if (data.error) {
      alert("⚠️ ลบผู้ใช้ไม่สำเร็จ: " + data.error);
    } else {
      alert("🟢 ลบผู้ใช้งานเรียบร้อยแล้ว!");
    }
  })
  .catch(err => {
    console.error("User delete error:", err);
  });
}

function resetUserForm() {
  document.getElementById('manageUserId').value = '';
  document.getElementById('manageUsername').value = '';
  document.getElementById('manageRole').value = 'user';
  document.getElementById('managePin').value = '';
  
  document.getElementById('userFormTitle').innerHTML = `➕ เพิ่มผู้ใช้งานใหม่ (Add User)`;
  document.getElementById('cancelUserEditBtn').style.display = 'none';
  
  toggleManageRolePin();
}
