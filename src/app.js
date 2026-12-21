{
// ASARC adjudication app. Runs in two modes:
//  - cloud: config.js names a Supabase project, src/sync.js connects and every device shares state.
//  - demo:  no config. Everything is kept in this browser (the published prototype works this way).
const KEY = 'asarc-proto-v1';
const SAMPLE = window.ASARC_SAMPLE || { couples: [], heats: [] };
const C = window.ASARC_CLOUD || null;
const CLOUD = !!C;
const JUDGES = [
  {id:'A',name:'Genna Flanagan',pin:'1111'},{id:'B',name:'Robert Cuddy',pin:'2222'},{id:'C',name:'Rommel Olson',pin:'3333'},
  {id:'D',name:'Quintin James',pin:'4444'},{id:'E',name:'Lauren Choukri',pin:'5555'},{id:'F',name:'Sue Gillingham',pin:'6666'}];
const INVIG_DEMO_PIN = '7777';
// Judge-only tablet: set by the inline script in index.html (?mode=judge or /judge). Only the judge
// sign-in and marking screens can be reached; leaving needs the scrutineer PIN.
const JUDGE_ONLY = document.documentElement.classList.contains('judge-only');
const blank = () => ({ comp:'ASARC', judges:[], couples:[], heats:[], marks:{}, crosses:{}, submitted:{}, onFloor:null, published:{}, recallN:{}, reports:[], log:[] });
const fresh = () => ({ ...blank(), comp:'ASARC 2027', judges:JUDGES.map(j=>({...j})), couples:SAMPLE.couples, heats:SAMPLE.heats });
let S;
const DRAFT = () => 'asarc-draft-' + (U && U.judge || '');
const load = () => {
  if (CLOUD) { S = S || blank(); return; }
  try { S = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch(e) { S = S || fresh(); }
};
const save = () => {
  try {
    if (!CLOUD) return localStorage.setItem(KEY, JSON.stringify(S));
    // Cloud mode: keep this judge's unsent marks on the tablet, so a reload never loses a card.
    if (!U.judge) return;
    const d = { marks:{}, crosses:{} };
    for (const h in S.marks) if (S.marks[h][U.judge] && !S.published[h]) d.marks[h] = S.marks[h][U.judge];
    for (const h in S.crosses) if (S.crosses[h][U.judge] && !S.published[h]) d.crosses[h] = S.crosses[h][U.judge];
    localStorage.setItem(DRAFT(), JSON.stringify(d));
  } catch(e) {}
};
function restoreDraft() {
  if (!CLOUD || !U.judge) return;
  try { const d = JSON.parse(localStorage.getItem(DRAFT()) || '{}');
    for (const h in d.marks || {}) if (!S.published[h]) ((S.marks[h] ??= {})[U.judge] ??= d.marks[h]);
    for (const h in d.crosses || {}) if (!S.published[h]) ((S.crosses[h] ??= {})[U.judge] ??= d.crosses[h]);
  } catch(e) {}
}
// One place that turns a live key into app state. Keys: onFloor, pub:<heat>, rn:<heat>, sub:<heat>:<judge>
function applyLive(key, v) {
  if (!key) return;
  if (key === 'onFloor') { S.onFloor = v; return; }
  const [kind, heat, judge] = key.split(':');
  if (kind === 'pub') {
    if (v == null) { delete S.published[heat]; return; }
    S.published[heat] = { ts: v.ts, ...(v.recalled ? { recalled: v.recalled } : {}), dq: v.dq || [] };
    if (!(CLOUD && C.scrutPin)) { if (v.marks) S.marks[heat] = v.marks; if (v.crosses) S.crosses[heat] = v.crosses; }
  } else if (kind === 'rn') { if (v == null) delete S.recallN[heat]; else S.recallN[heat] = v; }
  else if (kind === 'sub') { if (v == null) { if (S.submitted[heat]) delete S.submitted[heat][judge]; } else (S.submitted[heat] ??= {})[judge] = v; }
}
function applyData(key, v) {
  if (key === 'comp') S.comp = v;
  else if (key === 'couples') S.couples = v || [];
  else if (key === 'heats') S.heats = v || [];
  else if (key === 'judges') S.judges = (v || []).map(j => ({ id: j.id, name: j.name }));
}
// Change shared state: applied here at once, and sent to the cloud when there is one.
function put(key, v) { applyLive(key, v); if (CLOUD) C.put(key, v ?? null).catch(() => {}); }
function setData(key, v) { applyData(key, v); if (CLOUD) C.setData(key, v).catch(() => {}); }
const payload = (heat, j) => ({ marks: (S.marks[heat]||{})[j] || {}, crosses: (S.crosses[heat]||{})[j] || {} });
load();
// local UI state (per device)
const U = { judge:null, heat:null, dance:0, sel:null, follow:true, sbIdx:0 };
try { const u = JSON.parse(sessionStorage.getItem('asarc-ui')||'{}'); Object.assign(U,u); } catch(e){}
const saveU = () => { try { sessionStorage.setItem('asarc-ui', JSON.stringify({judge:U.judge,follow:U.follow})); } catch(e){} };

const E = Engine;
const PC = [['#d2b46a','#1d1a16'],['#aeb8c6','#141a22'],['#c07a43','#fff'],['#2f7dd1','#fff'],['#1f9e8f','#fff'],['#8a4fc9','#fff'],['#d1478a','#fff'],['#5d6b2f','#fff']];
const pcs = p => { const c = PC[(p-1) % PC.length]; return `--pc:${c[0]};--pt:${c[1]}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = s => document.querySelector(s);
const cpl = b => S.couples.find(c => c.bib == b) || {bib:b,a:'',b:'',studio:''};
const first = n => String(n||'').split(' ')[0];
const cname = b => { const c = cpl(b); return c.a ? `${first(c.a)} & ${first(c.b)}` : ''; };
const H = no => S.heats.find(h => h.no == no);
const jIds = () => S.judges.map(j => j.id);
const isSemi = h => h.round === 'Semi';
const desc = h => [h.cat, h.type === 'Single' ? '' : h.type, h.style, h.level, h.div ? 'Div ' + h.div : ''].filter(Boolean).join(' · ');
const flights = h => S.heats.filter(x => x.round === 'Semi' && x.no.replace(/[a-z]$/,'') === String(h.fromSemi));
const finalOf = h => S.heats.find(x => x.fromSemi && String(x.fromSemi) === h.no.replace(/[a-z]$/,''));
const bibsOf = h => {
  if (!h.fromSemi) return h.bibs;
  const fl = flights(h); if (!fl.length || fl.some(f => !S.published[f.no])) return [];
  return fl.flatMap(f => S.published[f.no].recalled || []).sort((a,b)=>a-b);
};
const recallWanted = h => S.recallN[h.no] ?? (() => { const f = finalOf(h); if (!f) return Math.ceil(h.bibs.length/2); return Math.ceil(f.recall / flights(f).length); })();
const doneBy = no => Object.keys(S.submitted[no] || {});
const allIn = no => jIds().every(j => (S.submitted[no]||{})[j]);
const group = h => h.fs ? S.heats.filter(x => x.fs === h.fs) : [h];
// ---------- invigilation ----------
const reps = () => S.reports || [];
const repsFor = no => reps().filter(x => x.heat == no && x.status !== 'dismissed');
const openFor = no => reps().filter(x => x.heat == no && x.status === 'open');
// Couples disqualified from a heat: once published, the published list; before that, confirmed DQs.
const dqOf = h => S.published[h.no] ? (S.published[h.no].dq || []) : [...new Set(reps().filter(x => x.heat == h.no && x.status === 'dq').map(x => +x.bib))];
// Judges' marks with any disqualified couple taken out and the remaining places closed up (3rd becomes 2nd, and so on).
function marksFor(h) {
  const m = S.marks[h.no] || {}, dq = dqOf(h);
  if (!dq.length) return m;
  const out = {};
  for (const j in m) { out[j] = {}; for (const d in m[j]) {
    const keep = Object.entries(m[j][d]).filter(([b]) => !dq.includes(+b)).sort((a, b) => a[1] - b[1]);
    out[j][d] = {}; keep.forEach(([b], i) => out[j][d][b] = i + 1); } }
  return out;
}
function compute(h) {
  const dq = dqOf(h), bibs = bibsOf(h).filter(b => !dq.includes(+b)), J = jIds();
  if (isSemi(h)) return { kind:'recall', dq, ...E.recall(bibs, J, h.dances, S.crosses[h.no]||{}, Math.min(recallWanted(h), bibs.length)) };
  return { kind:'final', dq, ...(h.dances.length > 1 ? E.multi : E.final)(bibs, J, h.dances, marksFor(h)) };
}
function status(h) {
  if (S.published[h.no]) return ['Published','ok'];
  if (h.fromSemi && !bibsOf(h).length) return ['Awaiting recall',''];
  if (allIn(h.no)) return ['Ready to check','warn'];
  if (S.onFloor && group(H(S.onFloor)).includes(h)) return ['On the floor','live'];
  const d = doneBy(h.no).length; return d ? [`${d}/${S.judges.length} in`,''] : ['Not started',''];
}
let bc; if (!CLOUD) try { bc = new BroadcastChannel('asarc'); bc.onmessage = () => { load(); render(); }; } catch(e) {}
function commit(msg) { if (msg) S.log.unshift({t:new Date().toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'}),msg}); S.log = S.log.slice(0,60); save(); try{bc&&bc.postMessage(1);}catch(e){} render(); }
addEventListener('storage', e => { if (e.key === KEY) { load(); render(); } });

// ---------- JUDGE ----------
function viewJudge() {
  if (!U.judge || !S.judges.find(j => j.id === U.judge)) return `
    <div class="card" style="max-width:560px;margin:4vh auto">
      <h2 class="heatT">Adjudicator sign in</h2>
      <p class="note">Choose your name, then enter your 4-digit PIN.</p>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr));margin:14px 0">
        ${S.judges.map(j => `<button class="cpl" data-pick="${esc(j.id)}" style="min-height:80px"><span class="bib" style="font-size:28px">${esc(j.id)}</span><span class="nm">${esc(j.name)}</span></button>`).join('')}
      </div>
      ${CLOUD ? "" : `<p class="sample">Prototype PINs: 1111 for A, 2222 for B, and so on.</p>`}
    </div>${JUDGE_ONLY ? '<button class="jo-exit" id="joexit">Unlock this tablet (scrutineer only)</button>' : ''}`;
  const j = S.judges.find(x => x.id === U.judge);
  const mine = S.heats.filter(h => !h.fromSemi || bibsOf(h).length);
  if (!mine.length) return noHeats();
  if (U.follow && S.onFloor) U.heat = S.onFloor;
  if (!U.heat || !H(U.heat)) U.heat = (mine.find(h => !(S.submitted[h.no]||{})[j.id]) || mine[0]).no;
  const h = H(U.heat), grp = group(h);
  const list = mine.filter((x,i,a) => !x.fs || a.findIndex(y => y.fs === x.fs) === i);
  return `<div class="jwrap">
    <div>
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><b>${esc(j.id)} · ${esc(j.name)}</b><button id="out">Sign out</button></div>
      <label class="row" style="font-weight:500;margin-bottom:10px"><input type="checkbox" id="follow" ${U.follow?'checked':''} style="min-height:auto;width:20px;height:20px"> Follow the floor</label>
      <div class="hlist">${list.map(x => { const g = group(x); const done = g.every(y => (S.submitted[y.no]||{})[j.id]); const fl = S.onFloor && g.some(y => y.no == S.onFloor);
        return `<button data-heat="${esc(x.no)}" ${g.includes(h)?'aria-current="true"':''}><span><b>Heat ${esc(g.map(y=>y.no).join(' + '))}</b><br><span class="note">${esc(x.dances.join(', '))}${isSemi(x)?' · semi':''}</span></span><i class="dot ${done?'done':fl?'floor':''}"></i></button>`; }).join('')}</div>
    </div>
    <div class="card">${grp.map(x => judgeCard(x, j, grp.length > 1)).join('<hr style="border:0;border-top:2px dashed var(--line);margin:20px 0">')}
      <div class="bar">${(() => { const locked = grp.every(x => (S.submitted[x.no]||{})[j.id]); const ok = grp.every(x => complete(x, j.id));
        return locked ? `<span class="locked">Submitted. Ask the scrutineer if you need to change a mark.</span>` :
          `<button class="pri" id="submit" ${ok?'':'disabled'}>Submit ${grp.length>1?'both heats':'marks'}</button><span class="note">${ok?'All dances marked.':'Mark every dance to submit.'}</span>`; })()}</div>
    </div></div>`;
}
const dKey = (x) => x.no;
function complete(h, jid) {
  const bibs = bibsOf(h);
  if (isSemi(h)) { const n = Math.min(recallWanted(h), bibs.length); return h.dances.every(d => Object.values(((S.crosses[h.no]||{})[jid]||{})[d]||{}).filter(Boolean).length === n); }
  return h.dances.every(d => Object.keys(((S.marks[h.no]||{})[jid]||{})[d]||{}).length === bibs.length);
}
function judgeCard(h, j, multi) {
  const bibs = bibsOf(h), locked = (S.submitted[h.no]||{})[j.id];
  const di = Math.min(U.dance, h.dances.length - 1), d = h.dances[di];
  const semi = isSemi(h), need = Math.min(recallWanted(h), bibs.length);
  const m = semi ? (((S.crosses[h.no]||{})[j.id]||{})[d]||{}) : (((S.marks[h.no]||{})[j.id]||{})[d]||{});
  const cnt = semi ? Object.values(m).filter(Boolean).length : Object.keys(m).length;
  return `<div class="row" style="justify-content:space-between"><div>
      <span class="pill ${S.onFloor && group(H(S.onFloor)).includes(h)?'live':''}">${esc(h.day)} ${esc(h.time)}${S.onFloor && group(H(S.onFloor)).includes(h)?' · on the floor':''}</span>
      <h2 class="heatT" style="margin-top:8px">Heat ${esc(h.no)}${semi?' · Semi-final':''}</h2>
      <div class="note">${esc(desc(h))}${multi?' · floor share, rank this heat on its own':''}</div></div>
      <div class="place">${semi ? `${cnt} / ${need} recalls` : `${cnt} / ${bibs.length} placed`}</div></div>
    ${h.dances.length > 1 ? `<div class="tabs">${h.dances.map((x,i) => { const mm = semi ? (((S.crosses[h.no]||{})[j.id]||{})[x]||{}) : (((S.marks[h.no]||{})[j.id]||{})[x]||{}); const ok = semi ? Object.values(mm).filter(Boolean).length === need : Object.keys(mm).length === bibs.length;
      return `<button data-dance="${i}" aria-pressed="${i===di}">${esc(x)}${ok?' ✓':''}</button>`; }).join('')}</div>` : `<div class="sub">${esc(d)}</div>`}
    <p class="note">${semi ? `Tap ${need} couples to recall.` : 'Tap couples in finishing order, 1st first. Tap a placed couple to remove it.'}</p>
    ${semi ? '' : `<div class="order">${Object.entries(m).sort((x,y) => x[1]-y[1]).map(([b,p]) => `<span style="${pcs(p)}">${E.ord(p)} · ${esc(b)}</span>`).join('')}${cnt < bibs.length && !locked ? `<span class="nx" style="${pcs(cnt+1)}">Next: ${E.ord(cnt+1)}</span>` : ''}</div>`}
    <div class="grid">${bibs.map(b => { const v = m[b]; const on = semi ? !!v : v != null;
      return `<button class="cpl ${on?(semi?'on':'pl'):''}" ${on&&!semi?`style="${pcs(v)}"`:''} data-mark="${esc(b)}" data-h="${esc(h.no)}" ${locked?'disabled':''}>${on?`<span class="rk ${semi?'x':''}">${semi?'X':E.ord(v)}</span>`:''}<span class="bib">${esc(b)}</span><span class="nm">${esc(cname(b))}</span></button>`; }).join('')}</div>
    ${!locked && cnt ? `<div class="row" style="margin-top:10px"><button data-clear="${esc(h.no)}">Clear ${esc(d)}</button></div>` : ''}`;
}
function tapMark(no, b) {
  const h = H(no), j = U.judge, d = h.dances[Math.min(U.dance, h.dances.length-1)];
  if ((S.submitted[no]||{})[j]) return;
  if (isSemi(h)) {
    const c = ((S.crosses[no] ??= {})[j] ??= {})[d] ??= {};
    const n = Object.values(c).filter(Boolean).length;
    if (c[b]) delete c[b]; else if (n < Math.min(recallWanted(h), bibsOf(h).length)) c[b] = true;
  } else {
    const m = ((S.marks[no] ??= {})[j] ??= {})[d] ??= {};
    if (m[b] != null) { const r = m[b]; delete m[b]; for (const k in m) if (m[k] > r) m[k]--; }
    else m[b] = Object.keys(m).length + 1;
  }
  save(); render();
}

// ---------- SCRUTINEER ----------
const noHeats = () => `<div class="card" style="max-width:620px;margin:6vh auto"><h2 class="heatT">No heats loaded yet</h2>
    <p class="note">${route() === 'judge' ? 'The scrutineer has not loaded the competition yet. This screen will update by itself once they do.' : 'Go to <a href="#setup">Setup</a> to import couples and heats from the Mastersheet, or load the ASARC 2026 sample heats to practise with.'}</p></div>`;
function viewScrut() {
  if (!S.heats.length) return noHeats();
  if (!U.sel || !H(U.sel)) U.sel = S.onFloor || S.heats[0].no;
  const h = H(U.sel);
  return `${CLOUD ? '' : '<p class="sample">Sample heats and couples from ASARC 2026. Use "Fill demo marks" to simulate the judges.</p>'}
  ${invigSummary()}
  <div class="swrap">
    <div class="card scroll"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h3>Running order</h3>
      <div class="row"><button id="next" class="gold">Next heat on floor</button></div></div>
      <table><thead><tr><th>Heat</th><th>Event</th><th class="n">Couples</th><th>Judges</th><th>Status</th></tr></thead><tbody>
      ${S.heats.map(x => { const st = status(x); const sub = S.submitted[x.no]||{};
        return `<tr class="click ${x.no==U.sel?'sel':''}" data-sel="${esc(x.no)}"><td><b>${esc(x.no)}</b><div class="note">${esc(x.day)} ${esc(x.time)}</div></td>
        <td>${esc(x.dances.join(', '))}<div class="note">${esc(desc(x))}${isSemi(x)?' · semi':''}${x.fromSemi?' · final':''}</div></td>
        <td class="n">${bibsOf(x).length || '–'}</td>
        <td><div class="jd">${S.judges.map(j => `<i class="${sub[j.id]?'y':''}">${esc(j.id)}</i>`).join('')}</div></td>
        <td><span class="pill ${st[1]}">${esc(st[0])}</span>${repsFor(x.no).length ? ` <span class="pill ${openFor(x.no).length ? 'bad' : 'warn'}" title="Invigilator reports">⚑ ${repsFor(x.no).length}</span>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>
    <div class="card">${scrutDetail(h)}</div>
  </div>`;
}
function invigSummary() {
  const todo = reps().filter(x => x.status === 'open' || ((x.status === 'warning' || x.status === 'dq') && !x.told));
  if (!todo.length) return '';
  const open = todo.filter(x => x.status === 'open').length;
  return `<div class="card" style="margin-bottom:20px;border-color:${open ? '#b3261e' : 'var(--gold)'}"><h3>Invigilation</h3>
    <p class="note">${open ? `${open} DQ call${open > 1 ? 's' : ''} waiting for your decision. ` : ''}${todo.length - open ? `${todo.length - open} decision${todo.length - open > 1 ? 's' : ''} not yet passed to the professional.` : ''}</p>
    <div class="row" style="gap:6px">${todo.map(x => `<button data-sel="${esc(x.heat)}">Heat ${esc(x.heat)} · #${esc(x.bib)} · ${esc((ST[x.status] || [''])[0])}</button>`).join('')}</div></div>`;
}
function scrutDetail(h) {
  const bibs = bibsOf(h), sub = S.submitted[h.no]||{}, pub = S.published[h.no];
  if (!bibs.length) return `<h2 class="heatT">Heat ${esc(h.no)}</h2><p class="note">${esc(desc(h))}</p><p>This final fills in once the recalls from heat ${esc(h.fromSemi)} are published.</p>`;
  const r = compute(h), onFloor = S.onFloor && group(H(S.onFloor)).includes(h);
  let body = '';
  if (r.kind === 'recall') {
    const want = recallWanted(h);
    body = `<div class="row" style="margin:12px 0"><label for="rn" style="margin:0">Couples to recall</label>
      <input id="rn" type="number" min="1" max="${bibs.length}" value="${want}" style="width:90px" ${pub?'disabled':''}></div>
      <div class="scroll"><table><thead><tr><th>Bib</th><th>Couple</th>${S.judges.map(j=>`<th class="n">${esc(j.id)}</th>`).join('')}<th class="n">Crosses</th><th></th></tr></thead><tbody>
      ${r.sorted.map((b,i) => `<tr><td><b>${esc(b)}</b></td><td>${esc(cname(b))}</td>${S.judges.map(j => `<td class="n">${h.dances.map(d => ((((S.crosses[h.no]||{})[j.id]||{})[d]||{})[b])?'X':'·').join('')}</td>`).join('')}
        <td class="n"><b>${r.tally[b]}</b></td><td>${(pub ? pub.recalled.includes(b) : i < want) ? '<span class="pill ok">Recall</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${r.tie && !pub ? `<div class="tie"><b>Tie at the cut-off.</b> ${r.upper - r.lower} couples are level on ${r.tie.value} crosses for the last ${want - r.tie.lower} spot${want - r.tie.lower > 1 ? 's' : ''}.
        <div class="row" style="margin-top:8px"><button data-rn="${r.tie.upper}">Recall ${r.tie.upper} (take all tied)</button>${r.tie.lower ? `<button data-rn="${r.tie.lower}">Recall ${r.tie.lower} (drop the tie)</button>` : ''}</div></div>` : ''}`;
  } else {
    body = resultTable(h, r) + (r.notes.length ? `<div style="margin-top:10px">${r.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}</div>` : '');
  }
  const missing = S.judges.filter(j => !sub[j.id]);
  return `<div class="row" style="justify-content:space-between"><div><span class="pill ${onFloor?'live':''}">${esc(h.day)} ${esc(h.time)}${onFloor?' · on the floor':''}</span>
    <h2 class="heatT" style="margin-top:8px">Heat ${esc(h.no)}${isSemi(h)?' · Semi':''}</h2><div class="note">${esc(desc(h))} · ${esc(h.dances.join(', '))}</div></div></div>
    <div class="row" style="margin:12px 0">
      ${onFloor ? '' : `<button id="floor" class="gold">Put on the floor</button>`}
      ${missing.length && !pub ? `<button id="demo">Fill demo marks</button>` : ''}
      ${pub ? `<button id="unpub">Withdraw result</button>` : `<button id="pub" class="pri" ${allIn(h.no) && !openFor(h.no).length ?'':'disabled'}>Publish ${isSemi(h)?'recalls':'result'}</button>`}
    </div>
    ${openFor(h.no).length && !pub ? '<p class="note" style="color:#b3261e">Decide the invigilator\'s DQ call below before publishing.</p>' : ''}
    ${r.dq.length ? `<p class="note"><b>Disqualified from this heat:</b> ${r.dq.map(b => '#' + esc(b) + ' ' + esc(cname(b))).join(', ')}. They are left out of the result${r.kind === 'final' ? ', and the other couples\' marks close up' : ''}.</p>` : ''}
    <p class="note">${missing.length ? `Waiting on ${missing.map(j => esc(j.id + ' ' + first(j.name))).join(', ')}.` : 'All judges have submitted.'}
      ${Object.keys(sub).length ? ` Unlock a judge's card to let them correct it: ${Object.keys(sub).map(id => `<button data-unlock="${esc(id)}" style="min-height:32px;padding:0 10px">${esc(id)}</button>`).join(' ')}` : ''}</p>
    ${Object.keys(sub).length ? body : '<p class="note">Marks appear here as each judge submits.</p>'}
    ${reps().filter(x => x.heat == h.no).length ? `<h3 style="margin-top:18px">Invigilator reports</h3>${reps().filter(x => x.heat == h.no).map(x => repLine(x, true)).join('')}` : ''}
    <details style="margin-top:14px"><summary class="note">Activity log</summary>${S.log.slice(0,15).map(l => `<p class="note">${esc(l.t)} · ${esc(l.msg)}</p>`).join('')}</details>`;
}
function resultTable(h, r, full) {
  const multi = h.dances.length > 1;
  return `<div class="scroll"><table><thead><tr><th>Place</th><th>Bib</th><th>Couple</th>${multi ? h.dances.map(d => `<th class="n">${esc(d)}</th>`).join('') : S.judges.map(j=>`<th class="n">${esc(j.id)}</th>`).join('')}<th class="n">${multi?'Placings':'Total'}</th></tr></thead><tbody>
  ${r.rows.map(x => `<tr><td class="place">${E.ord(x.place)}${x.tied?'=':''}</td><td><b>${esc(x.bib)}</b></td><td>${esc(cname(x.bib))}${full?`<div class="note">${esc(cpl(x.bib).studio)}</div>`:''}</td>
    ${multi ? h.dances.map(d => `<td class="n">${esc(x.perDance[d])}${full?`<div class="note">${S.judges.map(j => (((marksFor(h))[j.id]||{})[d]||{})[x.bib] ?? '·').join(' ')}</div>`:''}</td>`).join('')
      : S.judges.map(j => { const v = (((marksFor(h))[j.id]||{})[h.dances[0]]||{})[x.bib]; return `<td class="n">${v ? `<span class="mk" style="${pcs(v)}">${esc(v)}</span>` : '·'}</td>`; }).join('')}
    <td class="n"><b>${esc(x.total)}</b>${x.skated?'<div class="note">skating</div>':''}</td></tr>`).join('')}
  </tbody></table></div>`;
}
function demoFill(h) {
  const bibs = bibsOf(h);
  // a hidden "true order" with judge noise, so results look realistic and ties happen sometimes
  const base = {}, filled = []; bibs.forEach(b => base[b] = Math.random() * bibs.length);
  S.judges.forEach(j => { if ((S.submitted[h.no]||{})[j.id]) return; filled.push(j.id);
    h.dances.forEach(d => {
      const order = bibs.slice().sort((a,b) => (base[a] + Math.random()*2.2) - (base[b] + Math.random()*2.2));
      if (isSemi(h)) { const c = ((S.crosses[h.no] ??= {})[j.id] ??= {})[d] = {}; order.slice(0, Math.min(recallWanted(h), bibs.length)).forEach(b => c[b] = true); }
      else { const m = ((S.marks[h.no] ??= {})[j.id] ??= {})[d] = {}; order.forEach((b,i) => m[b] = i + 1); }
    });
    (S.submitted[h.no] ??= {})[j.id] = Date.now();
  });
  return filled;
}


// ---------- INVIGILATOR ----------
const KINDS = { syllabus:'Figure above level', lift:'Lift or banned move', costume:'Costume or dress', eligibility:'Eligibility (level, partner, bib)', conduct:'Conduct', other:'Other' };
const ST = { open:['DQ called · awaiting decision','bad'], warning:['Warning','warn'], dq:['Disqualified','bad'], dismissed:['Dismissed',''] };
const proOf = b => { const c = cpl(b); return c.cat === 'PRO/AM' && c.b ? c.b : c.studio ? c.studio + ' teacher' : ''; };
const invigIn = () => CLOUD ? !!C.invigPin : !!U.invig;
const coupleReps = b => reps().filter(x => x.bib == b && x.status !== 'dismissed');
const allReps = () => { const p = CLOUD ? C.pendingReports().filter(x => !reps().some(y => y.id === x.id)).map(x => ({ ...x, status: x.action === 'warning' ? 'warning' : 'open', sending: true })) : []; return reps().concat(p); };
function repLine(x, scrut) {
  const st = ST[x.status] || ['', ''];
  return `<div class="rep ${x.status}"><div class="row" style="justify-content:space-between;gap:6px">
      <b>Heat ${esc(x.heat)} · #${esc(x.bib)} ${esc(cname(x.bib))}</b><span class="pill ${st[1]}">${esc(st[0])}${x.sending ? ' · sending' : ''}</span></div>
    <div class="note">${esc(KINDS[x.kind] || x.kind)}${x.dance ? ' · ' + esc(x.dance) : ''}${x.by ? ' · by ' + esc(x.by) : ''}${x.action === 'dq' && x.status !== 'open' ? ' · DQ was called' : ''}</div>
    ${x.note ? `<div>${esc(x.note)}</div>` : ''}
    ${!scrut && x.status !== 'dismissed' && !x.sending ? `<div class="row" style="margin-top:6px"><button data-notice="${esc(x.bib)}" style="min-height:36px;font-size:14px;padding:0 12px">Notice for the professional</button></div>` : ''}
    ${x.told ? `<div class="note">Passed to ${esc(x.told)}${x.toldAt ? ' at ' + esc(new Date(x.toldAt).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })) : ''}</div>` : (x.status === 'warning' || x.status === 'dq') ? '<div class="note">Not yet passed to the professional</div>' : ''}
    ${scrut ? `<div class="row" style="margin-top:8px;gap:6px">
      ${x.status === 'open' ? `<button class="pri" data-rset="${esc(x.id)}" data-st="dq">Confirm DQ</button><button data-rset="${esc(x.id)}" data-st="warning">Make it a warning</button>` : ''}
      ${x.status === 'warning' ? `<button data-rset="${esc(x.id)}" data-st="dq">Upgrade to DQ</button>` : ''}
      ${x.status === 'dq' ? `<button data-rset="${esc(x.id)}" data-st="warning">Reverse DQ (keep warning)</button>` : ''}
      ${x.status !== 'dismissed' ? `<button data-rset="${esc(x.id)}" data-st="dismissed">Dismiss</button>` : `<button data-rset="${esc(x.id)}" data-st="${x.action === 'dq' ? 'open' : 'warning'}">Restore</button>`}
      ${x.status !== 'dismissed' ? `<button data-notice="${esc(x.bib)}">Notice for the professional</button>` : ''}
      ${(x.status === 'warning' || x.status === 'dq') ? `<span class="row" style="gap:6px"><input data-toldin="${esc(x.id)}" value="${esc(x.told || proOf(x.bib))}" aria-label="Professional told" style="width:170px;min-height:40px"><button data-told="${esc(x.id)}">${x.told ? 'Update' : 'Professional told'}</button></span>` : ''}
    </div>` : ''}</div>`;
}
function viewInvig() {
  if (!invigIn()) return `<div class="card" style="max-width:460px;margin:6vh auto"><h2 class="heatT">Invigilator sign in</h2>
    <p class="note">Reports stay internal: only the scrutineer and competition owner see them.</p>
    <form id="iform"><label for="iname">Your name</label><input id="iname" value="${esc(localStorage.getItem('asarc-iname') || '')}" style="width:100%;margin-bottom:10px" autocomplete="name">
    <label for="ip">Invigilator PIN</label><input id="ip" type="password" inputmode="numeric" autocomplete="current-password" style="width:100%;font-size:24px;text-align:center">
    <p id="iperr" class="note" style="color:#b3261e"></p><button class="pri" type="submit">Sign in</button></form>
    ${CLOUD ? '' : `<p class="sample">Demo invigilator PIN: ${INVIG_DEMO_PIN}</p>`}</div>`;
  if (!S.heats.length) return noHeats();
  if (U.ifollow !== false && S.onFloor) U.iheat = S.onFloor;
  if (!U.iheat || !H(U.iheat)) U.iheat = S.onFloor || S.heats[0].no;
  const g = group(H(U.iheat)), list = allReps().slice().reverse();
  const groups = []; S.heats.forEach(h => { const x = group(h); if (x[0] === h) groups.push(x); });
  return `<div class="jwrap iwrap"><div>
      <div class="row" style="justify-content:space-between;margin-bottom:10px"><b>Invigilator${localStorage.getItem('asarc-iname') ? ' · ' + esc(localStorage.getItem('asarc-iname')) : ''}</b><button id="iout">Sign out</button></div>
      <label class="row" style="font-weight:500;margin-bottom:10px"><input type="checkbox" id="ifollow" ${U.ifollow !== false ? 'checked' : ''} style="min-height:auto;width:20px;height:20px"> Follow the floor</label>
      <label for="iheat">Heat</label><select id="iheat" style="width:100%">${groups.map(x => `<option value="${esc(x[0].no)}" ${x.includes(g[0]) ? 'selected' : ''}>Heat ${esc(x.map(y => y.no).join(' + '))} · ${esc(x[0].dances.join(', '))}</option>`).join('')}</select>
      <h3 style="margin-top:20px">Reports</h3>${list.length ? list.map(x => repLine(x, false)).join('') : '<p class="note">None yet.</p>'}
    </div>
    <div class="card">${g.map(h => { const bibs = bibsOf(h), dq = dqOf(h);
      return `<span class="pill ${S.onFloor && g.some(y => y.no == S.onFloor) ? 'live' : ''}">${esc(h.day)} ${esc(h.time)}${S.onFloor && g.some(y => y.no == S.onFloor) ? ' · on the floor' : ''}</span>
      <h2 class="heatT" style="margin-top:8px">Heat ${esc(h.no)}${isSemi(h) ? ' · Semi' : ''}</h2><div class="note">${esc(desc(h))} · ${esc(h.dances.join(', '))}</div>
      <p class="note">Tap a couple to report an issue.</p>
      <div class="grid">${bibs.length ? bibs.map(b => { const n = coupleReps(b).length, here = repsFor(h.no).filter(x => x.bib == b);
        return `<button class="cpl ${here.length ? 'flag' : ''}" data-ibib="${esc(b)}" data-ih="${esc(h.no)}">${n ? `<span class="rk ${dq.includes(+b) ? 'dq' : 'wn'}">${dq.includes(+b) ? 'DQ' : '⚠' + (n > 1 ? n : '')}</span>` : ''}<span class="bib">${esc(b)}</span><span class="nm">${esc(cname(b))}</span><span class="nm">${esc(cpl(b).studio)}</span></button>`; }).join('') : '<p class="note">Couples come from the recalls.</p>'}</div>`; }).join('<hr style="border:0;border-top:2px dashed var(--line);margin:20px 0">')}
    </div></div>`;
}
function invigModal(no, b) {
  const h = H(no), prev = coupleReps(b);
  U.ik = U.ik || 'syllabus';
  $('#modal').innerHTML = `<div class="modal"><div style="max-width:520px;max-height:92vh;overflow:auto">
    <h3>#${esc(b)} ${esc(cname(b))}</h3><p class="note">${esc(cpl(b).studio)} · Heat ${esc(no)} · ${esc(desc(h))}</p>
    ${prev.length ? `<div class="tie" style="margin:10px 0"><b>Already on record:</b>${prev.map(x => `<div class="note">Heat ${esc(x.heat)} · ${esc(KINDS[x.kind] || x.kind)} · ${esc((ST[x.status] || [''])[0])}</div>`).join('')}</div>` : ''}
    <div class="tabs" role="group" aria-label="Issue">${Object.entries(KINDS).map(([k, v]) => `<button type="button" data-ik="${k}" aria-pressed="${U.ik === k}">${esc(v)}</button>`).join('')}</div>
    ${h.dances.length > 1 ? `<label for="idance">Dance</label><select id="idance" style="width:100%;margin-bottom:10px"><option value="">All / not specific</option>${h.dances.map(d => `<option>${esc(d)}</option>`).join('')}</select>` : ''}
    <label for="inote">What happened</label><textarea id="inote" style="min-height:90px;font:inherit" placeholder="e.g. Silver figure (Continuous Fallaway) in a Bronze heat"></textarea>
    <div class="row" style="margin-top:12px"><button class="gold" data-iact="warning" data-ih="${esc(no)}" data-ib="${esc(b)}">Log warning</button><button class="pri" data-iact="dq" data-ih="${esc(no)}" data-ib="${esc(b)}">Call DQ</button><button type="button" id="icancel">Cancel</button></div>
    <p class="note">A warning counts straight away. A DQ call goes to the scrutineer and competition owner to confirm before it changes the result.</p></div></div>`;
}
function sendReport(no, b, action) {
  const rep = { id: (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)), heat: no, bib: +b,
    dance: ($('#idance') || {}).value || '', kind: U.ik || 'other', note: $('#inote').value.trim(), action, by: localStorage.getItem('asarc-iname') || '' };
  $('#modal').innerHTML = '';
  if (CLOUD) C.report(rep);
  else { S.reports.push({ ...rep, status: action === 'warning' ? 'warning' : 'open', at: new Date().toISOString() }); }
  toast(action === 'warning' ? `Warning logged for #${b}.` : `DQ call for #${b} sent to the scrutineer.`);
  commit(`Invigilator: ${action === 'warning' ? 'warning' : 'DQ call'} for #${b} in heat ${no}`);
}

// Printable notice for a couple's professional: every active warning and DQ for that couple.
const noticeReps = b => reps().filter(x => x.bib == b && x.status !== 'dismissed').sort((a, c) => String(a.at || '').localeCompare(String(c.at || '')));
const outcome = x => x.status === 'open' ? 'DQ called, awaiting the competition owner\'s decision' : x.status === 'dq' ? 'Disqualified from this heat' : 'Warning';
function noticeText(b) {
  const c = cpl(b), list = noticeReps(b);
  return [`${S.comp} · Invigilation notice`, `To: ${list.find(x => x.told)?.told || proOf(b)}`, `Couple: #${b} ${c.a} & ${c.b} (${c.studio})`, '',
    ...list.map(x => { const h = H(x.heat); return `Heat ${x.heat}${h ? ' · ' + desc(h) : ''}${x.dance ? ' · ' + x.dance : ''}\n${KINDS[x.kind] || x.kind}${x.note ? ': ' + x.note : ''}\nOutcome: ${outcome(x)}`; }).join('\n\n').split('\n'),
    '', 'Please pass this on to your student. This notice is confidential.'].join('\n');
}
function openNotice(b) {
  const c = cpl(b), list = noticeReps(b), who = list.find(x => x.told)?.told || proOf(b), by = [...new Set(list.map(x => x.by).filter(Boolean))].join(', ');
  const untold = list.filter(x => (x.status === 'warning' || x.status === 'dq') && !x.told).length;
  $('#modal').innerHTML = `<div class="modal noticewrap"><div class="notice">
    <div class="nhead"><img src="${esc(document.querySelector('header img').src)}" alt="ASARC"><div><small>Invigilation notice</small><h2>${esc(S.comp)}</h2></div></div>
    <table class="nmeta"><tr><th>To</th><td>${esc(who || '')}</td></tr><tr><th>Couple</th><td>#${esc(b)} ${esc(c.a)} &amp; ${esc(c.b)}</td></tr><tr><th>Studio</th><td>${esc(c.studio)}</td></tr><tr><th>Date</th><td>${esc(new Date().toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</td></tr></table>
    ${list.map(x => { const h = H(x.heat); return `<div class="nitem ${x.status}"><div class="row" style="justify-content:space-between"><b>Heat ${esc(x.heat)}${x.dance ? ' · ' + esc(x.dance) : ''}</b><span class="nout">${esc(outcome(x))}</span></div>
      <div class="note">${h ? esc(desc(h)) + ' · ' + esc(h.dances.join(', ')) + ' · ' + esc(h.day) + ' ' + esc(h.time) : ''}</div>
      <div><b>${esc(KINDS[x.kind] || x.kind)}</b>${x.note ? ': ' + esc(x.note) : ''}</div></div>`; }).join('') || '<p>No active reports for this couple.</p>'}
    <p class="note" style="margin-top:14px">Please pass this on to your student. This notice is confidential to the couple, their professional and the competition organisers.${by ? ' Invigilator: ' + esc(by) + '.' : ''}</p>
    <div class="nsign"><span>Received by</span><span>Signature</span><span>Time</span></div>
    <div class="row noprint" style="margin-top:16px;gap:8px">
      <button class="pri" id="nprint">Print</button><button id="ncopy" data-b="${esc(b)}">Copy as text</button>
      ${untold ? `<span class="row" style="gap:6px"><input id="ntold" value="${esc(who || '')}" aria-label="Professional" style="width:190px;min-height:44px"><button class="gold" id="ngiven" data-b="${esc(b)}">Mark as given</button></span>` : `<span class="note">${list.some(x => x.told) ? 'Given to ' + esc(list.find(x => x.told).told) + '.' : ''}</span>`}
      <button id="nclose">Close</button></div>
  </div></div>`;
}
function markGiven(b, who) {
  noticeReps(b).filter(x => (x.status === 'warning' || x.status === 'dq') && !x.told).forEach(x => {
    x.told = who; x.toldAt = new Date().toISOString();
    if (CLOUD) (C.scrutPin ? C.reportSet(x.id, null, who) : C.invigTold(x.id, who)).catch(() => {});
  });
  if (CLOUD) setTimeout(() => C.loadReports().then(render).catch(() => {}), 600);
  commit(`Notice for #${b} given to ${who}`);
}
// Scrutineer decision on a report. If the heat is already published, the published result is updated to match.
function setReport(id, status, told) {
  const x = reps().find(y => y.id === id); if (!x) return;
  if (status) x.status = status;
  if (told != null) { x.told = told || null; x.toldAt = told ? new Date().toISOString() : null; }
  if (CLOUD) C.reportSet(id, status, told).then(() => C.loadReports()).catch(() => {});
  const h = H(x.heat);
  if (status && h && S.published[h.no]) {
    const dq = [...new Set(reps().filter(y => y.heat == h.no && y.status === 'dq').map(y => +y.bib))];
    S.published[h.no].dq = dq; const r = compute(h);
    put('pub:' + h.no, { ts: S.published[h.no].ts, dq, ...(r.kind === 'recall' ? { recalled: r.recalled.slice(), crosses: S.crosses[h.no] || {} } : { marks: S.marks[h.no] || {} }) });
  }
  commit(status ? `Heat ${x.heat} #${x.bib}: ${(ST[status] || [status])[0]}` : `Heat ${x.heat} #${x.bib}: passed to ${told}`);
}

// ---------- RESULTS ----------
function viewResults() {
  const pubs = S.heats.filter(h => S.published[h.no]);
  return `<div class="row noprint" style="justify-content:space-between;margin-bottom:14px"><h2 class="heatT">Results sheets</h2>
    <div class="row"><select id="rf"><option value="">All published heats</option>${pubs.map(h => `<option ${U.rf==h.no?'selected':''}>${esc(h.no)}</option>`).join('')}</select><button id="copyres">Copy as text</button></div></div>
    ${pubs.length ? '' : '<div class="card"><h3>No results published yet</h3><p class="note">Results appear here as the scrutineer publishes each heat. Try the Scrutineer tab: pick a heat, fill demo marks, publish.</p></div>'}
    ${pubs.filter(h => !U.rf || h.no == U.rf).map(h => { const r = compute(h);
      return `<div class="sheet"><div class="row" style="justify-content:space-between"><div><h3>Heat ${esc(h.no)} · ${esc(h.dances.join(', '))}</h3><div class="note">${esc(desc(h))} · ${esc(h.day)} ${esc(h.time)} · ${esc(S.comp)}</div></div>
      <span class="pill ok">${isSemi(h)?'Recalls':'Final result'}</span></div>
      ${r.kind === 'recall' ? `<p><b>Recalled to the final (heat ${esc(finalOf(h)?.no||'')}):</b> ${S.published[h.no].recalled.map(b => `#${esc(b)} ${esc(cname(b))}`).join(', ')}</p>
        <div class="scroll"><table><thead><tr><th>Bib</th><th>Couple</th><th class="n">Crosses</th></tr></thead><tbody>${r.sorted.map(b => `<tr><td><b>${esc(b)}</b></td><td>${esc(cname(b))}</td><td class="n">${r.tally[b]} of ${S.judges.length * h.dances.length}</td></tr>`).join('')}</tbody></table></div>`
      : resultTable(h, r, true) + r.notes.map(n => `<p class="note">${esc(n)}</p>`).join('')}
      <p class="note">Adjudicators: ${S.judges.map(j => esc(j.id + ' ' + j.name)).join(', ')}</p></div>`; }).join('')}`;
}
function resultsText() {
  return S.heats.filter(h => S.published[h.no] && (!U.rf || h.no == U.rf)).map(h => { const r = compute(h);
    const head = `Heat ${h.no} · ${h.dances.join(', ')} · ${desc(h)}`;
    if (r.kind === 'recall') return `${head}\nRecalled: ${S.published[h.no].recalled.map(b => '#' + b + ' ' + cname(b)).join(', ')}`;
    return head + '\n' + r.rows.map(x => `${E.ord(x.place)}${x.tied?'=':''}  #${x.bib} ${cname(x.bib)} (${x.total})`).join('\n');
  }).join('\n\n');
}

