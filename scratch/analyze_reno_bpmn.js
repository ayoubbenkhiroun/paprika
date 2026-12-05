const fs = require('fs');
const path = require('path');

const DIR = String.raw`C:\Users\mohamed.soltan_amari\Downloads\Process VDR RENO 3\Process VDR RENO`;

function localName(tag) {
  return String(tag || '').replace(/^.*:/, '').toLowerCase();
}

function attrs(xmlTag) {
  const out = {};
  const re = /([:@\w.-]+)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(xmlTag))) out[m[1]] = m[2];
  return out;
}

function strip(s) {
  return String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function parseFile(filePath) {
  const xml = fs.readFileSync(filePath, 'utf8');
  const fileName = path.basename(filePath);
  const processes = [];
  const procRe = /<(?:bpmn2?:|bpmn:)?process\b([^>]*)>([\s\S]*?)<\/(?:bpmn2?:|bpmn:)?process>/gi;
  let pm;
  while ((pm = procRe.exec(xml))) {
    const a = attrs(pm[1]);
    const body = pm[2];
    const proc = {
      fileName,
      id: a.id || '',
      name: a.name || a.id || fileName,
      isExecutable: a.isExecutable,
      elements: [],
      flows: [],
      callActivities: [],
      scripts: [],
      userTasks: [],
      serviceTasks: [],
    };

    const elRe = /<(?:bpmn2?:|bpmn:)?(startEvent|endEvent|userTask|serviceTask|scriptTask|businessRuleTask|manualTask|callActivity|subProcess|exclusiveGateway|parallelGateway|inclusiveGateway|eventBasedGateway|intermediateCatchEvent|intermediateThrowEvent|receiveTask|sendTask|task)\b([^>]*)>([\s\S]*?)<\/(?:bpmn2?:|bpmn:)?\1>/gi;
    let em;
    while ((em = elRe.exec(body))) {
      const type = em[1];
      const ea = attrs(em[2]);
      const inner = em[3];
      const called = ea.calledElement || (inner.match(/calledElement\s*=\s*"([^"]+)"/i) || [])[1] || '';
      const candidate = (inner.match(/candidateGroups[^>]*>([^<]+)/i) || [])[1]
        || (inner.match(/camunda:candidateGroups\s*=\s*"([^"]+)"/i) || [])[1]
        || '';
      const assignee = (inner.match(/camunda:assignee\s*=\s*"([^"]+)"/i) || [])[1] || '';
      const script = strip((inner.match(/<(?:bpmn2?:|bpmn:)?script[^>]*>([\s\S]*?)<\/(?:bpmn2?:|bpmn:)?script>/i) || [])[1] || '');
      const io = [];
      const ioRe = /<(?:bpmn2?:|bpmn:|camunda:)?(?:inputParameter|outputParameter|inputOutput)[^>]*>/gi;
      // camunda inputOutput block
      const ioBlock = inner.match(/<(?:camunda:)?inputOutput\b[\s\S]*?<\/(?:camunda:)?inputOutput>/i);
      let inputs = [], outputs = [];
      if (ioBlock) {
        const inRe = /<(?:camunda:)?inputParameter\b[^>]*name\s*=\s*"([^"]+)"[^>]*>/gi;
        const outRe = /<(?:camunda:)?outputParameter\b[^>]*name\s*=\s*"([^"]+)"[^>]*>/gi;
        let x;
        while ((x = inRe.exec(ioBlock[0]))) inputs.push(x[1]);
        while ((x = outRe.exec(ioBlock[0]))) outputs.push(x[1]);
      }
      // also zeebe/io mapping style
      const zeebeIn = [...inner.matchAll(/target\s*=\s*"([^"]+)"[^>]*source\s*=\s*"([^"]+)"/gi)];
      const el = {
        type, id: ea.id || '', name: ea.name || ea.id || '',
        calledElement: called, candidateGroups: candidate, assignee,
        script: script.slice(0, 200), inputs, outputs
      };
      proc.elements.push(el);
      if (type === 'callActivity') proc.callActivities.push(el);
      if (type === 'scriptTask') proc.scripts.push(el);
      if (type === 'userTask') proc.userTasks.push(el);
      if (type === 'serviceTask') proc.serviceTasks.push(el);
    }

    // self-closing variants
    const scRe = /<(?:bpmn2?:|bpmn:)?(startEvent|endEvent|userTask|serviceTask|scriptTask|callActivity|exclusiveGateway|parallelGateway|inclusiveGateway|task)\b([^>]*)\/>/gi;
    let sm;
    while ((sm = scRe.exec(body))) {
      const type = sm[1];
      const ea = attrs(sm[2]);
      if (proc.elements.some(e => e.id === ea.id)) continue;
      const el = { type, id: ea.id || '', name: ea.name || ea.id || '', calledElement: ea.calledElement || '', candidateGroups: '', assignee: '', script: '', inputs: [], outputs: [] };
      proc.elements.push(el);
      if (type === 'callActivity') proc.callActivities.push(el);
      if (type === 'scriptTask') proc.scripts.push(el);
    }

    const flowRe = /<(?:bpmn2?:|bpmn:)?sequenceFlow\b([^>]*)\/?>(?:[\s\S]*?<\/(?:bpmn2?:|bpmn:)?sequenceFlow>)?/gi;
    let fm;
    while ((fm = flowRe.exec(body))) {
      const fa = attrs(fm[1]);
      const cond = (fm[0].match(/<(?:bpmn2?:|bpmn:)?conditionExpression[^>]*>([\s\S]*?)<\/(?:bpmn2?:|bpmn:)?conditionExpression>/i) || [])[1];
      proc.flows.push({
        id: fa.id || '',
        sourceRef: fa.sourceRef || '',
        targetRef: fa.targetRef || '',
        name: fa.name || '',
        condition: strip(cond || '')
      });
    }

    processes.push(proc);
  }
  return processes;
}

