'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildRelations,
  buildProcessHierarchy,
  calculateIdentityCompletion,
  processClassification,
  makeIdentityRows,
  ATTRIBUTE_DEFINITIONS,
  setCellValue,
  mergeImportModels,
  removeProcessFromModel,
  identityFieldText,
  computeMetrics,
  createDocxArchive,
  xmlEscape,
  uniqueExact,
  buildWordDocument,
  buildWordDocumentForRecords,
  generateIdentityHtml,
  exportFileName,
  configureThirdPartySystemMappings
} = require('../js/process_identity.js');

function makeImportRecord({ key, fileIndex, fileName, id, name, calls = [] }) {
  const record = {
    key,
    fileIndex,
    processIndex: 0,
    fileName,
    id,
    name,
    hasName: true,
    description: '',
    versionTag: '',
    isRoot: false,
    isShared: false,
    processData: { poolName: '' },
    parents: [],
    children: [],
    ambiguousParentReferences: [],
    calls,
    details: {
      metadata: { values: new Map(), allValues: new Map(), sources: new Map() },
      events: [],
      activityDetails: [],
      processOutputs: [],
      contract: null,
      inputMappings: [],
      outputMappings: []
    }
  };
  record.rows = makeIdentityRows(record);
  return record;
}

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

test('mergeImportModels appends processes, resolves new relationships, and preserves manual edits', () => {
  const parent = makeImportRecord({
    key: 'process-0-0',
    fileIndex: 0,
    fileName: 'parent.bpmn',
    id: 'PARENT',
    name: 'Processus parent',
    calls: [{ calledElement: 'CHILD', activityName: 'Appeler le fils' }]
  });
  const existing = {
    files: [{ fileName: 'parent.bpmn', fileIndex: 0, content: '<parent/>' }],
    processes: [parent],
    errors: [],
    nextFileIndex: 1
  };
  setCellValue(parent.rows.find(row => row.key === 'objective'), 'Objectif saisi manuellement');
  const childrenRow = parent.rows.find(row => row.key === 'children');
  setCellValue(childrenRow, ['Relation saisie manuellement']);

  const child = makeImportRecord({
    key: 'process-1-0',
    fileIndex: 1,
    fileName: 'child.bpmn',
    id: 'CHILD',
    name: 'Processus fils'
  });
  const added = {
    files: [{ fileName: 'child.bpmn', fileIndex: 1, content: '<child/>' }],
    processes: [child],
    errors: [],
    nextFileIndex: 2
  };

  const merged = mergeImportModels(existing, added);

  assert.deepEqual(merged.processes.map(record => record.key), ['process-0-0', 'process-1-0']);
  assert.equal(merged.processes[0], parent);
  assert.equal(parent.rows.find(row => row.key === 'objective').value, 'Objectif saisi manuellement');
  assert.equal(parent.rows.find(row => row.key === 'objective').status, 'Modifié manuellement');
  const refreshedChildrenRow = parent.rows.find(row => row.key === 'children');
  assert.deepEqual(refreshedChildrenRow.value, ['Relation saisie manuellement']);
  assert.deepEqual(refreshedChildrenRow.originalValue, ['Processus fils']);
  setCellValue(refreshedChildrenRow, refreshedChildrenRow.originalValue);
  assert.equal(refreshedChildrenRow.status, refreshedChildrenRow.originalStatus);
  assert.equal(parent.calls[0].status, 'resolved');
  assert.deepEqual(parent.children.map(record => record.key), ['process-1-0']);
  assert.deepEqual(child.parents.map(record => record.key), ['process-0-0']);
  assert.equal(merged.nextFileIndex, 2);
});

