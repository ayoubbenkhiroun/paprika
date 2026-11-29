const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { DOMParser: RawDOMParser } = require('@xmldom/xmldom');

function attachQuerySelector(node) {
  if (!node || node.__qsAttached) return;
  node.__qsAttached = true;
  if (typeof node.querySelectorAll !== 'function') {
    node.querySelectorAll = function(sel) {
      const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
      const isDirect = parts.some(p => p.startsWith(':scope >'));
      const names = parts.map(p => p.replace(/^:scope\s*>\s*/, '').replace(/\\:/g, ':').split(':').pop().toLowerCase());
      const res = [];
      if (isDirect) {
        for (let i = 0; i < (this.childNodes ? this.childNodes.length : 0); i++) {
          const ch = this.childNodes[i];
          if (ch.nodeType === 1 && names.includes((ch.localName || '').toLowerCase())) res.push(ch);
        }
        return res;
      }
      const all = this.getElementsByTagName ? this.getElementsByTagName('*') : [];
      for (let i = 0; i < all.length; i++) {
        if (names.includes((all[i].localName || '').toLowerCase())) res.push(all[i]);
      }
      return res;
    };
  }
  if (typeof node.querySelector !== 'function') {
    node.querySelector = function(sel) {
      return this.querySelectorAll(sel)[0] || null;
    };
  }
  if (node.childNodes) {
    for (let i = 0; i < node.childNodes.length; i++) {
      attachQuerySelector(node.childNodes[i]);
    }
  }
}

class DOMParser {
  parseFromString(str, type) {
    const doc = new RawDOMParser().parseFromString(str, type);
    attachQuerySelector(doc);
    return doc;
  }
}

