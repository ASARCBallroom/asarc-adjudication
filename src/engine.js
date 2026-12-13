// ===== ASARC scoring engine =====
// marks: {judgeId: {danceName: {bib: place}}}
const Engine = (() => {
  function collect(bibs, judges, dances, marks) {
    const m = {};
    bibs.forEach(b => m[b] = []);
    judges.forEach(j => dances.forEach(d => {
      const dm = (marks[j] || {})[d] || {};
      bibs.forEach(b => { if (dm[b] != null) m[b].push(+dm[b]); });
    }));
    return m;
  }
  // Skating tie-break among a group of couples tied on total.
  function skate(group, startPlace, n, all, notes) {
    const out = []; // [{bibs:[...], place}]
    let rem = group.slice(), place = startPlace;
    const nMarks = all[group[0]].length, maj = Math.floor(nMarks / 2) + 1;
    while (rem.length) {
      if (rem.length === 1) { out.push({ bibs: rem, place }); break; }
      let cands = rem.slice(), c = place, decided = null, why = '';
      while (c <= n) {
        const cnt = b => all[b].filter(x => x <= c).length;
        const sum = b => all[b].filter(x => x <= c).reduce((a, x) => a + x, 0);
        const withMaj = cands.filter(b => cnt(b) >= maj);
        if (withMaj.length === 0) { c++; continue; }
        const best = Math.max(...withMaj.map(cnt));
        let top = withMaj.filter(b => cnt(b) === best);
        if (top.length > 1) {
          const lo = Math.min(...top.map(sum));
          const t2 = top.filter(b => sum(b) === lo);
          if (t2.length < top.length) why = `lower sum of marks 1–${c} (${lo})`;
          top = t2;
        } else if (withMaj.length > 1) why = `greater majority at 1–${c} (${best} of ${nMarks})`;
        else why = `only couple with a majority at 1–${c} (${best} of ${nMarks})`;
        if (top.length === 1) { decided = top; break; }
        cands = top; c++;
      }
      if (!decided) {
        decided = cands;
        notes.push(`#${cands.join(', #')} could not be separated by skating — tied place ${place} stands.`);
      } else {
        notes.push(`Place ${place}: #${decided[0]} wins the tie with ${rem.filter(b => b !== decided[0]).map(b => '#' + b).join(', ')} — ${why}.`);
      }
      out.push({ bibs: decided, place });
      place += decided.length;
      rem = rem.filter(b => !decided.includes(b));
    }
    return out;
  }
  function final(bibs, judges, dances, marks) {
    const all = collect(bibs, judges, dances, marks);
    const n = bibs.length;
    const totals = {}; bibs.forEach(b => totals[b] = all[b].reduce((a, x) => a + x, 0));
    const perDance = {};
    bibs.forEach(b => { perDance[b] = {}; dances.forEach(d => perDance[b][d] = judges.reduce((a, j) => a + (+(((marks[j] || {})[d] || {})[b]) || 0), 0)); });
    const sorted = bibs.slice().sort((a, b) => totals[a] - totals[b] || a - b);
    const notes = [], rows = [];
    let i = 0;
    while (i < sorted.length) {
      let k = i; while (k + 1 < sorted.length && totals[sorted[k + 1]] === totals[sorted[i]]) k++;
      const grp = sorted.slice(i, k + 1), place = i + 1;
      if (grp.length === 1) rows.push({ bib: grp[0], place, tied: false });
      else {
        notes.push(`Tie on ${totals[grp[0]]}: ${grp.map(b => '#' + b).join(', ')} → skating system.`);
        skate(grp, place, n, all, notes).forEach(r => r.bibs.forEach(b => rows.push({ bib: b, place: r.place, tied: r.bibs.length > 1, skated: true })));
      }
      i = k + 1;
    }
    rows.forEach(r => { r.total = totals[r.bib]; r.marks = all[r.bib]; r.perDance = perDance[r.bib]; });
    rows.sort((a, b) => a.place - b.place || a.bib - b.bib);
    return { rows, notes };
  }
  // Multi-dance: place each dance on its own (judges' marks summed, skating for ties),
  // then add the dance placings. Ties on that total: Rule 10 (count of dances placed at or
  // above the contested place, then sum of those placings), then Rule 11 (all marks as one dance).
  function multi(bibs, judges, dances, marks) {
    const per = {}, dnotes = [];
    dances.forEach(d => { const r = final(bibs, judges, [d], marks); per[d] = {}; r.rows.forEach(x => per[d][x.bib] = x.tied ? x.place + (r.rows.filter(y => y.place === x.place).length - 1) / 2 : x.place); r.notes.forEach(n => dnotes.push(d + ': ' + n)); });
    const all = collect(bibs, judges, dances, marks);
    const tot = {}; bibs.forEach(b => tot[b] = dances.reduce((a, d) => a + per[d][b], 0));
    const sorted = bibs.slice().sort((a, b) => tot[a] - tot[b] || a - b);
    const notes = [], rows = [], n = bibs.length;
    let i = 0;
    while (i < sorted.length) {
      let k = i; while (k + 1 < sorted.length && tot[sorted[k + 1]] === tot[sorted[i]]) k++;
      let rem = sorted.slice(i, k + 1), place = i + 1;
      if (rem.length > 1) notes.push(`Tie on ${tot[rem[0]]} placings: ${rem.map(b => '#' + b).join(', ')} → skating Rules 10 and 11.`);
      while (rem.length) {
        if (rem.length === 1) { rows.push({ bib: rem[0], place, tied: false, skated: k > i }); break; }
        const cnt = b => dances.filter(d => per[d][b] <= place).length;
        const sm = b => dances.filter(d => per[d][b] <= place).reduce((a, d) => a + per[d][b], 0);
        let top = rem.filter(b => cnt(b) === Math.max(...rem.map(cnt))), why = '';
        if (top.length < rem.length) why = `more dances placed ${place} or better (Rule 10)`;
        if (top.length > 1) { const lo = Math.min(...top.map(sm)); const t2 = top.filter(b => sm(b) === lo); if (t2.length < top.length) why = `lower sum of those dance placings (Rule 10)`; top = t2; }
        if (top.length > 1) {
          const sub = {}; top.forEach(b => sub[b] = all[b]);
          const r11 = skate(top, place, n, sub, []);
          top = r11[0].bibs; why = top.length === 1 ? `all judges' marks taken as one dance (Rule 11)` : '';
        }
        if (top.length > 1) notes.push(`#${top.join(', #')} could not be separated — tied place ${place} stands.`);
        else notes.push(`Place ${place}: #${top[0]} over ${rem.filter(b => b !== top[0]).map(b => '#' + b).join(', ')} — ${why}.`);
        top.forEach(b => rows.push({ bib: b, place, tied: top.length > 1, skated: true }));
        place += top.length; rem = rem.filter(b => !top.includes(b));
      }
      i = k + 1;
    }
    rows.forEach(r => { r.total = tot[r.bib]; r.marks = all[r.bib]; r.perDance = {}; dances.forEach(d => r.perDance[d] = per[d][r.bib]); });
    rows.sort((a, b) => a.place - b.place || a.bib - b.bib);
    return { rows, notes: notes.concat(dnotes) };
  }
  // crosses: {judgeId:{dance:{bib:true}}}
  function recall(bibs, judges, dances, crosses, wanted) {
    const tally = {}; bibs.forEach(b => tally[b] = 0);
    judges.forEach(j => dances.forEach(d => { const c = ((crosses[j] || {})[d]) || {}; bibs.forEach(b => { if (c[b]) tally[b]++; }); }));
    const sorted = bibs.slice().sort((a, b) => tally[b] - tally[a] || a - b);
    let tie = null;
    if (wanted < sorted.length && wanted > 0 && tally[sorted[wanted - 1]] === tally[sorted[wanted]]) {
      const v = tally[sorted[wanted - 1]];
      const above = sorted.filter(b => tally[b] > v).length, at = sorted.filter(b => tally[b] === v).length;
      tie = { value: v, lower: above, upper: above + at };
    }
    return { tally, sorted, tie, recalled: sorted.slice(0, wanted) };
  }
  const ord = p => p + (['th', 'st', 'nd', 'rd'][(p % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][p % 100] || 'th');
  return { final, multi, recall, collect, ord };
})();
if (typeof module !== 'undefined') module.exports = Engine;
