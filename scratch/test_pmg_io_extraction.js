const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { DOMParser } = require('@xmldom/xmldom');

// Minimal browser shim to load js/pmg.js
const domStubs = {};
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  DOMParser,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  document: {
    getElementById: (id) => domStubs[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {} })
  },
  alert: () => {},
  confirm: () => true
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const pmgCode = fs.readFileSync(path.join(__dirname, '..', 'js', 'pmg.js'), 'utf8');
vm.runInContext(pmgCode, sandbox, { filename: 'js/pmg.js' });

const extractIoForNode = (node) => {
  const res = sandbox.window.extractIoForNode(node);
  return {
    inputs: Array.from(res.inputs),
    outputs: Array.from(res.outputs),
    inputMappings: Array.from(res.inputMappings),
    outputMappings: Array.from(res.outputMappings)
  };
};
const splitPmgVarList = (val) => Array.from(sandbox.window.splitPmgVarList(val));
assert.strictEqual(typeof sandbox.window.extractIoForNode, 'function', 'window.extractIoForNode must be exposed');

function parseXml(xml) {
  return new DOMParser().parseFromString(xml, 'text/xml');
}

function findById(doc, id) {
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].getAttribute && all[i].getAttribute('id') === id) return all[i];
  }
  return null;
}

// =========================================================================
// TEST 1: Real BPMN - Process VDR AvecAjoutDeCouche.bpmn (subProcess isolation)
// =========================================================================
{
  const xml = fs.readFileSync(
    path.join(__dirname, '..', 'vdr ajout de couche', 'Process VDR AvecAjoutDeCouche.bpmn'),
    'utf8'
  );
  const doc = parseXml(xml);
  const subProc = findById(doc, 'VDR_planificationALaMel');
  assert(subProc, 'VDR_planificationALaMel must exist');
  const io = extractIoForNode(subProc);
  assert.deepStrictEqual(
    io.inputs,
    ['idUniqueMess', 'solutionDO', 'idJv'],
    'SubProcess must ONLY extract its own zeebe:ioMapping inputs, not child activities'
  );
  assert.deepStrictEqual(io.outputs, [], 'SubProcess VDR_planificationALaMel has no outputs of its own');

  const childCall = findById(doc, 'VDR_planificationVerifierAttribuerRessourcesFrequentielles');
  assert(childCall, 'Child callActivity must exist');
  const childIo = extractIoForNode(childCall);
  assert.deepStrictEqual(childIo.inputs, ['msgName', 'cleCorrelation']);
  assert.deepStrictEqual(childIo.outputs, []);
  console.log('PASS TEST 1: Process VDR AvecAjoutDeCouche.bpmn subProcess isolation');
}

// =========================================================================
// TEST 2: Real BPMN - VDR_NotifierANFRBandeDelockee.bpmn (empty subProcess vs children)
// =========================================================================
{
  const xml = fs.readFileSync(
    path.join(__dirname, '..', 'vdr ajout de couche', 'VDR_NotifierANFRBandeDelockee.bpmn'),
    'utf8'
  );
  const doc = parseXml(xml);
  const subProc = findById(doc, 'VDR_NotifierANFR');
  assert(subProc, 'VDR_NotifierANFR must exist');
  const subIo = extractIoForNode(subProc);
  assert.deepStrictEqual(
    subIo.inputs,
    ['currentbande (alias: bandesLockALaMEL)'],
    'SubProcess must only extract its own multiInstance loopCharacteristics input, NOT child task inputs'
  );
  assert.deepStrictEqual(subIo.outputs, [], 'SubProcess without own outputs must have 0 outputs');

  const userTask = findById(doc, 'VDR_FormNotificatonANFRParBandeReglage');
  const utIo = extractIoForNode(userTask);
  assert.deepStrictEqual(utIo.inputs, [
    'bandeDelockReglage',
    'dateDelockReglage',
    'objectInstanceId',
    'itemFrequence (alias: bandeDelockReglage)',
    'region'
  ]);
  assert.deepStrictEqual(utIo.outputs, []);

  const callAct = findById(doc, 'dciCddNotifierAnfrPostMel');
  const caIo = extractIoForNode(callAct);
  assert.deepStrictEqual(caIo.inputs, ['msgName', 'cleCorrelation', 'objectInstanceId', 'region']);
  assert.deepStrictEqual(caIo.outputs, ['bandeDelockReglage', 'dateDelockReglage']);
  console.log('PASS TEST 2: VDR_NotifierANFRBandeDelockee.bpmn subProcess & child tasks');
}

