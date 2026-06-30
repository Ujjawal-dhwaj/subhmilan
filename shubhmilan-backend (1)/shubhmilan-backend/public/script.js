

(function(){

  const DB_USERS = 'sm_users';
  const DB_INTERESTS = 'sm_interests';
  const DB_MESSAGES = 'sm_messages';
  const DB_SESSION = 'sm_session';

  /* ---------- Backend-backed live cache ----------
     Real data (users/interests/messages) now lives on our own Node.js backend
     (see server.js), stored server-side, so different people on different
     devices/browsers see each other and can chat. We keep in-memory caches
     synced via REST fetches + Socket.IO "*-updated" events, so the rest of
     the app's code (which reads with getDB(key)) doesn't need to change. ---------- */
  const API_BASE = ''; // same-origin: page is served by our own backend
  let usersCache = [];
  let interestsCache = [];
  let messagesCache = [];

  function getDB(key){
    if(key === DB_USERS) return usersCache;
    if(key === DB_INTERESTS) return interestsCache;
    if(key === DB_MESSAGES) return messagesCache;
    return [];
  }

  function uid(prefix){ return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2,7); }

  async function apiGet(path){
    const r = await fetch(API_BASE + path);
    if(!r.ok) throw new Error((await r.json().catch(()=>({}))).error || 'Request failed');
    return r.json();
  }
  async function apiPost(path, body){
    const r = await fetch(API_BASE + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
    });
    const data = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(data.error || 'Request failed');
    return data;
  }
  async function apiPut(path, body){
    const r = await fetch(API_BASE + path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
    });
    const data = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  async function refreshUsers(){ usersCache = await apiGet('/api/users'); }
  async function refreshInterests(){ interestsCache = await apiGet('/api/interests'); }
  async function refreshMessages(){ messagesCache = await apiGet('/api/messages'); }

  function rerenderActiveView(){
    const activeEl = document.querySelector('.view.active-view');
    if(!activeEl) return;
    const name = activeEl.id.replace('view-', '');
    if(name === 'dashboard') renderDashboard();
    if(name === 'matches') renderMatches();
    if(name === 'chat') renderChatThreads(activeChatUserId);
    if(name === 'profileEdit') renderProfileEdit();
  }

  function initBackendSync(){
    if(typeof io === 'undefined'){
      showToast('Backend se connect nahi ho saka. Server chal raha hai ya nahi check karein.');
      return;
    }
    const socket = io();
    socket.on('users-updated', async () => { await refreshUsers(); refreshAuthUI(); rerenderActiveView(); });
    socket.on('interests-updated', async () => { await refreshInterests(); rerenderActiveView(); });
    socket.on('messages-updated', async () => { await refreshMessages(); rerenderActiveView(); });
    socket.on('connect_error', () => showToast('Backend se connection nahi ban raha — server chal raha hai? (npm start)'));
  }

  function getSession(){ try{ return JSON.parse(localStorage.getItem(DB_SESSION)); }catch(e){ return null; } }
  function setSession(userId){ localStorage.setItem(DB_SESSION, JSON.stringify({ userId })); }
  function clearSession(){ localStorage.removeItem(DB_SESSION); }

  function getCurrentUser(){
    const s = getSession();
    if(!s) return null;
    return getDB(DB_USERS).find(u => u.id === s.userId) || null;
  }

  /* ---------- Avatar generator (inline SVG) ---------- */
  const MAROON = '#5C0E1E', MAROON_D = '#3E0813', GOLD = '#C9A24B', GOLD_L = '#E4C97A', BLUSH='#E8C4C4';
  function initialsOf(name){
    return name.trim().split(/\s+/).slice(0,2).map(w => w[0].toUpperCase()).join('');
  }
  function avatarColors(gender){
    return gender === 'female' ? { bg: BLUSH, fg: MAROON_D } : { bg: MAROON, fg: GOLD_L };
  }
  function avatarDataUri(name, gender, size){
    const { bg, fg } = avatarColors(gender);
    const initials = initialsOf(name || '?');
    const fontSize = size === 'sm' ? 34 : 150;
    const vb = size === 'sm' ? '0 0 100 100' : '0 0 400 400';
    const cx = size === 'sm' ? 50 : 200, cy = size === 'sm' ? 62 : 235, r = size === 'sm' ? 50 : 200;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">
      <rect width="100%" height="100%" fill="${bg}"/>
      <text x="${size==='sm'?50:200}" y="${cy}" font-family="Georgia, serif" font-size="${fontSize}" fill="${fg}" text-anchor="middle" font-weight="600">${initials}</text>
    </svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  /* ============================================================
     VIEW ROUTER
  ============================================================ */
  const views = ['landing','auth','dashboard','matches','profileEdit','chat'];
  function showView(name, opts){
    opts = opts || {};
    views.forEach(v => {
      const el = document.getElementById('view-' + v);
      if(el) el.classList.toggle('active-view', v === name);
    });
    window.scrollTo({ top:0, behavior:'instant' in window ? 'instant' : 'auto' });
    document.getElementById('navbar').classList.remove('menu-open');

    if(name === 'auth'){
      setAuthTab(opts.tab || 'register');
    }
    if(name === 'dashboard') renderDashboard();
    if(name === 'matches') renderMatches();
    if(name === 'profileEdit') renderProfileEdit();
    if(name === 'chat') renderChatThreads(opts.openWith);

    const navbar = document.getElementById('navbar');
    navbar.classList.toggle('opaque', name !== 'landing');
  }

  /* ============================================================
     AUTH GUARD + NAV STATE
  ============================================================ */
  function refreshAuthUI(){
    const user = getCurrentUser();
    document.body.classList.toggle('is-logged-in', !!user);
    if(user){
      document.getElementById('navUserName').textContent = user.name.split(' ')[0];
      document.getElementById('navUserAvatar').textContent = initialsOf(user.name);
      document.getElementById('navUserAvatar').style.background = avatarColors(user.gender).bg;
      document.getElementById('navUserAvatar').style.color = avatarColors(user.gender).fg;
    }
  }

  function requireAuth(viewName, opts){
    const user = getCurrentUser();
    if(!user){ showView('auth', { tab:'login' }); showToast('Pehle login karein'); return; }
    showView(viewName, opts);
  }

  /* ============================================================
     NAVBAR WIRING
  ============================================================ */
  document.getElementById('logoHome').addEventListener('click', (e) => { e.preventDefault(); showView('landing'); });

  document.querySelectorAll('.nav-links a[data-view]').forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const v = a.dataset.view;
      if(v === 'landing') showView('landing');
      else requireAuth(v);
    });
  });

  document.getElementById('loginNavBtn').addEventListener('click', () => showView('auth', { tab:'login' }));
  document.getElementById('registerNavBtn').addEventListener('click', () => showView('auth', { tab:'register' }));
  document.getElementById('heroLoginBtn').addEventListener('click', () => showView('auth', { tab:'login' }));
  document.getElementById('heroRegisterBtn').addEventListener('click', () => showView('auth', { tab:'register' }));
  document.getElementById('aboutRegisterBtn').addEventListener('click', () => showView('auth', { tab:'register' }));
  document.getElementById('ctaRegisterBtn').addEventListener('click', () => showView('auth', { tab:'register' }));

  document.getElementById('logoutBtn').addEventListener('click', () => {
    clearSession();
    refreshAuthUI();
    showView('landing');
    showToast('Aap logout ho gaye hain');
  });

  const hamburger = document.getElementById('hamburger');
  hamburger.addEventListener('click', () => document.getElementById('navbar').classList.toggle('menu-open'));

  window.addEventListener('scroll', () => {
    const navbar = document.getElementById('navbar');
    const onLanding = document.getElementById('view-landing').classList.contains('active-view');
    if(onLanding) navbar.classList.toggle('scrolled', window.scrollY > 40);
  });

  /* ============================================================
     AUTH TABS
  ============================================================ */
  function setAuthTab(tab){
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    document.getElementById('registerForm').classList.toggle('hidden', tab !== 'register');
    document.getElementById('loginForm').classList.toggle('hidden', tab !== 'login');
    hideError('registerError'); hideError('loginError');
  }
  document.querySelectorAll('.auth-tab, .auth-switch a').forEach(el => {
    el.addEventListener('click', (e) => {
      if(el.tagName === 'A') e.preventDefault();
      setAuthTab(el.dataset.tab);
    });
  });

  function showError(id, msg){ const el = document.getElementById(id); el.textContent = msg; el.classList.add('show'); }
  function hideError(id){ const el = document.getElementById(id); el.classList.remove('show'); }

  /* ---------- Register ---------- */
  document.getElementById('registerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    hideError('registerError');

    const name = document.getElementById('regName').value.trim();
    const age = +document.getElementById('regAge').value;
    const gender = document.getElementById('regGender').value;
    const city = document.getElementById('regCity').value.trim();
    const profession = document.getElementById('regProfession').value.trim();
    const mobile = document.getElementById('regMobile').value.trim();
    const password = document.getElementById('regPassword').value;

    if(!name || !age || !gender || !city || !profession || !mobile || !password){
      showError('registerError', 'Kripya sabhi fields bharein.');
      return;
    }
    if(password.length < 4){
      showError('registerError', 'Password kam se kam 4 character ka hona chahiye.');
      return;
    }
    if(!/^\d{10}$/.test(mobile)){
      showError('registerError', 'Mobile number 10 digit ka hona chahiye.');
      return;
    }

    apiPost('/api/register', { name, age, gender, city, profession, mobile, password })
      .then(async ({ user }) => {
        await refreshUsers();
        setSession(user.id);
        refreshAuthUI();
        showToast(`Swagat hai ShubhMilan mein, ${user.name.split(' ')[0]}! \u2728`);
        e.target.reset();
        requireAuth('dashboard');
      })
      .catch(err => showError('registerError', err.message || 'Registration save nahi ho payi.'));
  });

  /* ---------- Login ---------- */
  document.getElementById('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    hideError('loginError');

    const mobile = document.getElementById('loginMobile').value.trim();
    const password = document.getElementById('loginPassword').value;

    apiPost('/api/login', { mobile, password })
      .then(async ({ user }) => {
        await refreshUsers();
        setSession(user.id);
        refreshAuthUI();
        showToast(`Wapas aane par swagat hai, ${user.name.split(' ')[0]}!`);
        e.target.reset();
        requireAuth('dashboard');
      })
      .catch(err => showError('loginError', err.message || 'Mobile number ya password galat hai.'));
  });

  /* ============================================================
     DASHBOARD — browse other users
  ============================================================ */
  let dashFilter = 'all';

  document.querySelectorAll('#view-dashboard .pill').forEach(p => {
    p.addEventListener('click', () => {
      document.querySelectorAll('#view-dashboard .pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      dashFilter = p.dataset.filter;
      renderDashboard();
    });
  });

  function renderDashboard(){
    const me = getCurrentUser();
    if(!me) return;
    document.getElementById('dashUserName').textContent = me.name.split(' ')[0];

    const users = getDB(DB_USERS);
    let others = users.filter(u => u.id !== me.id && u.gender !== me.gender);

    if(dashFilter === 'near'){
      others = others.filter(u => u.city.toLowerCase() === me.city.toLowerCase());
    }

    const interests = getDB(DB_INTERESTS);
    const grid = document.getElementById('profileGrid');
    const empty = document.getElementById('dashEmpty');

    if(others.length === 0){
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    grid.innerHTML = others.map(u => {
      const myInterest = interests.find(i => i.fromId === me.id && i.toId === u.id);
      const theirInterest = interests.find(i => i.fromId === u.id && i.toId === me.id);
      let btnHTML;
      if(myInterest && myInterest.status === 'connected'){
        btnHTML = `<button class="btn-interest connected" data-action="chat" data-id="${u.id}">Chat Karein</button>`;
      } else if(theirInterest && theirInterest.status === 'pending'){
        btnHTML = `<button class="btn-interest" data-action="accept" data-id="${u.id}">Interest Accept Karein</button>`;
      } else if(myInterest && myInterest.status === 'pending'){
        btnHTML = `<button class="btn-interest sent" disabled>Interest Bheja Gaya</button>`;
      } else {
        btnHTML = `<button class="btn-interest" data-action="send" data-id="${u.id}">Interest Bhejein</button>`;
      }

      return `
        <div class="profile-card">
          <div class="card-photo" style="background-image:url('${avatarDataUri(u.name, u.gender)}')">
            <span class="card-verified"><span class="tick">&#10003;</span> Verified Profile</span>
          </div>
          <div class="card-body">
            <h3 class="card-name">${u.name}, ${u.age}</h3>
            <p class="card-meta">${u.profession} &middot; ${u.city}</p>
            <div class="card-tags"><span>${u.gender === 'female' ? 'Vadhu' : 'Var'}</span></div>
            <div class="card-actions">
              ${btnHTML}
              <button class="btn-view" data-action="view" data-id="${u.id}">Profile Dekhein</button>
            </div>
          </div>
        </div>`;
    }).join('');

    attachCardActions();
  }

  function attachCardActions(){
    document.querySelectorAll('#profileGrid [data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        const targetId = btn.dataset.id;
        if(action === 'send') sendInterest(targetId);
        if(action === 'accept') acceptInterest(targetId);
        if(action === 'chat') requireAuth('chat', { openWith: targetId });
        if(action === 'view') openProfileDetail(targetId);
      });
    });
  }

  function sendInterest(targetId){
    const me = getCurrentUser();
    apiPost('/api/interests', { fromId: me.id, toId: targetId }).then(async () => {
      await refreshInterests();
      showToast('Interest bhej diya gaya \u2713');
      rerenderActiveView();
    }).catch(err => { console.error(err); showToast('Interest bhej nahi paya — server check karein'); });
  }

  function acceptInterest(fromUserId){
    const me = getCurrentUser();
    apiPost(`/api/interests/${fromUserId}/accept`, { meId: me.id }).then(async () => {
      await refreshInterests();
      showToast('Interest accept ho gaya! Ab aap chat kar sakte hain \u{1F49E}');
      rerenderActiveView();
    }).catch(err => { console.error(err); showToast('Accept nahi ho paya — server check karein'); });
  }

  /* ============================================================
     PROFILE DETAIL MODAL
  ============================================================ */
  const profileModalOverlay = document.getElementById('profileModalOverlay');
  document.getElementById('profileModalClose').addEventListener('click', closeProfileModal);
  profileModalOverlay.addEventListener('click', (e) => { if(e.target === profileModalOverlay) closeProfileModal(); });

  function openProfileDetail(userId){
    const u = getDB(DB_USERS).find(x => x.id === userId);
    if(!u) return;
    const me = getCurrentUser();
    const interests = getDB(DB_INTERESTS);
    const myInterest = interests.find(i => i.fromId === me.id && i.toId === u.id);
    const theirInterest = interests.find(i => i.fromId === u.id && i.toId === me.id);

    let actionHTML;
    if(myInterest && myInterest.status === 'connected'){
      actionHTML = `<button class="btn btn-gold" data-action="chat" data-id="${u.id}">Chat Karein</button>`;
    } else if(theirInterest && theirInterest.status === 'pending'){
      actionHTML = `<button class="btn btn-gold" data-action="accept" data-id="${u.id}">Interest Accept Karein</button>`;
    } else if(myInterest && myInterest.status === 'pending'){
      actionHTML = `<button class="btn btn-gold" disabled>Interest Bheja Gaya</button>`;
    } else {
      actionHTML = `<button class="btn btn-gold" data-action="send" data-id="${u.id}">Interest Bhejein</button>`;
    }

    document.getElementById('profileDetailBody').innerHTML = `
      <div class="profile-detail-head">
        <span class="profile-detail-avatar" style="background-image:url('${avatarDataUri(u.name, u.gender)}')"></span>
        <div>
          <h2>${u.name}, ${u.age}</h2>
          <p>${u.profession} &middot; ${u.city}</p>
        </div>
      </div>
      <div class="profile-detail-grid">
        <div class="detail-item"><span>Type</span><strong>${u.gender === 'female' ? 'Vadhu (Bride)' : 'Var (Groom)'}</strong></div>
        <div class="detail-item"><span>Umar</span><strong>${u.age} Saal</strong></div>
        <div class="detail-item"><span>Shahar</span><strong>${u.city}</strong></div>
        <div class="detail-item"><span>Profession</span><strong>${u.profession}</strong></div>
      </div>
      <div class="profile-detail-about"><strong>About:</strong> ${u.about ? u.about : 'Is user ne abhi tak apne baare mein kuch nahi likha hai.'}</div>
      <div class="profile-detail-actions">${actionHTML}<button class="btn btn-outline" id="closeDetailBtn">Band Karein</button></div>
    `;
    document.getElementById('closeDetailBtn').addEventListener('click', closeProfileModal);
    document.querySelectorAll('#profileDetailBody [data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if(action === 'send') { sendInterest(u.id); closeProfileModal(); }
        if(action === 'accept') { acceptInterest(u.id); closeProfileModal(); }
        if(action === 'chat') { closeProfileModal(); requireAuth('chat', { openWith: u.id }); }
      });
    });
    profileModalOverlay.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeProfileModal(){
    profileModalOverlay.classList.remove('open');
    document.body.style.overflow = '';
  }

  /* ============================================================
     MATCHES VIEW
  ============================================================ */
  let matchTab = 'received';
  document.querySelectorAll('.match-tab').forEach(t => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.match-tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      matchTab = t.dataset.mtab;
      renderMatches();
    });
  });

  function renderMatches(){
    const me = getCurrentUser();
    if(!me) return;
    const interests = getDB(DB_INTERESTS);
    const users = getDB(DB_USERS);
    const list = document.getElementById('matchList');
    const empty = document.getElementById('matchEmpty');

    function userOf(id){ return users.find(u => u.id === id); }

    let rows = [];

    if(matchTab === 'received'){
      rows = interests.filter(i => i.toId === me.id && i.status === 'pending');
    } else if(matchTab === 'sent'){
      rows = interests.filter(i => i.fromId === me.id && i.status === 'pending');
    } else {
      const seen = new Set();
      rows = interests.filter(i => {
        const isMine = (i.fromId === me.id || i.toId === me.id) && i.status === 'connected';
        if(!isMine) return false;
        const otherId = i.fromId === me.id ? i.toId : i.fromId;
        if(seen.has(otherId)) return false;
        seen.add(otherId);
        return true;
      });
    }

    if(rows.length === 0){
      list.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    list.innerHTML = rows.map(r => {
      const otherId = r.fromId === me.id ? r.toId : r.fromId;
      const other = userOf(otherId);
      if(!other) return '';

      let actionHTML = '';
      if(matchTab === 'received'){
        actionHTML = `<button class="btn btn-gold btn-sm" data-action="accept" data-id="${other.id}">Accept Karein</button>`;
      } else if(matchTab === 'sent'){
        actionHTML = `<span class="match-status pending">Pending</span>`;
      } else {
        actionHTML = `<button class="btn btn-gold btn-sm" data-action="chat" data-id="${other.id}">Chat Karein</button>`;
      }

      return `
        <div class="match-row">
          <span class="match-avatar" style="background-image:url('${avatarDataUri(other.name, other.gender)}')"></span>
          <div class="match-info">
            <h4>${other.name}, ${other.age}</h4>
            <p>${other.profession} &middot; ${other.city}</p>
          </div>
          <div class="match-actions">${actionHTML}</div>
        </div>`;
    }).join('');

    document.querySelectorAll('#matchList [data-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        if(action === 'accept'){ acceptInterest(id); renderMatches(); }
        if(action === 'chat'){ requireAuth('chat', { openWith: id }); }
      });
    });
  }

  /* ============================================================
     PROFILE EDIT
  ============================================================ */
  function renderProfileEdit(){
    const me = getCurrentUser();
    if(!me) return;
    document.getElementById('editAvatar').textContent = initialsOf(me.name);
    document.getElementById('editNamePreview').textContent = me.name;
    document.getElementById('editMetaPreview').textContent = `${me.profession} \u00B7 ${me.city}`;
    document.getElementById('editName').value = me.name;
    document.getElementById('editAge').value = me.age;
    document.getElementById('editCity').value = me.city;
    document.getElementById('editProfession').value = me.profession;
    document.getElementById('editAbout').value = me.about || '';
  }

  document.getElementById('editForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const me = getCurrentUser();
    if(!me) return;
    const patch = {
      name: document.getElementById('editName').value.trim(),
      age: +document.getElementById('editAge').value,
      city: document.getElementById('editCity').value.trim(),
      profession: document.getElementById('editProfession').value.trim(),
      about: document.getElementById('editAbout').value.trim()
    };
    apiPut(`/api/users/${me.id}`, patch).then(async () => {
      await refreshUsers();
      refreshAuthUI();
      renderProfileEdit();
      showToast('Profile update ho gayi \u2713');
    }).catch(err => { console.error(err); showToast('Update nahi ho paya — server check karein'); });
  });

  /* ============================================================
     CHAT VIEW
  ============================================================ */
  let activeChatUserId = null;

  function getConnections(me){
    const interests = getDB(DB_INTERESTS);
    const users = getDB(DB_USERS);
    const seen = new Set();
    const list = [];
    interests.forEach(i => {
      const isMine = (i.fromId === me.id || i.toId === me.id) && i.status === 'connected';
      if(!isMine) return;
      const otherId = i.fromId === me.id ? i.toId : i.fromId;
      if(seen.has(otherId)) return;
      seen.add(otherId);
      const other = users.find(u => u.id === otherId);
      if(other) list.push(other);
    });
    return list;
  }

  function threadIdFor(idA, idB){
    return [idA, idB].sort().join('__');
  }

  function renderChatThreads(openWithId){
    const me = getCurrentUser();
    if(!me) return;
    const connections = getConnections(me);
    const listEl = document.getElementById('chatThreadList');

    if(connections.length === 0){
      listEl.innerHTML = `<div style="padding:20px; font-size:0.85rem; color:var(--muted);">Abhi koi connection nahi hai. Pehle interest accept karein.</div>`;
      document.getElementById('chatEmptyState').classList.remove('hidden');
      document.getElementById('chatActive').classList.add('hidden');
      return;
    }

    const messages = getDB(DB_MESSAGES);

    listEl.innerHTML = connections.map(u => {
      const tId = threadIdFor(me.id, u.id);
      const threadMsgs = messages.filter(m => m.threadId === tId);
      const last = threadMsgs[threadMsgs.length - 1];
      const preview = last ? last.text : 'Baat shuru karein...';
      return `
        <div class="chat-thread ${u.id === activeChatUserId ? 'active' : ''}" data-id="${u.id}">
          <span class="chat-thread-avatar" style="background-image:url('${avatarDataUri(u.name, u.gender)}')"></span>
          <div class="chat-thread-info">
            <h4>${u.name.split(' ')[0]}</h4>
            <p>${preview}</p>
          </div>
        </div>`;
    }).join('');

    document.querySelectorAll('.chat-thread').forEach(t => {
      t.addEventListener('click', () => openChatWith(t.dataset.id));
    });

    const targetId = openWithId || activeChatUserId || connections[0].id;
    openChatWith(targetId);
  }

  function openChatWith(userId){
    const me = getCurrentUser();
    const other = getDB(DB_USERS).find(u => u.id === userId);
    if(!me || !other) return;
    activeChatUserId = userId;

    document.querySelectorAll('.chat-thread').forEach(t => t.classList.toggle('active', t.dataset.id === userId));

    document.getElementById('chatEmptyState').classList.add('hidden');
    document.getElementById('chatActive').classList.remove('hidden');
    document.getElementById('chatHeaderAvatar').style.backgroundImage = `url('${avatarDataUri(other.name, other.gender)}')`;
    document.getElementById('chatHeaderName').textContent = other.name;
    document.getElementById('chatHeaderMeta').textContent = `${other.profession} \u00B7 ${other.city}`;

    renderMessages();
  }

  function renderMessages(){
    const me = getCurrentUser();
    if(!me || !activeChatUserId) return;
    const tId = threadIdFor(me.id, activeChatUserId);
    const messages = getDB(DB_MESSAGES).filter(m => m.threadId === tId);
    const box = document.getElementById('chatMessages');

    if(messages.length === 0){
      box.innerHTML = `<div style="text-align:center; color:var(--muted); font-size:0.85rem; margin-top:30px;">Abhi tak koi message nahi. Namaste keh kar baat shuru karein!</div>`;
      return;
    }

    box.innerHTML = messages.map(m => {
      const mine = m.fromId === me.id;
      const time = new Date(m.createdAt).toLocaleTimeString('en-IN', { hour:'2-digit', minute:'2-digit' });
      return `<div class="chat-bubble ${mine ? 'me' : 'them'}">${escapeHTML(m.text)}<span class="chat-bubble-time">${time}</span></div>`;
    }).join('');

    box.scrollTop = box.scrollHeight;
  }

  function escapeHTML(str){
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  document.getElementById('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const me = getCurrentUser();
    if(!me || !activeChatUserId) return;
    const input = document.getElementById('chatInput');
    const text = input.value.trim();
    if(!text) return;

    const tId = threadIdFor(me.id, activeChatUserId);
    input.value = '';
    apiPost('/api/messages', { threadId: tId, fromId: me.id, toId: activeChatUserId, text })
      .then(refreshMessages).then(() => rerenderActiveView())
      .catch(err => { console.error(err); showToast('Message bhej nahi paya — server check karein'); });
  });

  /* ============================================================
     TOAST
  ============================================================ */
  let toastTimer;
  function showToast(msg){
    const toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
  }

  /* ============================================================
     ANIMATED COUNTERS (landing hero)
  ============================================================ */
  function animateCounters(){
    document.querySelectorAll('.stat-num').forEach(el => {
      if(el.dataset.done) return;
      el.dataset.done = '1';
      const target = +el.dataset.target;
      const duration = 1800;
      const start = performance.now();
      function tick(now){
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const value = Math.floor(eased * target);
        el.textContent = formatNum(value);
        if(progress < 1) requestAnimationFrame(tick);
        else el.textContent = formatNum(target);
      }
      requestAnimationFrame(tick);
    });
  }
  function formatNum(n){
    if(n >= 1000000) return (n/1000000).toFixed(1) + "M+";
    if(n >= 100000) return (n/100000).toFixed(0) + "L+";
    return n.toLocaleString('en-IN');
  }
  const heroStatsEl = document.querySelector('.hero-stats');
  if(heroStatsEl){
    const statsObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => { if(entry.isIntersecting) animateCounters(); });
    }, { threshold: 0.4 });
    statsObserver.observe(heroStatsEl);
  }

  /* ============================================================
     INIT
  ============================================================ */
  Promise.all([refreshUsers(), refreshInterests(), refreshMessages()])
    .catch(err => { console.error(err); showToast('Backend se data load nahi ho paya — server chal raha hai check karein.'); })
    .finally(() => {
      initBackendSync();
      refreshAuthUI();
      showView(getSession() ? 'dashboard' : 'landing');
    });

})();