// ---------- SCOREBOARD ----------
// Judges' marks for one couple, sorted so no mark can be traced to a judge.
function boardMarks(h, x) {
  const chips = d => S.judges.map(j => (((marksFor(h))[j.id]||{})[d]||{})[x.bib]).filter(v => v != null).sort((p, q) => p - q)
    .map(v => `<span class="mk" style="${pcs(v)}">${esc(v)}</span>`).join('');
  if (h.dances.length === 1) return `<span class="marks">${chips(h.dances[0])}</span>`;
  return `<span class="marks">${h.dances.map(d => `<span class="dm"><small>${esc(d)} ${E.ord(Math.floor(x.perDance[d]))}${Number.isInteger(x.perDance[d]) ? '' : '='}</small>${chips(d)}</span>`).join('')}</span>`;
}
function boardCrosses(h, b, r) {
  const chips = d => { const n = S.judges.filter(j => (((S.crosses[h.no]||{})[j.id]||{})[d]||{})[b]).length;
    return S.judges.map((_, i) => i < n ? '<span class="mk x">✕</span>' : '<span class="mk o">·</span>').join(''); };
  const tot = `<small>${r.tally[b]} of ${S.judges.length * h.dances.length}</small>`;
  if (h.dances.length === 1) return `<span class="marks"><span class="dm">${chips(h.dances[0])}${tot}</span></span>`;
  return `<span class="marks">${h.dances.map(d => `<span class="dm"><small>${esc(d)}</small>${chips(d)}</span>`).join('')}${tot}</span>`;
}
function onDeck() {
  const cur = S.onFloor ? group(H(S.onFloor)) : [];
  let i = S.onFloor ? S.heats.indexOf(cur[cur.length-1]) + 1 : 0;
  const out = [];
  while (i < S.heats.length && out.length < 3) {
    const h = S.heats[i]; const g = group(h);
    if (!S.published[h.no] && !(h.fromSemi && !bibsOf(h).length)) out.push(g);
    i = S.heats.indexOf(g[g.length-1]) + 1;
  }
  return out;
}
function viewBoard() {
  const fl = S.onFloor ? group(H(S.onFloor)) : [];
  const pubs = S.heats.filter(h => S.published[h.no]).sort((a,b) => S.published[b.no].ts - S.published[a.no].ts || S.heats.indexOf(b) - S.heats.indexOf(a)).slice(0,6);
  const h = pubs[U.sbIdx % Math.max(1,pubs.length)];
  let res = '<h3>Results will appear here</h3><small>As each heat is published.</small>';
  if (h) { const r = compute(h);
    res = `<small>${pubs.length > 1 ? `Latest results · ${U.sbIdx % pubs.length + 1} of ${pubs.length}` : 'Latest result'}</small>
      <h3>Heat ${esc(h.no)} · ${esc(h.dances.join(', '))}</h3><small>${esc(desc(h))}</small>
      <div class="lst">${r.kind === 'recall'
        ? `<small style="font-size:20px">Recalled to the final</small>` + S.published[h.no].recalled.map((b,i) => `<div class="it" style="animation-delay:${i*.08}s"><span class="p">✓</span><span class="b">${esc(b)}</span><span>${esc(cname(b))}${boardCrosses(h, b, r)}</span><small>${esc(cpl(b).studio)}</small></div>`).join('')
        : r.rows.map((x,i) => `<div class="it ${x.place===1?'first':''}" style="animation-delay:${(r.rows.length-i)*.12}s"><span class="p">${E.ord(x.place)}${x.tied?'=':''}</span><span class="b">${esc(x.bib)}</span><span>${esc(cname(x.bib))}${boardMarks(h, x)}</span><small>${esc(cpl(x.bib).studio)}</small></div>`).join('')}</div>
      <small class="anon">${r.kind === 'recall' ? 'Each ✕ is one judge recalling the couple, shown without saying which judge.' : h.dances.length > 1 ? "Each dance's placing, with every judge's marks for that dance in order from best to worst, so no judge can be identified." : "Every judge's placing, shown in order from best to worst so no judge can be identified."}</small>`; }
  return `<div class="board solo">
    <div class="brand"><img src="${esc(document.querySelector('header img').src)}" alt="ASARC"><div class="now"><span>Live results</span><h2>${esc(S.comp)}</h2></div></div>
    <div>${res}</div></div>`;
}
function viewTracker() {
  const cur = S.onFloor ? group(H(S.onFloor)) : [];
  const groups = []; S.heats.forEach(h => { const g = group(h); if (g[0] === h) groups.push(g); });
  const ci = cur.length ? groups.findIndex(g => g.includes(cur[0])) : -1;
  const past = ci > 0 ? groups.slice(Math.max(0, ci - 2), ci) : [];
  const next = onDeck(); const nextSet = new Set(next.flat());
  const later = groups.slice(ci + 1).filter(g => !g.some(x => nextSet.has(x)) && !g.every(x => S.published[x.no])).slice(0, 6);
  const row = (g, cls, tag) => `<div class="tr ${cls}"><div class="tn">${esc(g.map(x=>x.no).join(' + '))}</div><div class="tt">${esc(g[0].time)}</div>
    <div><b>${esc(g[0].dances.join(', '))}</b>${isSemi(g[0])?' · semi':''}${g[0].fromSemi?' · final':''}<small>${esc(g.map(desc).join('  |  '))}</small>
    ${cls !== 'done' ? `<div class="bibs">${g.flatMap(bibsOf).map(b => `<span>${esc(b)}</span>`).join('') || '<small>Couples from recalls</small>'}</div>` : ''}</div>
    <div class="tg">${tag}</div></div>`;
  // drop-in result
  const pubs = S.heats.filter(h => S.published[h.no]).sort((a,b) => S.published[b.no].ts - S.published[a.no].ts);
  let drop = '';
  const newest = pubs[0];
  if (U.seenTs == null) U.seenTs = newest ? S.published[newest.no].ts : 0;
  if (newest && S.published[newest.no].ts > U.seenTs) { U.seenTs = S.published[newest.no].ts; U.drop = newest.no; U.dropUntil = Date.now() + 12000; setTimeout(() => { if (location.hash === '#tracker') render(); }, 12100); }
  if (U.drop && Date.now() < U.dropUntil && S.published[U.drop]) { const h = H(U.drop), r = compute(h);
    drop = `<div class="drop" role="status"><small>Result just in</small><h3>Heat ${esc(h.no)} · ${esc(h.dances.join(', '))}</h3><small>${esc(desc(h))}</small>
      <div class="lst">${r.kind === 'recall' ? `<small>Recalled to the final</small>` + S.published[h.no].recalled.map(b => `<div class="it"><span class="p">✓</span><span class="b">${esc(b)}</span><span>${esc(cname(b))}</span></div>`).join('')
        : r.rows.map(x => `<div class="it ${x.place===1?'first':''}"><span class="p">${E.ord(x.place)}${x.tied?'=':''}</span><span class="b">${esc(x.bib)}</span><span>${esc(cname(x.bib))}</span></div>`).join('')}</div></div>`; }
  return `<div class="board solo trk">
    <div class="brand"><img src="${esc(document.querySelector('header img').src)}" alt="ASARC"><div class="now"><span>Heat tracker</span><h2>${esc(S.comp)}</h2></div></div>
    <div>${past.map(g => row(g, 'done', S.published[g[0].no] ? 'Result in' : 'Danced')).join('')}
      ${cur.length ? row(cur, 'live', 'On the floor') : ''}
      ${next.map((g,i) => row(g, 'ondeck', i === 0 ? 'Up next · in marshalling now' : 'Head to marshalling')).join('')}
      ${later.map(g => row(g, 'later', '')).join('')}
      ${!cur.length && !next.length ? '<h3>No heats on the floor yet</h3>' : ''}</div>
    ${drop}</div>`;
}
setInterval(() => { if (location.hash === '#scoreboard') { U.sbIdx++; render(); } }, 9000);

