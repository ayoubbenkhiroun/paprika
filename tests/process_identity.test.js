'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildRelations,
  makeIdentityRows,
  ATTRIBUTE_DEFINITIONS,
  setCellValue,
  createDocxArchive,
  xmlEscape,
  uniqueExact,
  buildWordDocument,
  configureThirdPartySystemMappings
} = require('../js/process_identity.js');

test('buildRelations resolves shared children and preserves missing references', () => {
  const first = { key: 'first', id: 'P1', calls: [{ calledElement: 'SHARED', activityName: 'Call 1' }] };
  const second = { key: 'second', id: 'P2', calls: [{ calledElement: 'SHARED', activityName: 'Call 2' }] };
  const shared = { key: 'shared', id: 'SHARED', calls: [] };
  const missingCaller = { key: 'missing-caller', id: 'P3', calls: [{ calledElement: 'ABSENT' }] };

  const result = buildRelations([first, second, shared, missingCaller]);

  assert.deepEqual(result.roots.map(record => record.key), ['first', 'second', 'missing-caller']);
  assert.equal(shared.parents.length, 2);
  assert.equal(shared.isShared, true);
  assert.equal(first.calls[0].status, 'resolved');
  assert.equal(missingCaller.calls[0].status, 'missing');
  assert.deepEqual(missingCaller.missingReferences.map(reference => reference.calledElement), ['ABSENT']);
});

test('buildRelations marks duplicate process IDs ambiguous and bounds cycles', () => {
  const ambiguousCaller = { key: 'caller', id: 'CALLER', calls: [{ calledElement: 'DUP' }] };
  const duplicateOne = { key: 'duplicate-one', id: 'DUP', calls: [] };
  const duplicateTwo = { key: 'duplicate-two', id: 'DUP', calls: [] };
  const cycleA = { key: 'cycle-a', id: 'A', calls: [{ calledElement: 'B' }] };
  const cycleB = { key: 'cycle-b', id: 'B', calls: [{ calledElement: 'A' }, { calledElement: 'C' }] };
  const cycleChild = { key: 'cycle-child', id: 'C', calls: [] };

  const result = buildRelations([ambiguousCaller, duplicateOne, duplicateTwo, cycleA, cycleB, cycleChild]);

  assert.equal(ambiguousCaller.calls[0].status, 'ambiguous');
  assert.equal(duplicateOne.parents.length, 0);
  assert.equal(duplicateOne.isRoot, false);
  assert.equal(result.roots.some(record => record.key === 'cycle-a'), false);
  assert.equal(result.maxDepth, 3);
});

test('setCellValue marks manual edits and returns to the extracted status', () => {
  const row = {
    kind: 'tags',
    value: ['Groupe A'],
    originalValue: ['Groupe A'],
    status: 'Extrait automatiquement',
    originalStatus: 'Extrait automatiquement'
  };

  setCellValue(row, ['Groupe A', 'Groupe B']);
  assert.equal(row.status, 'Modifié manuellement');
  setCellValue(row, ['Groupe A']);
  assert.equal(row.status, 'Extrait automatiquement');
});

test('makeIdentityRows keeps the 13 Confluence attributes in order without inventing a principal process', () => {
  const record = {
    id: 'P1',
    name: 'Processus A',
    hasName: true,
    description: 'Objectif extrait du BPMN.',
    versionTag: '',
    isRoot: true,
    isShared: false,
    processData: {},
    parents: [],
    ambiguousParentReferences: [],
    calls: [],
    details: {
      metadata: { values: new Map([['lp', 'LP-01']]) },
      events: [],
      activityDetails: [{ groups: ['Groupe A'], users: [], assignee: '', lanes: [] }],
      processOutputs: [],
      contract: { requiredInputs: ['clientId'] }
    }
  };
  const rows = makeIdentityRows(record);

  assert.equal(rows.length, 13);
  assert.deepEqual(rows.map(row => row.label), ATTRIBUTE_DEFINITIONS.map(item => item.label));
  assert.deepEqual(rows.map(row => row.label), [
    'LP',
    'LP_Processus',
    'Type de processus',
    'Réutilisable ?',
    'Objectif du processus',
    'Resp. du processus',
    'Historique des versions',
    'Prérequis d’instanciation (inputs)',
    'Liste des intervenants',
    'Processus pères',
    'Processus fils',
    'ST tiers',
    'Diagramme en production'
  ]);
  assert.equal(rows[0].value, 'LP-01');
  assert.equal(rows[0].status, 'Extrait automatiquement');
  assert.equal(rows[1].value, 'Processus A');
  assert.equal(rows[1].status, 'Extrait automatiquement');
  assert.equal(rows[2].value, '');
  assert.equal(rows[2].status, 'À compléter');
  assert.equal(rows[4].value, 'Objectif extrait du BPMN.');
  assert.deepEqual(rows[7].value, ['clientId']);
  assert.deepEqual(rows[7].status, 'Déduit — à valider');
  assert.deepEqual(rows[8].value, ['Groupe A']);
  assert.deepEqual(rows[9].value, ['Aucun processus père identifié dans les fichiers importés']);
  assert.deepEqual(rows[10].value, ['Aucun processus fils identifié dans les fichiers importés']);
  assert.deepEqual(rows[11].value, []);
  assert.equal(rows[12].value, '');
});