test('removeProcessFromModel recalculates relationships and drops only files with no remaining processes', () => {
  const parent = makeImportRecord({
    key: 'process-0-0',
    fileIndex: 0,
    fileName: 'combined.bpmn',
    id: 'PARENT',
    name: 'Processus parent',
    calls: [{ calledElement: 'CHILD', activityName: 'Appeler le fils' }]
  });
  const sibling = makeImportRecord({
    key: 'process-0-1',
    fileIndex: 0,
    fileName: 'combined.bpmn',
    id: 'SIBLING',
    name: 'Autre processus'
  });
  const child = makeImportRecord({
    key: 'process-1-0',
    fileIndex: 1,
    fileName: 'child.bpmn',
    id: 'CHILD',
    name: 'Processus fils'
  });
  const initial = {
    files: [
      { fileName: 'combined.bpmn', fileIndex: 0, content: '<combined/>' },
      { fileName: 'child.bpmn', fileIndex: 1, content: '<child/>' }
    ],
    processes: [parent, sibling],
    errors: [],
    nextFileIndex: 1
  };
  const model = mergeImportModels(initial, {
    files: [initial.files[1]],
    processes: [child],
    errors: [],
    nextFileIndex: 2
  });

  const result = removeProcessFromModel(model, child.key);

  assert.equal(result.removed, child);
  assert.deepEqual(result.model.processes.map(record => record.key), ['process-0-0', 'process-0-1']);
  assert.deepEqual(result.model.files.map(file => file.fileName), ['combined.bpmn']);
  assert.equal(parent.calls[0].status, 'missing');
  assert.deepEqual(parent.children, []);
  assert.deepEqual(parent.missingReferences.map(reference => reference.calledElement), ['CHILD']);

  const withoutSibling = removeProcessFromModel(result.model, sibling.key);
  assert.deepEqual(withoutSibling.model.files.map(file => file.fileName), ['combined.bpmn']);
  const empty = removeProcessFromModel(withoutSibling.model, parent.key);
  assert.equal(empty.model, null);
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

test('buildProcessHierarchy repeats shared processes per branch and stops circular branches', () => {
  const firstParent = makeImportRecord({
    key: 'parent-1', fileIndex: 0, fileName: 'parent-1.bpmn',
    id: 'P1', name: 'Premier parent', calls: [{ calledElement: 'SHARED' }]
  });
  const secondParent = makeImportRecord({
    key: 'parent-2', fileIndex: 1, fileName: 'parent-2.bpmn',
    id: 'P2', name: 'Deuxième parent', calls: [{ calledElement: 'SHARED' }]
  });
  const shared = makeImportRecord({
    key: 'shared', fileIndex: 2, fileName: 'shared.bpmn',
    id: 'SHARED', name: 'Processus partagé'
  });
  const cycleA = makeImportRecord({
    key: 'cycle-a', fileIndex: 3, fileName: 'cycle-a.bpmn',
    id: 'CYCLE_A', name: 'Cycle A', calls: [{ calledElement: 'CYCLE_B' }]
  });
  const cycleB = makeImportRecord({
    key: 'cycle-b', fileIndex: 4, fileName: 'cycle-b.bpmn',
    id: 'CYCLE_B', name: 'Cycle B', calls: [{ calledElement: 'CYCLE_A' }]
  });
  const processes = [firstParent, secondParent, shared, cycleA, cycleB];
  const relations = buildRelations(processes);
  const tree = buildProcessHierarchy({ processes, roots: relations.roots });

  assert.deepEqual(tree.slice(0, 2).map(node => node.record.key), ['parent-1', 'parent-2']);
  assert.equal(tree[0].children[0].record.key, 'shared');
  assert.equal(tree[1].children[0].record.key, 'shared');
  assert.equal(tree[2].record.key, 'cycle-a');
  assert.equal(tree[2].children[0].children[0].cycle, true);
});

test('calculateIdentityCompletion excludes technical absence messages from populated fields', () => {
  const rows = ATTRIBUTE_DEFINITIONS.map(definition => ({
    key: definition.key,
    value: '',
    status: 'À compléter'
  }));
  rows[0] = { ...rows[0], value: 'Saisie manuelle', status: 'Modifié manuellement' };
  rows[1] = { ...rows[1], value: 'Extrait', status: 'Extrait automatiquement' };
  rows[2] = { ...rows[2], value: 'Proposition', status: 'Déduit — à valider' };
  rows[10] = { ...rows[10], value: ['Aucun processus père identifié dans les fichiers importés'], status: 'Déduit — à valider' };
  rows[11] = { ...rows[11], value: ['CHILD (fichier non importé)'], status: 'Déduit — à valider' };
  rows[13] = { ...rows[13], value: '', status: 'Non applicable' };

  assert.deepEqual(calculateIdentityCompletion({ rows }), {
    filled: 3,
    total: ATTRIBUTE_DEFINITIONS.length,
    extracted: 1,
    toValidate: 1,
    toComplete: ATTRIBUTE_DEFINITIONS.length - 4
  });
});

test('processClassification does not treat inferred business types as confirmed LP or SP', () => {
  const inferredRoot = {
    isRoot: true,
    parents: [],
    rows: [{ key: 'processType', value: 'Processus Principal', status: 'Déduit — à valider' }]
  };
  const extractedSubprocess = {
    isRoot: false,
    parents: [{}],
    rows: [{ key: 'processType', value: 'Sous-processus', status: 'Extrait automatiquement' }]
  };

  assert.deepEqual(processClassification(inferredRoot), { label: 'Racine', kind: 'technical' });
  assert.deepEqual(processClassification(extractedSubprocess), { label: 'SP', kind: 'sp' });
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

test('identityFieldText copies only the current field value and separates tag values by line', () => {
  assert.equal(identityFieldText({ value: 'Valeur modifiée' }), 'Valeur modifiée');
  assert.equal(identityFieldText({ value: ['inputA', 'inputB'] }), 'inputA\ninputB');
  assert.equal(identityFieldText({ value: '' }), '');
});

test('makeIdentityRows keeps the 14 Confluence attributes in order without inventing a principal process', () => {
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

  assert.equal(rows.length, 14);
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
    'Paramètres de sortie (les outputs)',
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
  assert.deepEqual(rows[2].options, ['', 'Processus Principal', 'Sous-processus']);
  assert.deepEqual(rows[3].options, ['', 'Réutilisable', 'Pas Réutilisable']);
  assert.equal(rows[4].value, 'Objectif extrait du BPMN.');
  assert.deepEqual(rows[7].value, ['clientId']);
  assert.deepEqual(rows[7].status, 'Déduit — à valider');
  assert.deepEqual(rows[8].value, []);
  assert.deepEqual(rows[9].value, ['Groupe A']);
  assert.deepEqual(rows[10].value, ['Aucun processus père identifié dans les fichiers importés']);
  assert.deepEqual(rows[11].value, ['Aucun processus fils identifié dans les fichiers importés']);
  assert.deepEqual(rows[12].value, []);
  assert.equal(rows[13].value, '');
});

test('makeIdentityRows proposes an objective from LP_Processus without replacing an explicit objective', () => {
  const createRecord = (name, metadataEntries) => {
    const values = new Map(metadataEntries || []);
    return {
      id: 'P1',
      name,
      fileName: 'process.bpmn',
      hasName: true,
      description: '',
      processData: {},
      parents: [],
      ambiguousParentReferences: [],
      calls: [],
      details: {
        metadata: {
          values,
          allValues: new Map(Array.from(values, ([key, value]) => [key, [value]])),
          sources: new Map()
        },
        events: [],
        activityDetails: [],
        processOutputs: [],
        contract: null
      }
    };
  };
  const deploy = makeIdentityRows(createRecord('Déployer trans FH pour les sites DI'));
  const realize = makeIdentityRows(createRecord('Processus technique', [
    ['lp_processus', 'CDD - Réaliser l’intervention sur sites N']
  ]));
  const explicit = makeIdentityRows(createRecord('Déployer trans FH', [
    ['objective', 'Objectif métier explicite']
  ]));

  assert.equal(deploy[1].value, 'Déployer trans FH pour les sites DI');
  assert.equal(deploy[4].value, 'Déploiement trans FH pour les sites DI');
  assert.equal(deploy[4].status, 'Déduit — à valider');
  assert.match(deploy[4].source, /LP_Processus/);
  assert.equal(realize[4].value, 'Réalisation de l’intervention sur sites N');
  assert.equal(explicit[4].value, 'Objectif métier explicite');
  assert.equal(explicit[4].status, 'Extrait automatiquement');
});

test('makeIdentityRows prepopulates exact-deduplicated input and output candidates and restores the import snapshot', () => {
  const record = {
    id: 'P1',
    name: 'Processus A',
    hasName: true,
    description: '',
    processData: {},
    parents: [],
    ambiguousParentReferences: [],
    calls: [],
    details: {
      metadata: {
        values: new Map([['inputs', 'declaredInput'], ['outputs', 'declaredOutput']]),
        allValues: new Map([
          ['inputs', ['declaredInput']],
          ['outputs', ['declaredOutput', 'conflictingOutput']]
        ]),
        sources: new Map([
          ['outputs', ['Métadonnée de sortie du processus']]
        ])
      },
      activityDetails: [],
      processOutputs: ['processOutput ← =childOutput'],
      inputMappings: [
        { target: 'duplicateInput' },
        { target: 'duplicateInput' },
        { target: 'localInput' },
        { target: 'LocalInput' }
      ],
      outputMappings: [
        { target: 'declaredOutput' },
        { target: 'mappedOutput' },
        { target: 'mappedOutput' },
        { target: 'MappedOutput' }
      ],
      contract: { requiredInputs: ['contractInput', 'duplicateInput'] }
    }
  };
  const rows = makeIdentityRows(record);
  const prerequisites = rows[7];
  const outputs = rows[8];

  assert.deepEqual(prerequisites.value, [
    'declaredInput', 'contractInput', 'duplicateInput', 'localInput', 'LocalInput'
  ]);
  assert.deepEqual(prerequisites.originalValue, prerequisites.value);
  assert.deepEqual(prerequisites.candidateValues, [
    'contractInput', 'duplicateInput', 'localInput', 'LocalInput'
  ]);
  assert.deepEqual(prerequisites.explicitValues, ['declaredInput']);
  assert.equal(prerequisites.status, 'Déduit — à valider');
  assert.deepEqual(outputs.value, [
    'declaredOutput', 'processOutput', 'mappedOutput', 'MappedOutput'
  ]);
  assert.deepEqual(outputs.originalValue, outputs.value);
  assert.deepEqual(outputs.candidateValues, ['mappedOutput', 'MappedOutput']);
  assert.deepEqual(outputs.explicitValues, [
    'declaredOutput', 'conflictingOutput', 'processOutput'
  ]);
  assert.equal(outputs.status, 'Déduit — à valider');
  assert.equal(outputs.conflict, true);
  assert.match(outputs.source, /Conflit de métadonnées/);
  assert.match(outputs.source, /Métadonnée de sortie du processus/);

  setCellValue(prerequisites, ['declaredInput']);
  assert.equal(prerequisites.status, 'Modifié manuellement');
  setCellValue(prerequisites, prerequisites.originalValue);
  assert.equal(prerequisites.status, 'Déduit — à valider');
  assert.deepEqual(prerequisites.value, [
    'declaredInput', 'contractInput', 'duplicateInput', 'localInput', 'LocalInput'
  ]);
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
  assert.deepEqual(parentRows[11].value, ['Child']);
  assert.deepEqual(childRows[10].value, ['Parent']);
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
  assert.deepEqual(rows[10].value, ['Parent 1', 'Parent 2']);
});

test('computeMetrics separates mapping occurrences, distinct targets, retained values, and review candidates', () => {
  const record = {
    key: 'record-1',
    id: 'P1',
    name: 'Processus',
    parents: [],
    children: [],
    missingReferences: [],
    rows: [
      {
        key: 'prerequisites',
        kind: 'tags',
        value: ['EBOHS', 'customerId', 'CustomerId'],
        originalValue: ['EBOHS', 'customerId', 'CustomerId'],
        originalStatus: 'Déduit — à valider',
        candidateValues: ['EBOHS', 'customerId', 'CustomerId'],
        status: 'Déduit — à valider'
      },
      {
        key: 'outputs',
        kind: 'tags',
        value: ['dateDemande'],
        candidateValues: ['dateDemande'],
        status: 'Déduit — à valider'
      },
      { key: 'participants', value: [] },
      { key: 'thirdPartySystems', value: [] }
    ],
    details: {
      activityDetails: [{ type: 'callactivity' }],
      inputMappings: [
        { target: 'EBOHS' },
        { target: 'customerId' },
        { target: 'CustomerId' },
        { target: 'customerId' }
      ],
      outputMappings: [{ target: 'dateDemande' }, { target: 'dateDemande' }],
      contract: { requiredInputs: ['EBOHS'] },
      gateways: [],
      events: []
    }
  };
  const metrics = computeMetrics({
    files: [{}],
    processes: [record],
    roots: [record],
    maxDepth: 0
  }, record);

  assert.equal(metrics.inputMappingCount, 4);
  assert.equal(metrics.distinctInputMappingCount, 3);
  assert.equal(metrics.outputMappingCount, 2);
  assert.equal(metrics.distinctOutputMappingCount, 1);
  assert.equal(metrics.inputCount, 3);
  assert.equal(metrics.outputCount, 1);
  assert.equal(metrics.variableReviewCount, 4);

  const prerequisites = record.rows[0];
  setCellValue(prerequisites, ['EBOHS', 'CustomerId']);
  const afterRemoval = computeMetrics({ files: [{}], processes: [record], roots: [record], maxDepth: 0 }, record);
  assert.equal(afterRemoval.inputCount, 2);
  assert.equal(afterRemoval.variableReviewCount, 3);
  setCellValue(prerequisites, prerequisites.originalValue);
  const afterRestore = computeMetrics({ files: [{}], processes: [record], roots: [record], maxDepth: 0 }, record);
  assert.equal(afterRestore.inputCount, 3);
  assert.equal(afterRestore.variableReviewCount, 4);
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
  assert.deepEqual(makeIdentityRows(record)[12].value, []);
  configureThirdPartySystemMappings({ jobTypes: { 'company:crm:1': 'CRM' } });
  const systems = makeIdentityRows(record)[12];
  assert.deepEqual(systems.value, ['CRM']);
  assert.equal(systems.status, 'Déduit — à valider');
  configureThirdPartySystemMappings({});
});

test('buildWordDocument exports current values in a two-column table with inferred status', () => {
  const rows = ATTRIBUTE_DEFINITIONS.map(definition => ({
    label: definition.label,
    value: '',
    status: 'À compléter'
  }));
  rows[0] = { ...rows[0], value: 'LP32.03', status: 'Extrait automatiquement' };
  rows[4] = { ...rows[4], value: 'Ligne 1\nLigne 2', status: 'Modifié manuellement' };
  rows[7] = { ...rows[7], value: ['EBOHS'], status: 'Déduit — à valider' };
  rows[8] = { ...rows[8], value: ['dateDemande'], status: 'Modifié manuellement' };
  rows[12] = { ...rows[12], value: ['GCR'], status: 'Déduit — à valider' };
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
      activityDetails: [{
        name: 'Task',
        type: 'servicetask',
        id: 'Task_1',
        groups: [],
        users: [],
        assignee: '',
        formId: '',
        jobType: '',
        retries: '',
        taskHeaders: [],
        properties: [],
        calledElement: '',
        documentation: '',
        script: '',
        inputs: ['InternalInput'],
        outputs: ['InternalOutput']
      }],
      gateways: [],
      events: [],
      metadata: { values: new Map() },
      contract: { requiredInputs: [], producedVariables: ['InternalOutput'] }
    },
    rows
  };
  const xml = buildWordDocument(record, rows);
  const mainTable = xml.match(/<w:tbl>.*?<\/w:tbl>/)[0];

  assert.equal((mainTable.match(/<w:gridCol/g) || []).length, 2);
  assert.equal((mainTable.match(/<w:tr>/g) || []).length, 15);
  assert.match(xml, /LP32\.03/);
  assert.ok(xml.indexOf('Prérequis d’instanciation (inputs)') < xml.indexOf('Paramètres de sortie (les outputs)'));
  assert.match(xml, /EBOHS<\/w:t><w:br\/><w:t[^>]*>\[Déduit — à valider\]/);
  assert.match(xml, /dateDemande<\/w:t><w:br\/><w:t[^>]*>\[Modifié manuellement\]/);
  assert.match(xml, /Ligne 1<\/w:t><w:br\/><w:t[^>]*>Ligne 2/);
  assert.match(xml, /GCR<\/w:t><w:br\/><w:t[^>]*>\[Déduit — à valider\]/);
  assert.doesNotMatch(xml, /InternalInput|InternalOutput/);
  assert.doesNotMatch(xml, /Détails techniques BPMN|Aucun détail complémentaire détecté|Profondeur maximale détectée|Processus absents référencés/);
});

test('buildWordDocumentForRecords keeps one complete Word section per process', () => {
  const sourceDocument = {};
  const rows = ATTRIBUTE_DEFINITIONS.map(definition => ({
    key: definition.key,
    label: definition.label,
    kind: definition.kind,
    value: '',
    status: 'À compléter'
  }));
  const record = {
    id: 'P1',
    name: 'Processus un',
    fileName: 'un.bpmn',
    versionTag: '',
    platform: '',
    exporter: '',
    isExecutable: false,
    isShared: false,
    isRoot: true,
    parents: [],
    children: [],
    calls: [],
    missingReferences: [],
    processEl: { ownerDocument: sourceDocument },
    details: {
      rootAttributes: {},
      activityDetails: [],
      gateways: [],
      events: [],
      metadata: { values: new Map() },
      contract: { requiredInputs: [], producedVariables: [] }
    },
    rows
  };
  const second = {
    ...record,
    id: 'P2',
    name: 'Processus deux',
    rows: rows.map(row => ({ ...row })),
    processEl: { ownerDocument: sourceDocument }
  };
  const diagram = {
    index: 1,
    fileName: 'un.bpmn',
    mediaName: 'diagramme1.png',
    relationshipId: 'rId101',
    width: 1600,
    height: 1000
  };
  const xml = buildWordDocumentForRecords(
    [record, second],
    new Map([[sourceDocument, diagram]])
  );

  assert.equal((xml.match(/Fiche d’identité du processus/g) || []).length, 2);
  assert.equal((xml.match(/<w:drawing>/g) || []).length, 2);
  assert.equal((xml.match(/r:embed="rId101"/g) || []).length, 2);
  assert.equal((xml.match(/Diagramme — un\.bpmn/g) || []).length, 2);
  assert.match(xml, /<wp:docPr id="1" name="Diagramme 1"\/>/);
  assert.match(xml, /<wp:docPr id="2" name="Diagramme 2"\/>/);
  assert.match(xml, /<wp:extent cx="6120000" cy="3825000"\/>/);
  assert.match(xml, /<w:rPr><w:i\/><w:color w:val="808080"\/><\/w:rPr>/);
  assert.doesNotMatch(xml, /Détails techniques BPMN|Type \/ ID|Profondeur maximale détectée|Processus absents référencés/);
  assert.ok(xml.indexOf('<w:drawing>') > xml.indexOf('Nom : Processus un'));
  assert.ok(xml.indexOf('<w:drawing>') < xml.indexOf('Attributs Confluence'));
  assert.match(xml, /xmlns:wp="http:\/\/schemas\.openxmlformats\.org\/drawingml\/2006\/wordprocessingDrawing"/);
  assert.match(xml, /Processus un/);
  assert.match(xml, /Processus deux/);
  assert.equal((xml.match(/<w:sectPr>/g) || []).length, 1);
  assert.match(xml, /<w:br w:type="page"\/>/);
});

test('generateIdentityHtml exports one horizontal row per record with safe, case-preserving cells', () => {
  const rows = ATTRIBUTE_DEFINITIONS.map(definition => ({
    key: definition.key,
    label: definition.label,
    kind: definition.kind,
    value: definition.kind === 'tags' ? [] : '',
    status: 'À compléter'
  }));
  rows[1] = { ...rows[1], value: 'Processus WK_DFTV', status: 'Extrait automatiquement' };
  rows[2] = { ...rows[2], value: 'Processus Principal', status: 'Extrait automatiquement' };
  rows[7] = { ...rows[7], value: ['camelCase', 'A&B <script>alert(1)</script>'], status: 'Déduit — à valider' };
  rows[8] = { ...rows[8], value: ['outputValue'], status: 'Modifié manuellement' };
  rows[13] = { ...rows[13], value: 'https://example.test/diagram?a=1&b=2' };
  const record = { name: 'Processus WK_DFTV', rows };
  const html = generateIdentityHtml([record], '30/11/2026');
  const multiHtml = generateIdentityHtml([record, { ...record, name: 'Second', rows }], '30/11/2026');

  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /Liste des processus en production/);
  assert.equal((html.match(/<th scope="col"/g) || []).length, 14);
  assert.equal((html.match(/<tr>/g) || []).length, 2);
  assert.equal((multiHtml.match(/<tr>/g) || []).length, 3);
  assert.match(html, /camelCase/);
  assert.match(html, /A&amp;B &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script\b/i);
  assert.match(html, /href="https:\/\/example\.test\/diagram\?a=1&amp;b=2"/);
  assert.match(html, /position: sticky/);
  assert.match(html, /pi-export-tag--inputs/);
});

test('exportFileName follows single and multi-process naming rules and sanitizes Windows characters', () => {
  assert.equal(exportFileName([{ name: 'WK/DFTV: test?' }], 'html'), 'Fiche_Identite_WK_DFTV_ test_.html');
  assert.equal(exportFileName([{ name: 'One' }, { name: 'Two' }], 'docx'), 'Fiches_Identite_Processus.docx');
  assert.throws(() => exportFileName([{ name: 'WK_DFTV' }], 'pdf'), /invalide/);
});

test('createDocxArchive creates a local ZIP with the Word document parts', () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const archive = createDocxArchive('<?xml version="1.0"?><w:document/>', [{
    mediaName: 'diagramme1.png',
    relationshipId: 'rId101',
    png
  }]);
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map();
  let offset = 0;

  while (offset + 30 <= archive.length && view.getUint32(offset, true) === 0x04034b50) {
    const dataSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = decoder.decode(archive.subarray(offset + 30, offset + 30 + nameLength));
    const dataStart = offset + 30 + nameLength + extraLength;
    entries.set(name, archive.slice(dataStart, dataStart + dataSize));
    offset += 30 + nameLength + extraLength + dataSize;
  }

  assert.ok(entries.has('[Content_Types].xml'));
  assert.ok(entries.has('word/document.xml'));
  assert.ok(entries.has('word/styles.xml'));
  assert.deepEqual(entries.get('word/media/diagramme1.png'), png);
  assert.match(decoder.decode(entries.get('[Content_Types].xml')), /<Default Extension="png" ContentType="image\/png"\/>/);
  assert.match(decoder.decode(entries.get('word/_rels/document.xml.rels')), /Id="rId101"[^>]+Target="media\/diagramme1\.png"/);
  assert.equal(view.getUint32(archive.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(archive.length - 12, true), entries.size);
});

test('xmlEscape removes control characters and escapes XML delimiters', () => {
  assert.equal(xmlEscape('A<&\u0001"B'), 'A&lt;&amp;&quot;B');
});
