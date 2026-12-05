const fs = require('fs');

function parseXls(path) {
  const html = fs.readFileSync(path, 'utf8');
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = trRe.exec(html))) {
    const cells = [];
    const tdRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let c;
    while ((c = tdRe.exec(m[1]))) {
      let t = c[1]
        .replace(/<br[^>]*>/gi, ' | ')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
      cells.push(t);
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function findHeader(rows) {
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    const join = rows[i].join(' ').toLowerCase();
    if (join.includes('briques') || join.includes('entité') || join.includes('input')) return i;
  }
  return 1;
}

function colMap(header) {
  const map = {};
  header.forEach((h, i) => {
    const s = String(h).toLowerCase();
    if (s.includes('briques')) map.n0 = i;
    else if (s.includes('processus métier macro') || s.includes('n1')) map.n1 = i;
    else if (s.includes('sous-processus') || (s.includes('niveau n2') && map.n2 == null)) map.n2 = i;
    else if (s.includes('tâche') || s.includes('finale') || s.includes('n3')) map.nLast = i;
    else if (s.includes('entité')) map.entity = i;
    else if (s.includes('groupe')) map.group = i;
    else if (s.includes('input')) map.input = i;
    else if (s.includes('output')) map.output = i;
    else if (s.includes('mode')) map.mode = i;
    else if (s.includes('applicable')) map.applicable = i;
    else if (s.includes('parent')) map.parent = i;
    else if (s.includes('comment')) map.comment = i;
  });
  // fallback hierarchy: first cols before entity
  if (map.entity != null) {
    const hier = [];
    for (let i = 0; i < map.entity; i++) hier.push(i);
    map.hier = hier;
    if (map.n0 == null && hier[0] != null) map.n0 = hier[0];
    if (map.n1 == null && hier[1] != null) map.n1 = hier[1];
    if (map.n2 == null && hier[2] != null) map.n2 = hier[2];
    if (map.nLast == null && hier.length) map.nLast = hier[hier.length - 1];
  }
  return map;
}

function expandRows(rawRows, headerIdx, cmap) {
  // HTML rowspan not expanded by simple parser — cells shift. Rebuild approximate by forward-fill of hierarchy cols.
  const data = rawRows.slice(headerIdx + 1);
  const ncols = rawRows[headerIdx].length;
  const fill = Array(ncols).fill('');
  const out = [];
  for (const row of data) {
    // pad
    const r = row.slice();
    while (r.length < ncols) r.push('');
    // Heuristic: if first cell looks like N0 process name (long / Process), it's a full row start
    // Better: detect by presence of mode/entity-like values
    const hasEntityish = cmap.entity != null && r[cmap.entity] && /^(CDD|DCI|OPS|CDI|CPLM)$/i.test(r[cmap.entity]);
    const hasModeish = cmap.mode != null && r[cmap.mode] && /(manuelle|auto|call|sp0)/i.test(r[cmap.mode]);
    const looksContinuation = !hasEntityish && !hasModeish && (r[cmap.input] || r[cmap.output]) && !(cmap.hier||[]).some(i => r[i]);

    if (!looksContinuation) {
      for (let i = 0; i < ncols; i++) {
        if (r[i]) fill[i] = r[i];
        else if ((cmap.hier || []).includes(i) || i === cmap.entity || i === cmap.group || i === cmap.mode || i === cmap.applicable || i === cmap.parent || i === cmap.comment) {
          // keep previous for hierarchy/meta when empty due to rowspan parse loss — only hierarchy
          if ((cmap.hier || []).includes(i) && !r[i]) r[i] = fill[i];
        }
      }
      // update fill from non-empty
      for (let i = 0; i < ncols; i++) if (r[i]) fill[i] = r[i];
    } else {
      // IO continuation: copy hierarchy/meta from fill
      for (const i of (cmap.hier || [])) if (!r[i]) r[i] = fill[i];
      if (cmap.entity != null && !r[cmap.entity]) r[cmap.entity] = fill[cmap.entity];
      if (cmap.group != null && !r[cmap.group]) r[cmap.group] = fill[cmap.group];
      if (cmap.mode != null && !r[cmap.mode]) r[cmap.mode] = fill[cmap.mode];
      if (cmap.applicable != null && !r[cmap.applicable]) r[cmap.applicable] = fill[cmap.applicable];
      if (cmap.parent != null && !r[cmap.parent]) r[cmap.parent] = fill[cmap.parent];
    }
    out.push(r);
  }
  return out;
}

function analyze(label, path) {
  const rows = parseXls(path);
  const h = findHeader(rows);
  const header = rows[h];
  const cmap = colMap(header);
  const data = expandRows(rows, h, cmap);

  console.log('\n========== ' + label + ' ==========');
  console.log('file rows parsed:', rows.length, 'data rows:', data.length, 'headerIdx:', h);
  console.log('cols:', header.map((c, i) => i + ':' + c.slice(0, 40)).join(' | '));
  console.log('cmap:', JSON.stringify(cmap));

  const needle = (re) => data
    .map((r, idx) => ({ idx: idx + h + 2, r })) // approx excel-ish
    .filter(x => x.r.some(c => re.test(String(c))));

  const showHits = (title, re, limit = 12) => {
    const hits = needle(re);
    console.log('\n--- ' + title + ' (' + hits.length + ') ---');
    hits.slice(0, limit).forEach(({ idx, r }) => {
      const n0 = cmap.n0 != null ? r[cmap.n0] : '';
      const n1 = cmap.n1 != null ? r[cmap.n1] : '';
      const n2 = cmap.n2 != null ? r[cmap.n2] : '';
      const last = cmap.nLast != null ? r[cmap.nLast] : '';
      const ent = cmap.entity != null ? r[cmap.entity] : '';
      const mode = cmap.mode != null ? r[cmap.mode] : '';
      const inn = cmap.input != null ? r[cmap.input] : '';
      const out = cmap.output != null ? r[cmap.output] : '';
      console.log(`L${idx}: N1=${n1.slice(0,40)} | N2=${n2.slice(0,40)} | last=${last.slice(0,45)} | ent=${ent} | mode=${mode} | in=${inn.slice(0,30)} | out=${out.slice(0,30)}`);
    });
    return hits;
  };

  showHits('CDI Prérequis / MEL Radio', /CDI\s*[-–].*Prérequis|MEL Radio|Prérequis et MEL/i);
  showHits('Save migration value', /Save migration value/i);
  showHits('sous prcs DCI connecté / DCI connect', /DCI\s*connect|sous\s*prcs\s*DCI|connecté/i);
  showHits('Formulaire RA', /Formulaire\s*RA/i);
  showHits('Reset migration', /Reset migration/i);
  showHits('Préparer les infos site', /Pr[ée]parer les infos site/i);
  showHits('Injecter les variables', /Injecter les variables/i);

  // unique leaf activities count
  const leaves = new Set();
  data.forEach(r => {
    const last = cmap.nLast != null ? r[cmap.nLast] : '';
    const mode = cmap.mode != null ? r[cmap.mode] : '';
    if (last || mode) leaves.add([last, mode, cmap.n1 != null ? r[cmap.n1] : '', cmap.n2 != null ? r[cmap.n2] : ''].join('||'));
  });
  console.log('\nApprox unique activity blocks:', leaves.size);
  console.log('Excel data lines:', data.length);

  // first 25 activity-like rows (with mode)
  console.log('\n--- First 25 rows with mode ---');
  let shown = 0;
  for (let i = 0; i < data.length && shown < 25; i++) {
    const r = data[i];
    const mode = cmap.mode != null ? r[cmap.mode] : '';
    if (!mode || !/(manuelle|auto|call|sp0|script)/i.test(mode)) continue;
    shown++;
    console.log(`#${shown} raw${i}: N1=${(r[cmap.n1]||'').slice(0,35)} | N2=${(r[cmap.n2]||'').slice(0,35)} | last=${(r[cmap.nLast]||'').slice(0,40)} | ent=${r[cmap.entity]||''} | mode=${mode}`);
  }

  // entity distribution for CDI/CDD mentions
  const entityCounts = {};
  data.forEach(r => {
    const e = (cmap.entity != null ? r[cmap.entity] : '') || '';
    if (!e) return;
    entityCounts[e] = (entityCounts[e] || 0) + 1;
  });
  console.log('\nEntity counts (top):', Object.entries(entityCounts).sort((a,b)=>b[1]-a[1]).slice(0,15));

  // applicable case samples
  const apps = new Set();
  data.forEach(r => {
    const a = cmap.applicable != null ? r[cmap.applicable] : '';
    if (a) apps.add(a);
  });
  console.log('\nApplicable dans quel cas — unique count:', apps.size);
  console.log([...apps].slice(0, 20).map(s => s.slice(0, 80)));

  // Call Activity ordering: check if nested tasks appear immediately after call
  // Count call activity rows
  const callRows = data.filter(r => /call/i.test(cmap.mode != null ? r[cmap.mode] : ''));
  console.log('Call Activity rows:', callRows.length);

  return { rows, h, header, cmap, data };
}

const oldPath = 'C:/Users/mohamed.soltan_amari/Downloads/pmg_matrice_process-vdr-reno-test-vdr-ancien.xls';
const newPath = 'C:/Users/mohamed.soltan_amari/Downloads/pmg_matrice_Process_VDR_RENO11.xls';
const oldA = analyze('OLD (avant evols)', oldPath);
const newA = analyze('NEW (RENO11)', newPath);

// Compare key metrics
console.log('\n\n========== COMPARISON ==========');
console.log('OLD lines:', oldA.data.length, 'NEW lines:', newA.data.length);
console.log('OLD calls:', oldA.data.filter(r => /call/i.test(r[oldA.cmap.mode]||'')).length);
console.log('NEW calls:', newA.data.filter(r => /call/i.test(r[newA.cmap.mode]||'')).length);

function countName(data, cmap, re) {
  return data.filter(r => r.some(c => re.test(String(c)))).length;
}
for (const [name, re] of [
  ['CDI Prérequis/MEL', /Prérequis et MEL|MEL Radio/i],
  ['Save migration', /Save migration value/i],
  ['Injecter les variables', /Injecter les variables/i],
  ['Formulaire RA', /Formulaire\s*RA/i],
  ['DCI connect', /DCI\s*connect|connecté/i],
]) {
  console.log(name, 'OLD=', countName(oldA.data, oldA.cmap, re), 'NEW=', countName(newA.data, newA.cmap, re));
}