// =========================================================================
// TEST 3: Real BPMN - VDR Verifier migration CSG.bpmn (source/target & order)
// =========================================================================
{
  const xml = fs.readFileSync(
    path.join(__dirname, '..', 'vdr ajout de couche', 'VDR Verifier migration CSG.bpmn'),
    'utf8'
  );
  const doc = parseXml(xml);

  const ca = findById(doc, 'VDR_recupererLesGcrImesDeCsg');
  const caIo = extractIoForNode(ca);
  assert.deepStrictEqual(caIo.inputs, [
    'groupeSUPPORT',
    'groupeRELANCE',
    'objectInstanceId',
    'region',
    'LP',
    'migration',
    'migrationActivities',
    'migration_max_wait_loop',
    'migration_loop',
    '_listGCRFiltred (alias: gcrImesCsg)',
    'gcrImesCsg',
    'compatibiliteCsg'
  ]);
  assert.strictEqual(caIo.inputMappings[4].source, '=upper case(solutionDO)');
  assert.strictEqual(caIo.inputMappings[4].target, 'LP');
  assert.strictEqual(caIo.inputMappings[9].source, '=gcrImesCsg');
  assert.strictEqual(caIo.inputMappings[9].target, '_listGCRFiltred');

  const ut = findById(doc, 'VDR_saisirLeNumeroCsg');
  const utIo = extractIoForNode(ut);
  assert.deepStrictEqual(utIo.inputs, []);
  assert.deepStrictEqual(utIo.outputs, ['numCSG', 'objectInstanceId', 'region']);
  console.log('PASS TEST 3: VDR Verifier migration CSG.bpmn source/target & order');
}

// =========================================================================
// TEST 4: Homonymous tags outside Zeebe/Camunda namespaces + deduplication + order
// =========================================================================
{
  const syntheticXml = `<?xml version="1.0" encoding="UTF-8"?>
  <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                    xmlns:zeebe="http://camunda.org/schema/zeebe/1.0"
                    xmlns:camunda="http://camunda.org/schema/1.0/bpmn"
                    xmlns:custom="http://example.com/custom"
                    xmlns:xhtml="http://www.w3.org/1999/xhtml">
    <bpmn:process id="P_Test" isExecutable="true">
      <bpmn:subProcess id="SP_Outer" name="Outer">
        <bpmn:extensionElements>
          <zeebe:ioMapping>
            <zeebe:input source="=zFirst" target="zFirst" />
            <zeebe:input source="=aSecond" target="aSecond" />
            <zeebe:input source="=zFirst" target="zFirst" />
            <zeebe:input source="=mThird" target="mThird" />
            <zeebe:input source="=aSecond" target="aSecond" />
            <zeebe:output source="=outB" target="outB" />
            <zeebe:output source="=outA" target="outA" />
            <zeebe:output source="=outB" target="outB" />
            <input source="=bareNotZeebe" target="bareNotZeebe" />
            <custom:input source="=customInsideZeebe" target="customInsideZeebe" />
          </zeebe:ioMapping>
          <custom:ioMapping>
            <custom:input source="=customIn" target="customIn" />
            <custom:output source="=customOut" target="customOut" />
          </custom:ioMapping>
          <xhtml:input name="htmlInput" target="htmlInput" source="=htmlSrc" />
          <custom:in source="cIn" target="cIn" />
          <custom:out source="cOut" target="cOut" />
        </bpmn:extensionElements>
        <bpmn:documentation>
          <xhtml:input name="docInput" target="docInput" />
        </bpmn:documentation>
        <bpmn:userTask id="Task_Inner" name="Inner Task">
          <bpmn:extensionElements>
            <zeebe:ioMapping>
              <zeebe:input source="=innerOnly" target="innerOnly" />
              <zeebe:output source="=innerResult" target="innerResult" />
            </zeebe:ioMapping>
          </bpmn:extensionElements>
        </bpmn:userTask>
      </bpmn:subProcess>

      <bpmn:callActivity id="CA_Camunda7" name="Camunda 7 Call">
        <bpmn:extensionElements>
          <camunda:in source="orderId" target="subOrderId" />
          <camunda:in variables="all" />
          <camunda:out source="riskScore" target="globalRiskScore" />
          <camunda:inputOutput>
            <camunda:inputParameter name="dossierId">\${orderId}</camunda:inputParameter>
            <camunda:outputParameter name="decision">\${approved}</camunda:outputParameter>
          </camunda:inputOutput>
          <camunda:formData>
            <camunda:formField id="clientEmail" type="string" />
          </camunda:formData>
        </bpmn:extensionElements>
      </bpmn:callActivity>
    </bpmn:process>
  </bpmn:definitions>`;

  const doc = parseXml(syntheticXml);
  const outer = findById(doc, 'SP_Outer');
  const outerIo = extractIoForNode(outer);
  assert.deepStrictEqual(
    outerIo.inputs,
    ['zFirst', 'aSecond', 'mThird'],
    'Outer subProcess must ignore non-Zeebe/Camunda tags, ignore inner task, dedupe and keep order'
  );
  assert.deepStrictEqual(
    outerIo.outputs,
    ['outB', 'outA'],
    'Outer subProcess outputs must dedupe and preserve order'
  );

  const inner = findById(doc, 'Task_Inner');
  const innerIo = extractIoForNode(inner);
  assert.deepStrictEqual(innerIo.inputs, ['innerOnly']);
  assert.deepStrictEqual(innerIo.outputs, ['innerResult']);

  const c7 = findById(doc, 'CA_Camunda7');
  const c7Io = extractIoForNode(c7);
  assert.deepStrictEqual(c7Io.inputs, [
    'subOrderId (alias: orderId)',
    'dossierId (alias: orderId)',
    'clientEmail (String)'
  ]);
  assert.deepStrictEqual(c7Io.outputs, [
    'globalRiskScore (alias: riskScore)',
    'decision (alias: approved)'
  ]);
  console.log('PASS TEST 4: Namespace filtering, deduplication, order, and Camunda 7 support');
}