// ---------- SETUP ----------
function viewSetup() {
  return `<div class="swrap"><div class="card"><h3>Competition</h3>
    <label for="cn" style="margin-top:12px">Name</label><input id="cn" value="${esc(S.comp)}" style="width:100%">
    <h3 style="margin-top:22px">Adjudicators</h3><p class="note">Letter, name and PIN for each judge.${CLOUD ? ' PINs are stored securely and never shown: type a new one to change it.' : ''}</p>
    ${S.judges.map((j,i) => `<div class="row" style="margin:6px 0"><input data-j="${i}" data-f="id" value="${esc(j.id)}" style="width:56px" aria-label="Letter"><input data-j="${i}" data-f="name" value="${esc(j.name)}" style="flex:1" aria-label="Name"><input data-j="${i}" data-f="pin" value="${CLOUD ? '' : esc(j.pin)}" placeholder="${CLOUD ? 'New PIN' : ''}" inputmode="numeric" style="width:110px" aria-label="PIN"><button data-jdel="${i}">Remove</button></div>`).join('')}
    <button id="jadd" style="margin-top:6px">Add adjudicator</button>
    ${CLOUD ? `<h3 style="margin-top:22px">Scrutineer PIN</h3><p class="note">Change the PIN used for the Scrutineer and Setup tabs.</p><div class="row"><input id="spin" inputmode="numeric" placeholder="New scrutineer PIN" style="width:200px"><button id="spinset">Change PIN</button></div>` : ''}
    <h3 style="margin-top:22px">Invigilator PIN</h3>${CLOUD ? `<p class="note">The PIN for the Invigilator tab. Share it only with your invigilator.</p><div class="row"><input id="ipin" inputmode="numeric" placeholder="New invigilator PIN" style="width:200px"><button id="ipinset">Set PIN</button></div>` : `<p class="note">Demo invigilator PIN: ${INVIG_DEMO_PIN}</p>`}
    <h3 style="margin-top:22px">Start over</h3><p class="note">${CLOUD ? 'Clears every mark and result on every device. Couples, heats and judges stay.' : 'Clears every mark and result and reloads the sample heats.'}</p><button id="reset">${CLOUD ? 'Clear all marks and results' : 'Reset prototype'}</button>
    ${CLOUD && !S.heats.length ? `<p class="note" style="margin-top:12px">No heats yet. Load the ASARC 2026 sample to practise with: <button id="loadsample">Load sample heats</button></p>` : ''}</div>
  <div class="card"><h3>Import from the Mastersheet</h3>
    <p class="note">Paste rows copied from Excel (tab separated). Couples: Bib, Partner A, Partner B, Studio, Category.</p>
    <textarea id="ic" placeholder="1&#9;Kapila Wijewardene&#9;Nicola Grogan&#9;Classic Dance&#9;PRO/AM"></textarea>
    <p class="note">Heats: Heat, Day, Time, Category, Type, Style, Round (Final or Semi), Dances (comma separated), Level, Division, Bibs (comma separated), Final of semi, Couples in final.</p>
    <textarea id="ih" placeholder="36a&#9;Sat&#9;08:16&#9;PRO/AM&#9;Single&#9;Smooth&#9;Semi&#9;Waltz&#9;Silver&#9;4&#9;2,50,61,73,85"></textarea>
    <div class="row" style="margin-top:10px"><button id="imp" class="pri">Import and replace</button><span id="impmsg" class="note"></span></div></div></div>`;
}
function doImport() {
  const rows = t => t.trim().split(/\r?\n/).filter(Boolean).map(l => l.split('\t').map(s => s.trim()));
  const c = rows($('#ic').value), h = rows($('#ih').value);
  if (!c.length && !h.length) { $('#impmsg').textContent = 'Nothing pasted.'; return; }
  let couples = S.couples, heats = S.heats;
  if (c.length) couples = c.filter(r => +r[0]).map(r => ({bib:+r[0],a:r[1]||'',b:r[2]||'',studio:r[3]||'',cat:r[4]||''}));
  if (h.length) heats = h.filter(r => r[0] && r[0] !== 'Heat').map(r => ({no:r[0],day:r[1]||'',time:r[2]||'',cat:r[3]||'',type:r[4]||'Single',style:r[5]||'',round:r[6]||'Final',
    dances:(r[7]||'Waltz').split(',').map(s=>s.trim()).filter(Boolean),level:r[8]||'',div:r[9]||'',bibs:(r[10]||'').split(/[,\s]+/).map(Number).filter(Boolean),
    ...(r[11] ? {fromSemi:r[11],recall:+r[12]||6,bibs:[]} : {})}));
  clearAll(); setData('couples', couples); setData('heats', heats);
  commit(`Imported ${c.length} couples, ${h.length} heats`);
}
function clearAll() {
  S.marks = {}; S.crosses = {}; S.submitted = {}; S.published = {}; S.onFloor = null; S.recallN = {}; S.reports = [];
  if (CLOUD) C.reset().catch(() => {});
}

