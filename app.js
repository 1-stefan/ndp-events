// --- Simple admin credentials (client-side demo only) ---
// Passwords are hashed with SHA-256 and stored in localStorage to avoid plaintext.
// This is still only client-side protection and not suitable for production.
const CREDENTIALS_KEY = 'ndp_credentials'; // JSON {username, passHash}
const AUTH_KEY = 'ndp_auth';
const POINTS_KEY = 'ndp_points';
const FAILED_KEY = 'ndp_failed';
const LOCK_KEY = 'ndp_lock';
const MAX_FAILED = 5;
const LOCK_MS = 5 * 60 * 1000; // 5 minutes

// Initialize map inside the page's `map` element
const map = L.map('map', {zoomControl: true}).setView([37.7749, -122.4194], 13);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '© OpenStreetMap contributors'
}).addTo(map);

// Default sample GeoJSON points with ids
const defaultPoints = {
  "type": "FeatureCollection",
  "features": [
    { "type": "Feature", "properties": {"id": 1, "name": "Point A", "popup": "This is Point A"}, "geometry": {"type": "Point", "coordinates": [-122.4194, 37.7749]} },
    { "type": "Feature", "properties": {"id": 2, "name": "Point B", "popup": "This is Point B"}, "geometry": {"type": "Point", "coordinates": [-122.4294, 37.7799]} },
    { "type": "Feature", "properties": {"id": 3, "name": "Point C", "popup": "This is Point C"}, "geometry": {"type": "Point", "coordinates": [-122.4094, 37.7699]} }
  ]
};

function onEachFeature(feature, layer) {
  if (feature.properties && feature.properties.popup) {
    layer.bindPopup(`<strong>${feature.properties.name}</strong><br>${feature.properties.popup}`);
  }
}

let geoLayer = null;

let USE_BACKEND = false;

async function detectBackend(){
  try{
    const r = await fetch('/api/ping');
    if(r.ok) USE_BACKEND = true;
  }catch(e){ USE_BACKEND = false; }
}

// Backend-aware load/save
async function loadPoints(){
  if(USE_BACKEND){
    try{ const r = await fetch('/api/points'); if(r.ok) return await r.json(); }catch(e){}
    return defaultPoints;
  }
  const stored = localStorage.getItem(POINTS_KEY);
  const src = stored ? JSON.parse(stored) : defaultPoints;
  return src;
}

function savePointsLocal(fc){
  localStorage.setItem(POINTS_KEY, JSON.stringify(fc));
}

async function rebuildLayer(){
  if(geoLayer){ map.removeLayer(geoLayer); }
  const fc = await loadPoints();
  geoLayer = L.geoJSON(fc, {onEachFeature:onEachFeature, pointToLayer: (f,latlng)=>L.marker(latlng)}).addTo(map);
  await buildPointList();
  if (geoLayer.getLayers().length){
    const group = L.featureGroup(geoLayer.getLayers());
    map.fitBounds(group.getBounds().pad(0.2));
  }
}

// --- Crypto helpers (Web Crypto) ---
async function hashString(s){
  const enc = new TextEncoder();
  const data = enc.encode(s);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2,'0')).join('');
}

function getStoredCredentials(){
  const raw = localStorage.getItem(CREDENTIALS_KEY);
  return raw ? JSON.parse(raw) : null;
}

async function setCredentials(username, password){
  const passHash = await hashString(password);
  localStorage.setItem(CREDENTIALS_KEY, JSON.stringify({username: username, passHash: passHash}));
}

async function checkCredentials(username, password){
  const creds = getStoredCredentials();
  if(!creds) return false;
  if(creds.username !== username) return false;
  const passHash = await hashString(password);
  return creds.passHash === passHash;
}

function failedAttempts(){
  return parseInt(localStorage.getItem(FAILED_KEY) || '0', 10);
}

function incrementFailed(){
  const v = failedAttempts() + 1;
  localStorage.setItem(FAILED_KEY, String(v));
  if(v >= MAX_FAILED){
    localStorage.setItem(LOCK_KEY, String(Date.now() + LOCK_MS));
    localStorage.setItem(FAILED_KEY, '0');
  }
}

function resetFailed(){ localStorage.setItem(FAILED_KEY, '0'); localStorage.removeItem(LOCK_KEY); }

function lockUntil(){ return parseInt(localStorage.getItem(LOCK_KEY) || '0', 10); }

function isLocked(){ const until = lockUntil(); return until && Date.now() < until; }

// small helper for ids
function nextId(){
  let max = 0;
  if(geoLayer){
    geoLayer.eachLayer(layer=>{
      const id = layer.feature && layer.feature.properties && layer.feature.properties.id;
      if(typeof id === 'number' && id > max) max = id;
    });
    return max + 1;
  }
  const ids = defaultPoints.features.map(f=>f.properties.id||0);
  return (ids.length?Math.max(...ids):0)+1;
}