const files = fs.readdirSync(DIR).filter(f => f.toLowerCase().endsWith('.bpmn'));
const all = [];
for (const f of files) {
  try {
    all.push(...parseFile(path.join(DIR, f)));
  } catch (e) {
    console.error('ERR', f, e.message);
  }
}

console.log('Processes parsed:', all.length);

const byId = new Map();
const byName = new Map();
all.forEach(p => {
  if (p.id) byId.set(p.id, p);
  if (p.name) byName.set(p.name.toLowerCase(), p);
  byName.set(path.basename(p.fileName, '.bpmn').toLowerCase(), p);
});

const root = all.find(p => /process vdr reno/i.test(p.name) || /process vdr reno\.bpmn/i.test(p.fileName));
console.log('\nROOT:', root ? `${root.name} (${root.fileName}) id=${root.id}` : 'NOT FOUND');
if (root) {
  console.log('Root callActivities:', root.callActivities.length);
  root.callActivities.forEach((c, i) => {
    const resolved = byId.get(c.calledElement) || byName.get(String(c.calledElement || '').toLowerCase());
    console.log(`  ${i + 1}. ${c.name || c.id} -> calledElement=${c.calledElement || '(empty)'} => ${resolved ? resolved.fileName : 'MISSING'}`);
  });
  console.log('\nRoot sequence order (approx BFS from start):');
  const outs = new Map();
  root.flows.forEach(f => {
    if (!outs.has(f.sourceRef)) outs.set(f.sourceRef, []);
    outs.get(f.sourceRef).push(f);
  });
  const starts = root.elements.filter(e => e.type === 'startEvent');
  const order = [];
  const seen = new Set();
  const q = starts.map(s => s.id);
  while (q.length) {
    const id = q.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const el = root.elements.find(e => e.id === id);
    if (el && !/gateway|start|end|intermediate/i.test(el.type)) {
      order.push(`${el.type}: ${el.name}${el.calledElement ? ' => ' + el.calledElement : ''}`);
    }
    (outs.get(id) || []).forEach(f => q.push(f.targetRef));
  }
  order.forEach((l, i) => console.log(`  ${i + 1}. ${l}`));
}

