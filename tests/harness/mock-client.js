// Fake supabase-js client for the cloud harness. Every call is sent to the parent page,
// which plays the part of the database (see harness.html). Runs inside each device iframe.
(() => {
  let seq = 0; const waits = {}; const subs = [];
  addEventListener('message', e => {
    const m = e.data || {};
    if (m.reply != null && waits[m.reply]) { waits[m.reply](m); delete waits[m.reply]; }
    if (m.event) subs.forEach(s => s.table === m.event.table && s.cb(m.event.payload));
    if (m.status) statusCbs.forEach(cb => cb(m.status));
  });
  const call = (op, args) => new Promise(res => { const id = ++seq; waits[id] = res; parent.postMessage({ id, op, args }, '*'); });
  const statusCbs = [];
  window.supabase = { createClient: () => ({
    from: t => ({ select: () => call('select', { t }).then(m => m.offline ? { error: { message: 'Failed to fetch' } } : { data: m.data }) }),
    rpc: (fn, args) => call('rpc', { fn, args }).then(m => m.offline ? { error: { message: 'Failed to fetch' } } : m.error ? { error: { message: m.error, code: 'P0001' } } : { data: m.data }),
    channel: () => { const ch = { on: (_, f, cb) => { subs.push({ table: f.table, cb }); return ch; }, subscribe: cb => { statusCbs.push(cb); setTimeout(() => cb('SUBSCRIBED'), 10); return ch; } }; return ch; },
  }) };
  window.ASARC_CONFIG = { supabaseUrl: 'mock', supabaseAnonKey: 'mock' };
})();