function saveJudges() { setData('judges', S.judges.map(j => CLOUD ? { id: j.id, name: j.name } : j)); }
function toast(msg) { const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'alert'); el.textContent = msg; document.body.append(el); setTimeout(() => el.remove(), 6000); }
function viewScrutLogin() {
  if (U.scrutNew == null) C.scrutExists().then(x => { U.scrutNew = !x; render(); }).catch(() => {});
  if (U.scrutNew) return `<div class="card" style="max-width:460px;margin:6vh auto"><h2 class="heatT">Choose the scrutineer PIN</h2>
    <p class="note">First time here: choose a PIN of 6 or more digits. It protects the Scrutineer and Setup tabs. Keep it to yourself and your scrutineer.</p>
    <form id="sinit"><input id="sp1" type="password" inputmode="numeric" autocomplete="new-password" placeholder="New PIN" style="width:100%;font-size:24px;text-align:center;margin-bottom:8px" aria-label="New PIN">
    <input id="sp2" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Type it again" style="width:100%;font-size:24px;text-align:center" aria-label="Repeat PIN">
    <p id="sperr" class="note" style="color:#b3261e"></p><button class="pri" type="submit">Set PIN and sign in</button></form></div>`;
  return `<div class="card" style="max-width:460px;margin:6vh auto"><h2 class="heatT">Scrutineer sign in</h2>
    <p class="note">The Scrutineer and Setup tabs need the scrutineer PIN.</p>
    <form id="sform"><input id="sp" type="password" inputmode="numeric" autocomplete="current-password" style="width:100%;font-size:24px;text-align:center" aria-label="Scrutineer PIN">
    <p id="sperr" class="note" style="color:#b3261e"></p><button class="pri" type="submit">Sign in</button></form></div>`;
}
const needScrut = r => CLOUD && !C.scrutPin && (r === 'scrutineer' || r === 'setup');
function netPill() {
  if (!CLOUD) return '<span class="net">Demo mode · this device only</span>';
  const n = C.pending();
  if (n) { const w = C.pendingReports().length === n ? 'report' : 'card'; return `<span class="net warn">${n} ${w}${n>1?'s':''} saved on this tablet, sending when connected</span>`; }
  return C.connected && C.synced ? '<span class="net ok">Live</span>' : '<span class="net warn">Offline · reconnecting…</span>';
}

