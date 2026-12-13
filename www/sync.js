'use strict';
/*
 HealthVault server sync layer.
 Loaded after app.js only when the page is served by hv-server.js (window.HV_SERVER).
 The offline app (index.html / the APK) never loads this file.

 It replaces the local-only pieces of app.js:
   load()      -> GET /api/state
   save()      -> diff + push changed records to the server
   A.login/reg/logout/demo/openPt/confirmBook/resetPw/delUser/chPw/exp/wipe
 Everything else (all VIEWS and the medicine engine) runs unchanged.
*/
(function () {
  const TOK = 'hv_tok', SESK = 'hv_ses', DBK = 'hv_db';
  let VERSION = 0;
  let SNAP = { users: {}, appts: {}, settings: null };
  let flushing = false, flushTimer = null, pullTimer = null, lastErr = 0;

  const tok = () => localStorage.getItem(TOK) || '';
  const emptyDB = () => ({ v: 2, users: [], appts: [], settings: { commission: 10 } });

  async function api(method, url, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (tok()) headers.Authorization = 'Bearer ' + tok();
    /* Never let a request hang: a stuck fetch used to leave "thinking..." on
       screen forever. Chat waits longer because a model turn is slow. */
    const limit = /\/api\/chat$/.test(url) ? 45000 : 20000;
    const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) {} }, limit) : null;
    let r;
    try {
      r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('The assistant did not answer in time.');
      throw new Error('Could not reach the server.');
    } finally { if (timer) clearTimeout(timer); }
    let j = null;
    try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && !/\/api\/login$/.test(url)) { signOutLocal(); throw new Error('Your session ended. Sign in again.'); }
    if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
    return j;
  }

  function signOutLocal() {
    localStorage.removeItem(TOK);
    localStorage.removeItem(SESK);
    DB = emptyDB(); SES = null; TAB = null;
    try { render(); } catch (e) {}
  }

  function snapshot() {
    SNAP = { users: {}, appts: {}, settings: JSON.stringify(DB.settings || {}) };
    (DB.users || []).forEach(u => { SNAP.users[u.id] = JSON.stringify(u); });
    (DB.appts || []).forEach(a => { SNAP.appts[a.id] = JSON.stringify(a); });
  }

  function applyState(st) {
    DB = st.db;
    SES = st.me;
    VERSION = st.version;
    localStorage.setItem(SESK, SES);
    localStorage.setItem(DBK, JSON.stringify(DB));
    snapshot();
  }

  async function pull() {
    const st = await api('GET', '/api/state');
    applyState(st);
    return st;
  }

  function pending() {
    if (!DB) return false;
    const us = DB.users || [], as = DB.appts || [];
    for (const u of us) if (SNAP.users[u.id] !== JSON.stringify(u)) return true;
    for (const a of as) if (SNAP.appts[a.id] !== JSON.stringify(a)) return true;
    if (JSON.stringify(DB.settings || {}) !== SNAP.settings) return true;
    return false;
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => { flushTimer = null; flush().catch(() => {}); }, 350);
  }

  async function flush() {
    if (flushing || !DB || !tok()) return;
    if (!pending()) return;
    flushing = true;
    let changed = false, failed = false;
    try {
      for (const u of (DB.users || [])) {
        const s = JSON.stringify(u);
        if (SNAP.users[u.id] === s) continue;
        try { await api('PUT', '/api/users/' + encodeURIComponent(u.id), u); SNAP.users[u.id] = s; changed = true; }
        catch (e) { if (/Not allowed|No such account/.test(e.message)) { SNAP.users[u.id] = s; } else failed = true; }
      }
      for (const a of (DB.appts || [])) {
        const s = JSON.stringify(a);
        if (SNAP.appts[a.id] === s) continue;
        try { await api('PUT', '/api/appts/' + encodeURIComponent(a.id), { status: a.status, rated: a.rated }); SNAP.appts[a.id] = s; changed = true; }
        catch (e) { if (/No such/.test(e.message)) SNAP.appts[a.id] = s; else failed = true; }
      }
      if (JSON.stringify(DB.settings || {}) !== SNAP.settings) {
        try { await api('PUT', '/api/settings', DB.settings); SNAP.settings = JSON.stringify(DB.settings); changed = true; }
        catch (e) { if (/Manager only/.test(e.message)) SNAP.settings = JSON.stringify(DB.settings); else failed = true; }
      }
    } finally { flushing = false; }
    if (failed) { setTimeout(() => { flush().catch(() => {}); }, 4000); }
    if (changed) { try { await pull(); render(); } catch (e) {} }
  }

  /* ---------------------------------------------------------- boot pieces */
  load = async function () {
    if (!tok()) { DB = emptyDB(); SES = null; return; }
    try { await pull(); }
    catch (e) {
      // offline or server down: fall back to the last copy this phone saw
      try {
        DB = JSON.parse(localStorage.getItem(DBK));
        SES = localStorage.getItem(SESK);
      } catch (_) { DB = null; }
      if (!DB) DB = emptyDB();
      if (e && /session ended/i.test(e.message || '')) { DB = emptyDB(); SES = null; }
    }
  };

  save = function () {
    try { localStorage.setItem(DBK, JSON.stringify(DB)); } catch (e) {}
    scheduleFlush();
  };

  /* -------------------------------------------------------------- auth */
  A.login = async function () {
    const e = ($('#le').value || '').trim().toLowerCase(), p = $('#lp').value;
    try {
      const r = await api('POST', '/api/login', { email: e, password: p });
      localStorage.setItem(TOK, r.token);
      SES = r.user.id;
      localStorage.setItem(SESK, SES);
      await pull();
      TAB = null;
      render();
    } catch (err) { toast(err.message || 'Could not sign in'); }
  };

  A.logout = function () {
    api('POST', '/api/logout').catch(() => {});
    localStorage.removeItem(TOK);
    localStorage.removeItem(SESK);
    localStorage.removeItem(DBK);
    DB = emptyDB(); SES = null; TAB = null; VIEWPT = null;
    render();
  };

  A.reg = async function (role) {
    const name = $('#rn').value.trim(), email = $('#re').value.trim().toLowerCase(), pw = $('#rp').value;
    if (!name || !/.+@.+\..+/.test(email) || pw.length < 6) return toast('Fill name, a valid email and a 6+ character password');
    const body = { role, name, email, password: pw };
    if (role === 'patient') body.phone = $('#rph').value;
    else {
      body.specialty = $('#rs').value.trim() || 'General';
      body.city = $('#rc').value;
      body.days = [...document.querySelectorAll('.rd:checked')].map(x => x.value);
      body.from = +$('#rf').value; body.to = +$('#rt').value; body.fee = +$('#rfee').value || 0;
    }
    try {
      const r = await api('POST', '/api/register', body);
      localStorage.setItem(TOK, r.token);
      SES = r.user.id;
      localStorage.setItem(SESK, SES);
      await pull();
      closeModal(); TAB = null; render();
      toast(role === 'patient' ? 'Your ID is ' + r.user.id : 'Waiting for manager approval');
    } catch (err) { toast(err.message || 'Could not create the account'); }
  };

  A.demo = async function () {
    try {
      const r = await api('POST', '/api/login', { email: 'sara.demo@healthvault.app', password: 'Demo@1234' });
      localStorage.setItem(TOK, r.token);
      SES = r.user.id;
      localStorage.setItem(SESK, SES);
      await pull();
      TAB = null; render();
    } catch (err) { toast(err.message || 'Demo patient is not available on this server'); }
  };

  /* -------------------------------------------------------- doctor flow */
  A.openPt = async function () {
    const m = (($('#pid').value || '').toUpperCase().match(/HV-\d{6}/) || [])[0];
    if (!m) return toast('Enter a number like HV-123456');
    try {
      const r = await api('POST', '/api/patient/' + encodeURIComponent(m) + '/open');
      const i = DB.users.findIndex(u => u.id === r.patient.id);
      if (i >= 0) DB.users[i] = r.patient; else DB.users.push(r.patient);
      SNAP.users[r.patient.id] = JSON.stringify(r.patient);
      VIEWPT = m;
      render();
    } catch (err) { VIEWPT = null; toast(err.message || 'Could not open that record'); render(); }
  };

  /* ------------------------------------------------------------ booking */
  A.confirmBook = async function (id) {
    const w = +$('#bt').value;
    if (!w) return toast('Pick a free time');
    try {
      const r = await api('POST', '/api/appts', { doctorId: id, when: w });
      DB.appts.push(r.appt);
      SNAP.appts[r.appt.id] = JSON.stringify(r.appt);
      closeModal(); render(); toast('Booked');
    } catch (err) { toast(err.message || 'Could not book'); }
  };

  /* -------------------------------------------------------------- admin */
  A.resetPw = async function (id) {
    try {
      const r = await api('POST', '/api/admin/reset-password/' + encodeURIComponent(id));
      modal('<h3>Temporary password</h3><p>Give this to ' + esc(r.name) + ':</p><div style="font-size:22px;font-weight:800">' + esc(r.tempPassword) + '</div><br><button class="btn full" onclick="closeModal()">Done</button>');
    } catch (err) { toast(err.message || 'Could not reset'); }
  };

  A.delUser = async function (id) {
    if (!confirm('Delete this account and its data?')) return;
    try {
      await api('DELETE', '/api/users/' + encodeURIComponent(id));
      DB.users = DB.users.filter(x => x.id !== id);
      DB.appts = DB.appts.filter(a => a.patientId !== id && a.doctorId !== id);
      delete SNAP.users[id];
      render();
    } catch (err) { toast(err.message || 'Could not delete'); }
  };

  A.chPw = async function () {
    const p = $('#np').value;
    if (p.length < 8) return toast('At least 8 characters');
    try {
      await api('POST', '/api/password', { password: p });
      toast('Password changed');
    } catch (err) { toast(err.message || 'Could not change it'); }
  };

  A.exp = async function () {
    try {
      const r = await fetch('/api/export', { headers: { Authorization: 'Bearer ' + tok() } });
      if (!r.ok) throw new Error('Manager only');
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'healthvault-export.json';
      a.click();
    } catch (err) { toast(err.message || 'Export failed'); }
  };

  A.wipe = function () {
    toast('Records live on the server now. Ask the operator to reset it.');
  };

  /* ------------------------------------------------------------- polling */
  function startPolling() {
    if (pullTimer) clearInterval(pullTimer);
    pullTimer = setInterval(async () => {
      if (document.hidden || flushing || !tok() || !DB) return;
      if (pending()) return; // our own writes win; they are pushed first
      try {
        const v = await api('GET', '/api/version');
        if (v.version !== VERSION) { await pull(); render(); }
      } catch (e) {}
    }, 8000);
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden || !tok() || !DB || flushing || pending()) return;
      try { const v = await api('GET', '/api/version'); if (v.version !== VERSION) { await pull(); render(); } } catch (e) {}
    });
    window.addEventListener('online', () => { flush().catch(() => {}); });
  }

  /* ---------------------------------------------------------------- boot */
  window.HV = {
    install() {
      window.HV_SERVER = true;
  HV.chat = (messages, state) => api('POST', '/api/chat', { messages: messages, state: state || { step: 'idle' }, lang: (window.HVI18N ? HVI18N.lang() : 'en') });
  HV.chatStatus = () => api('GET', '/api/chat/status');
      startPolling();
    },
    async boot() {
      await load();
      render();
    },
    version: () => VERSION,
    pull,
    flush,
  };
})();