test('makeIdentityRows uses resolved process relationships without conflating them with business type', () => {
  const details = {
    metadata: { values: new Map() },
    events: [],
    activityDetails: [],
    processOutputs: [],
    contract: null
  };
  const parent = {
    key: 'parent',
    id: 'P1',
    name: 'Parent',
    hasName: true,
    processData: {},
    details,
    calls: [{ calledElement: 'C1' }]
  };
  const child = {
    key: 'child',
    id: 'C1',
    name: 'Child',
    hasName: true,
    processData: {},
    details,
    calls: []
  };

  buildRelations([parent, child]);

  const parentRows = makeIdentityRows(parent);
  const childRows = makeIdentityRows(child);
  assert.deepEqual(parentRows[10].value, ['Child']);
  assert.deepEqual(childRows[9].value, ['Parent']);
  assert.equal(parentRows[2].value, '');
  assert.equal(childRows[2].value, 'Sous-processus');
  assert.equal(childRows[2].status, 'Déduit — à valider');
  assert.deepEqual(uniqueExact(['numDoTrans', 'NumDoTrans', 'numDoTrans']), ['numDoTrans', 'NumDoTrans']);
});

test('makeIdentityRows proposes reusable only for a process shared by multiple callers', () => {
  const shared = {
    id: 'SHARED',
    name: 'Shared',
    hasName: true,
    isShared: true,
    description: '',
    processData: {},
    parents: [{ id: 'P1', name: 'Parent 1' }, { id: 'P2', name: 'Parent 2' }],
    ambiguousParentReferences: [],
    calls: [],
    details: {
      metadata: { values: new Map(), allValues: new Map(), sources: new Map() },
      events: [],
      activityDetails: [],
      processOutputs: [],
      contract: null
    }
  };
  const rows = makeIdentityRows(shared);

  assert.equal(rows[3].value, 'Réutilisable');
  assert.equal(rows[3].status, 'Déduit — à valider');
  assert.deepEqual(rows[9].value, ['Parent 1', 'Parent 2']);
});

test('makeIdentityRows extracts LP codes and explicit business metadata with conflicts flagged', () => {
  const definitionValues = new Map([
    ['process_type', 'Processus Principal'],
    ['reusable', 'Pas Réutilisable'],
    ['owner', 'Equipe PPO'],
    ['doc_history', '03/11/24 — Création\n06/02/26 — Mise à jour']
  ]);
  const metadata = {
    values: definitionValues,
    allValues: new Map([
      ['process_type', ['Processus Principal', 'Sous-processus']],
      ['reusable', ['Pas Réutilisable']],
      ['owner', ['Equipe PPO']],
      ['doc_history', ['03/11/24 — Création\n06/02/26 — Mise à jour']]
    ]),
    sources: new Map([
      ['process_type', ['Propriété BPMN process_type']],
      ['reusable', ['Propriété BPMN reusable']],
      ['owner', ['Propriété BPMN owner']],
      ['doc_history', ['Documentation BPMN du processus']]
    ])
  };
  const rows = makeIdentityRows({
    id: 'Proc_LP32.03',
    name: 'Processus métier',
    hasName: true,
    description: '',
    processData: {},
    parents: [],
    ambiguousParentReferences: [],
    calls: [],
    details: {
      metadata,
      events: [],
      activityDetails: [],
      processOutputs: [],
      contract: null
    }
  });

  assert.equal(rows[0].value, 'LP32.03');
  assert.equal(rows[0].status, 'Déduit — à valider');
  assert.equal(rows[2].value, 'Processus Principal');
  assert.equal(rows[2].status, 'Déduit — à valider');
  assert.match(rows[2].source, /Conflit de métadonnées/);
  assert.equal(rows[3].value, 'Pas Réutilisable');
  assert.deepEqual(rows[5].value, ['Equipe PPO']);
  assert.equal(rows[6].value, '03/11/24 — Création\n06/02/26 — Mise à jour');
});