// =========================================================================
// TEST 5: splitPmgVarList & Step 4 KPIs consistency
// =========================================================================
{
  const parsed = splitPmgVarList('a (alias: x, String), b, a (alias: x, String), c');
  assert.deepStrictEqual(parsed, ['a (alias: x, String)', 'b', 'c']);

  domStubs.pmgStep4Kpis = { innerHTML: '' };
  sandbox.window.pmgTempSubprocesses = [
    { id: 't1', inputs: ['region', 'LP', 'numGCR (alias: numGCRLeveeReserve)'], outputs: ['numCSG'] },
    { id: 't2', inputs: ['region'], outputs: ['numCSG', 'statut'] },
    { id: 't3', inputs: [], outputs: [] }
  ];
  sandbox.window.renderPmgStep4Kpis();
  const html = domStubs.pmgStep4Kpis.innerHTML;
  assert(html.includes('>3<'), 'Unique inputs should be 3 (region, LP, numGCR)');
  assert(html.includes('>2<'), 'Unique outputs should be 2 (numCSG, statut)');
  assert(html.includes('>5<'), 'Total unique I/O vars should be 5');
  assert(html.includes('2 / 3 activités avec I/O'), 'Coverage should be 2 / 3');
  console.log('PASS TEST 5: splitPmgVarList and renderPmgStep4Kpis consistency');
}

// =========================================================================
// TEST 6: zeebe:script, zeebe:calledDecision & JSON skeleton modal builder
// =========================================================================
{
  const xml = fs.readFileSync(
    path.join(__dirname, '..', 'vdr ajout de couche', 'VDR Lever des réserves.bpmn'),
    'utf8'
  );
  const doc = parseXml(xml);
  const saveScript = findById(doc, 'Activity_172vdf6');
  const saveIo = extractIoForNode(saveScript);
  assert.deepStrictEqual(saveIo.outputs, ['old_migration (alias: migration)']);

  const incScript = findById(doc, 'Activity_1r08279');
  const incIo = extractIoForNode(incScript);
  assert.deepStrictEqual(incIo.outputs, ['migration_loop']);

  const dmnDoc = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
    <bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0">
      <bpmn:process id="P_DMN" isExecutable="true">
        <bpmn:businessRuleTask id="DMN_1" name="Décision GCR">
          <bpmn:extensionElements>
            <zeebe:calledDecision decisionId="Dec_GCR" resultVariable="gcrResult" />
          </bpmn:extensionElements>
        </bpmn:businessRuleTask>
      </bpmn:process>
    </bpmn:definitions>`);
  const dmnIo = extractIoForNode(findById(dmnDoc, 'DMN_1'));
  assert.deepStrictEqual(dmnIo.outputs, ['gcrResult']);

  const jsonStr = sandbox.window.buildPmgIoJsonSkeleton({
    name: 'Récupérer GCR',
    type: 'callactivity',
    inputs: ['region', '_listGCRFiltred (alias: gcrImesCsg)'],
    inputMappings: [
      { source: '=region', target: 'region', formatted: 'region' },
      { source: '=gcrImesCsg', target: '_listGCRFiltred', formatted: '_listGCRFiltred (alias: gcrImesCsg)' }
    ]
  }, 'inputs');
  const parsed = JSON.parse(jsonStr);
  assert.deepStrictEqual(parsed, {
    region: '',
    _listGCRFiltred: ''
  });
  console.log('PASS TEST 6: zeebe:script, zeebe:calledDecision & buildPmgIoJsonSkeleton');
}

console.log('\nALL TESTS PASSED!');
