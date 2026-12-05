const fs = require('fs');

function parseHtmlTable(path) {
  const html = fs.readFileSync(path, 'utf8');
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gi;
  const grid = [];
  let r = 0;
  const ensure = (ri) => { if (!grid[ri]) grid[ri] = []; };
  const nextFree = (ri, start) => { ensure(ri); let c = start; while (grid[ri][c] != null) c++; return c; };
  const textOf = (inner) => String(inner)
    .replace(/<br[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();

  let trMatch;
  while ((trMatch = trRe.exec(html))) {
    let c = 0;
    ensure(r);
    cellRe.lastIndex = 0;
    let cellMatch;
    while ((cellMatch = cellRe.exec(trMatch[1]))) {
      const attrs = cellMatch[2] || '';
      const rs = parseInt((attrs.match(/rowspan\s*=\s*["']?(\d+)/i) || [])[1] || '1', 10);
      const cs = parseInt((attrs.match(/colspan\s*=\s*["']?(\d+)/i) || [])[1] || '1', 10);
      c = nextFree(r, c);
      const val = textOf(cellMatch[3]);
      for (let rr = 0; rr < rs; rr++) {
        for (let cc = 0; cc < cs; cc++) {
          ensure(r + rr);
          if (rr === 0 && cc === 0) grid[r + rr][c + cc] = val;
          else if (grid[r + rr][c + cc] == null) grid[r + rr][c + cc] = '';
        }
      }
      c += cs;
    }
    r += 1;
  }
  const maxC = Math.max(0, ...grid.map(row => row.length));
  return grid.map(row => {
    const out = [];
    for (let i = 0; i < maxC; i++) out.push(row[i] == null ? '' : row[i]);
    return out;
  });
}

function analyze(label, path) {
  const grid = parseHtmlTable(path);
  let h = 1;
  for (let i = 0; i < 5; i++) {
    if (grid[i].join(' ').toLowerCase().includes('briques primaires')) { h = i; break; }
  }
  // Fixed columns from exportPmgExcel layout
  const C = {
    n0: 0, n1: 1, n2: 2, n3: 3, n4: 4, n5: 5,
    entity: 6, group: 7, input: 8, output: 9, mode: 10, applicable: 11, parent: 12, comment: 13
  };
  const data = grid.slice(h + 1);
  const cell = (r, k) => String((r && r[C[k]]) || '');
  const hierPath = (r) => [cell(r,'n1'), cell(r,'n2'), cell(r,'n3'), cell(r,'n4'), cell(r,'n5')].filter(Boolean).join(' > ');

  console.log('\n#### ' + label + ' #### data=' + data.length);

  // Collapse to activity blocks: group consecutive rows with same mode+entity+hier path (IO expansions)
  const blocks = [];
  let cur = null;
  data.forEach((r, i) => {
    const key = [cell(r,'n1'), cell(r,'n2'), cell(r,'n3'), cell(r,'n4'), cell(r,'n5'), cell(r,'entity'), cell(r,'mode')].join('|');
    const hasSignal = cell(r,'mode') || cell(r,'n5') || cell(r,'n1') || cell(r,'n2');
    if (!hasSignal && !cell(r,'input') && !cell(r,'output')) return;
    if (!cur || cur.key !== key) {
      cur = {
        key,
        start: h + 2 + i,
        n1: cell(r,'n1'), n2: cell(r,'n2'), n3: cell(r,'n3'), n4: cell(r,'n4'), n5: cell(r,'n5'),
        entity: cell(r,'entity'), mode: cell(r,'mode'),
        inputs: [], outputs: [], applicable: cell(r,'applicable'), path: hierPath(r)
      };
      blocks.push(cur);
    }
    if (cell(r,'input')) cur.inputs.push(cell(r,'input'));
    if (cell(r,'output')) cur.outputs.push(cell(r,'output'));
    // fill blank hierarchy from previous non-empty within block already in key; also propagate display
    ['n1','n2','n3','n4','n5'].forEach(k => { if (!cur[k] && cell(r,k)) cur[k] = cell(r,k); });
  });

  // forward-fill hierarchy names across blocks for readability (from rowspan)
  let fill = { n1:'', n2:'', n3:'', n4:'', n5:'' };
  blocks.forEach(b => {
    ['n1','n2','n3','n4','n5'].forEach(k => {
      if (b[k]) fill[k] = b[k];
      else b[k] = fill[k];
    });
    b.path = [b.n1, b.n2, b.n3, b.n4, b.n5].filter(Boolean).join(' > ');
  });

  console.log('Activity blocks (collapsed IO):', blocks.length);

  const findBlocks = (re) => blocks.filter(b => re.test(b.path + ' ' + b.mode + ' ' + b.entity + ' ' + b.inputs.join(',') + ' ' + b.outputs.join(',')));

  const show = (title, re, limit = 20) => {
    const f = findBlocks(re);
    console.log(`\n[${title}] ${f.length} blocks`);
    f.slice(0, limit).forEach((b, idx) => {
      console.log(`  #${idx + 1} L${b.start}: ${b.path.slice(0, 90)} | ${b.entity}/${b.mode} | in=[${b.inputs.slice(0,3)}] out=[${b.outputs.slice(0,4)}]`);
    });
    return f;
  };

  show('CDI MEL', /CDI.*MEL|Pre requis et MEL/i);
  show('save migration', /save migration variable value/i);
  show('Injecter', /Injecter les variables/i);
  show('Formulaire RA', /Formulaire\s*RA/i);
  show('Préparer Infos', /Pr[ée]parer les Infos site/i);
  show('reset migration', /reset migration variable value/i);
  show('DCI connect', /DCI connect|sous prcs DCI|Connecté/i);

  console.log('\nFirst 40 blocks:');
  blocks.slice(0, 40).forEach((b, i) => {
    console.log(`  ${String(i + 1).padStart(2)} L${b.start}: [${b.mode}] ${b.entity} :: ${b.path.slice(0, 100)} | out=${b.outputs.slice(0,3).join(',')}`);
  });

  // Call Activity nesting check: after a Call Activity block, are following blocks deeper (more path segments) before next sibling Call?
  let callThenDeep = 0, callThenSibling = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (!/call/i.test(blocks[i].mode)) continue;
    const depth = blocks[i].path.split(' > ').length;
    const next = blocks[i + 1];
    if (!next) continue;
    const nd = next.path.split(' > ').length;
    if (nd > depth) callThenDeep++;
    else callThenSibling++;
  }
  console.log(`\nCall Activity followed by deeper child: ${callThenDeep}; followed by non-deeper: ${callThenSibling}`);

  // Entities on CDI MEL blocks
  const cdi = findBlocks(/CDI.*MEL|Pre requis et MEL/i);
  const entSet = [...new Set(cdi.map(b => b.entity))];
  console.log('CDI MEL entities:', entSet.join(', ') || '(none)');

  // save migration IO emptiness
  const saves = findBlocks(/save migration variable value/i);
  const saveEmptyIO = saves.filter(b => !b.inputs.length && !b.outputs.length).length;
  console.log(`save migration blocks=${saves.length}, empty IO=${saveEmptyIO}, with IO=${saves.length - saveEmptyIO}`);

  // Injecter duplication: Call + Manuelle
  const inj = findBlocks(/Injecter les variables/i);
  console.log('Injecter blocks:', inj.map(b => `L${b.start}:${b.mode}/${b.entity}`).join(' ; '));

  // Line count explanation
  const ioRows = data.filter(r => cell(r,'input') || cell(r,'output')).length;
  console.log(`Raw data rows=${data.length}, rows with IO cell=${ioRows}`);

  // Applicable sample types
  const apps = new Map();
  blocks.forEach(b => { if (b.applicable) apps.set(b.applicable, (apps.get(b.applicable) || 0) + 1); });
  console.log('Applicable unique values:', apps.size);
  [...apps.entries()].slice(0, 8).forEach(([k, v]) => console.log(`  (${v}) ${k.slice(0, 110)}`));

  return { blocks, data, h };
}

const oldA = analyze('OLD', 'C:/Users/mohamed.soltan_amari/Downloads/pmg_matrice_process-vdr-reno-test-vdr-ancien.xls');
const newA = analyze('NEW', 'C:/Users/mohamed.soltan_amari/Downloads/pmg_matrice_Process_VDR_RENO11.xls');

console.log('\n======== SHORT DELTA ========');
console.log('blocks OLD', oldA.blocks.length, 'NEW', newA.blocks.length);
console.log('rows OLD', oldA.data.length, 'NEW', newA.data.length);