test('third-party system matching is configurable and never infers systems from task type alone', () => {
  const record = {
    id: 'P',
    name: 'Processus',
    hasName: true,
    description: '',
    processData: {},
    parents: [],
    ambiguousParentReferences: [],
    calls: [],
    details: {
      metadata: { values: new Map(), allValues: new Map(), sources: new Map() },
      events: [],
      activityDetails: [{
        groups: [],
        users: [],
        assignee: '',
        lanes: [],
        jobType: 'company:crm:1',
        connectorId: 'company:crm:1',
        properties: [],
        taskHeaders: [],
        name: 'Send request',
        id: 'Task_1',
        type: 'servicetask'
      }],
      processOutputs: [],
      contract: null
    }
  };

  configureThirdPartySystemMappings({});
  assert.deepEqual(makeIdentityRows(record)[11].value, []);
  configureThirdPartySystemMappings({ jobTypes: { 'company:crm:1': 'CRM' } });
  const systems = makeIdentityRows(record)[11];
  assert.deepEqual(systems.value, ['CRM']);
  assert.equal(systems.status, 'Déduit — à valider');
  configureThirdPartySystemMappings({});
});

test('buildWordDocument exports current values in a two-column table with inferred status', () => {
  const rows = [
    { label: 'LP', value: 'LP32.03', status: 'Extrait automatiquement' },
    { label: 'Objectif du processus', value: 'Ligne 1\nLigne 2', status: 'Modifié manuellement' },
    { label: 'ST tiers', value: ['GCR'], status: 'Déduit — à valider' }
  ];
  const record = {
    id: 'Process_1',
    name: 'Processus',
    fileName: 'process.bpmn',
    versionTag: '',
    platform: '',
    exporter: '',
    isExecutable: true,
    isShared: false,
    parents: [],
    children: [],
    calls: [],
    missingReferences: [],
    details: {
      rootAttributes: {},
      activityDetails: [],
      gateways: [],
      events: [],
      metadata: { values: new Map() },
      contract: null
    },
    rows
  };
  const xml = buildWordDocument(record, rows, { maxDepth: 1 });
  const mainTable = xml.match(/<w:tbl>.*?<\/w:tbl>/)[0];

  assert.equal((mainTable.match(/<w:gridCol/g) || []).length, 2);
  assert.match(xml, /LP32\.03/);
  assert.match(xml, /Ligne 1<w:br\/>.*Ligne 2/);
  assert.match(xml, /GCR<w:br\/>\[Déduit — à valider\]/);
});

test('createDocxArchive creates a local ZIP with the Word document parts', () => {
  const archive = createDocxArchive('<?xml version="1.0"?><w:document/>');
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder();
  const names = [];
  let offset = 0;

  while (offset + 30 <= archive.length && view.getUint32(offset, true) === 0x04034b50) {
    const dataSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    names.push(decoder.decode(archive.subarray(offset + 30, offset + 30 + nameLength)));
    offset += 30 + nameLength + extraLength + dataSize;
  }

  assert.ok(names.includes('[Content_Types].xml'));
  assert.ok(names.includes('word/document.xml'));
  assert.ok(names.includes('word/styles.xml'));
  assert.equal(view.getUint32(archive.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(archive.length - 12, true), names.length);
});

test('xmlEscape removes control characters and escapes XML delimiters', () => {
  assert.equal(xmlEscape('A<&\u0001"B'), 'A&lt;&amp;&quot;B');
});
