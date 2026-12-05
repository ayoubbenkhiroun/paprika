const fs = require('fs');

/** Parse HTML Excel with rowspan/colspan expansion into a dense grid */
function parseHtmlTable(path) {
  const html = fs.readFileSync(path, 'utf8');
  // Prefer the main data table body: find all tr in order
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gi;

  const grid = []; // array of rows (arrays), sparse then filled
  let r = 0;

  function ensureRow(ri) {
    if (!grid[ri]) grid[ri] = [];
  }
  function nextFreeCol(ri, start) {
    ensureRow(ri);
    let c = start;
    while (grid[ri][c] != null) c++;
    return c;
  }
  function textOf(inner) {
    return String(inner)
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
  }

  let trMatch;
  while ((trMatch = trRe.exec(html))) {
    let c = 0;
    ensureRow(r);
    let cellMatch;
    const rowHtml = trMatch[1];
    cellRe.lastIndex = 0;
    while ((cellMatch = cellRe.exec(rowHtml))) {
      const attrs = cellMatch[2] || '';
      const rs = parseInt((attrs.match(/rowspan\s*=\s*["']?(\d+)/i) || [])[1] || '1', 10);
      const cs = parseInt((attrs.match(/colspan\s*=\s*["']?(\d+)/i) || [])[1] || '1', 10);
      c = nextFreeCol(r, c);
      const val = textOf(cellMatch[3]);
      for (let rr = 0; rr < rs; rr++) {
        for (let cc = 0; cc < cs; cc++) {
          ensureRow(r + rr);
          // only set value on top-left; mark occupied elsewhere
          if (rr === 0 && cc === 0) grid[r + rr][c + cc] = val;
          else if (grid[r + rr][c + cc] == null) grid[r + rr][c + cc] = '';
        }
      }
      c += cs;
    }
    r += 1;
  }

  // normalize to rectangular
  const maxC = Math.max(0, ...grid.map(row => row.length));
  return grid.map(row => {
    const out = [];
    for (let i = 0; i < maxC; i++) out.push(row[i] == null ? '' : row[i]);
    return out;
  });
}

function findHeaderRow(grid) {
  for (let i = 0; i < Math.min(8, grid.length); i++) {
    const j = grid[i].join(' | ').toLowerCase();
    if (j.includes('briques primaires') || (j.includes('input') && j.includes('output') && j.includes('entité'))) {
      return i;
    }
  }
  // fallback: row after yellow banner
  return 1;
}

function mapCols(header) {
  const m = { hier: [] };
  header.forEach((h, i) => {
    const s = String(h).toLowerCase();
    if (s.includes('briques')) { m.n0 = i; m.hier.push(i); }
    else if (s.includes('processus métier macro')) { m.n1 = i; m.hier.push(i); }
    else if (s.includes('sous-processus')) { m.n2 = i; m.hier.push(i); }
    else if (s.includes('tâche métier') || s.includes('finale')) { m.nLast = i; m.hier.push(i); }
    else if (s.includes('entité') && !s.includes('réalis')) m.entity = i;
    else if (s.includes('groupe utilisateur') || (s.includes('groupe') && s.includes('candidate'))) m.group = i;
    else if (s.includes('input')) m.input = i;
    else if (s.includes('output')) m.output = i;
    else if (s.includes('mode de réalisation') || s.includes('mode de r')) m.mode = i;
    else if (s.includes('applicable')) m.applicable = i;
    else if (s.includes('processus parent')) m.parent = i;
    else if (s.includes('commentaire')) m.comment = i;
  });
  // generic hierarchy: all cols before entity
  if (m.entity != null && m.hier.length === 0) {
    for (let i = 0; i < m.entity; i++) m.hier.push(i);
    m.n0 = m.hier[0];
    m.n1 = m.hier[1];
    m.n2 = m.hier[2];
    m.nLast = m.hier[m.hier.length - 1];
  }
  if (m.nLast == null && m.hier.length) m.nLast = m.hier[m.hier.length - 1];
  return m;
}

function analyze(label, path) {
  const grid = parseHtmlTable(path);
  const h = findHeaderRow(grid);
  const header = grid[h];
  const cmap = mapCols(header);
  const data = grid.slice(h + 1).filter(r => r.some(c => String(c).trim()));

  console.log('\n==================== ' + label + ' ====================');
  console.log('grid rows:', grid.length, 'header:', h, 'data:', data.length, 'ncols:', header.length);
  console.log(header.map((c, i) => `${i}:${String(c).slice(0, 35)}`).join(' | '));
  console.log('cmap', JSON.stringify(cmap));

  const g = (r, k) => (cmap[k] != null ? String(r[cmap[k]] || '') : '');

  const hits = (title, re, limit = 15) => {
    const found = [];
    data.forEach((r, i) => {
      const blob = r.join(' || ');
      if (re.test(blob)) found.push({ excelLine: h + 2 + i, i, r });
    });
    console.log(`\n-- ${title}: ${found.length} --`);
    found.slice(0, limit).forEach(({ excelLine, r }) => {
      console.log(
        `L${excelLine}: N1="${g(r,'n1').slice(0,40)}" N2="${g(r,'n2').slice(0,35)}" leaf="${g(r,'nLast').slice(0,45)}" | ent=${g(r,'entity')} mode=${g(r,'mode')} | in=${g(r,'input').slice(0,25)} out=${g(r,'output').slice(0,25)}`
      );
    });
    return found;
  };

  hits('CDI Prérequis / MEL Radio', /CDI\s*[-–].*Pr[ée ]?requis|MEL Radio|Pre requis et MEL/i);
  hits('save migration', /save migration variable value/i);
  hits('DCI connecté / sous prcs DCI', /DCI\s*connect|sous\s*prcs\s*DCI|DCI connecté/i);
  hits('Formulaire RA', /Formulaire\s*RA/i);
  hits('Reset migration', /reset migration variable value/i);
  hits('Préparer les infos site', /Pr[ée]parer les Infos site/i);
  hits('Injecter les variables', /Injecter les variables/i);

  // First activity blocks (unique leaf+mode transitions)
  console.log('\n-- First 30 activity rows (with mode or leaf) --');
  let n = 0;
  for (let i = 0; i < data.length && n < 30; i++) {
    const r = data[i];
    const mode = g(r, 'mode');
    const leaf = g(r, 'nLast');
    const inn = g(r, 'input');
    // skip pure IO continuation: empty leaf/mode change but has only IO? still show if mode present
    if (!mode && !leaf) continue;
    // skip if same as previous leaf and only IO fill - still useful for order
    if (!mode && !/(call|manuelle|auto|sp0)/i.test(mode) && !leaf) continue;
    n++;
    console.log(
      `#${n} L${h + 2 + i}: N1="${g(r,'n1').slice(0,32)}" N2="${g(r,'n2').slice(0,28)}" leaf="${leaf.slice(0,40)}" ent=${g(r,'entity')} mode=${mode} in=${inn.slice(0,20)}`
    );
  }

  // Count unique (n1,n2,leaf,mode) blocks
  const blocks = new Set();
  data.forEach(r => {
    const mode = g(r, 'mode');
    const leaf = g(r, 'nLast');
    if (!mode && !leaf) return;
    blocks.add([g(r, 'n1'), g(r, 'n2'), leaf, mode, g(r, 'entity')].join('||'));
  });
  console.log('\nUnique blocks (n1|n2|leaf|mode|ent):', blocks.size);
  console.log('Data lines (Excel body):', data.length);

  // Entity distribution
  const ents = {};
  data.forEach(r => {
    const e = g(r, 'entity');
    if (e) ents[e] = (ents[e] || 0) + 1;
  });
  console.log('Top entities:', Object.entries(ents).sort((a, b) => b[1] - a[1]).slice(0, 12));

  // Applicable samples
  const apps = new Map();
  data.forEach(r => {
    const a = g(r, 'applicable');
    if (!a) return;
    apps.set(a, (apps.get(a) || 0) + 1);
  });
  console.log('Applicable unique:', apps.size);
  [...apps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).forEach(([k, v]) => {
    console.log(`  (${v}) ${k.slice(0, 100)}`);
  });

  // Injecter occurrences specifically
  const inj = data
    .map((r, i) => ({ i, r }))
    .filter(({ r }) => /Injecter les variables/i.test(r.join(' ')));
  console.log('\nInjecter rows detail:');
  inj.forEach(({ i, r }) => {
    console.log(`  L${h + 2 + i}: N1=${g(r,'n1')} leaf=${g(r,'nLast')} mode=${g(r,'mode')} ent=${g(r,'entity')} parent=${g(r,'parent')}`);
  });

  // Order check around Formulaire RA / Reset / Préparer
  const keyIdx = (re) => {
    for (let i = 0; i < data.length; i++) {
      if (re.test(data[i].join(' '))) return i;
    }
    return -1;
  };
  console.log('\nOrder landmarks (first index):');
  const landmarks = {
    Injecter: /Injecter les variables/i,
    SaveMig: /save migration variable value/i,
    ResetMig: /reset migration variable value/i,
    FormulaireRA: /Formulaire\s*RA/i,
    PreparerInfos: /Pr[ée]parer les Infos site/i,
    CDI_MEL: /CDI\s*[-–].*MEL|Pre requis et MEL/i,
    SousPrcsDCI: /DCI connect|sous prcs DCI/i,
  };
  for (const [k, re] of Object.entries(landmarks)) {
    const idx = keyIdx(re);
    console.log(`  ${k}: ${idx < 0 ? 'ABSENT' : 'L' + (h + 2 + idx)}`);
  }

  return { grid, h, header, cmap, data, g, blocks };
}

const oldPath = 'C:/Users/mohamed.soltan_amari/Downloads/pmg_matrice_process-vdr-reno-test-vdr-ancien.xls';
const newPath = 'C:/Users/mohamed.soltan_amari/Downloads/pmg_matrice_Process_VDR_RENO11.xls';

const oldA = analyze('OLD', oldPath);
const newA = analyze('NEW RENO11', newPath);

console.log('\n\n======== DELTA SUMMARY ========');
console.log(`Lines OLD=${oldA.data.length} NEW=${newA.data.length}`);
console.log(`Blocks OLD=${oldA.blocks.size} NEW=${newA.blocks.size}`);

function count(data, re) {
  return data.filter(r => re.test(r.join(' '))).length;
}
const checks = [
  ['CDI MEL mentions', /CDI\s*[-–].*MEL|Pre requis et MEL/i],
  ['save migration', /save migration variable value/i],
  ['reset migration', /reset migration variable value/i],
  ['Injecter variables', /Injecter les variables/i],
  ['Formulaire RA', /Formulaire\s*RA/i],
  ['DCI connect', /DCI connect|sous prcs DCI/i],
  ['Call Activity mode', /Call Activity/i],
];
for (const [name, re] of checks) {
  console.log(`${name}: OLD=${count(oldA.data, re)} NEW=${count(newA.data, re)}`);
}