// --- Auth UI and behavior ---
const adminBtn = document.getElementById('admin-btn');
const logoutBtn = document.getElementById('logout-btn');
const loginModal = document.getElementById('login-modal');
const modalClose = document.getElementById('modal-close');
const loginForm = document.getElementById('login-form');
const modalTitle = document.getElementById('modal-title');
const confirmLabel = document.getElementById('confirm-label');
const loginMsg = document.getElementById('login-msg');

function isLoggedIn(){ return localStorage.getItem(AUTH_KEY)==='1'; }
function setLoggedIn(val){ localStorage.setItem(AUTH_KEY, val? '1':'0'); renderAuthState(); }

function renderAuthState(){
  if(isLoggedIn()){
    adminBtn.style.display='none'; logoutBtn.style.display='inline-block';
  } else { adminBtn.style.display='inline-block'; logoutBtn.style.display='none'; }
  buildPointList();
}

adminBtn.addEventListener('click', ()=>{
  const creds = getStoredCredentials();
  loginMsg.textContent = '';
  if(!creds){
    modalTitle.textContent = 'Create admin account';
    confirmLabel.style.display = 'block';
  } else {
    modalTitle.textContent = 'Admin login';
    confirmLabel.style.display = 'none';
  }
  loginModal.setAttribute('aria-hidden','false');
  document.getElementById('login-user').focus();
});
modalClose.addEventListener('click', ()=> loginModal.setAttribute('aria-hidden','true'));
logoutBtn.addEventListener('click', ()=>{ if(USE_BACKEND) localStorage.removeItem('ndp_jwt'); setLoggedIn(false); alert('Logged out'); });

loginForm.addEventListener('submit', async e=>{
  e.preventDefault();
  if(isLocked()){
    const until = new Date(lockUntil());
    loginMsg.textContent = `Too many attempts. Try again after ${until.toLocaleTimeString()}.`;
    return;
  }
  const user = document.getElementById('login-user').value.trim();
  const pass = document.getElementById('login-pass').value;
  const passConfirm = document.getElementById('login-pass-confirm').value;

  if(USE_BACKEND){
    // Try register first (server will reject if admin exists), otherwise login
    try{
      const reg = await fetch('/api/register', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username:user,password:pass})});
      if(reg.ok){ const data = await reg.json(); localStorage.setItem('ndp_jwt', data.token); setLoggedIn(true); loginModal.setAttribute('aria-hidden','true'); alert('Admin account created and signed in.'); return; }
      if(reg.status===403){
        // already exists - attempt login
        const r = await fetch('/api/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username:user,password:pass})});
        if(r.ok){ const d = await r.json(); localStorage.setItem('ndp_jwt', d.token); setLoggedIn(true); loginModal.setAttribute('aria-hidden','true'); alert('Signed in'); return; }
        else { incrementFailed(); loginMsg.textContent = 'Invalid credentials.'; return; }
      }
      // other registration error
      const err = await reg.json().catch(()=>({}));
      loginMsg.textContent = err.error || 'Registration failed';
    }catch(err){ loginMsg.textContent = 'Server error'; }
    return;
  }

  // Local fallback (no backend)
  const creds = getStoredCredentials();
  if(!creds){
    // create account
    if(!user || !pass){ loginMsg.textContent='Provide username and password.'; return; }
    if(pass !== passConfirm){ loginMsg.textContent='Passwords do not match.'; return; }
    await setCredentials(user, pass);
    resetFailed();
    setLoggedIn(true);
    loginModal.setAttribute('aria-hidden','true');
    alert('Admin account created and signed in.');
    return;
  }
  // login flow
  const ok = await checkCredentials(user, pass);
  if(ok){ resetFailed(); setLoggedIn(true); loginModal.setAttribute('aria-hidden','true'); alert('Signed in'); }
  else { incrementFailed(); const attempts = failedAttempts(); if(isLocked()){ loginMsg.textContent = 'Too many attempts — locked for 5 minutes.'; } else { loginMsg.textContent = `Invalid credentials. Attempts left: ${MAX_FAILED - attempts}`; } }
});

// --- Point list and edit controls ---
const list = document.getElementById('point-list');