const domStubs = {};
const makeStubEl = (id) => ({
  id,
  value: '',
  innerHTML: '',
  textContent: '',
  options: [],
  style: {},
  className: '',
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  appendChild() {},
  addEventListener() {},
  querySelector: () => null,
  querySelectorAll: () => [],
  setAttribute() {},
  getAttribute: () => ''
});

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  DOMParser,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  document: {
    getElementById: (id) => {
      if (!domStubs[id]) domStubs[id] = makeStubEl(id);
      return domStubs[id];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: (tag) => makeStubEl(tag),
    body: { appendChild() {} }
  },
  alert: () => {},
  confirm: () => true
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const pmgCode = fs.readFileSync(path.join(__dirname, '..', 'js', 'pmg.js'), 'utf8');
vm.runInContext(pmgCode, sandbox, { filename: 'js/pmg.js' });

// 1. Load Demo Multi-BPMN (2 projects + 3 subprocesses including 2 shared)
sandbox.window.loadPmgDemoBpmnSuite();
const batch = sandbox.window.pmgBatchResult;
assert(batch, 'pmgBatchResult must be populated');
assert.strictEqual(batch.rootProcesses.length, 2, 'Demo must detect 2 root projects (P1 & P2)');
assert.strictEqual(batch.projectSummaries.length, 2, 'Demo must build 2 projectSummaries');

const p1 = batch.projectSummaries.find(p => p.id === 'Process_Orchestration_Commande');
const p2 = batch.projectSummaries.find(p => p.id === 'Process_SAV_Gestion_Retours');
assert(p1 && p2, 'Both P1 and P2 summaries must exist');
assert.strictEqual(p1.versionTag, 'v2.1.0', 'P1 versionTag extracted');
assert.strictEqual(p2.versionTag, 'v1.4.0', 'P2 versionTag extracted');
assert.strictEqual(p1.platformVersion, 'Camunda Cloud 8.8.0', 'P1 platform extracted');
assert.strictEqual(p1.linkedSubprocesses.length, 3, 'P1 links 3 subprocesses (SP1, SP2, SP3)');
assert.strictEqual(p2.linkedSubprocesses.length, 2, 'P2 links 2 subprocesses (SP2, SP3)');
assert.strictEqual(p1.sharedSubprocessesCount, 2, 'P1 has 2 shared subprocesses');
assert.strictEqual(p2.sharedSubprocessesCount, 2, 'P2 has 2 shared subprocesses');

// Verify every entry in pmgCurrentFileEntries has fileName (needed for Camunda viewer & remove)
sandbox.window.pmgCurrentFileEntries.forEach(e => {
  assert(e.fileName && e.fileName.endsWith('.bpmn'), 'Each demo file entry must have fileName');
});

// Verify parent -> child hierarchy preserved across both projects
const acts = sandbox.window.pmgActivities;
const p1Acts = acts.filter(a => a.rootParentId === 'Process_Orchestration_Commande');
const p2Acts = acts.filter(a => a.rootParentId === 'Process_SAV_Gestion_Retours');
assert(p1Acts.length > 4, 'P1 must include its activities + child subprocess activities');
assert(p2Acts.length > 3, 'P2 must include its activities + child subprocess activities');
assert(p1Acts.some(a => a.level === 2 && a.parentId), 'P1 must preserve level 2 parentId relation');
assert(p2Acts.some(a => a.level === 2 && a.parentId), 'P2 must preserve level 2 parentId relation');

// Verify summary UI renders both project cards and Add Project button
const summaryHtml = domStubs.pmgOneShotSummaryContainer.innerHTML;
assert(summaryHtml.includes('Synthèse Multi-Projets BPMN'), 'Summary must show Multi-Projets title');
assert(summaryHtml.includes('Ajouter un projet BPMN'), 'Summary must show Add Project button');
assert(summaryHtml.includes('P1') && summaryHtml.includes('P2'), 'Summary must show P1 and P2 cards');

// 2. Test removing P2 keeps P1 and its shared subprocesses SP2 & SP3 intact!
sandbox.window.removePmgProject('Process_SAV_Gestion_Retours');
const afterRemove = sandbox.window.pmgBatchResult;
assert.strictEqual(afterRemove.rootProcesses.length, 1, 'After removing P2, 1 root project remains');
assert.strictEqual(afterRemove.rootProcesses[0].id, 'Process_Orchestration_Commande', 'P1 remains');
assert.strictEqual(afterRemove.projectSummaries[0].linkedSubprocesses.length, 3, 'Shared SP2 & SP3 preserved for P1');
assert.strictEqual(afterRemove.missingSubprocesses.length, 0, 'No missing subprocesses after removing P2');

// 3. Test orphan uncalled BPMN (0 linked subprocesses) is NOT promoted to a fake P2 project
const orphanBpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Def_Orphan">
  <bpmn:process id="VDR_Declarer_Travaux_Amenagement_Realiser_PV" name="VDR Déclarer travaux d'aménagement et réaliser les PV" isExecutable="true">
    <bpmn:userTask id="T_Orphan_1" name="Déclarer travaux" />
  </bpmn:process>
</bpmn:definitions>`;
const withOrphan = [
  ...sandbox.window.pmgCurrentFileEntries,
  { fileName: 'VDR_Orphan_PV.bpmn', content: orphanBpmn }
];
const batchWithOrphan = sandbox.window.parseBpmnBatchForPmg(withOrphan);
assert.strictEqual(batchWithOrphan.rootProcesses.length, 1, 'Orphan file must NOT become a fake P2 project');
assert.strictEqual(batchWithOrphan.rootProcesses[0].id, 'Process_Orchestration_Commande');
assert.strictEqual(batchWithOrphan.orphanProcesses.length, 1, 'Orphan file must be classified in orphanProcesses');
assert.strictEqual(batchWithOrphan.orphanProcesses[0].id, 'VDR_Declarer_Travaux_Amenagement_Realiser_PV');

// 4. Test clicking a project card (selectPmgProject) updates Step 1 metadata & filters all 5 steps
sandbox.window.loadPmgDemoBpmnSuite();
sandbox.window.selectPmgProject('Process_SAV_Gestion_Retours', 1);
assert.strictEqual(sandbox.window.pmgSelectedProjectId, 'Process_SAV_Gestion_Retours');
assert.strictEqual(sandbox.window.pmgParentFilter, 'Process_SAV_Gestion_Retours');
assert.strictEqual(sandbox.window.pmgActiveStep, 1, 'Clicking a project card must navigate to Step 1');
assert.strictEqual(domStubs.pmgProcessIdStep.value, 'Process_SAV_Gestion_Retours');
assert.strictEqual(domStubs.pmgProcessVersionStep.value, 'v1.4.0');
assert.strictEqual(domStubs.pmgFilterStep3Parent.value, 'P2 : Service Après-Vente & Retours Matériel');
assert.strictEqual(domStubs.pmgFilterStep4Parent.value, 'P2 : Service Après-Vente & Retours Matériel');
assert.strictEqual(domStubs.pmgFilterStep5Parent.value, 'P2 : Service Après-Vente & Retours Matériel');
assert(domStubs.pmgOneShotSummaryContainer.innerHTML.includes('is-selected'), 'Selected project card must be highlighted');
assert(domStubs.pmgOneShotSummaryContainer.innerHTML.includes('Tous les projets'), 'All projects button must appear when filtered');

// Verify Step 1 KPI shows ONLY P2's activity count, not the combined total
const p2ExpectedCount = sandbox.window.pmgActivities.filter(a => a.rootParentId === 'Process_SAV_Gestion_Retours').length;
const totalCount = sandbox.window.pmgActivities.length;
assert(p2ExpectedCount < totalCount, 'P2 count must be strictly less than total');
assert(domStubs.pmgStep1Kpis.innerHTML.includes(`>${p2ExpectedCount}<`), 'Step 1 KPI must show selected project activity count');
assert(domStubs.pmgOneShotSummaryContainer.innerHTML.includes('pmgSummaryProjectSelect'), 'Summary pill must include project selector');
assert(domStubs.pmgOneShotSummaryContainer.innerHTML.includes(`📁 Fichiers BPMN : <strong>3</strong>`), 'P2 files count should be 3 (P2 + SP2 + SP3)');
assert(domStubs.pmgOneShotSummaryContainer.innerHTML.includes(`⚡ Total Activités : <strong style="color: var(--ok);">${p2ExpectedCount}</strong>`), 'Summary line Total Activités must reflect P2');

// Verify per-project metadata isolation (editing owner on P2 must NOT leak to P1)
domStubs.pmgProcessOwnerStep.value = 'Équipe SAV';
sandbox.window.syncPmgStep1Metadata();
sandbox.window.selectPmgProject('Process_Orchestration_Commande', 1);
assert.strictEqual(domStubs.pmgProcessOwnerStep.value, '', 'P1 owner must stay empty, not inherit P2 owner');
sandbox.window.selectPmgProject('Process_SAV_Gestion_Retours', 1);
assert.strictEqual(domStubs.pmgProcessOwnerStep.value, 'Équipe SAV', 'P2 owner must be restored when re-selecting P2');

console.log('ALL MULTI-PROJECT TESTS PASSED!');
