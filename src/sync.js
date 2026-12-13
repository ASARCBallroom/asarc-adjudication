// Cloud sync for ASARC adjudication (Supabase).
// Loaded only when config.js holds a Supabase URL and anon key; otherwise the app runs
// in offline demo mode on one device.
//
// What this does
//  - Reads competition data and live state, and keeps it current with realtime updates.
//  - Judges' submissions go into an outbox saved on the tablet, so a card is never lost if the
//    wifi drops. The outbox retries every few seconds and whenever the tablet comes back online.
//  - Scrutineer actions are sent straight away (the scrutineer desk should be on a wired or
//    reliable connection); a failure is shown on screen.
(() => {
  const cfg = window.ASARC_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: false } });
  const OB = 'asarc-outbox';
  const ls = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  let outbox = ls.get(OB, []);
  let flushing = false, booted = false, hooks = {};

  const C = {
    connected: false,
    scrutPin: sessionStorage.getItem('asarc-scrut') || null,
    pending: () => outbox.length,
    pendingFor: (heat, judge) => outbox.some(o => o.args.p_heat === heat && o.args.p_judge === judge),
  };
  const isNetwork = err => !err || !err.code || /fetch|network|timeout/i.test(err.message || '');
  const note = (k) => hooks.onChange && hooks.onChange(k);
  const fail = (msg) => hooks.onError && hooks.onError(msg);

  async function rpc(fn, args) {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw error;
    return data;
  }
  async function scrut(fn, args) {
    try {
      const r = await rpc(fn, { p_pin: C.scrutPin, ...args });
      if (r === 'bad_pin') { C.scrutPin = null; sessionStorage.removeItem('asarc-scrut'); fail('Scrutineer PIN was not accepted. Please sign in again.'); note('auth'); }
      return r;
    } catch (e) { fail(isNetwork(e) ? 'No connection: that change was not saved. Check the wifi and try again.' : e.message); throw e; }
  }

  const CACHE = 'asarc-cache';
  function applyRows(d, l) {
    hooks.reset && hooks.reset();
    d.forEach(r => hooks.data(r.key, r.value));
    l.forEach(r => hooks.live(r.key, r.value));
    outbox.forEach(o => hooks.pending && hooks.pending(o.args.p_heat, o.args.p_judge));
  }
  async function pullAll() {
    const [d, l] = await Promise.all([sb.from('comp_data').select('key,value'), sb.from('live').select('key,value')]);
    if (d.error) throw d.error;
    if (l.error) throw l.error;
    ls.set(CACHE, { d: d.data, l: l.data });   // so a tablet that reloads with no wifi still has its heats
    applyRows(d.data, l.data);
    if (C.scrutPin) await C.loadMarks().catch(() => {});
    C.synced = true;
    note('all');
  }
  const tryPull = () => pullAll().catch(() => { C.synced = false; note('status'); });

  // Resolves once there is something to show: fresh data, or the last copy saved on this device.
  C.boot = async (h) => {
    hooks = h;
    addEventListener('online', () => { flush(); tryPull(); });
    setInterval(flush, 5000);
    setInterval(() => { if (!C.synced || C.connected) tryPull(); }, C.synced ? 60000 : 15000);
    sb.channel('asarc-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'live' }, p => {
        const key = (p.new && p.new.key) || (p.old && p.old.key);
        hooks.live(key, p.eventType === 'DELETE' ? null : p.new.value);
        if (C.scrutPin && key && key.startsWith('sub:')) marksSoon();
        note(key);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comp_data' }, p => {
        if (p.new && p.new.key) hooks.data(p.new.key, p.new.value);
        note('data');
      })
      .subscribe(status => {
        const was = C.connected;
        C.connected = status === 'SUBSCRIBED';
        // After any reconnect, re-read everything so nothing missed while offline is lost.
        if (C.connected && !was && booted) tryPull();
        note('status');
      });
    try { await pullAll(); }
    catch (e) {
      const c = ls.get(CACHE, null);
      if (!c) throw e;
      applyRows(c.d, c.l); C.synced = false;
    }
    booted = true;
    flush();
  };

  let mt;
  const marksSoon = () => { clearTimeout(mt); mt = setTimeout(() => C.loadMarks().then(() => note('marks')).catch(() => {}), 300); };
  C.loadMarks = async () => {
    const { data, error } = await sb.rpc('scrut_marks', { p_pin: C.scrutPin });
    if (error) throw error;
    hooks.marks && hooks.marks(data || []);
  };

  // ---- judges ----
  C.judgeLogin = async (judge, pin) => rpc('judge_login', { p_judge: judge, p_pin: pin });
  C.submit = (judge, pin, heat, payload) => {
    outbox = outbox.filter(o => !(o.args.p_heat === heat && o.args.p_judge === judge));
    outbox.push({ fn: 'submit_marks', args: { p_judge: judge, p_pin: pin, p_heat: heat, p_payload: payload } });
    ls.set(OB, outbox); note('outbox'); flush();
  };
  async function flush() {
    if (flushing || !outbox.length) return;
    flushing = true;
    try {
      while (outbox.length) {
        const o = outbox[0];
        try {
          const r = await rpc(o.fn, o.args);
          if (r === 'bad_pin') fail(`Heat ${o.args.p_heat}: your PIN was not accepted, so this card was not sent. Please sign in again.`);
        } catch (e) {
          if (isNetwork(e)) break; // keep it, try again later
          fail(`Heat ${o.args.p_heat}: ${e.message}`);
          hooks.rejected && hooks.rejected(o.args.p_heat, o.args.p_judge);
        }
        outbox.shift(); ls.set(OB, outbox); note('outbox');
      }
    } finally { flushing = false; }
  }

  // ---- scrutineer ----
  C.scrutLogin = async (pin) => {
    const ok = await rpc('scrut_login', { p_pin: pin });
    if (ok) { C.scrutPin = pin; sessionStorage.setItem('asarc-scrut', pin); await C.loadMarks(); }
    return ok;
  };
  C.scrutExists = () => rpc('scrut_exists', {});
  C.scrutInit = async (pin) => { const r = await rpc('scrut_init', { p_new: pin }); if (r === 'ok') { C.scrutPin = pin; sessionStorage.setItem('asarc-scrut', pin); await C.loadMarks(); } return r; };
  C.scrutOut = () => { C.scrutPin = null; sessionStorage.removeItem('asarc-scrut'); };
  C.put = (key, value) => scrut('scrut_put', { p_key: key, p_value: value });
  C.setData = (key, value) => scrut('scrut_data', { p_key: key, p_value: value });
  C.fill = (heat, judge, payload) => scrut('scrut_fill', { p_heat: heat, p_judge: judge, p_payload: payload });
  C.unlock = (heat, judge) => scrut('scrut_unlock', { p_heat: heat, p_judge: judge });
  C.setPin = (who, pin) => scrut('scrut_set_pin', { p_who: who, p_new: pin });
  C.reset = () => scrut('scrut_reset', {});

  window.ASARC_CLOUD = C;
})();