async function buildPointList(){
  if(!list) return;
  list.innerHTML='';
  const fc = await loadPoints();
  fc.features.forEach(f=>{
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href='#'; a.textContent = f.properties.name || 'Point';
    a.onclick = (e)=>{ e.preventDefault(); const layer = findLayerById(f.properties.id); if(layer){ map.setView(layer.getLatLng(),15); layer.openPopup(); } };
    li.appendChild(a);
    if(isLoggedIn()){
      const actions = document.createElement('span'); actions.className='point-actions';
      const editBtn = document.createElement('button'); editBtn.textContent='Edit';
      editBtn.onclick = ()=>{ editPoint(f.properties.id); };
      const delBtn = document.createElement('button'); delBtn.textContent='Delete';
      delBtn.onclick = ()=>{ deletePoint(f.properties.id); };
      actions.appendChild(editBtn); actions.appendChild(delBtn);
      li.appendChild(actions);
    }
    list.appendChild(li);
  });
  // add 'Add point' control when logged in
  if(isLoggedIn()){
    const addLi = document.createElement('li');
    const addBtn = document.createElement('button'); addBtn.textContent = 'Add point (click map)';
    addBtn.onclick = enableAddPointMode;
    addLi.appendChild(addBtn);
    list.insertBefore(addLi, list.firstChild);
  }
}

function findLayerById(id){
  let found = null;
  geoLayer.eachLayer(layer=>{ if(layer.feature && layer.feature.properties && layer.feature.properties.id===id) found = layer; });
  return found;
}

// Add/edit/delete implementations
let addMode = false;
function enableAddPointMode(){ addMode = true; alert('Click on the map to place the new point.'); }

map.on('click', async function(e){
  if(!addMode) return;
  addMode = false;
  const name = prompt('Point name','New point');
  if(!name) return;
  const popup = prompt('Popup text','');
  const id = nextId();
  const feat = { type:'Feature', properties:{id:id, name:name, popup:popup}, geometry:{type:'Point', coordinates:[e.latlng.lng, e.latlng.lat]} };
  if(USE_BACKEND){
    const token = localStorage.getItem('ndp_jwt');
    try{
      const r = await fetch('/api/points', {method:'POST', headers:{'Content-Type':'application/json','Authorization': `Bearer ${token}`}, body: JSON.stringify(feat)});
      if(r.ok){ await rebuildLayer(); } else { alert('Failed to add point (backend)'); }
    }catch(err){ alert('Failed to call backend'); }
  } else {
    const fc = loadPoints(); fc.features.push(feat); savePointsLocal(fc); await rebuildLayer();
  }
});

async function editPoint(id){
  if(USE_BACKEND){
    const fc = await loadPoints();
    const idx = fc.features.findIndex(f=>f.properties.id===id);
    if(idx===-1) return alert('Point not found');
    const cur = fc.features[idx].properties;
    const name = prompt('Name', cur.name);
    if(name==null) return;
    const popup = prompt('Popup', cur.popup||'');
    if(popup==null) return;
    fc.features[idx].properties.name = name;
    fc.features[idx].properties.popup = popup;
    const token = localStorage.getItem('ndp_jwt');
    try{
      const r = await fetch(`/api/points/${id}`, {method:'PUT', headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`}, body: JSON.stringify(fc.features[idx])});
      if(r.ok){ await rebuildLayer(); } else { alert('Failed to update point'); }
    }catch(e){ alert('Failed to call backend'); }
  } else {
    const fc = loadPoints();
    const idx = fc.features.findIndex(f=>f.properties.id===id);
    if(idx===-1) return alert('Point not found');
    const cur = fc.features[idx].properties;
    const name = prompt('Name', cur.name);
    if(name==null) return;
    const popup = prompt('Popup', cur.popup||'');
    if(popup==null) return;
    fc.features[idx].properties.name = name;
    fc.features[idx].properties.popup = popup;
    savePointsLocal(fc); await rebuildLayer();
  }
}

async function deletePoint(id){
  if(!confirm('Delete this point?')) return;
  if(USE_BACKEND){
    const token = localStorage.getItem('ndp_jwt');
    try{
      const r = await fetch(`/api/points/${id}`, {method:'DELETE', headers:{'Authorization':`Bearer ${token}`}});
      if(r.ok){ await rebuildLayer(); } else { alert('Failed to delete point'); }
    }catch(e){ alert('Failed to call backend'); }
  } else {
    const fc = loadPoints();
    const idx = fc.features.findIndex(f=>f.properties.id===id);
    if(idx===-1) return alert('Point not found');
    fc.features.splice(idx,1); savePointsLocal(fc); await rebuildLayer();
  }
}

// Initial setup
(async ()=>{
  await detectBackend();
  if(USE_BACKEND){
    // if backend is present, treat JWT presence as login state
    if(localStorage.getItem('ndp_jwt')) localStorage.setItem(AUTH_KEY,'1'); else localStorage.setItem(AUTH_KEY,'0');
  }
  await rebuildLayer();
  setTimeout(()=>{ map.invalidateSize(); }, 300);
  renderAuthState();
})();