// Find CDI MEL / Prérequis
console.log('\n=== Search CDI Prérequis / MEL ===');
all.forEach(p => {
  const hit = /prérequis|prerequis|mel radio|cdi.*mel|activites_ops/i.test(p.name + p.fileName);
  if (hit) console.log(`PROC ${p.fileName} | ${p.name} | id=${p.id}`);
  p.elements.forEach(e => {
    if (/prérequis|prerequis|mel radio|cdi - pre/i.test(e.name)) {
      console.log(`  EL ${p.fileName} :: ${e.type} ${e.name} called=${e.calledElement}`);
    }
  });
});

console.log('\n=== save / reset migration scripts ===');
all.forEach(p => {
  p.scripts.forEach(s => {
    if (/migration/i.test(s.name + s.script)) {
      console.log(`${p.fileName} :: ${s.name} | in=[${s.inputs}] out=[${s.outputs}] script=${s.script.slice(0, 80)}`);
    }
  });
  p.elements.forEach(e => {
    if (/save migration|reset migration|inc loop/i.test(e.name)) {
      console.log(`${p.fileName} :: ${e.type} ${e.name} in=[${e.inputs}] out=[${e.outputs}]`);
    }
  });
});

console.log('\n=== Injecter ===');
all.forEach(p => {
  if (/injecter/i.test(p.name + p.fileName)) {
    console.log(`PROC ${p.fileName} id=${p.id} name=${p.name}`);
    p.elements.forEach(e => console.log(`  ${e.type}: ${e.name} cand=${e.candidateGroups}`));
  }
  p.callActivities.forEach(c => {
    if (/injecter/i.test(c.name + c.calledElement)) {
      console.log(`CALL in ${p.fileName}: ${c.name} => ${c.calledElement}`);
    }
  });
});

console.log('\n=== DCI connecté / connect ===');
all.forEach(p => {
  if (/dci/i.test(p.name + p.fileName)) console.log(`PROC ${p.fileName} | ${p.name} | id=${p.id}`);
  p.elements.forEach(e => {
    if (/connect/i.test(e.name) || (/dci/i.test(e.name) && /connect|prcs|sous/i.test(e.name))) {
      console.log(`  EL ${p.fileName}: ${e.type} ${e.name}`);
    }
  });
});

console.log('\n=== Formulaire RA ===');
all.forEach(p => {
  p.elements.forEach(e => {
    if (/formulaire\s*ra|\bra\b/i.test(e.name) && /formulaire|ra/i.test(e.name)) {
      console.log(`${p.fileName}: ${e.type} ${e.name}`);
    }
  });
});

// Who calls CDI_RENO-Activites_OPS / PrerequisTransRadio / Site_Info
console.log('\n=== Callers of key CDI processes ===');
const targets = ['CDI_RENO-Activites_OPS', 'CDI_Reno_PrerequisTransRadio', 'CDI_Site_Info_OPS', 'Injecter', 'DCI'];
all.forEach(p => {
  p.callActivities.forEach(c => {
    const ce = c.calledElement || '';
    if (targets.some(t => new RegExp(t, 'i').test(ce + c.name))) {
      console.log(`${p.fileName} :: ${c.name} => ${ce}`);
    }
  });
});

// Candidate groups sampling for CDI processes
console.log('\n=== Candidate groups in CDI_RENO-Activites_OPS ===');
const ops = all.find(p => /CDI_RENO-Activites_OPS/i.test(p.fileName));
if (ops) {
  console.log('process', ops.name, ops.id);
  ops.callActivities.slice(0, 30).forEach(c => console.log(`  CALL ${c.name} => ${c.calledElement}`));
  ops.userTasks.slice(0, 20).forEach(u => console.log(`  USER ${u.name} group=${u.candidateGroups}`));
  ops.scripts.forEach(s => console.log(`  SCRIPT ${s.name} out=${s.outputs}`));
}
