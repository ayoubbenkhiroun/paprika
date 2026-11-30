(function (root) {
  'use strict';

  const ATTRIBUTE_DEFINITIONS = [
    { key: 'lp', label: 'LP', kind: 'text', metadata: ['lp'] },
    { key: 'lpProcessus', label: 'LP_Processus', kind: 'text', metadata: ['lp_processus', 'lpprocessus'] },
    { key: 'processType', label: 'Type de processus', kind: 'select', options: ['', 'Processus Principal', 'Sous-processus'], metadata: ['process_type', 'type_processus', 'processtype', 'typeprocessus'] },
    { key: 'reusable', label: 'Réutilisable ?', kind: 'select', options: ['', 'Réutilisable', 'Pas Réutilisable'], metadata: ['reusable', 'reutilisable', 'reutilisable_processus'] },
    { key: 'objective', label: 'Objectif du processus', kind: 'multiline', metadata: ['objective', 'objectif', 'business_objective', 'objectif_processus'] },
    { key: 'owner', label: 'Resp. du processus', kind: 'tags', metadata: ['owner', 'responsable', 'process_owner', 'responsable_processus', 'resp_du_processus', 'responsable_du_processus'] },
    { key: 'history', label: 'Historique des versions', kind: 'multiline', metadata: ['version_history', 'historique_versions', 'historique_des_versions'] },
    { key: 'prerequisites', label: 'Prérequis d’instanciation (inputs)', kind: 'tags', metadata: ['instance_prerequisites', 'instantiation_inputs', 'inputs', 'prerequisites', 'installation_prerequisites', 'prerequis_instanciation', 'prerequis_d_instanciation', 'prerequis_installation'] },
    { key: 'participants', label: 'Liste des intervenants', kind: 'tags', metadata: ['participants', 'intervenants', 'process_participants', 'liste_des_intervenants'] },
    { key: 'parents', label: 'Processus pères', kind: 'tags', metadata: [] },
    { key: 'children', label: 'Processus fils', kind: 'tags', metadata: [] },
    { key: 'thirdPartySystems', label: 'ST tiers', kind: 'tags', metadata: ['third_party_systems', 'thirdpartysystems', 'systemes_tiers', 'st_tiers'] },
    { key: 'productionDiagram', label: 'Diagramme en production', kind: 'url', metadata: ['production_diagram', 'production_diagram_url', 'diagramme_en_production', 'url_diagramme_production', 'lien_diagramme_production', 'diagramme_production'] }
  ];
  const SENSITIVE_KEY_PATTERN = /password|passwd|secret|token|credential|authorization|auth|api.?key|access.?key|client.?id/i;
  const THIRD_PARTY_MAPPING_CATEGORIES = ['jobTypes', 'connectors', 'references'];
  let thirdPartySystemMappings = { jobTypes: {}, connectors: {}, references: {} };

  const EVENT_TYPES = new Set([
    'startevent', 'endevent', 'intermediatecatchevent', 'intermediatethrowevent', 'boundaryevent'
  ]);
  const TASK_TYPES = new Set([
    'usertask', 'servicetask', 'manualtask', 'scripttask', 'sendtask',
    'receivetask', 'businessruletask', 'task', 'callactivity', 'subprocess'
  ]);
  const GATEWAY_TYPES = new Set([
    'exclusivegateway', 'inclusivegateway', 'parallelgateway', 'eventbasedgateway', 'complexgateway'
  ]);
  const state = {
    model: null,
    selectedKey: '__all__',
    errors: [],
    busy: false,
    generation: 0,
    initialized: false
  };

  function localName(node) {
    return String(node && (node.localName || node.nodeName) || '').split(':').pop().toLowerCase();
  }

  function descendants(node) {
    if (!node || typeof node.getElementsByTagName !== 'function') return [];
    return Array.from(node.getElementsByTagName('*'));
  }

  function scopedDescendants(node) {
    const result = [];
    function visit(parent) {
      children(parent).forEach(child => {
        result.push(child);
        if (localName(child) !== 'subprocess' && localName(child) !== 'process') visit(child);
      });
    }
    visit(node);
    return result;
  }

  function children(node) {
    return Array.from(node && node.children || []);
  }

  function getAttr(node, names) {
    if (!node || !node.attributes) return '';
    const wanted = new Set((Array.isArray(names) ? names : [names]).map(name =>
      String(name).split(':').pop().toLowerCase()
    ));
    for (let i = 0; i < node.attributes.length; i++) {
      const attr = node.attributes[i];
      const name = String(attr.localName || attr.name || '').split(':').pop().toLowerCase();
      if (wanted.has(name) && String(attr.value || '').trim()) return String(attr.value).trim();
    }
    return '';
  }

  function directChildren(node, targetName) {
    return children(node).filter(child => localName(child) === targetName);
  }

  function findDescendant(node, targetName) {
    return scopedDescendants(node).find(child => localName(child) === targetName) || null;
  }

  function textOf(node) {
    return String(node && node.textContent || '').trim();
  }

  function normalizeKey(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  function unique(values) {
    const seen = new Set();
    return (values || []).map(value => String(value || '').trim()).filter(value => {
      const key = value.toLocaleLowerCase();
      if (!value || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function uniqueExact(values) {
    const seen = new Set();
    return (values || []).map(value => String(value == null ? '' : value).trim()).filter(value => {
      if (!value || seen.has(value)) return false;
      seen.add(value);
      return true;
    });
  }

  function safeConfigurationValue(key, value) {
    return SENSITIVE_KEY_PATTERN.test(String(key || ''))
      ? '[masqué]'
      : redactInlineSecrets(value);
  }

  function redactInlineSecrets(value) {
    return String(value || '').replace(
      /(password|passwd|secret|token|credential|authorization|api[_-]?key)(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '$1$2[masqué]'
    ).replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[masqué]@');
  }

  function arrayValue(value) {
    if (Array.isArray(value)) return value.map(item => String(item || '').trim()).filter(Boolean);
    if (value == null || value === '') return [];
    return [String(value).trim()].filter(Boolean);
  }

  function cellValue(value, kind) {
    if (kind === 'tags') return arrayValue(value);
    return String(value == null ? '' : value);
  }

  function makeCell(definition, value, source, status) {
    const normalized = cellValue(value, definition.kind);
    return {
      key: definition.key,
      label: definition.label,
      kind: definition.kind,
      value: normalized,
      originalValue: Array.isArray(normalized) ? normalized.slice() : normalized,
      source: source || 'Aucune information trouvée dans le BPMN importé.',
      status: status || 'À compléter',
      originalStatus: status || 'À compléter'
    };
  }

  function hasCellValue(cell) {
    return Array.isArray(cell.value)
      ? cell.value.length > 0
      : String(cell.value || '').trim().length > 0;
  }

  function setCellValue(cell, value) {
    const normalized = cellValue(value, cell.kind);
    cell.value = normalized;
    const original = cell.originalValue;
    const unchanged = Array.isArray(normalized) && Array.isArray(original)
      ? normalized.length === original.length && normalized.every((item, index) => item === original[index])
      : normalized === original;
    cell.status = unchanged ? cell.originalStatus : 'Modifié manuellement';
    return cell;
  }

  function metadataValues(processEl) {
    const values = new Map();
    const allValues = new Map();
    const sources = new Map();
    const add = (key, value, source) => {
      const normalizedKey = normalizeKey(key);
      const normalizedValue = String(value || '').trim();
      if (!normalizedKey || !normalizedValue) return;
      if (!values.has(normalizedKey)) values.set(normalizedKey, normalizedValue);
      if (!allValues.has(normalizedKey)) allValues.set(normalizedKey, []);
      if (!allValues.get(normalizedKey).includes(normalizedValue)) allValues.get(normalizedKey).push(normalizedValue);
      if (!sources.has(normalizedKey)) sources.set(normalizedKey, []);
      const sourceEntry = source;
      if (!sources.get(normalizedKey).includes(sourceEntry)) sources.get(normalizedKey).push(sourceEntry);
    };

    const attrs = processEl && processEl.attributes || [];
    for (let i = 0; i < attrs.length; i++) {
      const attr = attrs[i];
      const local = String(attr.localName || attr.name || '').split(':').pop();
      if (!['id', 'name', 'isexecutable'].includes(local.toLowerCase())) {
        add(local, attr.value, `Attribut BPMN ${local}`);
      }
    }

    directChildren(processEl, 'extensionelements').forEach(extension => {
      scopedDescendants(extension).filter(node => localName(node) === 'property').forEach(property => {
        const key = getAttr(property, ['key', 'name']);
        add(key, getAttr(property, 'value') || textOf(property), `Propriété BPMN ${key || 'sans clé'}`);
      });
    });

    const documentation = directChildren(processEl, 'documentation').map(textOf).filter(Boolean).join('\n');
    const labelAliases = new Map();
    ATTRIBUTE_DEFINITIONS.forEach(definition => {
      definition.metadata.concat(definition.label).forEach(alias => labelAliases.set(normalizeKey(alias), definition.key));
    });
    let activeField = '';
    let activeLines = [];
    const flushDocumentationField = () => {
      if (activeField) add(`doc_${activeField}`, activeLines.join('\n'), 'Documentation BPMN du processus');
      activeField = '';
      activeLines = [];
    };
    documentation.split(/\r?\n/).forEach(line => {
      const match = line.match(/^\s*([^:=]{2,80})\s*[:=]\s*(.*?)\s*$/);
      const field = match && labelAliases.get(normalizeKey(match[1]));
      if (field) {
        flushDocumentationField();
        activeField = field;
        activeLines = [match[2]];
      } else if (activeField === 'history') {
        activeLines.push(line);
      }
    });
    flushDocumentationField();
    return { values, allValues, sources, documentation };
  }

  function metadataValuesForField(metadata, definition) {
    const keys = definition.metadata.map(normalizeKey).concat(`doc_${definition.key}`);
    return uniqueExact(keys.flatMap(key => metadata.allValues && metadata.allValues.get(key) || []));
  }

  function metadataSourceForField(metadata, definition) {
    const keys = definition.metadata.map(normalizeKey).concat(`doc_${definition.key}`);
    const sources = unique(keys.flatMap(key => metadata.sources && metadata.sources.get(key) || []));
    return sources.join('; ');
  }

  function normalizeProcessType(value) {
    const normalized = normalizeKey(value);
    if (['principal', 'processus_principal', 'main_process', 'main'].includes(normalized)) return 'Processus Principal';
    if (['sous_processus', 'subprocess', 'sub_process', 'processus_appele'].includes(normalized)) return 'Sous-processus';
    return '';
  }

  function normalizeReusable(value) {
    const normalized = normalizeKey(value);
    if (['oui', 'true', 'yes', 'reusable', 'reutilisable'].includes(normalized)) return 'Réutilisable';
    if (['non', 'false', 'no', 'not_reusable', 'pas_reutilisable', 'non_reutilisable'].includes(normalized)) return 'Pas Réutilisable';
    return '';
  }

  function extractLpConvention(record) {
    const candidates = [record.name, record.id];
    for (const candidate of candidates) {
      const match = String(candidate || '').match(/(?:^|[^A-Za-z0-9])(LP\d+(?:\.\d+)+)(?:[_\s-]+([^\r\n]+))?/i);
      if (match) {
        const code = match[1];
        const title = String(match[2] || '').replace(/[_-]+/g, ' ').trim();
        return { value: title ? `${code}_${title}` : code, source: `Convention détectée dans le nom ou l’ID BPMN ${candidate}` };
      }
    }
    return null;
  }

  function isSafeProductionUrl(value) {
    try {
      const url = new URL(String(value || '').trim());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
      if (url.username || url.password) return false;
      return !Array.from(url.searchParams.keys()).some(key => SENSITIVE_KEY_PATTERN.test(key));
    } catch (error) {
      return false;
    }
  }

  function processDocumentation(processEl) {
    return directChildren(processEl, 'documentation').map(textOf).filter(Boolean).join('\n');
  }

  function processElements(xmlDoc) {
    const rootElement = xmlDoc && xmlDoc.documentElement;
    if (!rootElement || localName(rootElement) !== 'definitions') {
      throw new Error('Le document XML ne contient pas une racine BPMN definitions.');
    }
    return descendants(rootElement).filter(node => localName(node) === 'process');
  }

  function validateAndParseXml(content, fileName) {
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(content)) {
      throw new Error('Les déclarations DOCTYPE et ENTITY ne sont pas autorisées.');
    }
    const xmlDoc = new DOMParser().parseFromString(content, 'application/xml');
    const parserError = xmlDoc.getElementsByTagName('parsererror')[0];
    if (parserError) {
      throw new Error(`XML invalide : ${textOf(parserError).slice(0, 400)}`);
    }
    const processes = processElements(xmlDoc);
    if (!processes.length) throw new Error('Aucun élément process trouvé dans ce fichier.');

    const ids = new Set();
    for (const processEl of processes) {
      const id = getAttr(processEl, 'id');
      if (!id) continue;
      if (ids.has(id)) throw new Error(`L’identifiant de processus « ${id} » est dupliqué dans ce fichier.`);
      ids.add(id);
    }
    return { xmlDoc, processes, fileName };
  }

  function parseCandidateList(rawValue) {
    const raw = String(rawValue || '').trim();
    if (!raw) return [];
    if (raw.startsWith('=')) return [raw];
    if (typeof root.parsePmgCandidateGroups === 'function') {
      return unique(root.parsePmgCandidateGroups(raw));
    }
    return unique(raw.replace(/^\[|\]$/g, '').split(/[;,]/).map(value => value.replace(/^["']|["']$/g, '')));
  }

  function activityElementMap(processEl) {
    const map = new Map();
    scopedDescendants(processEl).forEach(node => {
      const id = getAttr(node, 'id');
      if (id && TASK_TYPES.has(localName(node)) && !map.has(id)) map.set(id, node);
    });
    return map;
  }

  function assignedValues(activity, activityEl, processEl, processData) {
    const assignment = findDescendant(activityEl, 'assignmentdefinition');
    const groupRaw = getAttr(activityEl, ['candidateGroups']) ||
      getAttr(assignment, ['candidateGroups']) ||
      String(activity.candidateGroupsRaw || '');
    const usersRaw = getAttr(activityEl, ['candidateUsers']) ||
      getAttr(assignment, ['candidateUsers']);
    const assignee = getAttr(activityEl, ['assignee']) || getAttr(assignment, ['assignee']);
    const groups = parseCandidateList(groupRaw);
    const users = parseCandidateList(usersRaw);
    const pool = String(processData.poolName || '').trim();
    const lanes = [];
    scopedDescendants(processEl).filter(node => localName(node) === 'lane').forEach(lane => {
      const refs = scopedDescendants(lane).filter(node => localName(node) === 'flownoderef');
      if (refs.some(ref => textOf(ref) === activity.id)) {
        const laneName = getAttr(lane, 'name') || getAttr(lane, 'id');
        if (laneName) lanes.push(laneName);
      }
    });
    if (activity.entity && !lanes.includes(activity.entity)) lanes.push(activity.entity);
    return {
      groups,
      users,
      assignee,
      lanes: unique(lanes),
      pool,
      groupRaw,
      usersRaw
    };
  }

  function extractMappings(activityEl, direction) {
    if (!activityEl) return [];
    const nodeNames = direction === 'input'
      ? new Set(['input', 'in', 'inputparameter'])
      : new Set(['output', 'out', 'outputparameter']);
    return scopedDescendants(activityEl).filter(node => nodeNames.has(localName(node))).map(node => ({
      source: getAttr(node, ['source', 'sourceExpression']) || textOf(node),
      target: getAttr(node, ['target', 'name']),
      type: localName(node)
    })).filter(mapping => mapping.source || mapping.target);
  }

  function activityDetails(activity, activityEl, processEl, processData) {
    const taskDefinition = findDescendant(activityEl, 'taskdefinition');
    const userTask = findDescendant(activityEl, 'assignmentdefinition');
    const formDefinition = findDescendant(activityEl, 'formdefinition');
    const schedule = findDescendant(activityEl, 'taskschedule');
    const decision = findDescendant(activityEl, 'calleddecision');
    const calledElement = findDescendant(activityEl, 'calledelement');
    const headers = scopedDescendants(activityEl).filter(node => localName(node) === 'header').map(header => ({
      key: getAttr(header, 'key'),
      value: getAttr(header, 'value') || textOf(header)
    })).filter(header => header.key || header.value);
    const properties = scopedDescendants(activityEl).filter(node => localName(node) === 'property').map(property => ({
      key: getAttr(property, ['key', 'name']),
      value: getAttr(property, 'value') || textOf(property)
    })).filter(property => property.key || property.value);
    const assignmentValues = assignedValues(activity, activityEl, processEl, processData);
    const inputs = (activity.inputs || []).map(String);
    const outputs = (activity.outputs || []).map(String);
    const inputMappings = extractMappings(activityEl, 'input');
    const outputMappings = extractMappings(activityEl, 'output');
    const script = findDescendant(activityEl, 'script');
    return {
      id: activity.id || getAttr(activityEl, 'id'),
      name: activity.name || getAttr(activityEl, 'name') || activity.id,
      type: activity.type || localName(activityEl),
      documentation: directChildren(activityEl, 'documentation').map(textOf).filter(Boolean).join('\n'),
      groups: assignmentValues.groups,
      users: assignmentValues.users,
      assignee: assignmentValues.assignee,
      lanes: assignmentValues.lanes,
      pool: assignmentValues.pool,
      groupExpression: assignmentValues.groupRaw,
      userExpression: assignmentValues.usersRaw,
      formId: getAttr(formDefinition, ['formId']) || getAttr(activityEl, ['formKey']),
      priority: getAttr(activityEl, ['priority']) || getAttr(userTask, ['priority']),
      dueDate: getAttr(schedule, ['dueDate']) || getAttr(activityEl, ['dueDate']),
      followUpDate: getAttr(schedule, ['followUpDate']) || getAttr(activityEl, ['followUpDate']),
      jobType: getAttr(taskDefinition, ['type']),
      retries: getAttr(taskDefinition, ['retries']),
      taskHeaders: headers,
      properties,
      inputs,
      outputs,
      inputMappings,
      outputMappings,
      script: script ? textOf(script) : '',
      calledElement: activity.calledElement || getAttr(calledElement, ['processId']) || getAttr(activityEl, ['calledElement']),
      decisionId: getAttr(decision, ['decisionId']),
      connectorId: getAttr(activityEl, ['connectorId']) || getAttr(taskDefinition, ['type']),
      element: activityEl
    };
  }

  function extractProcessOutputs(processEl) {
    const directExtension = directChildren(processEl, 'extensionelements');
    const outputs = [];
    directExtension.forEach(extension => {
      scopedDescendants(extension).filter(node => localName(node) === 'output').forEach(output => {
        const target = getAttr(output, 'target');
        const source = getAttr(output, 'source');
        if (target) outputs.push(source && source !== target ? `${target} ← ${source}` : target);
      });
    });
    return unique(outputs);
  }

  function extractEvents(processEl) {
    return scopedDescendants(processEl).filter(node => EVENT_TYPES.has(localName(node))).map(event => {
      const definitions = scopedDescendants(event).filter(node => /eventdefinition$/.test(localName(node)));
      const details = definitions.map(definition => {
        const type = localName(definition).replace(/eventdefinition$/, '');
        if (type === 'timer') {
          const value = scopedDescendants(definition).find(node => ['timeduration', 'timecycle', 'timedate'].includes(localName(node)));
          return `timer${value ? ` (${localName(value)}: ${textOf(value)})` : ''}`;
        }
        const ref = getAttr(definition, ['messageRef', 'signalRef', 'errorRef', 'escalationRef']);
        return `${type}${ref ? ` (${ref})` : ''}`;
      });
      return {
        id: getAttr(event, 'id'),
        name: getAttr(event, 'name'),
        type: localName(event),
        attachedToRef: getAttr(event, 'attachedToRef'),
        definitions: details
      };
    });
  }

  function extractGateways(processEl) {
    const flows = scopedDescendants(processEl).filter(node => localName(node) === 'sequenceflow').map(flow => ({
      id: getAttr(flow, 'id'),
      name: getAttr(flow, 'name'),
      sourceRef: getAttr(flow, 'sourceRef'),
      targetRef: getAttr(flow, 'targetRef'),
      condition: textOf(findDescendant(flow, 'conditionexpression'))
    }));
    return scopedDescendants(processEl).filter(node => GATEWAY_TYPES.has(localName(node))).map(gateway => {
      const id = getAttr(gateway, 'id');
      return {
        id,
        name: getAttr(gateway, 'name'),
        type: localName(gateway),
        defaultFlow: getAttr(gateway, 'default'),
        incoming: flows.filter(flow => flow.targetRef === id),
        outgoing: flows.filter(flow => flow.sourceRef === id)
      };
    });
  }

  function extractProcessProperties(processEl, processData) {
    const metadata = metadataValues(processEl);
    const definitions = processEl.ownerDocument && processEl.ownerDocument.documentElement;
    processData = processData || {};
    const activities = processData.activities || [];
    const domActivities = activityElementMap(processEl);
    const activityDetailsList = activities.filter(activity => domActivities.has(activity.id)).map(activity => {
      const activityEl = domActivities.get(activity.id) || null;
      return activityDetails(activity, activityEl, processEl, processData);
    });
    const contractProcess = processEl.cloneNode(true);
    scopedDescendants(contractProcess).filter(node => localName(node) === 'subprocess')
      .forEach(node => node.parentNode.removeChild(node));
    let contract = root.BpmnZeebeParser && typeof root.BpmnZeebeParser.getProcessContract === 'function'
      ? root.BpmnZeebeParser.getProcessContract(contractProcess)
      : null;
    const rootAttributes = definitions ? {
      exporter: getAttr(definitions, 'exporter'),
      exporterVersion: getAttr(definitions, 'exporterVersion'),
      executionPlatform: getAttr(definitions, ['executionPlatform']),
      executionPlatformVersion: getAttr(definitions, ['executionPlatformVersion'])
    } : {};
    const events = extractEvents(processEl);
    const gateways = extractGateways(processEl);
    const calls = activityDetailsList.filter(activity => activity.type === 'callactivity' && activity.calledElement)
      .map(activity => ({
        activityId: activity.id,
        activityName: activity.name,
        calledElement: activity.calledElement
      }));
    const inputVariables = [];
    const outputVariables = [];
    activityDetailsList.forEach(activity => {
      activity.inputMappings.forEach(mapping => {
        if (mapping.source && root.BpmnZeebeParser && typeof root.BpmnZeebeParser.extractFeelVariables === 'function') {
          inputVariables.push(...root.BpmnZeebeParser.extractFeelVariables(mapping.source));
        }
      });
      activity.outputMappings.forEach(mapping => {
        if (mapping.target) outputVariables.push(mapping.target);
      });
    });
    if (contract) {
      inputVariables.push(...(contract.requiredInputs || []));
      outputVariables.push(...(contract.producedVariables || []));
      contract = {
        ...contract,
        requiredInputs: uniqueExact(contract.requiredInputs || []),
        consumedVariables: uniqueExact(contract.consumedVariables || []),
        producedVariables: uniqueExact(contract.producedVariables || [])
      };
    }

    return {
      metadata,
      rootAttributes,
      activityDetails: activityDetailsList,
      events,
      gateways,
      calls,
      processOutputs: extractProcessOutputs(processEl),
      contract,
      inputVariables: uniqueExact(inputVariables),
      outputVariables: uniqueExact(outputVariables),
      dmnReferences: unique(activityDetailsList.map(activity => activity.decisionId).filter(Boolean))
    };
  }

  function buildRelations(records) {
    const byId = new Map();
    records.forEach(record => {
      if (!record.id) return;
      if (!byId.has(record.id)) byId.set(record.id, []);
      byId.get(record.id).push(record);
    });
    records.forEach(record => {
      record.parents = [];
      record.children = [];
      record.missingReferences = [];
      record.ambiguousReferences = [];
      record.ambiguousParentReferences = [];
    });

    records.forEach(caller => {
      caller.calls.forEach(call => {
        if (/^\s*(?:=|\$\{)/.test(call.calledElement || '')) {
          call.status = 'dynamic';
          return;
        }
        const targets = byId.get(call.calledElement) || [];
        if (targets.length === 1) {
          call.target = targets[0];
          call.status = 'resolved';
          if (!caller.children.includes(targets[0])) caller.children.push(targets[0]);
          if (!targets[0].parents.includes(caller)) targets[0].parents.push(caller);
        } else if (targets.length > 1) {
          call.status = 'ambiguous';
          call.candidates = targets;
          caller.ambiguousReferences.push(call);
          targets.forEach(target => target.ambiguousParentReferences.push({ ...call, caller }));
        } else {
          call.status = 'missing';
          caller.missingReferences.push(call);
        }
      });
    });

    records.forEach(record => {
      record.isShared = record.parents.length > 1;
      record.isRoot = record.parents.length === 0 && record.ambiguousParentReferences.length === 0;
    });
    const roots = records.filter(record => record.isRoot);
    let nextIndex = 0;
    const stack = [];
    const indices = new Map();
    const lowLinks = new Map();
    const onStack = new Set();
    const components = [];
    function connect(record) {
      indices.set(record.key, nextIndex);
      lowLinks.set(record.key, nextIndex++);
      stack.push(record);
      onStack.add(record.key);
      record.children.forEach(child => {
        if (!indices.has(child.key)) {
          connect(child);
          lowLinks.set(record.key, Math.min(lowLinks.get(record.key), lowLinks.get(child.key)));
        } else if (onStack.has(child.key)) {
          lowLinks.set(record.key, Math.min(lowLinks.get(record.key), indices.get(child.key)));
        }
      });
      if (lowLinks.get(record.key) === indices.get(record.key)) {
        const component = [];
        let member;
        do {
          member = stack.pop();
          onStack.delete(member.key);
          component.push(member);
        } while (member.key !== record.key);
        components.push(component);
      }
    }
    records.forEach(record => {
      if (!indices.has(record.key)) connect(record);
    });
    const componentByKey = new Map();
    components.forEach((component, componentIndex) =>
      component.forEach(record => componentByKey.set(record.key, componentIndex))
    );
    const componentChildren = components.map(() => new Set());
    components.forEach((component, componentIndex) => component.forEach(record => {
      record.children.forEach(child => {
        const childIndex = componentByKey.get(child.key);
        if (childIndex !== componentIndex) componentChildren[componentIndex].add(childIndex);
      });
    }));
    const depthMemo = new Map();
    function componentDepth(index) {
      if (depthMemo.has(index)) return depthMemo.get(index);
      const depth = components[index].length + Math.max(0, ...Array.from(componentChildren[index], componentDepth));
      depthMemo.set(index, depth);
      return depth;
    }
    let maxDepth = 0;
    components.forEach((_, index) => { maxDepth = Math.max(maxDepth, componentDepth(index)); });
    return { byId, roots, maxDepth };
  }

  function firstMetadataValue(metadata, definition) {
    for (const key of definition.metadata) {
      const value = metadata.values.get(normalizeKey(key)) || metadata.values.get(`doc_${definition.key}`);
      if (value) return value;
    }
    return '';
  }

  function sourceForRecord(record, source) {
    return `${record.fileName} · processus ${record.id || 'ID absent'} · ${source}`;
  }

  function metadataRowSource(record, metadata, definition) {
    const source = metadataSourceForField(metadata, definition);
    return sourceForRecord(record, source || 'Métadonnée BPMN sans provenance précise');
  }

  function metadataConflictValues(metadata, definition) {
    return metadataValuesForField(metadata, definition);
  }

  function normalizedMetadataValue(value, key) {
    if (key === 'processType') return normalizeProcessType(value);
    if (key === 'reusable') return normalizeReusable(value);
    return value;
  }

  function configuredSystemsForActivity(activity) {
    const systems = [];
    const addMatch = (category, values) => {
      const configured = thirdPartySystemMappings[category] || {};
      const entries = Object.entries(configured);
      values.forEach(value => {
        const normalized = normalizeKey(value);
        entries.forEach(([match, system]) => {
          const normalizedMatch = normalizeKey(match);
          if (normalized && normalizedMatch && normalized === normalizedMatch && system) {
            systems.push(system);
          }
        });
      });
    };
    addMatch('jobTypes', [activity.jobType]);
    const connectorValues = [
      activity.connectorId,
      ...activity.properties
        .filter(item => /connector|system|application/i.test(item.key) && !SENSITIVE_KEY_PATTERN.test(item.key))
        .map(item => item.value),
      ...activity.taskHeaders
        .filter(item => /connector|system|application/i.test(item.key) && !SENSITIVE_KEY_PATTERN.test(item.key))
        .map(item => item.value)
    ];
    addMatch('connectors', connectorValues);
    const references = [
      activity.name,
      activity.documentation,
      ...activity.properties.filter(item => !SENSITIVE_KEY_PATTERN.test(item.key)).map(item => item.value)
    ].map(normalizeKey).filter(Boolean);
    const referenceEntries = Object.entries(thirdPartySystemMappings.references || {});
    references.forEach(reference => referenceEntries.forEach(([match, system]) => {
      const normalizedMatch = normalizeKey(match);
      if (normalizedMatch && (`_${reference}_`).includes(`_${normalizedMatch}_`) && system) systems.push(system);
    }));
    return unique(systems);
  }

  function configureThirdPartySystemMappings(mappings) {
    const next = { jobTypes: {}, connectors: {}, references: {} };
    THIRD_PARTY_MAPPING_CATEGORIES.forEach(category => {
      const entries = mappings && mappings[category];
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return;
      Object.entries(entries).forEach(([match, system]) => {
        const normalizedMatch = String(match || '').trim();
        const normalizedSystem = String(system || '').trim();
        if (normalizedMatch && normalizedSystem) next[category][normalizedMatch] = normalizedSystem;
      });
    });
    thirdPartySystemMappings = next;
  }

  function parseMetadataTags(value) {
    return uniqueExact(String(value || '').split(/\r?\n|;/).map(item => item.trim()).filter(Boolean));
  }

  function makeIdentityRows(record) {
    const meta = record.details.metadata;
    const rows = new Map();
    const add = (key, value, source, status) => {
      const definition = ATTRIBUTE_DEFINITIONS.find(item => item.key === key);
      const row = makeCell(definition, value, source, status);
      const conflicts = metadataConflictValues(meta, definition);
      if (conflicts.length > 1) {
        row.conflict = true;
        row.source = `Conflit de métadonnées : plusieurs valeurs distinctes sont présentes · ${source}`;
        row.status = 'Déduit — à valider';
        row.originalStatus = row.status;
      }
      rows.set(key, row);
    };
    ATTRIBUTE_DEFINITIONS.forEach(definition => {
      const value = firstMetadataValue(meta, definition);
      const normalized = value && normalizedMetadataValue(value, definition.key);
      if (normalized) {
        const safeValue = definition.kind === 'tags' ? parseMetadataTags(normalized) : normalized;
        const status = definition.key === 'productionDiagram' && !isSafeProductionUrl(safeValue)
          ? 'À compléter' : 'Extrait automatiquement';
        add(definition.key, status === 'À compléter' ? '' : safeValue,
          metadataRowSource(record, meta, definition), status);
      } else {
        add(definition.key, definition.kind === 'tags' ? [] : '',
          sourceForRecord(record, 'Aucune métadonnée métier explicite trouvée dans le BPMN.'), 'À compléter');
      }
    });

    const lp = rows.get('lp');
    if (!lp.value) {
      const convention = extractLpConvention(record);
      if (convention) {
        setInitialCell(lp, convention.value, sourceForRecord(record, convention.source), 'Déduit — à valider');
      }
    }
    const lpProcessus = rows.get('lpProcessus');
    if (!lpProcessus.value && record.hasName && record.name) {
      setInitialCell(lpProcessus, record.name, sourceForRecord(record, 'Attribut name du processus BPMN.'), 'Extrait automatiquement');
    }
    const objective = rows.get('objective');
    const hasStructuredDocumentation = ATTRIBUTE_DEFINITIONS.some(definition =>
      metadataValuesForField(meta, definition).length > 0
    );
    if (!objective.value && record.description && !hasStructuredDocumentation) {
      setInitialCell(objective, record.description, sourceForRecord(record, 'Documentation directement associée au processus BPMN.'), 'Extrait automatiquement');
    }
    const type = rows.get('processType');
    if (!type.value) {
      if (record.parents.length) {
        setInitialCell(type, 'Sous-processus', sourceForRecord(record, 'Call Activity entrante dans le lot importé.'), 'Déduit — à valider');
      }
    }

    const reusable = rows.get('reusable');
    if (!reusable.value && record.isShared) {
      setInitialCell(reusable, 'Réutilisable', sourceForRecord(record, 'Processus appelé par plusieurs processus du lot; indice à valider.'), 'Déduit — à valider');
    }

    const prerequisites = rows.get('prerequisites');
    const requiredInputs = record.details.contract && record.details.contract.requiredInputs || [];
    if (!hasCellValue(prerequisites) && requiredInputs.length) {
      setInitialCell(prerequisites, uniqueExact(requiredInputs),
        sourceForRecord(record, 'Variables consommées sans production identifiée; contrat statique BpmnZeebeParser, candidates à valider.'), 'Déduit — à valider');
    }

    const participants = rows.get('participants');
    if (!hasCellValue(participants)) {
      const values = [];
      record.details.activityDetails.forEach(activity => {
        activity.groups.forEach(value => values.push(value));
        activity.users.forEach(value => values.push(value));
        if (activity.assignee) values.push(`Assignee : ${activity.assignee}`);
        activity.lanes.forEach(value => values.push(`Lane / acteur : ${value}`));
      });
      if (record.processData.poolName) values.push(`Pool : ${record.processData.poolName}`);
      const distinct = unique(values);
      if (distinct.length) {
        const dynamic = distinct.some(value => /^\s*(?:=|\$\{)/.test(value));
        const activities = record.details.activityDetails
          .filter(activity => activity.groups.length || activity.users.length || activity.assignee || activity.lanes.length)
          .map(activity => `${activity.name} (${activity.id || 'ID absent'})`);
        setInitialCell(participants, distinct,
          sourceForRecord(record, `Affectations et lanes BPMN des activités ${activities.join(', ')}; groupes et utilisateurs affichés sans préfixe.`),
          dynamic ? 'Déduit — à valider' : 'Extrait automatiquement');
      }
    }

    const parents = rows.get('parents');
    if (!hasCellValue(parents)) {
      const values = record.parents.map(parent => parent.name || parent.id || 'Sans nom');
      if (record.ambiguousParentReferences.length) values.push('Référence ambiguë : plusieurs processus importés partagent le même ID.');
      if (!values.length) values.push('Aucun processus père identifié dans les fichiers importés');
        const ids = record.parents.map(parent => `${parent.name || 'Sans nom'} (${parent.id || 'ID absent'})`);
      setInitialCell(parents, unique(values),
        sourceForRecord(record, `Call Activities entrantes parmi les fichiers importés: ${ids.join(', ') || 'aucune référence résolue'}.`),
        record.parents.length || record.ambiguousParentReferences.length ? 'Extrait automatiquement' : 'Déduit — à valider');
    }

    const children = rows.get('children');
    if (!hasCellValue(children)) {
      const values = [];
      record.calls.forEach(call => {
        if (call.status === 'resolved') values.push(call.target.name || call.calledElement);
        else if (call.status === 'ambiguous') values.push(`${call.calledElement} (référence ambiguë)`);
        else if (call.status === 'dynamic') values.push(`${call.calledElement} (expression dynamique)`);
        else values.push(`${call.calledElement} (fichier non importé)`);
      });
      if (!values.length) values.push('Aucun processus fils identifié dans les fichiers importés');
      const ids = record.calls.map(call => `${call.activityName || call.activityId || 'Call Activity'} → ${call.calledElement}`);
      setInitialCell(children, unique(values),
        sourceForRecord(record, `Call Activities directes ${ids.join('; ') || 'aucune'}. Les dépendances transitives restent dans les détails techniques.`),
        record.calls.length ? 'Extrait automatiquement' : 'Déduit — à valider');
    }

    const systems = rows.get('thirdPartySystems');
    if (!hasCellValue(systems)) {
      const values = unique(record.details.activityDetails.flatMap(configuredSystemsForActivity));
      if (values.length) {
        const activities = record.details.activityDetails
          .filter(activity => configuredSystemsForActivity(activity).length)
          .map(activity => `${activity.name} (${activity.id || 'ID absent'})`);
        setInitialCell(systems, values,
          sourceForRecord(record, `Correspondance de configuration systèmes tiers pour ${activities.join(', ')}.`),
          'Déduit — à valider');
      }
    }

    const diagram = rows.get('productionDiagram');
    if (!diagram.value) {
      const rawUrl = firstMetadataValue(meta, ATTRIBUTE_DEFINITIONS.find(item => item.key === 'productionDiagram'));
      if (rawUrl && !isSafeProductionUrl(rawUrl)) {
        diagram.source = sourceForRecord(record, 'Une URL de diagramme a été renseignée mais son schéma n’est pas http(s).');
      }
    }
    return ATTRIBUTE_DEFINITIONS.map(definition => rows.get(definition.key));
  }

  function setInitialCell(cell, value, source, status) {
    const normalized = cellValue(value, cell.kind);
    cell.value = normalized;
    cell.originalValue = Array.isArray(normalized) ? normalized.slice() : normalized;
    cell.source = source;
    cell.status = status;
    cell.originalStatus = status;
  }

  function mapParsedProcess(processData, processEl, entry, fileIndex, processIndex, xmlDoc) {
    const id = getAttr(processEl, 'id');
    const actualName = getAttr(processEl, 'name');
    const name = actualName || processData.name || '';
    const details = extractProcessProperties(processEl, processData);
    const rootElement = xmlDoc.documentElement;
    const exporter = getAttr(rootElement, 'exporter');
    const platform = [
      getAttr(rootElement, ['executionPlatform']),
      getAttr(rootElement, ['executionPlatformVersion'])
    ].filter(Boolean).join(' ');
    const record = {
      key: `process-${fileIndex}-${processIndex}`,
      id,
      name: name || 'Processus sans nom',
      hasName: !!actualName,
      fileName: entry.fileName,
      description: processDocumentation(processEl),
      isExecutable: getAttr(processEl, 'isExecutable').toLowerCase() === 'true',
      versionTag: processData.versionTag || (typeof root.extractPmgProcessVersionTag === 'function'
        ? root.extractPmgProcessVersionTag(processEl) : ''),
      exporter,
      platform,
      processData,
      processEl,
      details,
      calls: details.calls,
      parents: [],
      children: [],
      isShared: false,
      isRoot: false,
      rows: []
    };
    return record;
  }

  function fallbackProcessData(xmlDoc, processEl, fileName) {
    if (!root.BpmnZeebeParser || typeof root.BpmnZeebeParser.parseDocument !== 'function') return null;
    const parsed = root.BpmnZeebeParser.parseDocument(xmlDoc, fileName);
    const processId = getAttr(processEl, 'id');
    const process = parsed.processes.find(candidate =>
      processId ? candidate.id === processId : candidate.element === processEl
    );
    if (!process) return null;
    return {
      id: process.id,
      name: process.name,
      fileName,
      isExecutable: process.isExecutable ? 'true' : 'false',
      exporter: getAttr(xmlDoc.documentElement, 'exporter'),
      exporterVersion: getAttr(xmlDoc.documentElement, 'exporterVersion'),
      executionPlatform: getAttr(xmlDoc.documentElement, ['executionPlatform']),
      executionPlatformVersion: getAttr(xmlDoc.documentElement, ['executionPlatformVersion']),
      platformVersion: [getAttr(xmlDoc.documentElement, ['executionPlatform']), getAttr(xmlDoc.documentElement, ['executionPlatformVersion'])].filter(Boolean).join(' '),
      versionTag: typeof root.extractPmgProcessVersionTag === 'function' ? root.extractPmgProcessVersionTag(process.element) : '',
      description: processDocumentation(process.element),
      poolName: '',
      callActivities: process.callActivities.map(call => ({
        actId: call.activityId,
        actName: call.activityName,
        calledElement: call.calledElement
      })),
      activities: process.activities.map(activity => {
        const ext = activity.extensions || {};
        const userTask = ext.userTask || {};
        const mappings = ext.ioMapping || { inputs: [], outputs: [] };
        const candidateGroupsRaw = userTask.candidateGroups || '';
        const candidateUsersRaw = userTask.candidateUsers || '';
        return {
          id: activity.id,
          name: activity.name,
          type: activity.type,
          typeLabel: activity.type,
          calledElement: ext.calledElement && ext.calledElement.processId || '',
          candidateGroupsRaw,
          candidateGroupsList: parseCandidateList(candidateGroupsRaw),
          candidateUsersRaw,
          userGroup: userTask.assignee || '',
          inputs: mappings.inputs.map(item => item.target || item.source).filter(Boolean),
          outputs: mappings.outputs.map(item => item.target || item.source).filter(Boolean),
          comment: processDocumentation(activity.element),
          element: activity.element
        };
      })
    };
  }

  function parseImportEntries(entries) {
    const importedFiles = [];
    const processes = [];
    const errors = [];
    let fileIndex = 0;
    for (const entry of entries) {
      try {
        const parsed = validateAndParseXml(entry.content, entry.fileName);
        let processDataList = [];
        try {
          if (typeof root.parseBpmnBatchForPmg !== 'function') {
            throw new Error('Le moteur de parsing BPMN du PMG est indisponible.');
          }
          const pmgBatch = root.parseBpmnBatchForPmg([{ fileName: entry.fileName, content: entry.content }], {
            usePmgExplicitParents: false
          });
          processDataList = parsed.processes.map(processEl => {
            const processId = getAttr(processEl, 'id');
            return processId ? pmgBatch.processCatalog.get(processId) || null : null;
          });
          if (processDataList.some(processData => !processData)) {
            processDataList = [];
          }
        } catch (error) {
          processDataList = [];
        }

        if (!processDataList.length) {
          processDataList = parsed.processes.map(processEl =>
            fallbackProcessData(parsed.xmlDoc, processEl, entry.fileName)
          ).filter(Boolean);
        }
        if (processDataList.length !== parsed.processes.length) {
          throw new Error('Le moteur BPMN n’a pas pu extraire tous les processus de ce fichier.');
        }

        parsed.processes.forEach((processEl, processIndex) => {
          processes.push(mapParsedProcess(
            processDataList[processIndex], processEl, entry, fileIndex, processIndex, parsed.xmlDoc
          ));
        });
        importedFiles.push({ fileName: entry.fileName, size: entry.size || 0 });
        fileIndex++;
      } catch (error) {
        errors.push({ fileName: entry.fileName, message: error.message || String(error) });
      }
    }
    if (!processes.length) {
      const details = errors.map(error => `${error.fileName} : ${error.message}`).join('\n');
      throw new Error(details || 'Aucun processus BPMN valide trouvé dans les fichiers sélectionnés.');
    }
    const relations = buildRelations(processes);
    processes.forEach(record => {
      record.rows = makeIdentityRows(record);
    });
    const model = {
      files: importedFiles,
      processes,
      roots: relations.roots,
      maxDepth: relations.maxDepth,
      errors,
      duplicateIds: Array.from(relations.byId.entries()).filter(([, records]) => records.length > 1)
        .map(([id, records]) => ({ id, records }))
    };
    return model;
  }

  function getTransitiveChildren(record) {
    const distance = new Map();
    const queue = record.children.map(child => ({ process: child, depth: 1 }));
    while (queue.length) {
      const current = queue.shift();
      if (current.process.key === record.key) continue;
      const previous = distance.get(current.process.key);
      if (previous != null && previous <= current.depth) continue;
      distance.set(current.process.key, current.depth);
      current.process.children.forEach(child => queue.push({ process: child, depth: current.depth + 1 }));
    }
    return Array.from(distance.entries())
      .map(([key, depth]) => ({
        process: state.model.processes.find(item => item.key === key),
        depth
      }))
      .filter(item => item.process)
      .sort((a, b) => a.depth - b.depth || a.process.name.localeCompare(b.process.name));
  }

  function computeMetrics(model, selectedRecord) {
    const processes = selectedRecord ? [selectedRecord] : model.processes;
    const activities = processes.flatMap(process => process.details.activityDetails);
    const inputVariables = uniqueExact(processes.flatMap(process =>
      (process.rows.find(row => row.key === 'prerequisites') || { value: [] }).value
    ));
    const outputVariables = unique(processes.flatMap(process => process.details.outputVariables));
    const participants = unique(processes.flatMap(process =>
      (process.rows.find(row => row.key === 'participants') || { value: [] }).value
    ));
    const thirdPartySystems = unique(processes.flatMap(process =>
      (process.rows.find(row => row.key === 'thirdPartySystems') || { value: [] }).value
    ));
    const parents = unique(processes.flatMap(process => process.parents.map(parent => parent.key)));
    const children = unique(processes.flatMap(process => process.children.map(child => child.key)));
    const attributeCount = selectedRecord
      ? selectedRecord.rows.filter(row => row.status === 'À compléter' || row.status === 'Déduit — à valider').length
      : processes.reduce((total, process) => total + process.rows.filter(row =>
        row.status === 'À compléter' || row.status === 'Déduit — à valider'
      ).length, 0);
    const extractedCount = processes.reduce((total, process) =>
      total + process.rows.filter(row => row.status === 'Extrait automatiquement').length, 0);
    return {
      fileCount: model.files.length,
      processCount: model.processes.length,
      rootCount: model.roots.length,
      parentCount: parents.length,
      childCount: children.length,
      inputCount: inputVariables.length,
      outputCount: outputVariables.length,
      participantCount: participants.length,
      thirdPartySystemCount: thirdPartySystems.length,
      extractedCount,
      incompleteCount: attributeCount,
      activityCount: activities.length,
      userTaskCount: activities.filter(activity => activity.type === 'usertask').length,
      serviceTaskCount: activities.filter(activity => activity.type === 'servicetask').length,
      callActivityCount: activities.filter(activity => activity.type === 'callactivity').length,
      gatewayCount: processes.reduce((total, process) => total + process.details.gateways.length, 0),
      eventCount: processes.reduce((total, process) => total + process.details.events.length, 0),
      missingCount: unique(processes.flatMap(process => process.missingReferences.map(ref => ref.calledElement))).length,
      maxDepth: model.maxDepth
    };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function displayValue(value) {
    return Array.isArray(value) ? value.join('\n') : String(value || '');
  }

  function renderMetric(label, value, detail, key) {
    return `<article class="pi-kpi"><div class="pi-kpi-label">${escapeHtml(label)}</div><strong ${key ? `data-pi-metric="${escapeHtml(key)}"` : ''}>${escapeHtml(value)}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</article>`;
  }

  function renderStatus(status) {
    const type = status === 'Extrait automatiquement' ? 'automatic'
      : status === 'Modifié manuellement' ? 'manual'
        : status === 'Non applicable' ? 'na'
          : status === 'Déduit — à valider' ? 'inferred' : 'pending';
    return `<span class="pi-status pi-status--${type}">${escapeHtml(status)}</span>`;
  }

  function renderEditor(row, index) {
    const value = row.value;
    if (row.kind === 'tags') {
      const tags = arrayValue(value).map((tag, tagIndex) =>
        `<span class="pi-tag">${escapeHtml(tag)}<button type="button" aria-label="Supprimer ${escapeHtml(tag)}" data-remove-tag="${index}" data-tag-index="${tagIndex}">×</button></span>`
      ).join('');
      return `<div class="pi-tag-editor"><div class="pi-tag-list">${tags || '<span class="pi-empty">Aucune valeur</span>'}</div><div class="pi-tag-add"><input type="text" data-tag-input="${index}" aria-label="Nouvelle valeur pour ${escapeHtml(row.label)}" placeholder="Ajouter une valeur"><button type="button" class="btn-ghost" data-add-tag="${index}">Ajouter</button></div></div>`;
    }
    if (row.kind === 'multiline') {
      return `<textarea class="pi-value-editor" data-value-editor="${index}" rows="3" aria-label="${escapeHtml(row.label)}">${escapeHtml(value)}</textarea>`;
    }
    if (row.kind === 'select') {
      return `<select class="pi-value-editor" data-value-editor="${index}" aria-label="${escapeHtml(row.label)}">${row.options.map(option => `<option value="${escapeHtml(option)}" ${option === value ? 'selected' : ''}>${escapeHtml(option || 'À compléter')}</option>`).join('')}</select>`;
    }
    if (row.kind === 'url') {
      return `<input class="pi-value-editor" type="url" data-value-editor="${index}" value="${escapeHtml(value)}" aria-label="${escapeHtml(row.label)}" placeholder="https://…">`;
    }
    return `<input class="pi-value-editor" type="text" data-value-editor="${index}" value="${escapeHtml(value)}" aria-label="${escapeHtml(row.label)}">`;
  }

  function renderRows(record) {
    return `<div class="pi-table-wrap"><table class="pi-identity-table"><thead><tr><th>Attribut</th><th>Valeur</th><th>Source de l’information</th><th>Statut</th><th>Action</th></tr></thead><tbody>${record.rows.map((row, index) => `<tr><th scope="row">${escapeHtml(row.label)}</th><td>${renderEditor(row, index)}</td><td class="pi-source">${escapeHtml(row.source)}</td><td data-status-cell="${index}">${renderStatus(row.status)}</td><td><button type="button" class="btn-ghost pi-restore" data-restore="${index}" ${row.status !== 'Modifié manuellement' ? 'disabled' : ''}>Restaurer</button></td></tr>`).join('')}</tbody></table></div>`;
  }

  function processOptionLabel(record) {
    const role = record.isShared ? 'partagé' : record.parents.length ? 'appelé' : record.isRoot ? 'racine détectée' : 'rôle indéterminé';
    return `${record.name} — ${record.id || 'ID absent'} (${role}; ${record.fileName})`;
  }

  function renderErrors(errors) {
    if (!errors.length) return '';
    return `<div class="pi-notice pi-notice--error" role="alert"><strong>Import partiel : ${errors.length} fichier(s) ignoré(s)</strong><ul>${errors.map(error => `<li><strong>${escapeHtml(error.fileName)}</strong> : ${escapeHtml(error.message)}</li>`).join('')}</ul></div>`;
  }

  function renderProcessSummary(record) {
    const rootLabel = record.isShared ? 'Processus partagé'
      : record.parents.length ? 'Processus appelé'
        : record.isRoot ? 'Racine détectée dans le lot' : 'Rôle non déterminé';
    const platform = record.platform || 'Non renseignée';
    const version = record.versionTag || 'Non renseignée';
    return `<div class="pi-process-ident"><div><span>Processus</span><strong>${escapeHtml(record.name)}</strong></div><div><span>ID technique</span><strong>${escapeHtml(record.id || 'Non renseigné')}</strong></div><div><span>Fichier source</span><strong>${escapeHtml(record.fileName)}</strong></div><div><span>Version métier</span><strong>${escapeHtml(version)}</strong></div><div><span>Plateforme</span><strong>${escapeHtml(platform)}</strong></div><div><span>Rôle dans le lot</span><strong>${escapeHtml(rootLabel)}</strong></div><div><span>Exécutable</span><strong>${record.isExecutable ? 'Oui' : 'Non / non déclaré'}</strong></div></div>`;
  }

  function renderProcessList(model) {
    return `<div class="pi-process-list"><h3>Processus du lot</h3>${model.processes.map(record => `<div class="pi-process-list-item"><span>${escapeHtml(record.isShared ? 'Partagé' : record.parents.length ? 'Appelé' : record.isRoot ? 'Racine détectée' : 'À vérifier')}</span><strong>${escapeHtml(record.name)}</strong><code>${escapeHtml(record.id || 'ID absent')}</code><small>${escapeHtml(record.fileName)}</small></div>`).join('')}</div>`;
  }

  function renderTechnicalDetails(processes, model) {
    const processRows = processes.map(record => {
      const properties = Array.from(record.details.metadata.values.entries())
        .map(([key, value]) => `${key}: ${safeConfigurationValue(key, value)}`).join('\n');
      const exporter = [record.exporter, record.details.rootAttributes.exporterVersion].filter(Boolean).join(' ');
      return `<tr><td>${escapeHtml(record.name)}</td><td><code>${escapeHtml(record.id || '—')}</code></td><td>${escapeHtml(record.fileName)}</td><td>${record.isExecutable ? 'Oui' : 'Non / non déclaré'}</td><td>${escapeHtml(record.versionTag || '—')}</td><td>${escapeHtml(record.platform || '—')}</td><td>${escapeHtml(exporter || '—')}</td><td>${escapeHtml(redactInlineSecrets(record.description) || '—')}</td><td>${escapeHtml(properties || '—')}</td></tr>`;
    }).join('');
    const activities = processes.flatMap(record => record.details.activityDetails.map(activity => ({ process: record, activity })));
    const activityRows = activities.map(({ process, activity }) => {
      const assignment = [
        ...activity.groups.map(value => `Groupe: ${value}`),
        ...activity.users.map(value => `Utilisateur: ${value}`),
        activity.assignee ? `Assignee: ${activity.assignee}` : '',
        activity.formId ? `Form: ${activity.formId}` : '',
        activity.priority ? `Priorité: ${activity.priority}` : '',
        activity.dueDate ? `Due date: ${activity.dueDate}` : '',
        activity.followUpDate ? `Follow-up: ${activity.followUpDate}` : '',
        activity.jobType ? `Job type: ${activity.jobType}` : '',
        activity.retries ? `Retries: ${activity.retries}` : '',
        activity.calledElement ? `Appelle: ${activity.calledElement}` : '',
        activity.decisionId ? `DMN: ${activity.decisionId}` : ''
      ].filter(Boolean).join(' · ');
      const io = [
        activity.inputMappings.length ? `Inputs: ${activity.inputMappings.map(item => `${item.target || '?'} ← ${item.source || 'valeur non déclarée'}`).join(', ')}` : '',
        activity.outputMappings.length ? `Outputs: ${activity.outputMappings.map(item => `${item.target || '?'} ← ${item.source || 'valeur non déclarée'}`).join(', ')}` : '',
        activity.taskHeaders.length ? `Headers: ${activity.taskHeaders.map(item => `${item.key}=${safeConfigurationValue(item.key, item.value)}`).join(', ')}` : '',
        activity.properties.length ? `Propriétés: ${activity.properties.map(item => `${item.key}=${safeConfigurationValue(item.key, item.value)}`).join(', ')}` : '',
        activity.script ? `Script (non exécuté): ${redactInlineSecrets(activity.script)}` : ''
      ].filter(Boolean).join('\n');
      return `<tr><td>${escapeHtml(process.name)}</td><td>${escapeHtml(activity.type)}</td><td>${escapeHtml(activity.name)}</td><td><code>${escapeHtml(activity.id || '—')}</code></td><td>${escapeHtml(assignment || '—')}</td><td>${escapeHtml(redactInlineSecrets(io) || '—')}</td><td>${escapeHtml(redactInlineSecrets(activity.documentation) || '—')}</td></tr>`;
    }).join('');
    const gatewayRows = processes.flatMap(record => record.details.gateways.map(gateway =>
      `<tr><td>${escapeHtml(record.name)}</td><td>${escapeHtml(gateway.type)}</td><td>${escapeHtml(gateway.name || 'Sans nom')}</td><td><code>${escapeHtml(gateway.id || '—')}</code></td><td>${escapeHtml(gateway.incoming.map(flow => `${flow.sourceRef || '?'} → ${flow.targetRef || '?'}${flow.condition ? ` [${flow.condition}]` : ''}`).join('\n') || '—')}</td><td>${escapeHtml(gateway.outgoing.map(flow => `${flow.sourceRef || '?'} → ${flow.targetRef || '?'}${flow.condition ? ` [${flow.condition}]` : ''}${flow.id && flow.id === gateway.defaultFlow ? ' (défaut)' : ''}`).join('\n') || '—')}</td></tr>`
    )).join('');
    const eventRows = processes.flatMap(record => record.details.events.map(event =>
      `<tr><td>${escapeHtml(record.name)}</td><td>${escapeHtml(event.type)}</td><td>${escapeHtml(event.name || 'Sans nom')}</td><td><code>${escapeHtml(event.id || '—')}</code></td><td>${escapeHtml(event.attachedToRef || '—')}</td><td>${escapeHtml(event.definitions.join('\n') || '—')}</td></tr>`
    )).join('');
    const variableRows = processes.flatMap(record => {
      const rows = [];
      record.details.activityDetails.forEach(activity => {
        activity.inputMappings.forEach(mapping => rows.push(`<tr><td>${escapeHtml(record.name)}</td><td>${escapeHtml(mapping.target || mapping.source || 'Expression sans identifiant')}</td><td>Mapping Input</td><td>${escapeHtml(`${activity.name} (${activity.id || 'ID absent'}) — source: ${mapping.source || 'non déclarée'}`)}</td></tr>`));
        activity.outputMappings.forEach(mapping => rows.push(`<tr><td>${escapeHtml(record.name)}</td><td>${escapeHtml(mapping.target || mapping.source || 'Expression sans identifiant')}</td><td>Mapping Output</td><td>${escapeHtml(`${activity.name} (${activity.id || 'ID absent'}) — source: ${mapping.source || 'non déclarée'}`)}</td></tr>`));
      });
      (record.details.contract && record.details.contract.requiredInputs || []).forEach(name => rows.push(`<tr><td>${escapeHtml(record.name)}</td><td>${escapeHtml(name)}</td><td>Input candidat</td><td>Contrat calculé depuis les mappings, expressions et conditions</td></tr>`));
      (record.details.contract && record.details.contract.producedVariables || []).forEach(name => rows.push(`<tr><td>${escapeHtml(record.name)}</td><td>${escapeHtml(name)}</td><td>Output produit</td><td>Contrat calculé depuis le BPMN</td></tr>`));
      return rows;
    }).join('');
    const dependencyRows = processes.flatMap(record => record.calls.map(call => {
      const status = call.status === 'resolved' ? `Importé : ${call.target.name}` : call.status === 'ambiguous' ? 'Référence ambiguë' : 'Fichier non importé';
      return `<tr><td>${escapeHtml(record.name)} (${escapeHtml(record.id || 'ID absent')})</td><td>${escapeHtml(call.activityName || call.activityId || 'Call Activity')}</td><td><code>${escapeHtml(call.calledElement)}</code></td><td>${escapeHtml(status)}</td></tr>`;
    })).join('');
    const transitiveRows = processes.flatMap(record => getTransitiveChildren(record).map(({ process, depth }) =>
      `<tr><td>${escapeHtml(record.name)}</td><td>${depth === 1 ? 'Direct' : `Transitif · niveau ${depth}`}</td><td>${escapeHtml(process.name)}</td><td><code>${escapeHtml(process.id || 'ID absent')}</code></td><td>${escapeHtml(process.fileName)}</td></tr>`
    )).join('');
    const cycleRows = findCycles(model.processes).map(cycle =>
      `<li>${escapeHtml(cycle.map(record => `${record.name} (${record.id || 'ID absent'})`).join(' → '))}</li>`
    ).join('');
    const dmnRows = processes.flatMap(record => record.details.dmnReferences.map(id =>
      `<li>${escapeHtml(record.name)} : ${escapeHtml(id)} (référence détectée, fichier DMN non vérifié)</li>`
    )).join('');
    const platformLabel = processes.map(record => record.platform).filter(Boolean);
    return `<section class="pi-technical"><details><summary>Détails techniques BPMN — ${processes.reduce((sum, record) => sum + record.details.activityDetails.length, 0)} activités</summary><div class="pi-technical-content"><h4>Processus et métadonnées</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus</th><th>ID</th><th>Fichier</th><th>Exécutable</th><th>Version métier</th><th>Plateforme</th><th>Exporteur / version</th><th>Documentation</th><th>Propriétés personnalisées</th></tr></thead><tbody>${processRows}</tbody></table></div><h4>Activités, affectations et mappings</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus</th><th>Type</th><th>Nom</th><th>ID</th><th>Affectation / configuration</th><th>Inputs / Outputs</th><th>Documentation</th></tr></thead><tbody>${activityRows || '<tr><td colspan="7">Aucune activité détectée.</td></tr>'}</tbody></table></div><h4>Gateways et flux</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus</th><th>Type</th><th>Nom</th><th>ID</th><th>Entrées</th><th>Sorties / conditions</th></tr></thead><tbody>${gatewayRows || '<tr><td colspan="6">Aucune gateway détectée.</td></tr>'}</tbody></table></div><h4>Événements</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus</th><th>Type</th><th>Nom</th><th>ID</th><th>Attaché à</th><th>Définitions</th></tr></thead><tbody>${eventRows || '<tr><td colspan="6">Aucun événement détecté.</td></tr>'}</tbody></table></div><h4>Variables et portée</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus</th><th>Variable</th><th>Rôle</th><th>Origine</th></tr></thead><tbody>${variableRows || '<tr><td colspan="4">Aucune variable de contrat détectée.</td></tr>'}</tbody></table></div><h4>Dépendances directes</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus père</th><th>Call Activity</th><th>ID appelé</th><th>Résolution</th></tr></thead><tbody>${dependencyRows || '<tr><td colspan="4">Aucune Call Activity détectée.</td></tr>'}</tbody></table></div><h4>Dépendances transitives</h4><div class="pi-table-wrap"><table><thead><tr><th>Processus de départ</th><th>Relation</th><th>Processus atteint</th><th>ID</th><th>Fichier importé</th></tr></thead><tbody>${transitiveRows || '<tr><td colspan="5">Aucune dépendance transitive détectée.</td></tr>'}</tbody></table></div><p>Profondeur maximale détectée : <strong>${model.maxDepth}</strong>. Les activités sont comptées une seule fois par définition de processus; les vues hiérarchiques ne dupliquent pas les sous-processus partagés.</p>${cycleRows ? `<h4>Dépendances circulaires détectées</h4><ul>${cycleRows}</ul>` : ''}${dmnRows ? `<h4>Références DMN</h4><ul>${dmnRows}</ul>` : '<p>Aucune référence DMN explicite détectée.</p>'}${platformLabel.length ? `<p>Versions de plateforme présentes : ${escapeHtml(unique(platformLabel).join(', '))}</p>` : ''}</div></details></section>`;
  }

  function findCycles(records) {
    const cycles = [];
    const completed = new Set();
    const path = [];
    const active = new Map();
    function visit(record) {
      if (active.has(record.key)) {
        const cycle = path.slice(active.get(record.key));
        const signature = cycle.map(item => item.key).sort().join('|');
        if (!completed.has(signature)) {
          completed.add(signature);
          cycles.push(cycle.concat(record));
        }
        return;
      }
      if (completed.has(record.key)) return;
      active.set(record.key, path.length);
      path.push(record);
      record.children.forEach(visit);
      path.pop();
      active.delete(record.key);
      completed.add(record.key);
    }
    records.forEach(visit);
    return cycles;
  }

  function renderResults() {
    const host = document.getElementById('processIdentityResults');
    if (!host) return;
    if (!state.model) {
      host.innerHTML = `${renderErrors(state.errors)}<div class="pi-empty-state"><strong>Aucun processus chargé</strong><span>Importez un ou plusieurs fichiers BPMN pour générer les fiches d’identité.</span></div>`;
      return;
    }
    const model = state.model;
    if (!model.processes.some(record => record.key === state.selectedKey)) state.selectedKey = '__all__';
    const selectedRecord = state.selectedKey === '__all__' ? null : model.processes.find(record => record.key === state.selectedKey);
    const metric = computeMetrics(model, selectedRecord);
    const files = model.files.map(file => `<li>${escapeHtml(file.fileName)} <span>${(file.size / (1024 * 1024)).toFixed(2)} Mo</span></li>`).join('');
    const processOptions = model.processes.map(record =>
      `<option value="${escapeHtml(record.key)}" ${record.key === state.selectedKey ? 'selected' : ''}>${escapeHtml(processOptionLabel(record))}</option>`
    ).join('');
    const metrics = [
      renderMetric('Fichiers BPMN importés', metric.fileCount, '', 'fileCount'),
      renderMetric('Processus détectés', metric.processCount, '', 'processCount'),
      renderMetric('Processus pères', metric.parentCount, '', 'parentCount'),
      renderMetric('Processus fils directs', metric.childCount, '', 'childCount'),
      renderMetric('Inputs candidats / déclarés', metric.inputCount, '', 'inputCount'),
      renderMetric('Intervenants distincts', metric.participantCount, '', 'participantCount'),
      renderMetric('Systèmes tiers identifiés', metric.thirdPartySystemCount, '', 'thirdPartySystemCount'),
      renderMetric('Attributs extraits automatiquement', metric.extractedCount, '', 'extractedCount'),
      renderMetric('Attributs à compléter / valider', metric.incompleteCount, '', 'incompleteCount')
    ].join('');
    const technicalMetrics = [
      renderMetric('Activités', metric.activityCount, '', 'activityCount'),
      renderMetric('User Tasks', metric.userTaskCount, '', 'userTaskCount'),
      renderMetric('Service Tasks', metric.serviceTaskCount, '', 'serviceTaskCount'),
      renderMetric('Call Activities', metric.callActivityCount, '', 'callActivityCount'),
      renderMetric('Racines détectées', metric.rootCount, 'Rôle technique du lot, pas une qualification métier', 'rootCount'),
      renderMetric('Gateways', metric.gatewayCount, '', 'gatewayCount'),
      renderMetric('Événements', metric.eventCount, '', 'eventCount'),
      renderMetric('Processus appelés absents', metric.missingCount, '', 'missingCount'),
      renderMetric('Profondeur maximale', metric.maxDepth, '', 'maxDepth')
    ].join('');
    const fileWarnings = model.duplicateIds.length
      ? `<div class="pi-notice pi-notice--warning"><strong>IDs de processus dupliqués entre fichiers</strong><ul>${model.duplicateIds.map(item => `<li><code>${escapeHtml(item.id)}</code> : ${item.records.map(record => escapeHtml(record.fileName)).join(', ')}. Les références à cet ID sont marquées ambiguës.</li>`).join('')}</ul></div>`
      : '';
    const detailProcesses = selectedRecord ? [selectedRecord] : model.processes;
    const identity = selectedRecord
      ? `${renderProcessSummary(selectedRecord)}<div class="pi-section-heading"><div><h3>Fiche d’identité Confluence</h3><p>Les propositions déduites restent à valider. Les modifications sont conservées en mémoire pour chaque processus.</p></div><div class="pi-actions"><button type="button" class="btn-ghost" id="processIdentityCopy">Copier la fiche</button><button type="button" class="btn-primary" id="processIdentityExport">Exporter en Word (.docx)</button></div></div>${renderRows(selectedRecord)}`
      : `<div class="pi-global-note"><strong>Vue globale du lot</strong><span>Sélectionnez un processus pour afficher et modifier sa fiche Confluence. Le tableau global ci-dessous distingue les racines détectées des processus appelés.</span></div>${renderProcessList(model)}`;
    host.innerHTML = `${renderErrors(state.errors)}${fileWarnings}<section class="pi-loaded-files"><div><strong>${model.files.length} fichier(s) chargé(s)</strong><ul>${files}</ul></div><label for="processIdentitySelect">Processus à documenter<select id="processIdentitySelect"><option value="__all__" ${state.selectedKey === '__all__' ? 'selected' : ''}>Vue globale du lot</option>${processOptions}</select></label></section><section class="pi-dashboard"><h3>Synthèse ${selectedRecord ? 'du processus sélectionné' : 'du lot importé'}</h3><div class="pi-kpi-grid">${metrics}</div><details class="pi-technical-kpis"><summary>Indicateurs techniques complémentaires</summary><div class="pi-kpi-grid">${technicalMetrics}</div></details></section>${identity}${renderTechnicalDetails(detailProcesses, model)}`;
    bindResultEvents(host);
  }

  function selectedRecord() {
    if (!state.model || state.selectedKey === '__all__') return null;
    return state.model.processes.find(record => record.key === state.selectedKey) || null;
  }

  function updateRowStatus(host, rowIndex) {
    const record = selectedRecord();
    if (!record) return;
    const cell = host.querySelector(`[data-status-cell="${rowIndex}"]`);
    const restoreButton = host.querySelector(`[data-restore="${rowIndex}"]`);
    if (cell) cell.innerHTML = renderStatus(record.rows[rowIndex].status);
    if (restoreButton) restoreButton.disabled = record.rows[rowIndex].status !== 'Modifié manuellement';
    const metrics = computeMetrics(state.model, record);
    Object.entries(metrics).forEach(([key, value]) => {
      const metric = host.querySelector(`[data-pi-metric="${key}"]`);
      if (metric) metric.textContent = String(value);
    });
  }

  function bindResultEvents(host) {
    const select = host.querySelector('#processIdentitySelect');
    if (select) select.addEventListener('change', () => {
      state.selectedKey = select.value;
      renderResults();
    });
    host.querySelectorAll('[data-value-editor]').forEach(editor => {
      const eventName = editor.tagName === 'TEXTAREA' ? 'change' : 'change';
      editor.addEventListener(eventName, () => {
        const record = selectedRecord();
        if (!record) return;
        const index = Number(editor.dataset.valueEditor);
        const row = record.rows[index];
        setCellValue(row, editor.value);
        updateRowStatus(host, index);
      });
    });
    host.querySelectorAll('[data-tag-input]').forEach(input => {
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          addTag(Number(input.dataset.tagInput), input.value);
        }
      });
    });
    host.querySelectorAll('[data-add-tag]').forEach(button => button.addEventListener('click', () => {
      const index = Number(button.dataset.addTag);
      const input = host.querySelector(`[data-tag-input="${index}"]`);
      if (input) addTag(index, input.value);
    }));
    host.querySelectorAll('[data-remove-tag]').forEach(button => button.addEventListener('click', () => {
      const record = selectedRecord();
      if (!record) return;
      const row = record.rows[Number(button.dataset.removeTag)];
      const values = arrayValue(row.value);
      values.splice(Number(button.dataset.tagIndex), 1);
      setCellValue(row, values);
      renderResults();
    }));
    host.querySelectorAll('[data-restore]').forEach(button => button.addEventListener('click', () => {
      const record = selectedRecord();
      if (!record) return;
      const row = record.rows[Number(button.dataset.restore)];
      row.value = Array.isArray(row.originalValue) ? row.originalValue.slice() : row.originalValue;
      row.status = row.originalStatus;
      renderResults();
    }));
    const copyButton = host.querySelector('#processIdentityCopy');
    if (copyButton) copyButton.addEventListener('click', copyIdentitySheet);
    const exportButton = host.querySelector('#processIdentityExport');
    if (exportButton) exportButton.addEventListener('click', exportIdentityDocx);
  }

  function addTag(index, value) {
    const record = selectedRecord();
    if (!record || !String(value || '').trim()) return;
    const row = record.rows[index];
    const values = uniqueExact([...arrayValue(row.value), String(value).trim()]);
    setCellValue(row, values);
    renderResults();
    const nextInput = document.querySelector(`[data-tag-input="${index}"]`);
    if (nextInput) nextInput.focus();
  }

  function identityText(record) {
    return record.rows.map(row => {
      const value = displayValue(row.value) || '—';
      return `${row.label}\t${value}`;
    }).join('\n');
  }

  async function copyIdentitySheet() {
    const record = selectedRecord();
    if (!record) return;
    const text = identityText(record);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API indisponible.');
      }
      showMessage('Fiche copiée dans le presse-papiers.', 'success');
    } catch (error) {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      const copied = document.execCommand('copy');
      helper.remove();
      if (!copied) {
        showMessage(`Copie impossible : ${error.message || error}`, 'error');
        return;
      }
      showMessage('Fiche copiée dans le presse-papiers.', 'success');
    }
  }

  function xmlEscape(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function wordParagraph(value, style) {
    const text = xmlEscape(value);
    const body = text.split(/\r?\n/).map((line, index) =>
      `${index ? '<w:br/>' : ''}<w:t xml:space="preserve">${line}</w:t>`
    ).join('');
    return `<w:p>${style ? `<w:pPr><w:pStyle w:val="${xmlEscape(style)}"/></w:pPr>` : ''}<w:r>${body}</w:r></w:p>`;
  }

  function wordTable(rows) {
    const border = '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders>';
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/>${border}</w:tblPr><w:tblGrid>${rows[0].map(() => '<w:gridCol w:w="2400"/>').join('')}</w:tblGrid>${rows.map((row, rowIndex) => `<w:tr>${row.map(value => `<w:tc><w:tcPr>${rowIndex === 0 ? '<w:shd w:fill="EAF2F8"/>' : ''}</w:tcPr>${wordParagraph(value)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
  }

  function buildWordDocument(record, rows, model) {
    const rowsData = [['Attribut', 'Valeur']];
    (rows || record.rows).forEach(row => {
      const value = displayValue(row.value).trim() || 'À compléter';
      const markedValue = row.status === 'Déduit — à valider'
        ? `${value}\n[Déduit — à valider]` : value;
      rowsData.push([row.label, redactInlineSecrets(markedValue)]);
    });
    const technicalRows = [['Élément', 'Type / ID', 'Détails']];
    record.details.activityDetails.forEach(activity => technicalRows.push([
      activity.name,
      `${activity.type} / ${activity.id || 'ID absent'}`,
      [
        activity.groups.length ? `Groupes candidats : ${activity.groups.join(', ')}` : '',
        activity.users.length ? `Utilisateurs candidats : ${activity.users.join(', ')}` : '',
        activity.assignee ? `Assignee : ${activity.assignee}` : '',
        activity.formId ? `Form ID : ${activity.formId}` : '',
        activity.jobType ? `Job Type : ${activity.jobType}` : '',
        activity.retries ? `Retries : ${activity.retries}` : '',
        activity.inputs.length ? `Inputs : ${activity.inputs.join(', ')}` : '',
        activity.outputs.length ? `Outputs : ${activity.outputs.join(', ')}` : '',
        activity.taskHeaders.length ? `Headers : ${activity.taskHeaders.map(item => `${item.key}=${safeConfigurationValue(item.key, item.value)}`).join(', ')}` : '',
        activity.properties.length ? `Propriétés : ${activity.properties.map(item => `${item.key}=${safeConfigurationValue(item.key, item.value)}`).join(', ')}` : '',
        activity.calledElement ? `Appelle : ${activity.calledElement}` : '',
        redactInlineSecrets(activity.documentation),
        activity.script ? `Script (non exécuté) : ${redactInlineSecrets(activity.script)}` : ''
      ].filter(Boolean).join('\n') || 'Aucun détail complémentaire détecté'
    ]));
    record.details.gateways.forEach(gateway => technicalRows.push([
      gateway.name || 'Gateway sans nom',
      `${gateway.type} / ${gateway.id || 'ID absent'}`,
      `Entrées : ${gateway.incoming.map(flow => flow.sourceRef).join(', ') || '—'}\nSorties : ${gateway.outgoing.map(flow => `${flow.targetRef}${flow.condition ? ` [${flow.condition}]` : ''}`).join(', ') || '—'}`
    ]));
    record.details.events.forEach(event => technicalRows.push([
      event.name || 'Événement sans nom',
      `${event.type} / ${event.id || 'ID absent'}`,
      event.definitions.join(', ') || 'Aucune définition détaillée'
    ]));
    const dependencies = record.calls.map(call => {
      const resolution = call.status === 'resolved' ? `${call.target.name} (${call.calledElement})`
        : call.status === 'ambiguous' ? `${call.calledElement} (référence ambiguë)`
          : `${call.calledElement} (fichier non importé)`;
      return `${call.activityName || call.activityId}: ${resolution}`;
    });
    const transitiveDependencies = getTransitiveChildren(record).map(({ process, depth }) =>
      `${depth === 1 ? 'Direct' : `Transitif, niveau ${depth}`} : ${process.name} (${process.id || 'ID absent'})`
    );
    technicalRows.push(['Processus pères', 'Call Activities entrantes', record.parents.map(parent => `${parent.name} (${parent.id || 'ID absent'})`).join(', ') || 'Aucun processus père identifié dans les fichiers importés']);
    technicalRows.push(['Processus fils', 'Call Activities sortantes', dependencies.join('\n') || 'Aucune Call Activity détectée']);
    technicalRows.push(['Dépendances transitives', 'Niveaux directs et transitifs', transitiveDependencies.join('\n') || 'Aucune dépendance importée détectée']);
    (record.details.contract && record.details.contract.requiredInputs || []).forEach(name => technicalRows.push([
      name, 'Input candidat', 'Variable consommée non produite localement; à valider comme prérequis métier.'
    ]));
    (record.details.contract && record.details.contract.producedVariables || []).forEach(name => technicalRows.push([
      name, 'Output produit', 'Variable produite détectée par l’analyse statique du BPMN.'
    ]));
    const customProperties = Array.from(record.details.metadata.values.entries())
      .map(([key, value]) => `${key}: ${safeConfigurationValue(key, value)}`).join('\n');
    if (customProperties) technicalRows.push(['Métadonnées personnalisées', 'Propriétés de processus', customProperties]);
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${wordParagraph('Fiche d’identité du processus', 'Title')}${wordParagraph(`Nom : ${record.name}`)}${wordParagraph(`Identifiant technique : ${record.id || 'Non renseigné'}`)}${wordParagraph(`Fichier source : ${record.fileName}`)}${wordParagraph(`Version métier : ${record.versionTag || 'Non renseignée'}`)}${wordParagraph(`Plateforme : ${record.platform || 'Non renseignée'}`)}${wordParagraph(`Exporteur BPMN : ${[record.exporter, record.details.rootAttributes.exporterVersion].filter(Boolean).join(' ') || 'Non renseigné'}`)}${wordParagraph(`Exécutable : ${record.isExecutable ? 'Oui' : 'Non / non déclaré'}`)}${wordParagraph(`Rôle dans le lot : ${record.isShared ? 'Processus partagé' : record.parents.length ? 'Processus appelé dans le lot' : record.isRoot ? 'Racine détectée dans le lot' : 'Rôle indéterminé'}`)}${wordParagraph('Attributs Confluence', 'Heading1')}${wordTable(rowsData)}${wordParagraph('Détails techniques BPMN', 'Heading1')}${wordTable(technicalRows)}${wordParagraph(`Profondeur maximale détectée dans le lot : ${model.maxDepth}`)}${wordParagraph(`Processus absents référencés : ${unique(record.missingReferences.map(ref => ref.calledElement)).join(', ') || 'Aucun'}`)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
    return xml;
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let value = i;
      for (let j = 0; j < 8; j++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      table[i] = value >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function concatBytes(parts) {
    const length = parts.reduce((total, part) => total + part.length, 0);
    const result = new Uint8Array(length);
    let offset = 0;
    parts.forEach(part => {
      result.set(part, offset);
      offset += part.length;
    });
    return result;
  }

  function createDocxArchive(documentXml) {
    const encoder = new TextEncoder();
    const entries = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/document.xml', documentXml],
      ['word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style></w:styles>']
    ];
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    entries.forEach(([fileName, content]) => {
      const name = encoder.encode(fileName);
      const data = encoder.encode(content);
      const checksum = crc32(data);
      const local = new Uint8Array(30 + name.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, 0, true);
      localView.setUint16(12, 0x0021, true);
      localView.setUint32(14, checksum, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, name.length, true);
      localView.setUint16(28, 0, true);
      local.set(name, 30);
      localParts.push(local, data);

      const central = new Uint8Array(46 + name.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, 0, true);
      centralView.setUint16(14, 0x0021, true);
      centralView.setUint32(16, checksum, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, name.length, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, offset, true);
      central.set(name, 46);
      centralParts.push(central);
      offset += local.length + data.length;
    });
    const centralDirectory = concatBytes(centralParts);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(4, 0, true);
    endView.setUint16(6, 0, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralDirectory.length, true);
    endView.setUint32(16, offset, true);
    endView.setUint16(20, 0, true);
    return concatBytes([...localParts, centralDirectory, end]);
  }

  function exportIdentityDocx() {
    const record = selectedRecord();
    if (!record) return;
    try {
      const xml = buildWordDocument(record, record.rows, state.model);
      const archive = createDocxArchive(xml);
      const blob = new Blob([archive], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeId = (record.id || record.name || 'Processus').replace(/[^a-zA-Z0-9._-]+/g, '_');
      link.href = url;
      link.download = `Fiche_Identite_${safeId}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showMessage('Document Word généré localement.', 'success');
    } catch (error) {
      showMessage(`Export Word impossible : ${error.message || error}`, 'error');
    }
  }

  function showMessage(message, type) {
    const status = document.getElementById('processIdentityMessage');
    if (!status) return;
    status.textContent = message;
    status.className = `pi-message pi-message--${type || 'info'}`;
    status.hidden = false;
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({
        fileName: file.name,
        size: file.size,
        content: String(reader.result || '')
      });
      reader.onerror = () => reject(reader.error || new Error(`Lecture impossible : ${file.name}`));
      reader.readAsText(file, 'UTF-8');
    });
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || state.busy) return;
    const generation = ++state.generation;
    const accepted = [];
    const errors = [];
    files.forEach(file => {
      const name = String(file.name || '').toLowerCase();
      if (!name.endsWith('.bpmn') && !name.endsWith('.xml')) {
        errors.push({ fileName: file.name || 'Fichier sans nom', message: 'Extension refusée; utilisez .bpmn ou .xml.' });
        return;
      }
      if (root.validateFileSize && !root.validateFileSize(file)) {
        errors.push({ fileName: file.name, message: 'Fichier trop volumineux (limite de 50 Mo).' });
        return;
      }
      accepted.push(file);
    });
    state.busy = true;
    showMessage(`Lecture et analyse de ${accepted.length} fichier(s) BPMN…`, 'info');
    const input = document.getElementById('processIdentityFileInput');
    if (input) input.disabled = true;
    try {
      const readResults = await Promise.all(accepted.map(file =>
        readFile(file).then(entry => ({ entry })).catch(error => ({ fileName: file.name, error }))
      ));
      if (generation !== state.generation) return;
      const entries = [];
      readResults.forEach(result => {
        if (result.entry) entries.push(result.entry);
        else errors.push({
          fileName: result.fileName,
          message: result.error && result.error.message || 'Échec de lecture du fichier.'
        });
      });
      let model;
      if (entries.length) {
        try {
          model = parseImportEntries(entries);
        } catch (error) {
          errors.push({ fileName: 'Lot importé', message: error.message || String(error) });
        }
      }
      if (generation !== state.generation) return;
      if (model) {
        model.errors = errors.concat(model.errors);
        state.model = model;
        state.errors = model.errors;
        state.selectedKey = '__all__';
        showMessage(`${model.files.length} fichier(s) BPMN analysé(s), ${model.processes.length} processus détecté(s).`, 'success');
      } else {
        state.errors = errors;
        showMessage('Aucun processus n’a pu être importé. Consultez les détails ci-dessous.', 'error');
      }
      renderResults();
    } catch (error) {
      if (generation !== state.generation) return;
      state.errors = errors.concat({ fileName: 'Import', message: error.message || String(error) });
      showMessage('Une erreur est survenue pendant la lecture des fichiers.', 'error');
      renderResults();
    } finally {
      if (generation === state.generation) {
        state.busy = false;
        if (input) input.disabled = false;
      }
    }
  }

  function resetModule() {
    state.generation++;
    state.model = null;
    state.selectedKey = '__all__';
    state.errors = [];
    state.busy = false;
    const input = document.getElementById('processIdentityFileInput');
    if (input) {
      input.value = '';
      input.disabled = false;
    }
    const message = document.getElementById('processIdentityMessage');
    if (message) {
      message.hidden = true;
      message.textContent = '';
    }
    renderResults();
  }

  function bindDropzone() {
    const zone = document.getElementById('processIdentityDropZone');
    const input = document.getElementById('processIdentityFileInput');
    if (!zone || !input || zone.dataset.initialized) return;
    zone.dataset.initialized = 'true';
    input.addEventListener('change', () => {
      importFiles(input.files);
      input.value = '';
    });
    zone.addEventListener('click', event => {
      if (event.target === input || event.target.closest('button')) return;
      input.click();
    });
    zone.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        input.click();
      }
    });
    zone.addEventListener('dragover', event => {
      event.preventDefault();
      zone.classList.add('is-dragging');
    });
    zone.addEventListener('dragleave', event => {
      if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-dragging');
    });
    zone.addEventListener('drop', event => {
      event.preventDefault();
      zone.classList.remove('is-dragging');
      importFiles(event.dataTransfer && event.dataTransfer.files);
    });
    const reset = document.getElementById('processIdentityReset');
    if (reset) reset.addEventListener('click', resetModule);
  }

  function init() {
    const panel = document.getElementById('panel-process-identity');
    if (!panel) return;
    bindDropzone();
    if (!state.initialized) {
      state.initialized = true;
      renderResults();
    }
  }

  const api = {
    ATTRIBUTE_DEFINITIONS,
    normalizeKey,
    unique,
    uniqueExact,
    buildRelations,
    makeIdentityRows,
    setCellValue,
    configureThirdPartySystemMappings,
    parseImportEntries,
    computeMetrics,
    xmlEscape,
    createDocxArchive,
    buildWordDocument,
    init,
    reset: resetModule
  };
  root.ProcessIdentity = api;
  root.initProcessIdentityModule = init;
  root.resetProcessIdentityModule = resetModule;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
