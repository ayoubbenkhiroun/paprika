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
    { key: 'outputs', label: 'Paramètres de sortie (les outputs)', kind: 'tags', metadata: ['outputs', 'output_parameters', 'outputparameters', 'process_outputs', 'parameters_sortie'] },
    { key: 'participants', label: 'Liste des intervenants', kind: 'tags', metadata: ['participants', 'intervenants', 'process_participants', 'liste_des_intervenants'] },
    { key: 'parents', label: 'Processus pères', kind: 'tags', metadata: [] },
    { key: 'children', label: 'Processus fils', kind: 'tags', metadata: [] },
    { key: 'thirdPartySystems', label: 'ST tiers', kind: 'tags', metadata: ['third_party_systems', 'thirdpartysystems', 'systemes_tiers', 'st_tiers'] },
    { key: 'productionDiagram', label: 'Diagramme en production', kind: 'url', metadata: ['production_diagram', 'production_diagram_url', 'diagramme_en_production', 'url_diagramme_production', 'lien_diagramme_production', 'diagramme_production'] }
  ];
  const SENSITIVE_KEY_PATTERN = /password|passwd|secret|token|credential|authorization|auth|api.?key|access.?key|client.?id/i;
  const ZEEBE_NAMESPACE = 'http://camunda.org/schema/zeebe/1.0';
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
    exportBusy: false,
    generation: 0,
    initialized: false,
    expandedKeys: new Set(),
    navigationHistory: [],
    viewer: null,
    viewerContainer: null,
    viewerProcessKey: null,
    viewerFailedKey: null,
    viewerResizeObserver: null,
    viewerResizeFallback: null,
    viewerRequest: 0,
    viewerQueue: Promise.resolve()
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
      /(password|passwd|secret|token|credential|authorization|auth(?:entication)?[_-]?(?:token|id|key|credential)?|api[_-]?key|access[_-]?key|client[_-]?id)(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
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
      options: definition.options || [],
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

  function isIdentityFieldIncomplete(row) {
    return row.status === 'À compléter'
      || row.status === 'Déduit — à valider'
      || !hasCellValue(row);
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
    const keys = metadataKeys(definition);
    return uniqueExact(keys.flatMap(key => metadata.allValues && metadata.allValues.get(key) || []));
  }

  function metadataSourceForField(metadata, definition) {
    const keys = metadataKeys(definition);
    const sources = unique(keys.flatMap(key => metadata.sources && metadata.sources.get(key) || []));
    return sources.join('; ');
  }

  function metadataKeys(definition) {
    return uniqueExact([
      ...definition.metadata.map(normalizeKey),
      normalizeKey(definition.label),
      `doc_${definition.key}`
    ]);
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

  function deriveObjectiveFromLpProcessus(value) {
    const rawTitle = String(value || '').trim();
    const prefixedTitle = rawTitle.match(/^[A-Z][A-Z0-9.-]{0,23}\s*[-–—:]\s+(.+)$/);
    const title = prefixedTitle ? prefixedTitle[1].trim() : rawTitle;
    const action = title.match(/^([A-Za-zÀ-ÖØ-öø-ÿ]+)([\s\S]*)$/);
    if (!action) return title;

    const verb = normalizeKey(action[1]);
    const complement = action[2].trim();
    if (verb === 'deployer') return `Déploiement${complement ? ` ${complement}` : ''}`;
    if (verb === 'realiser') return `Réalisation${complement ? ` de ${complement}` : ''}`;
    return title;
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
    const mappings = directChildren(activityEl, 'extensionelements')
      .flatMap(extension => directChildren(extension, 'iomapping'))
      .filter(node => !node.namespaceURI || node.namespaceURI === ZEEBE_NAMESPACE)
      .flatMap(container => children(container).filter(node => nodeNames.has(localName(node))));
    return mappings.map(node => ({
      source: getAttr(node, ['source', 'sourceExpression']) || textOf(node),
      target: getAttr(node, ['target', 'name']),
      type: localName(node)
    })).filter(mapping => mapping.source || mapping.target);
  }

  function hasZeebeIoMappings(element) {
    return directChildren(element, 'extensionelements').some(extension =>
      directChildren(extension, 'iomapping').some(node =>
        !node.namespaceURI || node.namespaceURI === ZEEBE_NAMESPACE
      )
    );
  }

  function mappingOwners(processEl) {
    const owners = new Set([...TASK_TYPES, ...EVENT_TYPES]);
    owners.add('boundaryevent');
    return descendants(processEl).filter(element =>
      owners.has(localName(element)) && hasZeebeIoMappings(element)
    );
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
    const id = activity.id || getAttr(activityEl, 'id');
    const name = activity.name || getAttr(activityEl, 'name') || id;
    const type = activity.type || localName(activityEl);
    const processId = processData.id || getAttr(processEl, 'id');
    const calledElementId = activity.calledElement || getAttr(calledElement, ['processId']) || getAttr(activityEl, ['calledElement']);
    const propagateAllParentVariables = String(getAttr(calledElement, 'propagateAllParentVariables')).toLowerCase() !== 'false';
    const propagateAllChildVariables = String(getAttr(calledElement, 'propagateAllChildVariables')).toLowerCase() !== 'false';
    const mapWithContext = mapping => ({
      ...mapping,
      activityId: id,
      activityName: name,
      activityType: type,
      processId,
      calledElement: calledElementId,
      propagateAllParentVariables,
      propagateAllChildVariables,
      scope: type === 'callactivity'
        ? mapping.type === 'input'
          ? 'Processus père vers processus fils appelé'
          : 'Processus fils appelé vers processus père'
        : mapping.type === 'input'
          ? 'Processus vers portée locale de l’activité'
          : 'Portée locale de l’activité vers processus'
    });
    const inputMappings = extractMappings(activityEl, 'input').map(mapWithContext);
    const outputMappings = extractMappings(activityEl, 'output').map(mapWithContext);
    const script = findDescendant(activityEl, 'script');
    return {
      id,
      name,
      type,
      processId,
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
      calledElement: calledElementId,
      propagateAllParentVariables,
      propagateAllChildVariables,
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

  function additionalConsumedVariables(processEl) {
    const parser = root.BpmnZeebeParser;
    if (!parser || typeof parser.extractFeelVariables !== 'function') return [];
    const consumed = [];
    const addExpression = value => {
      if (value) consumed.push(...parser.extractFeelVariables(value));
    };
    scopedDescendants(processEl).forEach(node => {
      const name = localName(node);
      if (name === 'input' || name === 'in' || name === 'inputparameter') {
        addExpression(getAttr(node, ['source', 'sourceExpression']) || textOf(node));
      }
      if (name === 'assignmentdefinition') {
        ['candidateGroups', 'candidateUsers', 'assignee'].forEach(attribute => {
          const value = getAttr(node, attribute);
          if (/^\s*(?:=|\$\{)/.test(value)) addExpression(value);
        });
      }
      if (name === 'subscription') addExpression(getAttr(node, ['correlationKey']));
    });
    return uniqueExact(consumed);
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
    const mappedActivityIds = new Set(activityDetailsList.map(activity => activity.id).filter(Boolean));
    mappingOwners(processEl).forEach(activityEl => {
      const id = getAttr(activityEl, 'id');
      if (id && mappedActivityIds.has(id)) return;
      const calledElement = findDescendant(activityEl, 'calledelement');
      activityDetailsList.push(activityDetails({
        id,
        name: getAttr(activityEl, 'name') || id,
        type: localName(activityEl),
        calledElement: getAttr(calledElement, 'processId')
      }, activityEl, processEl, processData));
      if (id) mappedActivityIds.add(id);
    });
    const contractProcess = processEl.cloneNode(true);
    scopedDescendants(contractProcess).filter(node => localName(node) === 'subprocess')
      .forEach(node => node.parentNode.removeChild(node));
    let contract = root.BpmnZeebeParser && typeof root.BpmnZeebeParser.getProcessContract === 'function'
      ? root.BpmnZeebeParser.getProcessContract(contractProcess)
      : null;
    const extraConsumed = additionalConsumedVariables(contractProcess);
    if (contract || extraConsumed.length) {
      const producedVariables = uniqueExact(contract && contract.producedVariables || []);
      const consumedVariables = uniqueExact([
        ...(contract && contract.consumedVariables || []),
        ...extraConsumed
      ]);
      contract = {
        ...(contract || {}),
        consumedVariables,
        producedVariables,
        requiredInputs: consumedVariables.filter(name => !producedVariables.includes(name))
      };
    }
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
        if (mapping.target) inputVariables.push(mapping.target);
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
      inputMappings: activityDetailsList.flatMap(activity => activity.inputMappings),
      outputMappings: activityDetailsList.flatMap(activity => activity.outputMappings),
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
      record.calls.forEach(call => {
        delete call.target;
        delete call.candidates;
        call.status = '';
      });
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
    for (const key of metadataKeys(definition)) {
      const value = metadata.values.get(key);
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
      ...(activity.properties || [])
        .filter(item => /connector|system|application/i.test(item.key) && !SENSITIVE_KEY_PATTERN.test(item.key))
        .map(item => item.value),
      ...(activity.taskHeaders || [])
        .filter(item => /connector|system|application/i.test(item.key) && !SENSITIVE_KEY_PATTERN.test(item.key))
        .map(item => item.value)
    ];
    addMatch('connectors', connectorValues);
    const references = [
      activity.name,
      activity.documentation,
      ...(activity.properties || []).filter(item => !SENSITIVE_KEY_PATTERN.test(item.key)).map(item => item.value)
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
      if (value && !normalized && definition.kind === 'select') {
        add(definition.key, '', `${metadataRowSource(record, meta, definition)} · Valeur non reconnue : ${value}`, 'Déduit — à valider');
        return;
      }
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
      meta.allValues && (meta.allValues.get(`doc_${definition.key}`) || []).length > 0
    );
    if (!objective.value && record.description && !hasStructuredDocumentation) {
      setInitialCell(objective, record.description, sourceForRecord(record, 'Documentation directement associée au processus BPMN.'), 'Extrait automatiquement');
    }
    if (!objective.value && lpProcessus.value) {
      const derivedObjective = deriveObjectiveFromLpProcessus(lpProcessus.value);
      if (derivedObjective) {
        setInitialCell(objective, derivedObjective,
          sourceForRecord(record, 'Objectif proposé à partir du champ LP_Processus.'),
          'Déduit — à valider');
      }
    }
    const type = rows.get('processType');
    if (!type.value && !firstMetadataValue(meta, ATTRIBUTE_DEFINITIONS.find(item => item.key === 'processType'))) {
      if (record.parents.length) {
        setInitialCell(type, 'Sous-processus', sourceForRecord(record, 'Call Activity entrante dans le lot importé.'), 'Déduit — à valider');
      }
    }

    const reusable = rows.get('reusable');
    if (!reusable.value && !firstMetadataValue(meta, ATTRIBUTE_DEFINITIONS.find(item => item.key === 'reusable')) && record.isShared) {
      setInitialCell(reusable, 'Réutilisable', sourceForRecord(record, 'Processus appelé par plusieurs processus du lot; indice à valider.'), 'Déduit — à valider');
    }

    const prerequisites = rows.get('prerequisites');
    const outputs = rows.get('outputs');
    const initialInputs = arrayValue(prerequisites.value);
    const initialOutputs = arrayValue(outputs.value);
    const requiredInputs = record.details.contract && record.details.contract.requiredInputs || [];
    const inputMappings = recordMappings(record, 'input');
    const outputMappings = recordMappings(record, 'output');
    const processOutputValues = uniqueExact((record.details.processOutputs || [])
      .map(value => String(value || '').split(/\s*←\s*/)[0].trim()));
    const prerequisiteDefinition = ATTRIBUTE_DEFINITIONS.find(item => item.key === 'prerequisites');
    const outputDefinition = ATTRIBUTE_DEFINITIONS.find(item => item.key === 'outputs');
    prerequisites.explicitValues = uniqueExact([
      ...initialInputs,
      ...metadataValuesForField(meta, prerequisiteDefinition).flatMap(parseMetadataTags)
    ]);
    outputs.explicitValues = uniqueExact([
      ...initialOutputs,
      ...metadataValuesForField(meta, outputDefinition).flatMap(parseMetadataTags),
      ...processOutputValues
    ]);
    const inputMappingTargets = uniqueExact(inputMappings.map(mapping => mapping.target));
    const outputMappingTargets = uniqueExact(outputMappings.map(mapping => mapping.target));
    const inputCandidates = uniqueExact([...requiredInputs, ...inputMappingTargets])
      .filter(value => !initialInputs.includes(value));
    const outputCandidates = outputMappingTargets
      .filter(value => !initialOutputs.includes(value) && !processOutputValues.includes(value));
    const inputValues = uniqueExact([...initialInputs, ...requiredInputs, ...inputMappingTargets]);
    const outputValues = uniqueExact([
      ...initialOutputs,
      ...processOutputValues,
      ...outputMappingTargets
    ]);

    prerequisites.candidateValues = inputCandidates;
    outputs.candidateValues = outputCandidates;
    if (inputValues.length && inputCandidates.length) {
      const source = [
        initialInputs.length || prerequisites.conflict ? prerequisites.source : '',
        sourceForRecord(record, 'Input Mappings BPMN et prérequis détectés par le contrat statique.')
      ].filter(Boolean).join(' · ');
      setInitialCell(prerequisites, inputValues, source, 'Déduit — à valider');
    }
    if (outputValues.length && (outputCandidates.length || processOutputValues.length)) {
      const source = [
        initialOutputs.length || outputs.conflict ? outputs.source : '',
        sourceForRecord(record, outputCandidates.length
          ? 'Output Mappings extraits automatiquement des activités BPMN.'
          : 'Outputs explicitement déclarés au niveau du processus.')
      ].filter(Boolean).join(' · ');
      setInitialCell(outputs, outputValues, source,
        outputCandidates.length || outputs.conflict ? 'Déduit — à valider' : 'Extrait automatiquement');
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
        record.parents.length && !record.ambiguousParentReferences.length ? 'Extrait automatiquement' : 'Déduit — à valider');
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
        record.calls.length && record.calls.every(call => call.status === 'resolved')
          ? 'Extrait automatiquement' : 'Déduit — à valider');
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
      fileIndex,
      processIndex,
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

  function parseImportEntries(entries, startFileIndex) {
    const importedFiles = [];
    const processes = [];
    const errors = [];
    let fileIndex = Number.isInteger(startFileIndex) && startFileIndex > 0 ? startFileIndex : 0;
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
        importedFiles.push({
          fileName: entry.fileName,
          size: entry.size || 0,
          content: entry.content,
          fileIndex
        });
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
      nextFileIndex: fileIndex,
      duplicateIds: Array.from(relations.byId.entries()).filter(([, records]) => records.length > 1)
        .map(([id, records]) => ({ id, records }))
    };
    return model;
  }

  function refreshRelationshipRows(records) {
    const relationshipKeys = new Set(['processType', 'reusable', 'parents', 'children']);
    records.forEach(record => {
      const currentRows = Array.isArray(record.rows) ? record.rows : [];
      const derivedRows = makeIdentityRows(record);
      if (!currentRows.length) {
        record.rows = derivedRows;
        return;
      }
      const derivedByKey = new Map(derivedRows.map(row => [row.key, row]));
      record.rows = currentRows.map(row => {
        if (!relationshipKeys.has(row.key)) return row;
        const derived = derivedByKey.get(row.key);
        if (!derived) return row;
        if (row.status !== 'Modifié manuellement') return derived;
        return {
          ...row,
          source: derived.source,
          originalValue: Array.isArray(derived.originalValue)
            ? derived.originalValue.slice()
            : derived.originalValue,
          originalStatus: derived.originalStatus
        };
      });
    });
  }

  function rebuildModelRelations(model, processes, files) {
    const relations = buildRelations(processes);
    refreshRelationshipRows(processes);
    return {
      ...model,
      files,
      processes,
      roots: relations.roots,
      maxDepth: relations.maxDepth,
      duplicateIds: Array.from(relations.byId.entries()).filter(([, records]) => records.length > 1)
        .map(([id, records]) => ({ id, records }))
    };
  }

  function mergeImportModels(existing, added) {
    const processes = existing.processes.concat(added.processes);
    const model = rebuildModelRelations({
      files: [],
      errors: (existing.errors || []).concat(added.errors || []),
      nextFileIndex: Math.max(existing.nextFileIndex || 0, added.nextFileIndex || 0)
    }, processes, existing.files.concat(added.files));
    return model;
  }

  function removeProcessFromModel(model, processKey) {
    const removed = model.processes.find(record => record.key === processKey);
    if (!removed) return { model, removed: null };
    const processes = model.processes.filter(record => record.key !== processKey);
    if (!processes.length) return { model: null, removed };

    const remainingFileIndexes = new Set(processes.map(record => record.fileIndex));
    const files = model.files.filter(file => remainingFileIndexes.has(file.fileIndex));
    return {
      model: rebuildModelRelations(model, processes, files),
      removed
    };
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
    const inputMappings = processes.flatMap(process => recordMappings(process, 'input'));
    const outputMappings = processes.flatMap(process => recordMappings(process, 'output'));
    const inputVariables = uniqueExact(processes.flatMap(process =>
      arrayValue((process.rows.find(row => row.key === 'prerequisites') || {}).value)
    ));
    const outputVariables = uniqueExact(processes.flatMap(process =>
      arrayValue((process.rows.find(row => row.key === 'outputs') || {}).value)
    ));
    const pendingVariables = new Set();
    processes.forEach(process => {
      ['prerequisites', 'outputs'].forEach(key => {
        const row = process.rows.find(item => item.key === key);
        if (!row) return;
        const retainedValues = new Set(arrayValue(row.value));
        uniqueExact(row.candidateValues || []).forEach(value => {
          if (retainedValues.has(value)) {
            pendingVariables.add(`${process.key || process.id}|${key}|${value}`);
          }
        });
      });
    });
    const participants = unique(processes.flatMap(process =>
      (process.rows.find(row => row.key === 'participants') || { value: [] }).value
    ));
    const thirdPartySystems = unique(processes.flatMap(process =>
      (process.rows.find(row => row.key === 'thirdPartySystems') || { value: [] }).value
    ));
    const parents = unique(processes.flatMap(process => process.parents.map(parent => parent.key)));
    const children = unique(processes.flatMap(process => process.children.map(child => child.key)));
    const attributeCount = selectedRecord
      ? selectedRecord.rows.filter(isIdentityFieldIncomplete).length
      : processes.reduce((total, process) => total + process.rows.filter(row =>
        isIdentityFieldIncomplete(row)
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
      inputMappingCount: inputMappings.length,
      distinctInputMappingCount: uniqueExact(inputMappings.map(mapping => mapping.target)).length,
      outputMappingCount: outputMappings.length,
      distinctOutputMappingCount: uniqueExact(outputMappings.map(mapping => mapping.target)).length,
      variableReviewCount: pendingVariables.size,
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

  function recordMappings(record, direction) {
    const key = direction === 'input' ? 'inputMappings' : 'outputMappings';
    const details = record.details || {};
    if (Array.isArray(details[key])) return details[key];
    return (details.activityDetails || []).flatMap(activity => activity[key] || []);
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
    return `<div class="pi-table-wrap"><table class="pi-identity-table"><thead><tr><th>Attribut</th><th>Valeur</th><th>Source de l’information</th><th>Statut</th><th>Action</th></tr></thead><tbody>${record.rows.map((row, index) => `<tr><th scope="row">${escapeHtml(row.label)}</th><td>${renderEditor(row, index)}</td><td class="pi-source">${escapeHtml(row.source)}</td><td data-status-cell="${index}">${renderStatus(row.status)}</td><td><button type="button" class="btn-ghost pi-copy-field" data-copy-field="${index}" aria-label="Copier la valeur du champ ${escapeHtml(row.label)}">Copier</button></td></tr>`).join('')}</tbody></table></div>`;
  }

  function renderErrors(errors) {
    if (!errors.length) return '';
    return `<div class="pi-notice pi-notice--error" role="alert"><strong>Import partiel : ${errors.length} fichier(s) ignoré(s)</strong><ul>${errors.map(error => `<li><strong>${escapeHtml(error.fileName)}</strong> : ${escapeHtml(error.message)}</li>`).join('')}</ul></div>`;
  }

  function processClassification(record) {
    const row = (record.rows || []).find(item => item.key === 'processType');
    const type = String(row && row.value || '').trim().toLocaleLowerCase('fr');
    const confirmed = row && ['Extrait automatiquement', 'Modifié manuellement'].includes(row.status);
    if (confirmed && type === 'processus principal') return { label: 'LP', kind: 'lp' };
    if (confirmed && type === 'sous-processus') return { label: 'SP', kind: 'sp' };
    if (record.isRoot) return { label: 'Racine', kind: 'technical' };
    if (record.parents && record.parents.length) return { label: 'Appelé', kind: 'technical' };
    return { label: 'Rôle indéterminé', kind: 'technical' };
  }

  function hasMeaningfulIdentityValue(row) {
    const values = Array.isArray(row.value) ? row.value : [row.value];
    return values.some(value => {
      const text = String(value == null ? '' : value).trim();
      if (!text) return false;
      return !/^Aucun processus (?:père|fils) identifié(?:\s|$)/i.test(text)
        && !/\((?:fichier non importé|référence ambiguë|expression dynamique)\)/i.test(text);
    });
  }

  function calculateIdentityCompletion(record) {
    const rows = Array.isArray(record && record.rows) ? record.rows : [];
    const filledRows = rows.filter(hasMeaningfulIdentityValue);
    return {
      filled: filledRows.length,
      total: rows.length || ATTRIBUTE_DEFINITIONS.length,
      extracted: rows.filter(row => row.status === 'Extrait automatiquement' && hasMeaningfulIdentityValue(row)).length,
      toValidate: rows.filter(row => row.status === 'Déduit — à valider' && hasMeaningfulIdentityValue(row)).length,
      toComplete: rows.filter(row => row.status !== 'Non applicable'
        && (row.status === 'À compléter' || !hasMeaningfulIdentityValue(row))).length
    };
  }

  function buildProcessHierarchy(model) {
    const records = model && Array.isArray(model.processes) ? model.processes : [];
    const recordKeys = new Set(records.map(record => record.key));
    const roots = (model.roots || []).filter(record => recordKeys.has(record.key));
    const represented = new Set();
    function buildNode(record, branch) {
      represented.add(record.key);
      if (branch.has(record.key)) return { record, cycle: true, children: [] };
      const nextBranch = new Set(branch);
      nextBranch.add(record.key);
      return {
        record,
        cycle: false,
        children: (record.children || []).map(child => buildNode(child, nextBranch))
      };
    }
    const tree = roots.map(record => buildNode(record, new Set()));
    records.forEach(record => {
      if (!represented.has(record.key)) tree.push(buildNode(record, new Set()));
    });
    return tree;
  }

  function getProcessLevel(model, selectedRecord) {
    const queue = (model.roots || []).map(record => ({ record, level: 1 }));
    const visited = new Set();
    while (queue.length) {
      const current = queue.shift();
      if (current.record.key === selectedRecord.key) return current.level;
      if (visited.has(current.record.key)) continue;
      visited.add(current.record.key);
      (current.record.children || []).forEach(child => queue.push({
        record: child,
        level: current.level + 1
      }));
    }
    return 1;
  }

  function renderCompletionBadge(record) {
    const completion = calculateIdentityCompletion(record);
    const title = `${completion.filled} renseignés · ${completion.extracted} extraits automatiquement · ${completion.toValidate} à valider · ${completion.toComplete} à compléter`;
    return `<span class="pi-tree-completion" data-tree-completion="${escapeHtml(record.key)}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${completion.filled}/${completion.total}</span>`;
  }

  function renderProcessTreeNode(node, selectedKey, depth) {
    const record = node.record;
    const hasChildren = node.children.length > 0 && !node.cycle;
    const expanded = hasChildren && state.expandedKeys.has(record.key);
    const classification = processClassification(record);
    const warnings = (record.ambiguousReferences || []).length
      + (record.ambiguousParentReferences || []).length
      + (record.missingReferences || []).length
      + (record.calls || []).filter(call => call.status === 'dynamic').length;
    const warning = warnings
      ? `<span class="pi-tree-warning" title="Référence manquante, ambiguë ou dynamique">!</span>`
      : '';
    const cycle = node.cycle
      ? '<span class="pi-tree-cycle" title="Dépendance circulaire détectée">↻</span>' : '';
    const children = hasChildren
      ? `<ul class="pi-process-tree__children"${expanded ? '' : ' hidden'}>${node.children.map(child => renderProcessTreeNode(child, selectedKey, depth + 1)).join('')}</ul>`
      : '';
    const cycleNotice = node.cycle
      ? '<span class="pi-tree-cycle-note">Boucle vers un processus déjà présent dans cette branche.</span>' : '';
    return `<li class="pi-process-tree__node${node.cycle ? ' is-cycle' : ''}" data-process-node="${escapeHtml(record.key)}">
      <div class="pi-process-tree__row${record.key === selectedKey ? ' is-selected' : ''}" style="--pi-tree-depth:${depth}">
        <button type="button" class="pi-tree-toggle" data-tree-toggle="${escapeHtml(record.key)}" aria-label="${expanded ? 'Réduire' : 'Développer'} ${escapeHtml(record.name)}" aria-expanded="${expanded}"${hasChildren ? '' : ' disabled'}>${hasChildren ? (expanded ? '−' : '+') : '·'}</button>
        <button type="button" class="pi-tree-select" data-tree-select="${escapeHtml(record.key)}" title="${escapeHtml(`${record.name} · ${record.id || 'ID absent'} · ${record.fileName}`)}" aria-current="${record.key === selectedKey ? 'true' : 'false'}">
          <span class="pi-tree-role pi-tree-role--${classification.kind}" data-tree-role="${escapeHtml(record.key)}">${escapeHtml(classification.label)}</span>
          <span class="pi-tree-name">${escapeHtml(record.name)}</span>
          ${record.isShared ? '<span class="pi-tree-shared" title="Appelé par plusieurs processus">Partagé</span>' : ''}
          ${renderCompletionBadge(record)}${warning}${cycle}
        </button>
        <button type="button" class="pi-tree-remove" data-remove-process="${escapeHtml(record.key)}" aria-label="Retirer ${escapeHtml(record.name)} du lot" title="Retirer du lot">×</button>
      </div>${cycleNotice}${children}
    </li>`;
  }

  function renderMissingProcesses(model) {
    const missingIds = uniqueExact(model.processes.flatMap(record =>
      (record.missingReferences || []).map(reference => reference.calledElement)
    ));
    if (!missingIds.length) return '';
    return `<section class="pi-missing-processes" aria-labelledby="piMissingProcessesTitle">
      <h4 id="piMissingProcessesTitle">SP appelés mais non chargés <span>${missingIds.length}</span></h4>
      <ul>${missingIds.map(id => `<li><code>${escapeHtml(id)}</code></li>`).join('')}</ul>
      <button type="button" class="btn-ghost" data-add-bpmn-files>Ajouter des fichiers BPMN</button>
    </section>`;
  }

  function renderProcessWorkspace(model, selectedRecord) {
    const tree = buildProcessHierarchy(model);
    const missingCount = uniqueExact(model.processes.flatMap(record =>
      (record.missingReferences || []).map(reference => reference.calledElement)
    )).length;
    const confirmedMainCount = model.processes.filter(record =>
      processClassification(record).label === 'LP'
    ).length;
    const treeHasCycle = nodes => nodes.some(node => node.cycle || treeHasCycle(node.children));
    const hasCycles = treeHasCycle(tree);
    const selected = selectedRecord || null;
    const file = selected && model.files.find(item => item.fileIndex === selected.fileIndex);
    const level = selected ? getProcessLevel(model, selected) : 0;
    const viewerTitle = selected ? escapeHtml(selected.name) : 'Aucun processus sélectionné';
    const viewerDetails = selected
      ? `<span>ID : ${escapeHtml(selected.id || 'Non renseigné')}</span><span>Fichier : ${escapeHtml(selected.fileName)}</span><span>Niveau : ${level || 'indéterminé'}</span>`
      : '<span>Sélectionnez un processus dans l’arbre pour afficher son diagramme BPMN.</span>';
    const backDisabled = state.navigationHistory.length === 0;
    const globalActive = !selected;
    const warningMessages = [
      model.processes.some(record => (record.ambiguousReferences || []).length || (record.ambiguousParentReferences || []).length)
        ? '<p class="pi-tree-notice pi-tree-notice--warning">Des références ambiguës sont conservées sans sélection automatique.</p>' : '',
      hasCycles
        ? '<p class="pi-tree-notice pi-tree-notice--warning">Une ou plusieurs dépendances circulaires ont été détectées; leur parcours est interrompu dans l’arbre.</p>' : ''
    ].join('');
    return `<section class="pi-process-workspace" aria-label="Navigation et visualisation des processus">
      <section class="pi-viewer-panel" aria-label="Diagramme BPMN du processus sélectionné">
        <header class="pi-viewer-header">
          <div class="pi-viewer-heading"><h3>${viewerTitle}</h3>${viewerDetails}</div>
          <div class="pi-viewer-controls" role="toolbar" aria-label="Contrôles du diagramme">
            <button type="button" class="btn-ghost" data-viewer-back${backDisabled ? ' disabled' : ''} title="Retour au processus précédent">Retour</button>
            <button type="button" class="btn-ghost" data-viewer-zoom="out" aria-label="Zoom arrière" title="Zoom arrière">−</button>
            <button type="button" class="btn-ghost" data-viewer-zoom="in" aria-label="Zoom avant" title="Zoom avant">+</button>
            <button type="button" class="btn-ghost" data-viewer-zoom="fit" title="Ajuster à la zone">Ajuster</button>
            <button type="button" class="btn-ghost" data-viewer-zoom="reset" title="Réinitialiser le zoom">100 %</button>
            <button type="button" class="btn-ghost" data-viewer-fullscreen title="Plein écran">Plein écran</button>
          </div>
        </header>
        <div class="pi-viewer-surface" id="piViewerSurface">
          <div class="pi-viewer-canvas" id="piViewerCanvas"></div>
          <div class="pi-viewer-placeholder${globalActive ? '' : ' is-hidden'}" data-viewer-placeholder role="status">
            ${globalActive ? 'Sélectionnez un processus dans l’arbre pour afficher son diagramme.' : ''}
          </div>
        </div>
      </section>
      <aside class="pi-process-tree-panel" aria-label="Arbre des processus">
        <header class="pi-tree-header"><div><h3>Processus</h3><span>${model.processes.length} processus importé(s)</span></div></header>
        <div class="pi-tree-stats">
          <div><strong data-tree-stat="confirmedMainCount">${confirmedMainCount}</strong><span>LP confirmés</span></div>
          <div><strong data-tree-stat="rootCount">${model.roots.length}</strong><span>Racines détectées</span></div>
          <div><strong data-tree-stat="missingCount">${missingCount}</strong><span>Appels non chargés</span></div>
        </div>
        <div class="pi-tree-actions">
          <button type="button" class="btn-ghost" data-tree-expand-all>Tout développer</button>
          <button type="button" class="btn-ghost" data-tree-collapse-all>Tout réduire</button>
        </div>
        ${warningMessages}
        <nav class="pi-process-tree-nav" aria-label="Processus importés">
          <button type="button" class="pi-tree-global${globalActive ? ' is-selected' : ''}" data-tree-select="__all__" aria-current="${globalActive ? 'true' : 'false'}">Vue globale du lot</button>
          <ul class="pi-process-tree">${tree.map(node => renderProcessTreeNode(node, selectedRecord ? selectedRecord.key : '__all__', 0)).join('')}</ul>
        </nav>
        ${renderMissingProcesses(model)}
      </aside>
    </section>`;
  }

  function setViewerMessage(message) {
    const placeholder = state.viewerContainer
      && state.viewerContainer.parentNode
      && state.viewerContainer.parentNode.querySelector('[data-viewer-placeholder]');
    if (!placeholder) return;
    placeholder.textContent = message;
    placeholder.classList.remove('is-hidden');
  }

  function hideViewerMessage() {
    const placeholder = state.viewerContainer
      && state.viewerContainer.parentNode
      && state.viewerContainer.parentNode.querySelector('[data-viewer-placeholder]');
    if (placeholder) placeholder.classList.add('is-hidden');
  }

  function destroyIdentityViewer() {
    state.viewerRequest++;
    state.viewerProcessKey = null;
    state.viewerFailedKey = null;
    state.viewerContainer = null;
    if (state.viewerResizeObserver) {
      state.viewerResizeObserver.disconnect();
      state.viewerResizeObserver = null;
    }
    if (state.viewerResizeFallback && typeof root.removeEventListener === 'function') {
      root.removeEventListener('resize', state.viewerResizeFallback);
      state.viewerResizeFallback = null;
    }
    if (!state.viewer) return;
    try {
      state.viewer.destroy();
    } catch (error) {
      console.warn('[ProcessIdentity] Échec du nettoyage du viewer BPMN.', error.message || String(error));
    }
    state.viewer = null;
  }

  function observeViewerResize(viewer) {
    const resizeCanvas = () => {
      if (state.viewer !== viewer) return;
      try {
        viewer.get('canvas').resized();
      } catch (error) {
        console.warn('[ProcessIdentity] Impossible de redimensionner le viewer BPMN.', error.message || String(error));
      }
    };
    if (typeof root.ResizeObserver === 'function') {
      state.viewerResizeObserver = new root.ResizeObserver(resizeCanvas);
      state.viewerResizeObserver.observe(state.viewerContainer);
    } else if (typeof root.addEventListener === 'function') {
      state.viewerResizeFallback = resizeCanvas;
      root.addEventListener('resize', resizeCanvas);
    }
  }

  function findDiagramId(xml, record) {
    if (typeof DOMParser !== 'function') throw new Error('Analyseur XML indisponible pour le diagramme.');
    const xmlDoc = new DOMParser().parseFromString(xml, 'application/xml');
    const parserError = xmlDoc.getElementsByTagName('parsererror')[0];
    if (parserError) throw new Error('Le XML BPMN du diagramme est invalide.');
    const diagrams = descendants(xmlDoc.documentElement)
      .filter(node => localName(node) === 'bpmndiagram');
    if (!diagrams.length) throw new Error('Aucun diagramme BPMN DI n’est défini dans ce fichier.');

    const diagramPlane = diagram => descendants(diagram)
      .find(node => localName(node) === 'bpmnplane');
    const matching = diagrams.filter(diagram => {
      const plane = diagramPlane(diagram);
      return plane && getAttr(plane, 'bpmnElement') === record.id;
    });
    if (matching.length === 1) return getAttr(matching[0], 'id') || null;
    if (matching.length > 1) throw new Error('Plusieurs diagrammes BPMN DI correspondent à ce processus.');

    const processRef = new Set(
      descendants(xmlDoc.documentElement)
        .filter(node => localName(node) === 'participant'
          && getAttr(node, 'processRef') === record.id)
        .map(participant => {
          let parent = participant.parentNode;
          while (parent && localName(parent) !== 'collaboration') parent = parent.parentNode;
          return parent && getAttr(parent, 'id');
        })
        .filter(Boolean)
    );
    const collaborationMatches = diagrams.filter(diagram => {
      const plane = diagramPlane(diagram);
      return plane && processRef.has(getAttr(plane, 'bpmnElement'));
    });
    if (collaborationMatches.length === 1) return getAttr(collaborationMatches[0], 'id') || null;
    if (diagrams.length === 1) return getAttr(diagrams[0], 'id') || null;
    throw new Error('Aucun diagramme BPMN DI unique n’est associé à ce processus.');
  }

  function navigateToCalledProcess(call, caller) {
    if (!call) return;
    if (call.status === 'resolved' && call.target) {
      (function expandAncestors(record, visited) {
        if (!record || visited.has(record.key)) return;
        visited.add(record.key);
        (record.parents || []).forEach(parent => {
          state.expandedKeys.add(parent.key);
          expandAncestors(parent, visited);
        });
      })(call.target, new Set());
      selectProcess(call.target.key, true);
      return;
    }
    if (call.status === 'missing') {
      showMessage(`Le processus « ${call.calledElement} » n’est pas chargé. Ajoutez son fichier BPMN pour l’afficher.`, 'info');
      return;
    }
    if (call.status === 'ambiguous') {
      showMessage(`La référence « ${call.calledElement} » correspond à plusieurs processus importés; aucun n’a été sélectionné.`, 'error');
      return;
    }
    if (call.status === 'dynamic') {
      showMessage(`La référence « ${call.calledElement} » est dynamique et ne peut pas être résolue automatiquement.`, 'info');
      return;
    }
    if (caller) showMessage('Cette Call Activity ne référence pas de processus résolu.', 'info');
  }

  function bindViewerCallNavigation(viewer) {
    const eventBus = viewer.get('eventBus');
    eventBus.on('element.dblclick', event => {
      const businessObject = event && event.element && event.element.businessObject;
      if (!businessObject || localName({ localName: businessObject.$type }) !== 'callactivity') return;
      const current = selectedRecord();
      if (!current) return;
      const call = current.calls.find(item =>
        (item.activityId && item.activityId === businessObject.id)
        || (item.calledElement && item.calledElement === businessObject.calledElement)
      );
      navigateToCalledProcess(call, current);
    });
  }

  function loadSelectedProcessDiagram(record) {
    const request = ++state.viewerRequest;
    if (!record) {
      state.viewerProcessKey = null;
      state.viewerFailedKey = null;
      state.viewerQueue = state.viewerQueue.catch(() => {}).then(() => {
        if (request !== state.viewerRequest) return;
        if (state.viewer) {
          try {
            state.viewer.clear();
          } catch (error) {
            console.warn('[ProcessIdentity] Impossible de vider le viewer BPMN.', error.message || String(error));
          }
        }
        setViewerMessage('Sélectionnez un processus dans l’arbre pour afficher son diagramme.');
      });
      return;
    }
    if (!state.viewerContainer) return;
    if (state.viewer && state.viewerProcessKey === record.key) {
      hideViewerMessage();
      return;
    }
    if (state.viewerFailedKey === record.key) return;
    const file = state.model && state.model.files.find(item => item.fileIndex === record.fileIndex);
    if (!file || !file.content) {
      state.viewerFailedKey = record.key;
      setViewerMessage('Le XML du fichier BPMN n’est plus disponible en mémoire.');
      return;
    }
    const ViewerCtor = typeof root.pmgCamundaGetViewerCtor === 'function'
      ? root.pmgCamundaGetViewerCtor()
      : null;
    if (!ViewerCtor) {
      state.viewerFailedKey = record.key;
      setViewerMessage('Le visualiseur BPMN du module PMG est indisponible.');
      return;
    }
    state.viewerFailedKey = null;
    setViewerMessage('Chargement du diagramme BPMN…');
    state.viewerQueue = state.viewerQueue.catch(() => {}).then(async () => {
      if (request !== state.viewerRequest || !state.viewerContainer) return;
      try {
        const diagramId = findDiagramId(file.content, record);
        if (!state.viewer) {
          state.viewer = new ViewerCtor({ container: state.viewerContainer });
          observeViewerResize(state.viewer);
          bindViewerCallNavigation(state.viewer);
        }
        await state.viewer.importXML(file.content, diagramId || undefined);
        if (request !== state.viewerRequest) return;
        state.viewerProcessKey = record.key;
        state.viewerFailedKey = null;
        state.viewer.get('canvas').zoom('fit-viewport');
        hideViewerMessage();
      } catch (error) {
        if (request !== state.viewerRequest) return;
        state.viewerProcessKey = null;
        state.viewerFailedKey = record.key;
        try {
          if (state.viewer) state.viewer.clear();
        } catch (clearError) {
          console.warn('[ProcessIdentity] Nettoyage du diagramme en erreur impossible.', clearError.message || String(clearError));
        }
        setViewerMessage(`Diagramme indisponible : ${error.message || String(error)}`);
        console.warn(`[ProcessIdentity] Échec d’affichage BPMN pour ${record.fileName}.`, error.message || String(error));
      }
    });
  }

  function selectProcess(processKey, rememberCurrent) {
    if (!state.model || (processKey !== '__all__'
      && !state.model.processes.some(record => record.key === processKey))) return;
    if (state.viewerFailedKey === processKey) state.viewerFailedKey = null;
    if (rememberCurrent !== false && state.selectedKey !== processKey && state.selectedKey !== '__all__') {
      state.navigationHistory.push(state.selectedKey);
    }
    state.selectedKey = processKey;
    renderResults();
    if (processKey !== '__all__') {
      const selectedNode = document.querySelector(`[data-process-node="${processKey}"]`);
      if (selectedNode && typeof selectedNode.scrollIntoView === 'function') {
        selectedNode.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function renderResults() {
    const host = document.getElementById('processIdentityResults');
    if (!host) return;
    if (!state.model) {
      destroyIdentityViewer();
      host.innerHTML = `${renderErrors(state.errors)}<div class="pi-empty-state"><strong>Aucun processus chargé</strong><span>Importez un ou plusieurs fichiers BPMN pour générer les fiches d’identité.</span></div>`;
      return;
    }
    const model = state.model;
    if (!model.processes.some(record => record.key === state.selectedKey)) state.selectedKey = '__all__';
    const selectedRecord = state.selectedKey === '__all__' ? null : model.processes.find(record => record.key === state.selectedKey);
    const metric = computeMetrics(model, selectedRecord);
    const files = model.files.map(file => `<li>${escapeHtml(file.fileName)} <span>${(file.size / (1024 * 1024)).toFixed(2)} Mo</span></li>`).join('');
    const metrics = [
      renderMetric('Fichiers BPMN importés', metric.fileCount, '', 'fileCount'),
      renderMetric('Prérequis retenus pour la fiche', metric.inputCount, '', 'inputCount'),
      renderMetric('Paramètres de sortie retenus', metric.outputCount, '', 'outputCount'),
      renderMetric('Attributs à compléter / valider', metric.incompleteCount, '', 'incompleteCount')
    ].join('');
    const fileWarnings = model.duplicateIds.length
      ? `<div class="pi-notice pi-notice--warning"><strong>IDs de processus dupliqués entre fichiers</strong><ul>${model.duplicateIds.map(item => `<li><code>${escapeHtml(item.id)}</code> : ${item.records.map(record => escapeHtml(record.fileName)).join(', ')}. Les références à cet ID sont marquées ambiguës.</li>`).join('')}</ul></div>`
      : '';
    const identity = selectedRecord
      ? `<div class="pi-section-heading"><div><h3>Fiche d’identité Confluence</h3><p>Les propositions déduites restent à valider. Les modifications sont conservées en mémoire pour chaque processus.</p></div><div class="pi-actions"><button type="button" class="btn-ghost" id="processIdentityCopy">Copier la fiche</button><button type="button" class="btn-ghost pi-process-remove" data-remove-process="${escapeHtml(selectedRecord.key)}">Retirer ce processus</button><button type="button" class="btn-primary" id="processIdentityExport"><span aria-hidden="true">↓</span> Exporter la fiche</button></div></div>${renderRows(selectedRecord)}`
      : `<div class="pi-global-note"><div><strong>Vue globale du lot</strong><span>La synthèse et l’export du lot restent disponibles. Sélectionnez un processus dans l’arbre pour afficher et modifier sa fiche Confluence.</span></div><button type="button" class="btn-primary" id="processIdentityExport"><span aria-hidden="true">↓</span> Exporter la fiche</button></div>`;
    const existingViewerContainer = state.viewerContainer
      || host.querySelector('#piViewerCanvas');
    if (existingViewerContainer && existingViewerContainer.parentNode) {
      existingViewerContainer.parentNode.removeChild(existingViewerContainer);
    }
    host.innerHTML = `${renderErrors(state.errors)}${fileWarnings}
      <section class="pi-loaded-files pi-loaded-files--compact">
        <strong>${model.files.length} fichier(s) BPMN chargé(s)</strong>
        <details class="pi-loaded-files__details"><summary>Consulter les fichiers</summary><ul>${files}</ul></details>
        <button type="button" class="btn-ghost" data-add-bpmn-files>Ajouter des fichiers BPMN</button>
      </section>
      ${renderProcessWorkspace(model, selectedRecord)}
      <section class="pi-dashboard"><h3>Synthèse ${selectedRecord ? 'du processus sélectionné' : 'du lot importé'}</h3><div class="pi-kpi-grid">${metrics}</div></section>
      ${identity}${renderExportModal()}`;
    const nextViewerContainer = host.querySelector('#piViewerCanvas');
    if (existingViewerContainer && nextViewerContainer) {
      nextViewerContainer.replaceWith(existingViewerContainer);
      state.viewerContainer = existingViewerContainer;
      if (state.viewer && state.viewer.get) {
        try {
          state.viewer.get('canvas').resized();
        } catch (error) {
          console.warn('[ProcessIdentity] Impossible de redimensionner le viewer BPMN.', error.message || String(error));
        }
      }
    } else {
      state.viewerContainer = nextViewerContainer || null;
    }
    bindResultEvents(host);
    loadSelectedProcessDiagram(selectedRecord);
  }

  function selectedRecord() {
    if (!state.model || state.selectedKey === '__all__') return null;
    return state.model.processes.find(record => record.key === state.selectedKey) || null;
  }

  function renderExportModal() {
    return `<dialog class="pi-export-dialog" id="processIdentityExportDialog" aria-labelledby="processIdentityExportTitle">
      <div class="pi-export-dialog__header">
        <h2 id="processIdentityExportTitle">Exporter la fiche d'identité</h2>
        <button type="button" class="pi-export-close" data-export-close aria-label="Fermer">×</button>
      </div>
      <p>Veuillez sélectionner un format d'exportation.</p>
      <fieldset class="pi-export-options" aria-label="Format d'exportation">
        <label><input type="radio" name="processIdentityExportFormat" value="docx" checked> Word (.docx)</label>
        <label><input type="radio" name="processIdentityExportFormat" value="html"> HTML (.html)</label>
      </fieldset>
      <p class="pi-export-message" data-export-message role="alert" aria-live="assertive" hidden></p>
      <div class="pi-export-dialog__actions">
        <button type="button" class="btn-ghost" data-export-close>Annuler</button>
        <button type="button" class="btn-primary" data-export-submit>Exporter</button>
      </div>
    </dialog>`;
  }

  function updateRowStatus(host, rowIndex) {
    const record = selectedRecord();
    if (!record) return;
    const cell = host.querySelector(`[data-status-cell="${rowIndex}"]`);
    if (cell) cell.innerHTML = renderStatus(record.rows[rowIndex].status);
    host.querySelectorAll('[data-tree-completion]').forEach(badge => {
      if (badge.dataset.treeCompletion === record.key) badge.outerHTML = renderCompletionBadge(record);
    });
    const classification = processClassification(record);
    host.querySelectorAll('[data-tree-role]').forEach(role => {
      if (role.dataset.treeRole !== record.key) return;
      role.className = `pi-tree-role pi-tree-role--${classification.kind}`;
      role.textContent = classification.label;
    });
    const confirmedMainCount = state.model.processes.filter(item =>
      processClassification(item).label === 'LP'
    ).length;
    const mainCount = host.querySelector('[data-tree-stat="confirmedMainCount"]');
    if (mainCount) mainCount.textContent = String(confirmedMainCount);
    const metrics = computeMetrics(state.model, record);
    Object.entries(metrics).forEach(([key, value]) => {
      const metric = host.querySelector(`[data-pi-metric="${key}"]`);
      if (metric) metric.textContent = String(value);
    });
  }

  function bindResultEvents(host) {
    host.querySelectorAll('[data-add-bpmn-files]').forEach(addFilesButton =>
      addFilesButton.addEventListener('click', () => {
      if (state.busy || state.exportBusy) return;
      const input = document.getElementById('processIdentityFileInput');
      if (input) input.click();
      })
    );
    host.querySelectorAll('[data-tree-select]').forEach(button =>
      button.addEventListener('click', () => selectProcess(button.dataset.treeSelect))
    );
    host.querySelectorAll('[data-tree-toggle]').forEach(button =>
      button.addEventListener('click', () => {
        const key = button.dataset.treeToggle;
        if (state.expandedKeys.has(key)) state.expandedKeys.delete(key);
        else state.expandedKeys.add(key);
        renderResults();
      })
    );
    const expandAll = host.querySelector('[data-tree-expand-all]');
    if (expandAll) expandAll.addEventListener('click', () => {
      state.model.processes.forEach(record => {
        if (record.children && record.children.length) state.expandedKeys.add(record.key);
      });
      renderResults();
    });
    const collapseAll = host.querySelector('[data-tree-collapse-all]');
    if (collapseAll) collapseAll.addEventListener('click', () => {
      state.expandedKeys.clear();
      renderResults();
    });
    const backButton = host.querySelector('[data-viewer-back]');
    if (backButton) backButton.addEventListener('click', () => {
      while (state.navigationHistory.length) {
        const previousKey = state.navigationHistory.pop();
        if (state.model.processes.some(record => record.key === previousKey)) {
          selectProcess(previousKey, false);
          return;
        }
      }
    });
    host.querySelectorAll('[data-viewer-zoom]').forEach(button =>
      button.addEventListener('click', () => {
        if (!state.viewer) return;
        const canvas = state.viewer.get('canvas');
        const action = button.dataset.viewerZoom;
        if (action === 'in') canvas.zoom(canvas.zoom() * 1.25);
        else if (action === 'out') canvas.zoom(canvas.zoom() * 0.8);
        else if (action === 'fit') canvas.zoom('fit-viewport');
        else if (action === 'reset') canvas.zoom(1);
      })
    );
    const fullscreenButton = host.querySelector('[data-viewer-fullscreen]');
    if (fullscreenButton) fullscreenButton.addEventListener('click', async () => {
      const surface = host.querySelector('#piViewerSurface');
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (surface && typeof surface.requestFullscreen === 'function') await surface.requestFullscreen();
      } catch (error) {
        showMessage(`Plein écran indisponible : ${error.message || String(error)}`, 'error');
      }
    });
    host.querySelectorAll('[data-remove-process]').forEach(button => button.addEventListener('click', () => {
      if (state.busy || state.exportBusy || !state.model) return;
      const processKey = button.dataset.removeProcess;
      const record = state.model.processes.find(item => item.key === processKey);
      if (!record || typeof root.confirm !== 'function') return;
      if (!root.confirm(`Retirer « ${record.name} » du lot ? Ses modifications manuelles seront perdues.`)) return;
      removeProcess(processKey);
    }));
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
    host.querySelectorAll('[data-copy-field]').forEach(button => button.addEventListener('click', () => {
      copyIdentityField(Number(button.dataset.copyField));
    }));
    const copyButton = host.querySelector('#processIdentityCopy');
    if (copyButton) copyButton.addEventListener('click', copyIdentitySheet);
    const exportButton = host.querySelector('#processIdentityExport');
    if (exportButton) exportButton.addEventListener('click', () => openExportModal(host));
    const exportDialog = host.querySelector('#processIdentityExportDialog');
    if (exportDialog) {
      exportDialog.querySelectorAll('[data-export-close]').forEach(button =>
        button.addEventListener('click', () => closeExportModal(exportDialog))
      );
      exportDialog.addEventListener('click', event => {
        if (event.target === exportDialog) closeExportModal(exportDialog);
      });
      const submit = exportDialog.querySelector('[data-export-submit]');
      if (submit) submit.addEventListener('click', () => {
        const selected = exportDialog.querySelector('input[name="processIdentityExportFormat"]:checked');
        if (selected) {
          clearExportError(exportDialog);
          exportIdentity(selected.value, host, exportDialog);
        } else {
          showExportError(exportDialog, 'Veuillez sélectionner un format d’exportation.');
        }
      });
    }
  }

  function openExportModal(host) {
    const exportDialog = host.querySelector('#processIdentityExportDialog');
    if (!exportDialog || exportDialog.open || state.exportBusy) return;
    const wordOption = exportDialog.querySelector('input[name="processIdentityExportFormat"][value="docx"]');
    if (wordOption) wordOption.checked = true;
    exportDialog.showModal();
  }

  function closeExportModal(exportDialog) {
    if (exportDialog && exportDialog.open && !state.exportBusy) exportDialog.close();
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
      const status = row.status === 'Déduit — à valider' || row.status === 'Modifié manuellement'
        ? ` [${row.status}]` : '';
      return `${row.label}\t${value}${status}`;
    }).join('\n');
  }

  function identityFieldText(row) {
    return displayValue(row.value);
  }

  async function copyTextToClipboard(text) {
    let clipboardError;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return;
      }
      clipboardError = new Error('Clipboard API indisponible.');
    } catch (error) {
      clipboardError = error;
    }

    const helper = document.createElement('textarea');
    helper.value = text;
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    let copied = false;
    try {
      helper.select();
      copied = document.execCommand('copy');
    } finally {
      helper.remove();
    }
    if (!copied) {
      throw new Error(`Copie de secours impossible${clipboardError ? ` : ${clipboardError.message || clipboardError}` : '.'}`);
    }
  }

  async function copyIdentityField(rowIndex) {
    const record = selectedRecord();
    const row = record && record.rows[rowIndex];
    if (!row) return;
    try {
      await copyTextToClipboard(identityFieldText(row));
      showMessage(`Champ « ${row.label} » copié dans le presse-papiers.`, 'success');
    } catch (error) {
      showMessage(`Copie impossible : ${error.message || error}`, 'error');
    }
  }

  async function copyIdentitySheet() {
    const record = selectedRecord();
    if (!record) return;
    const text = identityText(record);
    try {
      await copyTextToClipboard(text);
      showMessage('Fiche copiée dans le presse-papiers.', 'success');
    } catch (error) {
      showMessage(`Copie impossible : ${error.message || error}`, 'error');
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

  function wordDiagramParagraph(image, drawingId) {
    const scale = Math.min(6120000 / image.width, 4572000 / image.height);
    const cx = Math.round(image.width * scale);
    const cy = Math.round(image.height * scale);
    const id = drawingId || image.index;
    return `<w:p><w:pPr><w:spacing w:after="40"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Diagramme ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${xmlEscape(image.mediaName)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${xmlEscape(image.relationshipId)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  }

  function wordDiagramCaption(fileName) {
    return `<w:p><w:pPr><w:spacing w:after="40"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="808080"/></w:rPr><w:t xml:space="preserve">${xmlEscape(`Diagramme — ${fileName}`)}</w:t></w:r></w:p>`;
  }

  function buildWordDocument(record, rows, diagramsByDocument, drawingId) {
    const rowsData = [['Attribut', 'Valeur']];
    (rows || record.rows).forEach(row => {
      const value = displayValue(row.value).trim() || 'À compléter';
      const markedValue = row.status === 'Déduit — à valider'
        ? `${value}\n[Déduit — à valider]`
        : row.status === 'Modifié manuellement' ? `${value}\n[Modifié manuellement]` : value;
      rowsData.push([row.label, redactInlineSecrets(markedValue)]);
    });
    const sourceDocument = record.processEl && record.processEl.ownerDocument;
    const diagram = diagramsByDocument && sourceDocument
      ? diagramsByDocument.get(sourceDocument)
      : null;
    const diagramContent = diagram
      ? `${wordDiagramParagraph(diagram, drawingId)}${wordDiagramCaption(record.fileName)}`
      : '';
    const namespaces = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${namespaces}><w:body>${wordParagraph('Fiche d’identité du processus', 'Title')}${wordParagraph(`Nom : ${record.name}`)}${diagramContent}${wordParagraph(`Identifiant technique : ${record.id || 'Non renseigné'}`)}${wordParagraph(`Fichier source : ${record.fileName}`)}${wordParagraph(`Version métier : ${record.versionTag || 'Non renseignée'}`)}${wordParagraph(`Plateforme : ${record.platform || 'Non renseignée'}`)}${wordParagraph(`Exporteur BPMN : ${[record.exporter, record.details.rootAttributes.exporterVersion].filter(Boolean).join(' ') || 'Non renseigné'}`)}${wordParagraph(`Exécutable : ${record.isExecutable ? 'Oui' : 'Non / non déclaré'}`)}${wordParagraph(`Rôle dans le lot : ${record.isShared ? 'Processus partagé' : record.parents.length ? 'Processus appelé dans le lot' : record.isRoot ? 'Racine détectée dans le lot' : 'Rôle indéterminé'}`)}${wordParagraph('Attributs Confluence', 'Heading1')}${wordTable(rowsData)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
    return xml;
  }

  function buildWordDocumentForRecords(records, diagramsByDocument) {
    if (!Array.isArray(records) || !records.length) {
      throw new Error('Aucun processus à exporter.');
    }
    if (records.length === 1) {
      return buildWordDocument(records[0], records[0].rows, diagramsByDocument, 1);
    }
    const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    const bodyParts = records.map((record, index) => {
      const documentXml = buildWordDocument(record, record.rows, diagramsByDocument, index + 1);
      const bodyStart = documentXml.indexOf('<w:body>') + '<w:body>'.length;
      const sectionStart = documentXml.lastIndexOf('<w:sectPr>');
      if (bodyStart < '<w:body>'.length || sectionStart < bodyStart) {
        throw new Error('Structure Word invalide pour un processus.');
      }
      return documentXml.slice(bodyStart, sectionStart);
    });
    const sectionProperties = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>';
    const namespaces = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${namespaces}><w:body>${bodyParts.join(pageBreak)}${sectionProperties}</w:body></w:document>`;
  }

  function safeExportFileName(value) {
    const baseName = String(value || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/[. ]+$/g, '')
      .trim();
    const normalized = baseName || 'Processus';
    return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(normalized)
      ? `_${normalized}`
      : normalized;
  }

  function exportFileName(records, extension) {
    if (!Array.isArray(records) || !records.length
      || !['docx', 'html'].includes(extension)) {
      throw new Error('Nom de fichier d’export invalide.');
    }
    if (records.length > 1) return `Fiches_Identite_Processus.${extension}`;
    return `Fiche_Identite_${safeExportFileName(records[0].name || records[0].id)}.${extension}`;
  }

  function exportStatus(row) {
    return row.status === 'Déduit — à valider' || row.status === 'Modifié manuellement'
      ? `<small class="pi-export-status">${escapeHtml(row.status)}</small>`
      : '';
  }

  function exportTagClass(row, value) {
    if (row.key === 'processType') {
      return value === 'Processus Principal' ? 'pi-export-tag--process-main' : 'pi-export-tag--process-sub';
    }
    if (row.key === 'reusable') {
      return value === 'Réutilisable' ? 'pi-export-tag--reusable' : 'pi-export-tag--not-reusable';
    }
    const classes = {
      owner: 'pi-export-tag--owner',
      prerequisites: 'pi-export-tag--inputs',
      outputs: 'pi-export-tag--outputs',
      participants: 'pi-export-tag--participants',
      parents: 'pi-export-tag--relations',
      children: 'pi-export-tag--relations',
      thirdPartySystems: 'pi-export-tag--systems'
    };
    return classes[row.key] || 'pi-export-tag--default';
  }

  function renderHtmlExportCell(row) {
    const status = exportStatus(row);
    if (row.key === 'productionDiagram') {
      const value = redactInlineSecrets(displayValue(row.value)).trim();
      const content = value && isSafeProductionUrl(value)
        ? `<a href="${escapeHtml(value)}" target="_blank" rel="noopener noreferrer">${escapeHtml(value)}</a>`
        : escapeHtml(value || 'À compléter');
      return `<div class="pi-export-value">${content}</div>${status}`;
    }
    if (row.kind === 'tags' || row.kind === 'select') {
      const values = (row.kind === 'tags' ? arrayValue(row.value) : [String(row.value || '')])
        .map(value => redactInlineSecrets(value))
        .filter(Boolean);
      const content = values.length
        ? `<div class="pi-export-tags">${values.map(value =>
          `<span class="pi-export-tag ${exportTagClass(row, value)}">${escapeHtml(value)}</span>`
        ).join('')}</div>`
        : '<span class="pi-export-empty">À compléter</span>';
      return `${content}${status}`;
    }
    const value = redactInlineSecrets(displayValue(row.value));
    return `<div class="pi-export-value">${escapeHtml(value || 'À compléter')}</div>${status}`;
  }

  function generateIdentityHtml(records, exportedAt) {
    if (!Array.isArray(records) || !records.length) {
      throw new Error('Aucun processus à exporter en HTML.');
    }
    const headers = ATTRIBUTE_DEFINITIONS.map(definition =>
      `<th scope="col" data-attribute="${escapeHtml(definition.key)}">${escapeHtml(definition.label)}</th>`
    ).join('');
    const body = records.map(record => `<tr>${ATTRIBUTE_DEFINITIONS.map(definition => {
      const row = record.rows.find(item => item.key === definition.key)
        || { key: definition.key, label: definition.label, kind: definition.kind, value: '', status: '' };
      return `<td data-attribute="${escapeHtml(definition.key)}">${renderHtmlExportCell(row)}</td>`;
    }).join('')}</tr>`).join('');
    return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Liste des processus en production</title>
  <style>
    :root { color-scheme: light; font-family: Arial, Helvetica, sans-serif; color: #263445; background: #fff; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: #fff; }
    h1 { margin: 0 0 8px; color: #1f3b5b; font-size: 24px; }
    .pi-export-date { margin: 0 0 18px; color: #64748b; font-size: 12px; }
    .pi-export-table-scroll { max-height: calc(100vh - 100px); overflow: auto; border: 1px solid #d5dce5; }
    table { width: max-content; min-width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: 12px; }
    th, td { min-width: 145px; max-width: 280px; padding: 10px; border-right: 1px solid #d5dce5; border-bottom: 1px solid #d5dce5; text-align: left; vertical-align: top; }
    thead th { position: sticky; z-index: 1; top: 0; color: #344256; background: #edf0f3; font-weight: 700; }
    tbody td { background: #fff; white-space: pre-wrap; overflow-wrap: break-word; }
    th:nth-child(5), th:nth-child(7), td:nth-child(5), td:nth-child(7) { min-width: 250px; max-width: 340px; }
    th:nth-child(8), th:nth-child(9), td:nth-child(8), td:nth-child(9) { min-width: 280px; max-width: 360px; }
    th:nth-child(6), th:nth-child(10), th:nth-child(11), th:nth-child(12), th:nth-child(13),
    td:nth-child(6), td:nth-child(10), td:nth-child(11), td:nth-child(12), td:nth-child(13) { min-width: 190px; }
    .pi-export-tags { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 5px; }
    .pi-export-tag { display: inline-block; max-width: 100%; padding: 4px 7px; border: 1px solid transparent; border-radius: 4px; font-size: 11px; font-weight: 700; line-height: 1.3; white-space: normal; word-break: normal; overflow-wrap: normal; }
    .pi-export-tag--default { color: #334155; background: #f1f5f9; border-color: #cbd5e1; }
    .pi-export-tag--process-main, .pi-export-tag--reusable, .pi-export-tag--outputs { color: #166534; background: #dcfce7; border-color: #86efac; }
    .pi-export-tag--process-sub { color: #5b21b6; background: #ede9fe; border-color: #c4b5fd; }
    .pi-export-tag--not-reusable { color: #991b1b; background: #fee2e2; border-color: #fca5a5; }
    .pi-export-tag--owner { color: #9a3412; background: #ffedd5; border-color: #fdba74; }
    .pi-export-tag--inputs { color: #1e3a8a; background: #dbeafe; border-color: #93c5fd; }
    .pi-export-tag--participants { color: #6b21a8; background: #f3e8ff; border-color: #d8b4fe; }
    .pi-export-tag--relations { color: #854d0e; background: #fef3c7; border-color: #fcd34d; }
    .pi-export-tag--systems { color: #155e75; background: #cffafe; border-color: #67e8f9; }
    .pi-export-status { display: block; margin-top: 6px; color: #64748b; font-size: 10px; }
    .pi-export-empty { color: #94a3b8; font-style: italic; }
    .pi-export-value { white-space: pre-wrap; overflow-wrap: break-word; }
    a { color: #1769aa; }
    @media print { .pi-export-table-scroll { max-height: none; overflow: visible; } thead { display: table-header-group; } }
  </style>
</head>
<body>
  <main>
    <h1>Liste des processus en production</h1>
    <p class="pi-export-date">Exporté le ${escapeHtml(exportedAt || new Date().toLocaleString('fr-FR'))}</p>
    <div class="pi-export-table-scroll">
      <table>
        <thead><tr>${headers}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  </main>
</body>
</html>`;
  }

  function getExportData() {
    if (!state.model || !state.model.processes.length) return { records: [], model: null };
    const records = state.selectedKey === '__all__'
      ? state.model.processes
      : [selectedRecord()].filter(Boolean);
    return { records, model: state.model };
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

  function createDocxArchive(documentXml, images) {
    const encoder = new TextEncoder();
    const diagramImages = Array.isArray(images) ? images : [];
    const imageContentType = diagramImages.length
      ? '<Default Extension="png" ContentType="image/png"/>'
      : '';
    const imageRelationships = diagramImages.map(image =>
      `<Relationship Id="${xmlEscape(image.relationshipId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${xmlEscape(image.mediaName)}"/>`
    ).join('');
    const entries = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageContentType}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/document.xml', documentXml],
      ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${imageRelationships}</Relationships>`],
      ['word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style></w:styles>']
    ].concat(diagramImages.map(image => [`word/media/${image.mediaName}`, image.png]));
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    entries.forEach(([fileName, content]) => {
      const name = encoder.encode(fileName);
      const data = typeof content === 'string' ? encoder.encode(content) : content;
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

  function downloadExport(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getSvgImageDimensions(svgText) {
    const svgDocument = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const svgRoot = svgDocument.documentElement;
    if (!svgRoot || svgRoot.localName !== 'svg' || svgDocument.getElementsByTagName('parsererror').length) {
      throw new Error('Le SVG du diagramme est invalide.');
    }

    const viewBox = String(svgRoot.getAttribute('viewBox') || '')
      .trim()
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number);
    const parseLength = value => {
      const match = String(value || '').trim().match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
      return match ? Number(match[1]) : 0;
    };
    const width = viewBox.length === 4 && viewBox[2] > 0
      ? viewBox[2]
      : parseLength(svgRoot.getAttribute('width'));
    const height = viewBox.length === 4 && viewBox[3] > 0
      ? viewBox[3]
      : parseLength(svgRoot.getAttribute('height'));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error('Les dimensions du SVG du diagramme sont absentes.');
    }

    svgRoot.setAttribute('width', `${width}px`);
    svgRoot.setAttribute('height', `${height}px`);
    return {
      svg: new XMLSerializer().serializeToString(svgRoot),
      width,
      height
    };
  }

  function svgToPng(svgText) {
    const svg = getSvgImageDimensions(svgText);
    const ImageConstructor = root.Image;
    if (!ImageConstructor) throw new Error('Le décodage des images SVG est indisponible.');

    return new Promise((resolve, reject) => {
      const image = new ImageConstructor();
      image.onload = () => {
        try {
          const scale = Math.min(2, 2400 / svg.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(svg.width * scale));
          canvas.height = Math.max(1, Math.round(svg.height * scale));
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Le contexte canvas est indisponible.');

          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(async blob => {
            if (!blob) {
              reject(new Error('La conversion du diagramme en PNG a échoué.'));
              return;
            }
            try {
              resolve({
                png: new Uint8Array(await blob.arrayBuffer()),
                width: canvas.width,
                height: canvas.height
              });
            } catch (error) {
              reject(error);
            }
          }, 'image/png');
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error('Le SVG du diagramme ne peut pas être décodé.'));
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.svg)}`;
    });
  }

  async function captureWordDiagram(record, xml, index) {
    let container;
    let viewer;
    try {
      const getViewerCtor = root.pmgCamundaGetViewerCtor;
      const ViewerCtor = typeof getViewerCtor === 'function' ? getViewerCtor() : null;
      if (!ViewerCtor) throw new Error('Le viewer BPMN de la Vue Camunda est indisponible.');

      container = document.createElement('div');
      container.style.position = 'absolute';
      container.style.left = '-20000px';
      container.style.width = '1600px';
      container.style.height = '1000px';
      container.style.overflow = 'hidden';
      container.style.background = '#ffffff';
      document.body.appendChild(container);

      viewer = new ViewerCtor({ container });
      await viewer.importXML(xml);
      const canvas = viewer.get('canvas');
      if (canvas && typeof canvas.zoom === 'function') canvas.zoom('fit-viewport');
      const { svg } = await viewer.saveSVG();
      if (typeof svg !== 'string' || !svg.trim()) {
        throw new Error('Le viewer n’a pas retourné de SVG.');
      }

      const image = await svgToPng(svg);
      return {
        fileName: record.fileName,
        mediaName: `diagramme${index}.png`,
        relationshipId: `rId${100 + index}`,
        index,
        ...image
      };
    } catch (error) {
      console.warn(`[ProcessIdentity] Capture du diagramme ignorée pour ${record.fileName}:`, error);
      return null;
    } finally {
      if (viewer) {
        try {
          viewer.destroy();
        } catch (error) {
          console.warn(`[ProcessIdentity] Nettoyage du viewer impossible pour ${record.fileName}:`, error);
        }
      }
      if (container) container.remove();
    }
  }

  async function captureWordDiagrams(records) {
    const documents = new Map();
    const warnedFiles = new Set();
    records.forEach(record => {
      const sourceDocument = record.processEl && record.processEl.ownerDocument;
      if (sourceDocument) {
        if (!documents.has(sourceDocument)) documents.set(sourceDocument, record);
      } else if (!warnedFiles.has(record.fileName)) {
        warnedFiles.add(record.fileName);
        console.warn(`[ProcessIdentity] Capture du diagramme ignorée pour ${record.fileName}: document BPMN indisponible.`);
      }
    });

    const diagramsByDocument = new Map();
    const images = [];
    for (const [sourceDocument, record] of documents) {
      try {
        const xml = new XMLSerializer().serializeToString(sourceDocument);
        const image = await captureWordDiagram(record, xml, images.length + 1);
        if (!image) continue;
        diagramsByDocument.set(sourceDocument, image);
        images.push(image);
      } catch (error) {
        console.warn(`[ProcessIdentity] Capture du diagramme ignorée pour ${record.fileName}:`, error);
      }
    }
    return { diagramsByDocument, images };
  }

  async function exportIdentityToWord(data) {
    showMessage('Génération des diagrammes…', 'info');
    const diagrams = await captureWordDiagrams(data.records);
    const xml = buildWordDocumentForRecords(data.records, diagrams.diagramsByDocument);
    const archive = createDocxArchive(xml, diagrams.images);
    const blob = new Blob([archive], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    downloadExport(blob, exportFileName(data.records, 'docx'));
  }

  function exportIdentityToHtml(data) {
    const html = generateIdentityHtml(data.records, new Date().toLocaleString('fr-FR'));
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    downloadExport(blob, exportFileName(data.records, 'html'));
  }

  async function exportIdentity(format, host, exportDialog) {
    if (state.exportBusy) return;
    const data = getExportData();
    if (!data.records.length) {
      showExportError(exportDialog, 'Aucun processus à exporter.');
      return;
    }
    console.info(`[ProcessIdentity] Format d’export sélectionné : ${format}`);
    const submit = exportDialog.querySelector('[data-export-submit]');
    const exportButton = host.querySelector('#processIdentityExport');
    let closeAfterExport = false;
    state.exportBusy = true;
    if (submit) submit.disabled = true;
    if (exportButton) exportButton.disabled = true;
    try {
      if (format === 'docx') {
        await exportIdentityToWord(data);
        showMessage('Document Word généré localement.', 'success');
        closeAfterExport = true;
      } else if (format === 'html') {
        exportIdentityToHtml(data);
        showMessage('Fichier HTML autonome généré localement.', 'success');
        closeAfterExport = true;
      } else {
        throw new Error('Format d’exportation inconnu.');
      }
    } catch (error) {
      const message = `Export impossible : ${error.message || error}`;
      console.error('[ProcessIdentity] Erreur d’export :', error.message || String(error));
      showExportError(exportDialog, message);
    } finally {
      state.exportBusy = false;
      if (submit) submit.disabled = false;
      if (exportButton) exportButton.disabled = false;
      if (closeAfterExport && exportDialog.open) exportDialog.close();
    }
  }

  function showMessage(message, type) {
    const status = document.getElementById('processIdentityMessage');
    if (!status) return;
    status.textContent = message;
    status.className = `pi-message pi-message--${type || 'info'}`;
    status.hidden = false;
  }

  function showExportError(exportDialog, message) {
    showMessage(message, 'error');
    const exportMessage = exportDialog.querySelector('[data-export-message]');
    if (exportMessage) {
      exportMessage.textContent = message;
      exportMessage.hidden = false;
    }
  }

  function clearExportError(exportDialog) {
    const exportMessage = exportDialog.querySelector('[data-export-message]');
    if (!exportMessage) return;
    exportMessage.hidden = true;
    exportMessage.textContent = '';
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

  function removeProcess(processKey) {
    if (!state.model || state.busy || state.exportBusy) return;
    const result = removeProcessFromModel(state.model, processKey);
    if (!result.removed) return;
    state.model = result.model;
    state.errors = result.model ? result.model.errors || [] : [];
    state.expandedKeys.delete(processKey);
    state.navigationHistory = state.navigationHistory.filter(key => key !== processKey);
    if (state.selectedKey === processKey || !result.model) {
      const fallback = result.model && (result.model.roots[0] || result.model.processes[0]);
      state.selectedKey = fallback ? fallback.key : '__all__';
    }
    showMessage(`« ${result.removed.name} » a été retiré du lot.`, 'success');
    renderResults();
  }

  async function importFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || state.busy || state.exportBusy) return;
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
      const filesAlreadyLoaded = state.model ? state.model.files : [];
      const uniqueEntries = [];
      entries.forEach(entry => {
        const alreadyLoaded = filesAlreadyLoaded.some(file =>
          file.fileName === entry.fileName && file.content === entry.content
        );
        const alreadySelected = uniqueEntries.some(file =>
          file.fileName === entry.fileName && file.content === entry.content
        );
        if (alreadyLoaded || alreadySelected) {
          errors.push({
            fileName: entry.fileName,
            message: 'Ce fichier est déjà présent dans le lot; le doublon a été ignoré.'
          });
          return;
        }
        uniqueEntries.push(entry);
      });
      let model;
      if (uniqueEntries.length) {
        try {
          model = parseImportEntries(uniqueEntries, state.model ? state.model.nextFileIndex : 0);
        } catch (error) {
          errors.push({ fileName: 'Lot importé', message: error.message || String(error) });
        }
      }
      if (generation !== state.generation) return;
      if (model) {
        const previousModel = state.model;
        const nextModel = previousModel ? mergeImportModels(previousModel, model) : model;
        nextModel.errors = (nextModel.errors || []).concat(errors);
        state.model = nextModel;
        state.errors = nextModel.errors;
        if (!previousModel) {
          const initialSelection = nextModel.roots[0] || nextModel.processes[0];
          state.selectedKey = initialSelection ? initialSelection.key : '__all__';
          nextModel.roots.forEach(record => state.expandedKeys.add(record.key));
          if (!nextModel.roots.length && initialSelection) state.expandedKeys.add(initialSelection.key);
        } else {
          model.processes.forEach(record => (record.parents || []).forEach(parent =>
            state.expandedKeys.add(parent.key)
          ));
          if (!nextModel.processes.some(record => record.key === state.selectedKey)) {
            const fallback = nextModel.roots[0] || nextModel.processes[0];
            state.selectedKey = fallback ? fallback.key : '__all__';
          }
        }
        showMessage(`${model.files.length} nouveau(x) fichier(s) BPMN ajouté(s), ${nextModel.processes.length} processus au total.`, 'success');
      } else {
        state.errors = (state.model ? state.model.errors || [] : []).concat(errors);
        if (state.model) state.model.errors = state.errors;
        showMessage(state.model
          ? 'Aucun nouveau processus n’a été ajouté. Le lot existant est conservé.'
          : 'Aucun processus n’a pu être importé. Consultez les détails ci-dessous.', 'error');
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
    state.expandedKeys.clear();
    state.navigationHistory = [];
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
    buildProcessHierarchy,
    calculateIdentityCompletion,
    processClassification,
    makeIdentityRows,
    setCellValue,
    configureThirdPartySystemMappings,
    parseImportEntries,
    mergeImportModels,
    removeProcessFromModel,
    identityFieldText,
    computeMetrics,
    xmlEscape,
    createDocxArchive,
    buildWordDocument,
    buildWordDocumentForRecords,
    generateIdentityHtml,
    exportFileName,
    init,
    reset: resetModule
  };
  root.ProcessIdentity = api;
  root.initProcessIdentityModule = init;
  root.resetProcessIdentityModule = resetModule;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