// ---------- render & events ----------
const views = {judge:viewJudge, invigilator:viewInvig, scrutineer:viewScrut, results:viewResults, tracker:viewTracker, scoreboard:viewBoard, setup:viewSetup};
function route() {
  if (JUDGE_ONLY) { if (location.hash && location.hash !== '#judge') history.replaceState(null, '', location.pathname + location.search + '#judge'); return 'judge'; }
  const r = location.hash.slice(1); return views[r] ? r : 'judge';
}
function unlockModal() {
  $('#modal').innerHTML = `<div class="modal"><div><h3>Unlock this tablet</h3><p class="note">This tablet only shows the judges' screens. Enter the scrutineer PIN to bring back all the tabs on this device.</p>
    <form id="jof"><input id="jop" type="password" inputmode="numeric" autocomplete="off" style="width:100%;font-size:24px;text-align:center" aria-label="Scrutineer PIN">
    <p id="joerr" class="note" style="color:#b3261e"></p><div class="row"><button class="pri" type="submit">Unlock</button><button type="button" id="jocancel">Cancel</button></div></form></div></div>`;
  $('#jop').focus();
  $('#jocancel').onclick = () => $('#modal').innerHTML = '';
  $('#jof').onsubmit = async e => { e.preventDefault();
    if (CLOUD) { $('#joerr').textContent = 'Checking…';
      try { if (!(await C.scrutLogin($('#jop').value))) return $('#joerr').textContent = 'That PIN does not match.'; C.scrutOut(); }
      catch (err) { return $('#joerr').textContent = /fetch|network/i.test(err.message) ? 'No connection. Check the wifi and try again.' : err.message; } }
    try { localStorage.removeItem('asarc-judge-only'); } catch(e) {}
    history.replaceState(null, '', location.pathname + '#judge'); location.reload(); };
}
function render() {
  const r = route(); $('#compName').textContent = S.comp + ' · Adjudication';
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + r));
  $('#app').style.maxWidth = (r === 'scoreboard' || r === 'tracker') ? 'none' : ''; $('#app').style.paddingBottom = (r === 'scoreboard' || r === 'tracker') ? '0' : ''; const y = scrollY;
  try { $('#app').innerHTML = needScrut(r) ? viewScrutLogin() : views[r](); }
  catch (err) { console.error(err); $('#app').innerHTML = `<div class="card"><h3>Something went wrong on this screen</h3><p class="note">${esc(err.message)}</p><p class="note">Try another tab, or reload the page.</p></div>`; }
  scrollTo(0, y);
  const np = $('#net'); if (np) np.innerHTML = netPill();
  const si = $('#sinit'); if (si) { $('#sp1').focus(); si.onsubmit = async e => { e.preventDefault(); const p1 = $('#sp1').value.trim();
    if (p1.length < 6) return $('#sperr').textContent = 'Use at least 6 digits.';
    if (p1 !== $('#sp2').value.trim()) return $('#sperr').textContent = 'The two PINs do not match.';
    try { const r = await C.scrutInit(p1); if (r === 'ok') { U.scrutNew = false; toast('Scrutineer PIN set.'); render(); } else { U.scrutNew = false; render(); toast('A scrutineer PIN already exists. Sign in with it.'); } }
    catch (err) { $('#sperr').textContent = err.message; } }; }
  const ifm = $('#iform'); if (ifm) { if (!$('#iname').value) $('#iname').focus(); else $('#ip').focus(); ifm.onsubmit = async e => { e.preventDefault();
    const nm = $('#iname').value.trim(), pin = $('#ip').value.trim();
    if (!nm) return $('#iperr').textContent = 'Add your name, so the scrutineer knows who made each report.';
    try { localStorage.setItem('asarc-iname', nm); } catch(e) {}
    if (!CLOUD) { if (pin === INVIG_DEMO_PIN) { U.invig = true; return render(); } return $('#iperr').textContent = 'That PIN does not match.'; }
    $('#iperr').textContent = 'Checking…';
    try { if (await C.invigLogin(pin)) render(); else $('#iperr').textContent = 'That PIN does not match.'; }
    catch (err) { $('#iperr').textContent = /fetch|network/i.test(err.message) ? 'No connection. Check the wifi and try again.' : err.message; } }; }
  const sf = $('#sform'); if (sf) { $('#sp').focus(); sf.onsubmit = async e => { e.preventDefault(); $('#sperr').textContent = 'Checking…';
    try { if (await C.scrutLogin($('#sp').value)) render(); else $('#sperr').textContent = 'That PIN does not match.'; }
    catch (err) { $('#sperr').textContent = /fetch|network/i.test(err.message) ? 'No connection. Check the wifi and try again.' : err.message; } }; }
}
function pinModal(id) {
  const j = S.judges.find(x => x.id === id);
  $('#modal').innerHTML = `<div class="modal"><div><h3>${esc(j.name)}</h3><p class="note">Enter your PIN</p>
    <form id="pinf"><input id="pin" inputmode="numeric" autocomplete="off" style="width:100%;font-size:28px;text-align:center;letter-spacing:.3em" maxlength="6" autofocus>
    <p id="pinerr" class="note" style="color:var(--ruby)"></p><div class="row"><button class="pri" type="submit">Sign in</button><button type="button" id="pincancel">Cancel</button></div></form></div></div>`;
  $('#pin').focus();
  const ok = () => { U.judge = id; U.heat = null; saveU(); restoreDraft(); $('#modal').innerHTML = ''; render(); };
  $('#pinf').onsubmit = async e => { e.preventDefault(); const pin = $('#pin').value;
    if (!CLOUD) return pin === j.pin ? ok() : ($('#pinerr').textContent = 'That PIN does not match.');
    $('#pinerr').textContent = 'Checking…';
    try { if (await C.judgeLogin(id, pin)) { U.pin = pin; try { localStorage.setItem('asarc-jpin-' + id, pin); } catch(e){} ok(); } else $('#pinerr').textContent = 'That PIN does not match.'; }
    catch (err) { $('#pinerr').textContent = /fetch|network/i.test(err.message) ? 'No connection. Check the wifi and try again.' : err.message; } };
  $('#pincancel').onclick = () => $('#modal').innerHTML = '';
}
document.addEventListener('click', e => {
  const t = e.target.closest('button,tr[data-sel]'); if (!t) return;
  const d = t.dataset;
  if (d.pick) return pinModal(d.pick);
  if (t.id === 'joexit') return unlockModal();
  if (d.ibib) return invigModal(d.ih, d.ibib);
  if (d.ik) { U.ik = d.ik; document.querySelectorAll('[data-ik]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ik === d.ik)); return; }
  if (d.iact) return sendReport(d.ih, d.ib, d.iact);
  if (t.id === 'icancel') { $('#modal').innerHTML = ''; return; }
  if (t.id === 'iout') { if (CLOUD) C.invigOut(); U.invig = false; return render(); }
  if (d.rset) return setReport(d.rset, d.st);
  if (d.notice) return openNotice(d.notice);
  if (t.id === 'nprint') { document.body.classList.add('printing-notice'); window.print(); setTimeout(() => document.body.classList.remove('printing-notice'), 500); return; }
  if (t.id === 'ncopy') { navigator.clipboard?.writeText(noticeText(d.b)).then(() => { t.textContent = 'Copied'; }, () => { t.textContent = 'Copy blocked'; }); return; }
  if (t.id === 'ngiven') { const v = $('#ntold').value.trim(); if (!v) return toast('Type the name of the professional.'); $('#modal').innerHTML = ''; markGiven(d.b, v); return openNotice(d.b); }
  if (t.id === 'nclose') { $('#modal').innerHTML = ''; return; }
  if (d.told) { const v = (document.querySelector(`[data-toldin="${CSS.escape(d.told)}"]`) || {}).value || ''; if (!v.trim()) return toast('Type the name of the professional you told.'); return setReport(d.told, null, v.trim()); }
  if (t.id === 'ipinset') { const v = $('#ipin').value.trim(); if (v.length < 4) return toast('Use at least 4 digits.'); C.setPin('__invig', v).then(r => { if (r === 'ok') { $('#ipin').value = ''; toast('Invigilator PIN set.'); } }).catch(() => {}); return; }
  if (t.id === 'out') { U.judge = null; U.pin = null; saveU(); return render(); }
  if (t.id === 'sout') { C.scrutOut(); return render(); }
  if (d.heat) { U.heat = d.heat; U.dance = 0; U.follow = false; saveU(); return render(); }
  if (d.dance) { U.dance = +d.dance; return render(); }
  if (d.mark) return tapMark(d.h, d.mark);
  if (d.clear) { const h = H(d.clear), dn = h.dances[Math.min(U.dance,h.dances.length-1)]; const src = isSemi(h) ? S.crosses : S.marks; if (((src[d.clear]||{})[U.judge]||{})[dn]) delete src[d.clear][U.judge][dn]; save(); return render(); }
  if (t.id === 'submit') { const h = H(U.heat); group(h).forEach(x => { (S.submitted[x.no] ??= {})[U.judge] = Date.now(); if (CLOUD) C.submit(U.judge, U.pin, x.no, payload(x.no, U.judge)); }); return commit(`Judge ${U.judge} submitted heat ${group(h).map(x=>x.no).join(' + ')}`); }
  if (d.sel) { U.sel = d.sel; return render(); }
  if (t.id === 'floor') { put('onFloor', U.sel); return commit(`Heat ${U.sel} on the floor`); }
  if (t.id === 'next') { const i = S.heats.findIndex(h => h.no == S.onFloor); const g = S.onFloor ? group(H(S.onFloor)) : []; let k = i + 1; while (S.heats[k] && (g.includes(S.heats[k]) || !bibsOf(S.heats[k]).length)) k++; const n = S.heats[k] || S.heats.find(h => bibsOf(h).length); put('onFloor', n.no); U.sel = n.no; return commit(`Heat ${n.no} on the floor`); }
  if (t.id === 'demo') { const filled = demoFill(H(U.sel)); if (CLOUD) filled.forEach(j => C.fill(U.sel, j, payload(U.sel, j)).catch(() => {})); return commit(`Demo marks filled for heat ${U.sel}`); }
  if (t.id === 'pub') { const h = H(U.sel), r = compute(h); put('pub:' + h.no, { ts: Date.now(), dq: r.dq, ...(r.kind === 'recall' ? { recalled: r.recalled.slice(), crosses: S.crosses[h.no] || {} } : { marks: S.marks[h.no] || {} }) }); return commit(`Heat ${h.no} ${r.kind === 'recall' ? 'recalls' : 'result'} published`); }
  if (t.id === 'unpub') { put('pub:' + U.sel, null); return commit(`Heat ${U.sel} result withdrawn`); }
  if (d.unlock) { delete (S.submitted[U.sel]||{})[d.unlock]; delete S.published[U.sel]; if (CLOUD) C.unlock(U.sel, d.unlock).catch(() => {}); return commit(`Judge ${d.unlock} card unlocked for heat ${U.sel}`); }
  if (d.rn) { put('rn:' + U.sel, +d.rn); return commit(`Heat ${U.sel} recall set to ${d.rn}`); }
  if (t.id === 'copyres') { const txt = resultsText(); navigator.clipboard?.writeText(txt).then(() => { t.textContent = 'Copied'; }, () => { t.textContent = 'Copy blocked'; }); return; }
  if (t.id === 'jadd') { const ids = 'ABCDEFGHIJKLMNOP'.split('').filter(c => !jIds().includes(c)); S.judges.push({id:ids[0],name:'New adjudicator',pin:'0000'}); saveJudges(); return commit(); }
  if (d.jdel) { S.judges.splice(+d.jdel,1); saveJudges(); return commit(); }
  if (t.id === 'reset') { if (CLOUD) clearAll(); else S = fresh(); U.sel = null; U.heat = null; return commit('All marks and results cleared'); }
  if (t.id === 'loadsample') { setData('couples', SAMPLE.couples); setData('heats', SAMPLE.heats); if (!S.judges.length) { S.judges = JUDGES.map(({id,name}) => ({id,name})); saveJudges(); } return commit('Sample heats loaded'); }
  if (t.id === 'spinset') { const v = $('#spin').value.trim(); if (v.length < 4) return toast('Use at least 4 digits.'); C.setPin('__scrut', v).then(r => { if (r === 'ok') { C.scrutPin = v; sessionStorage.setItem('asarc-scrut', v); toast('Scrutineer PIN changed.'); } }).catch(() => {}); return; }
  if (t.id === 'imp') return doImport();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'follow') { U.follow = t.checked; saveU(); render(); }
  if (t.id === 'ifollow') { U.ifollow = t.checked; render(); }
  if (t.id === 'iheat') { U.iheat = t.value; U.ifollow = false; render(); }
  if (t.id === 'rn') { put('rn:' + U.sel, Math.max(1, +t.value || 1)); commit(`Heat ${U.sel} recall set to ${t.value}`); }
  if (t.id === 'rf') { U.rf = t.value; render(); }
  if (t.id === 'cn') { setData('comp', t.value); commit(); }
  if (t.dataset.j) { const j = S.judges[+t.dataset.j], f = t.dataset.f;
    if (f === 'pin') { if (CLOUD) { if (t.value.trim().length < 4) return toast('PINs need at least 4 digits.'); C.setPin(j.id, t.value.trim()).then(r => r === 'ok' && toast(`PIN set for judge ${j.id}.`)).catch(() => {}); t.value = ''; return; } j.pin = t.value; }
    else { j[f] = t.value; saveJudges(); }
    commit(); }
});
addEventListener('hashchange', render);
if (CLOUD) {
  try { U.pin = U.judge ? localStorage.getItem('asarc-jpin-' + U.judge) : null; } catch(e) {}
  $('#app').innerHTML = '<p class="note">Connecting to the competition…</p>';
  C.boot({
    reset: () => { const keep = S; S = blank(); S.comp = keep.comp; S.couples = keep.couples; S.heats = keep.heats; S.judges = keep.judges; S.reports = keep.reports || []; },
    data: applyData, live: applyLive,
    pending: (heat, judge) => (S.submitted[heat] ??= {})[judge] ??= Date.now(),
    rejected: (heat, judge) => { if (S.submitted[heat]) delete S.submitted[heat][judge]; },
    marks: rows => { S.marks = {}; S.crosses = {}; rows.forEach(r => { (S.marks[r.heat_no] ??= {})[r.judge_id] = r.payload.marks || {}; (S.crosses[r.heat_no] ??= {})[r.judge_id] = r.payload.crosses || {}; }); },
    reports: rows => { S.reports = rows.map(x => ({ id: x.id, heat: x.heat_no, bib: x.bib, dance: x.dance, kind: x.kind, note: x.note, action: x.action, status: x.status, by: x.by_name, told: x.told_pro, toldAt: x.told_at, at: x.created_at })); },
    onChange: () => { restoreDraft(); if (!document.querySelector('.modal') && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) render(); else { const np = $('#net'); if (np) np.innerHTML = netPill(); } },
    onError: toast,
  }).then(() => { restoreDraft(); render(); }).catch(err => { $('#app').innerHTML = `<div class="card"><h3>Could not reach the competition server</h3><p class="note">${esc(err.message)}</p><p class="note">Check the wifi, then reload this page.</p></div>`; });
} else render();
}