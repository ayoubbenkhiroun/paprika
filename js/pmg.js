// ---------- PMG (Process Matrix Governance) Module Logic ----------

// Helpers de sécurité et sanitisation locaux/globaux
if (!window.esc) {
  window.esc = function(s) {
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;').replace(/`/g, '&#96;');
  };
}
if (!window.escHtml) window.escHtml = window.esc;
if (!window.escAttr) window.escAttr = window.esc;
if (!window.sanitizeFormula) {
  window.sanitizeFormula = function(s) {
    if (s == null) return '';
    let str = String(s);
    if (/^[=+\-@\t\r;]/.test(str)) return "'" + str;
    return str;
  };
}
if (!window.sanitizeAoA) {
  window.sanitizeAoA = function(aoa) {
    if (!Array.isArray(aoa)) return [];
    return aoa.map(row => Array.isArray(row) ? row.map(c => typeof c === 'string' ? window.sanitizeFormula(c) : c) : row);
  };
}
if (!window.qq) {
  window.qq = function(s) {
    return '"' + String(window.sanitizeFormula(s)).replace(/"/g, '""') + '"';
  };
}
if (!window.validateFileSize) window.validateFileSize = function() { return true; };

/** Gateways « Bypass migration » : toujours ignorées dans Applicable dans quel cas ? */
window.isPmgBypassMigrationLabel = function(text) {
  return /bypass\s*migration/i.test(String(text || ''));
};

/** Identifiants FEEL simples dans une expression (=migration, =migration_loop + 1, …). */
window.extractPmgFeelIdentifiers = function(expr) {
  const s = String(expr || '').replace(/^=/, '').trim();
  if (!s) return [];
  const skip = new Set([
    'true', 'false', 'null', 'if', 'then', 'else', 'and', 'or', 'not',
    'number', 'string', 'upper', 'lower', 'case', 'defined', 'is', 'in',
    'list', 'map', 'context', 'for', 'return', 'every', 'some', 'satisfies'
  ]);
  const out = [];
  const re = /[a-zA-Z_][a-zA-Z0-9_]*/g;
  let m;
  while ((m = re.exec(s))) {
    const id = m[0];
    if (skip.has(id.toLowerCase())) continue;
    if (!out.includes(id)) out.push(id);
  }
  return out;
};

/**
 * Ordonne les activités pour l'Excel en DFS arbre (Call Activity → tout son contenu → frère).
 * Garantit la lisibilité demandée : N1 → N2A → N3A1/A2 → N2B…
 */
window.orderPmgActivitiesForExcel = function(acts, mode) {
  const modeUse = mode || window.pmgActivityOrderMode || 'flow';
  const sorted = window.sortPmgActivities(acts || [], modeUse);
  if (modeUse !== 'flow' || typeof window.buildPmgActivityForest !== 'function' || !sorted.length) {
    return sorted;
  }
  const { roots } = window.buildPmgActivityForest(sorted);
  const byUid = new Map(sorted.map((a) => [a.uniqueId || a.id, a]));
  const out = [];
  const seen = new Set();
  const visit = (nodes) => {
    const list = [...(nodes || [])].sort((a, b) => {
      const foA = a.flowOrder != null ? a.flowOrder : 9999;
      const foB = b.flowOrder != null ? b.flowOrder : 9999;
      if (foA !== foB) return foA - foB;
      return (a.xmlOrder || 0) - (b.xmlOrder || 0);
    });
    list.forEach((node) => {
      const key = node.uniqueId || node.id;
      const src = byUid.get(key) || node;
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(src);
      }
      if (node.children && node.children.length) visit(node.children);
    });
  };
  visit(roots);
  sorted.forEach((a) => {
    const key = a.uniqueId || a.id;
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(a);
    }
  });
  return out;
};

/** "Si [LP 47?] = \"oui\"" → "[LP 47?] = \"oui\"" */
window.formatPmgApplicableConditionPart = function(composedCond) {
  return String(composedCond || '').replace(/^Si\s+/i, '').trim();
};

/** Condition métier utilisable (ex. [LP 47?] = "oui") — ignore les gateways sans branche */
window.isPmgMeaningfulGatewayCondition = function(composedCond, branchLabel) {
  if (window.isPmgBypassMigrationLabel(composedCond) || window.isPmgBypassMigrationLabel(branchLabel)) return false;
  const c = String(composedCond || '').trim();
  if (!c) return false;
  if (branchLabel && String(branchLabel).trim()) return true;
  return /=\s*["']/.test(c);
};

/**
 * Assemble le libellé Applicable dans quel cas ?
 * - 1 activité : [LP 47?] = "oui" et l'activité "…" est réalisée !
 * - N activités (parallèle) : [TDJ…] = "oui" et les activités "A" et "B" sont réalisées en parallèle !
 */
window.buildPmgApplicableCaseLabel = function(gatewayConditions, precedingActivityNames) {
  const parts = (Array.isArray(gatewayConditions) ? gatewayConditions : [])
    .map(c => window.formatPmgApplicableConditionPart(c))
    .filter(Boolean);

  let names = [];
  if (Array.isArray(precedingActivityNames)) {
    names = precedingActivityNames.map(n => String(n || '').trim()).filter(Boolean);
  } else if (precedingActivityNames) {
    names = [String(precedingActivityNames).trim()].filter(Boolean);
  }
  // Dédupliquer en conservant l'ordre
  names = names.filter((n, i) => names.indexOf(n) === i);

  if (names.length === 1) {
    parts.push(`l'activité "${names[0]}" est réalisée !`);
  } else if (names.length > 1) {
    const listed = names.map(n => `"${n}"`).join(' et ');
    parts.push(`les activités ${listed} sont réalisées en parallèle !`);
  }
  return parts.join(' et ');
};

window.openPmgEditTreeNodeModalFromEl = function(el) {
  const actId = el.getAttribute('data-act-id');
  if (actId && typeof window.openPmgEditTreeNodeModal === 'function') {
    window.openPmgEditTreeNodeModal(actId);
  }
};

window.addNewPmgSubactivityFromEl = function(el) {
  const actId = el.getAttribute('data-act-id');
  if (actId && typeof window.addNewPmgSubactivity === 'function') {
    window.addNewPmgSubactivity(actId);
  }
};

// Global variables for PMG
window.pmgXmlDoc = null;
window.pmgFileName = "";
window.pmgActivities = [];
window.pmgProcessDetails = {};
window.pmgCurrentFileEntries = null;
window.pmgIsDemoBatch = false;
window.pmgBatchResult = null;
window.pmgRootProcesses = [];
window.pmgExplicitParents = null; // Set of procIds or null
window.pmgParentFilter = 'all'; // 'all' | procId | 'shared_only'
window.pmgSelectedProjectId = 'all'; // 'all' | rootProcId
window.pmgProjectMetadataById = {}; // { [projectId | 'all']: { name, id, owner, exporter, version, platformVersion, badges, defaultFille, desc } }
window.pmgActivityOrderMode = 'flow'; // 'flow' | 'diagram' | 'level' | 'xml'
window.pmgUiViewMode = 'order'; // 'order' | 'camunda'
window.pmgCamundaViewerInstance = null;
window.pmgCamundaSelectedFile = null;
window.pmgSharedSubprocesses = [];
/** Limite d'affichage hiérarchique (null = tous les niveaux). Appliquée étapes 2–5 + exports filtrés. */
window.pmgMaxDisplayLevel = window.pmgMaxDisplayLevel == null ? null : window.pmgMaxDisplayLevel;

// Activity Ordering Modes Definition
window.PMG_ORDER_MODES = {
  flow: {
    id: 'flow',
    label: '🌊 Flux BPMN (Flow)',
    title: 'Compte des flèches // sortantes/entrantes (lanes ignorés)',
    desc: 'Flux BPMN : compter les sorties d\'un Split // (N chemins) jusqu\'à Merge (entrées) ou End ; ne continuer après un Merge que si toutes ses flèches entrantes sont satisfaites ; puis re-tester s\'il est aussi Split'
  },
  diagram: {
    id: 'diagram',
    label: '📐 Visuel Diagramme (BPMNDI)',
    title: 'Position géométrique réelle (coordonnées X, Y sur le diagramme BPMNDI)',
    desc: 'Tri par disposition visuelle géométrique (de gauche à droite, puis haut en bas)'
  },
  level: {
    id: 'level',
    label: '📊 Hiérarchique (Niveau)',
    title: 'Par niveau de profondeur hiérarchique (Parent > Macro SP > Tâche)',
    desc: 'Tri par niveau hiérarchique de profondeur (Parents L1 &rarr; Macro L2 &rarr; Tâches L3)'
  },
  xml: {
    id: 'xml',
    label: '📄 Document XML',
    title: 'Ordre brut d\'apparition dans le document XML source',
    desc: 'Tri selon l\'ordre textuel séquentiel dans le fichier BPMN XML'
  }
};

window.sortPmgActivities = function(acts, mode) {
  const currentMode = mode || window.pmgActivityOrderMode || 'flow';
  if (!acts || acts.length === 0) return [];
  
  const list = [...acts];

  if (currentMode === 'flow') {
    list.sort((a, b) => {
      if (a.rootParentId && b.rootParentId && a.rootParentId !== b.rootParentId) {
        return String(a.rootParentId).localeCompare(String(b.rootParentId));
      }
      const foA = a.flowOrder != null ? a.flowOrder : 9999;
      const foB = b.flowOrder != null ? b.flowOrder : 9999;
      if (foA !== foB) return foA - foB;
      const lA = a.level || 1;
      const lB = b.level || 1;
      if (lA !== lB) return lA - lB;
      return (a.xmlOrder || 0) - (b.xmlOrder || 0);
    });
  } else if (currentMode === 'diagram') {
    list.sort((a, b) => {
      const xA = a.diagramX != null ? a.diagramX : 9999;
      const xB = b.diagramX != null ? b.diagramX : 9999;
      const yA = a.diagramY != null ? a.diagramY : 9999;
      const yB = b.diagramY != null ? b.diagramY : 9999;
      if (Math.abs(xA - xB) > 25) return xA - xB;
      return yA - yB;
    });
  } else if (currentMode === 'level') {
    list.sort((a, b) => {
      const lA = a.level || 1;
      const lB = b.level || 1;
      if (lA !== lB) return lA - lB;
      const foA = a.flowOrder != null ? a.flowOrder : 9999;
      const foB = b.flowOrder != null ? b.flowOrder : 9999;
      if (foA !== foB) return foA - foB;
      return (a.xmlOrder || 0) - (b.xmlOrder || 0);
    });
  } else if (currentMode === 'xml') {
    list.sort((a, b) => (a.xmlOrder || 0) - (b.xmlOrder || 0));
  }

  list.forEach((act, idx) => {
    act.orderIndex = idx + 1;
  });

  return list;
};

/**
 * Construit la même forêt parent/enfants que l'arborescence visuelle (étape 2).
 * @returns {{ roots: Array, nodeMap: Map }}
 */
window.buildPmgActivityForest = function(activities) {
  const acts = activities || [];
  const nodeMap = new Map();

  // Clé stable : uniqueId obligatoire pour éviter les collisions id/name inter-process
  // (sinon un seul enfant survit dans l'arbre → Excel ne montre qu'une activité sous le Call).
  acts.forEach((act, idx) => {
    if (!act) return;
    const key = act.uniqueId
      || `uid_${act.rootParentId || ''}_${act.parentProcessId || ''}_${act.id || act.name || idx}_${idx}`;
    if (!act.uniqueId) act.uniqueId = key;
    if (!nodeMap.has(key)) nodeMap.set(key, { ...act, uniqueId: key, children: [] });
  });

  const roots = [];
  acts.forEach((act) => {
    if (!act) return;
    const key = act.uniqueId;
    const node = nodeMap.get(key);
    if (!node) return;

    if (act.parentId) {
      let parentNode = nodeMap.get(act.parentId);
      if (!parentNode) {
        for (const n of nodeMap.values()) {
          if (n.uniqueId === act.parentId || n.id === act.parentId) {
            parentNode = n;
            break;
          }
        }
      }
      if (parentNode && parentNode !== node) {
        if (!parentNode.children.includes(node)) parentNode.children.push(node);
      } else if (!roots.includes(node)) {
        roots.push(node);
      }
    } else if (!roots.includes(node)) {
      roots.push(node);
    }
  });

  return { roots, nodeMap };
};

/**
 * Aplatit la forêt en parcours DFS (ordre arborescence étape 2).
 * Conserve les ancêtres hors filtre comme contexte (Call Activity parents, etc.).
 * @param {Function} matchFn - (act) => boolean
 * @returns {Array<{ act, depth, isMatch, isContextOnly }>}
 */
window.flattenPmgForestForTable = function(activities, matchFn) {
  const sorted = window.sortPmgActivities
    ? window.sortPmgActivities(activities || [], window.pmgActivityOrderMode)
    : (activities || []);
  const { roots } = window.buildPmgActivityForest(sorted);
  const isMatch = typeof matchFn === 'function' ? matchFn : (() => true);

  function nodeMatches(node) {
    return isMatch(node);
  }

  function hasMatchingDescendant(node) {
    if (nodeMatches(node)) return true;
    return (node.children || []).some(hasMatchingDescendant);
  }

  const rows = [];
  function walk(node, depth) {
    if (!hasMatchingDescendant(node)) return;
    const matched = nodeMatches(node);
    rows.push({
      act: node,
      depth,
      isMatch: matched,
      isContextOnly: !matched
    });
    (node.children || []).forEach(child => walk(child, depth + 1));
  }

  roots.forEach(r => walk(r, 0));
  return rows;
};

/** Carte hiérarchique partagée (étapes 3 / 4 / 5) — même arborescence visuelle */
window.buildPmgStepHierarchyCard = function(act, opts) {
  const depth = opts?.depth || 0;
  const isContextOnly = !!opts?.isContextOnly;
  const safeIdx = opts?.safeIdx || 0;
  const showAppelle = opts?.showAppelle !== false;
  const showRootParent = !!opts?.showRootParent;

  const levelColors = ['#3b82f6', '#06b6d4', '#f59e0b', '#8b5cf6', '#ec4899', '#ef4444', '#10b981', '#6366f1'];
  const typeKey = window.getPmgTypeKey ? window.getPmgTypeKey(act.type || act.typeLabel) : '';
  const meta = (typeof PMG_TYPE_META !== 'undefined' && PMG_TYPE_META[typeKey])
    ? PMG_TYPE_META[typeKey]
    : { icon: '📄', color: '#64748b' };
  const isUserTask = typeKey === 'usertask' || (act.type || '').toLowerCase().includes('user');
  const isCallAct = typeKey === 'callactivity' || (act.type || '').toLowerCase().includes('call');
  const isSub = typeKey === 'subprocess' || (act.type || '').toLowerCase().includes('sous-processus') || isCallAct;
  const displayLevel = act.level || (depth + 1);
  const lvlColor = levelColors[(displayLevel - 1) % levelColors.length];
  const icon = isSub ? '📁' : (meta.icon || (isUserTask ? '👤' : '📄'));
  const borderColor = isContextOnly
    ? 'rgba(59, 130, 246, 0.45)'
    : (meta.color || 'var(--border-color)');
  const cardBorder = isContextOnly
    ? `1px dashed ${borderColor}`
    : `1px solid ${borderColor}`;

  let metaHtml = '';
  if (showAppelle && isCallAct) {
    if (act.calledElement) {
      if (act.targetMissing) {
        metaHtml += `<span class="pmg-step3-appelle pmg-step3-appelle--missing" title="Sous-processus introuvable : ${escAttr(act.calledElement)}">⚠️ Appelle : ${escHtml(act.calledElement)}</span>`;
      } else {
        metaHtml += `<span class="pmg-step3-appelle" title="Processus appelé : ${escAttr(act.calledElement)}">Appelle : ${escHtml(act.calledElement)}</span>`;
      }
    } else {
      metaHtml += '<span class="pmg-step3-empty pmg-step3-appelle--undefined" title="Call Activity sans calledElement">Appel non défini</span>';
    }
  }
  if (showRootParent && act.rootParentName) {
    metaHtml += `<span class="pmg-step3-parent-cell" title="Processus père (niveau 1) : ${escAttr(act.rootParentName)}">🏛️ ${escHtml(act.rootParentName)}</span>`;
  }

  return `
    <div class="pmg-step3-tree-indent" style="padding-left:${Math.min(depth, 6) * 16}px;">
      <div class="pmg-step3-tree-card${isContextOnly ? ' pmg-step3-tree-card--context' : ''}" style="border:${cardBorder};">
        <div class="pmg-step3-tree-card-main">
          <span class="pmg-order-pill" title="Position #${act.orderIndex || (safeIdx + 1)}">#${act.orderIndex || (safeIdx + 1)}</span>
          <span class="pmg-step3-tree-icon">${icon}</span>
          <div class="pmg-step3-tree-body">
            <div class="pmg-step3-tree-title-row">
              <strong class="pmg-step3-tree-name" title="${escAttr(act.name)}">${escHtml(act.name)}</strong>
              <span class="pmg-step3-tree-level" style="color:${lvlColor}; border-color:${lvlColor}44;">N${displayLevel}</span>
            </div>
            ${metaHtml ? `<div class="pmg-step3-tree-meta">${metaHtml}</div>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;
};

/** Modes d'ordonnancement qui affichent la vue Camunda en companion (au-dessus de l'arbre). */
window.PMG_CAMUNDA_COMPANION_MODES = ['flow', 'diagram', 'level'];

window.isPmgCamundaCompanionMode = function(mode) {
  return window.PMG_CAMUNDA_COMPANION_MODES.includes(mode || window.pmgActivityOrderMode);
};

window.setPmgActivityOrderMode = function(mode) {
  if (!window.PMG_ORDER_MODES[mode]) return;
  window.pmgActivityOrderMode = mode;
  window.pmgUiViewMode = 'order';

  document.querySelectorAll('.pmg-order-segmented-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  const activeBtn = document.getElementById('btnOrder' + mode.charAt(0).toUpperCase() + mode.slice(1));
  if (activeBtn) activeBtn.classList.add('active');

  const descEl = document.getElementById('pmgActiveOrderModeDesc');
  if (descEl) {
    const companionHint = window.isPmgCamundaCompanionMode(mode)
      ? ' — cliquez une activité dans l\'arbre pour la centrer dans Camunda BPMN'
      : '';
    descEl.innerHTML = window.PMG_ORDER_MODES[mode].desc + companionHint;
  }

  if (window.isPmgCamundaCompanionMode(mode)) {
    window.showPmgCamundaCompanion();
  } else {
    window.hidePmgCamundaView(false);
    window.setPmgStep2DualViewLayout('tree-only');
  }

  if (window.pmgTempSubprocesses && window.pmgTempSubprocesses.length > 0) {
    window.pmgTempSubprocesses = window.sortPmgActivities(window.pmgTempSubprocesses, mode);
  }
  if (window.pmgActivities && window.pmgActivities.length > 0) {
    window.pmgActivities = window.sortPmgActivities(window.pmgActivities, mode);
  }

  if (window.renderPmgVisualTree) window.renderPmgVisualTree();
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.renderPmgMatrix) window.renderPmgMatrix();
};

/** Layout dual étape 2 : 'split' | 'camunda-only' | 'tree-only' */
window.setPmgStep2DualViewLayout = function(layout) {
  const dual = document.getElementById('pmgStep2DualView');
  if (!dual) return;
  dual.classList.remove('is-split', 'is-camunda-only', 'is-tree-only');
  if (layout === 'split') dual.classList.add('is-split');
  else if (layout === 'camunda-only') dual.classList.add('is-camunda-only');
  else dual.classList.add('is-tree-only');

  // bpmn-js doit recalculer sa taille après un changement de layout
  setTimeout(() => {
    const viewer = window.pmgCamundaViewerInstance;
    if (!viewer || typeof viewer.get !== 'function') return;
    try {
      const canvas = viewer.get('canvas');
      const eventBus = viewer.get('eventBus');
      if (eventBus) eventBus.fire('canvas.resized');
      if (canvas && typeof canvas.resized === 'function') canvas.resized();
      if (canvas && window.pmgCamundaFocusedElementId) {
        window.pmgCamundaFocusElement(window.pmgCamundaFocusedElementId);
      } else if (canvas) {
        canvas.zoom('fit-viewport');
      }
    } catch (_) {}
  }, 60);
};

/** Vue Camunda BPMN exclusive (plein écran étape 2) — n'altère pas le mode de tri. */
window.setPmgCamundaView = function() {
  window.pmgUiViewMode = 'camunda';

  document.querySelectorAll('.pmg-order-segmented-btn').forEach(btn => {
    btn.classList.remove('active');
  });
  const camundaBtn = document.getElementById('btnOrderCamunda');
  if (camundaBtn) camundaBtn.classList.add('active');

  const descEl = document.getElementById('pmgActiveOrderModeDesc');
  if (descEl) {
    descEl.textContent = 'Visualisation Camunda BPMN en lecture seule — zoom / panoramique uniquement (tri inchangé)';
  }

  const viewerContainer = document.getElementById('pmgCamundaViewerContainer');
  if (viewerContainer) {
    viewerContainer.style.display = 'block';
    viewerContainer.classList.remove('pmg-camunda-viewer-container--companion');
  }
  const syncHint = document.getElementById('pmgCamundaSyncHint');
  if (syncHint) syncHint.style.display = 'none';

  window.setPmgStep2DualViewLayout('camunda-only');
  window.pmgCamundaPopulateFileSelect(true);
  // Différer le load pour que le layout camunda-only ait une taille réelle
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      window._pmgOpeningCamundaFromSummary = false;
      window.pmgCamundaLoadSelectedFile();
    });
  });
};

/** Affiche Camunda en haut + arbre en bas pour Flux / BPMNDI / Hiérarchique. */
window.showPmgCamundaCompanion = function() {
  // Pendant l'ouverture depuis « Voir le process BPMN », ne pas lancer un 2e chargement concurrent
  if (window._pmgOpeningCamundaFromSummary || window.pmgUiViewMode === 'camunda') {
    return;
  }
  const viewerContainer = document.getElementById('pmgCamundaViewerContainer');
  if (viewerContainer) {
    viewerContainer.style.display = 'block';
    viewerContainer.classList.add('pmg-camunda-viewer-container--companion');
  }
  const syncHint = document.getElementById('pmgCamundaSyncHint');
  if (syncHint) syncHint.style.display = '';

  const treeContainer = document.getElementById('pmgVisualTreeContainer');
  if (treeContainer) treeContainer.style.display = 'block';

  window.setPmgStep2DualViewLayout('split');
  window.pmgCamundaPopulateFileSelect();
  // Ne recharger le diagramme que s'il n'est pas déjà affiché
  if (!window.pmgCamundaViewerInstance) {
    window.pmgCamundaLoadSelectedFile().then(() => window.setPmgStep2DualViewLayout('split'));
  } else {
    window.setPmgStep2DualViewLayout('split');
  }
};

/**
 * Masque la vue Camunda.
 * @param {boolean} [destroy=true] Détruire l'instance bpmn-js (true = reset complet).
 */
window.hidePmgCamundaView = function(destroy = true) {
  const viewerContainer = document.getElementById('pmgCamundaViewerContainer');
  if (viewerContainer) viewerContainer.style.display = 'none';

  const treeContainer = document.getElementById('pmgVisualTreeContainer');
  if (treeContainer) treeContainer.style.display = '';

  window.setPmgStep2DualViewLayout('tree-only');

  if (destroy) {
    window.pmgCamundaClearFocus();
    if (window.pmgCamundaViewerInstance) {
      try { window.pmgCamundaViewerInstance.destroy(); } catch (e) {}
      window.pmgCamundaViewerInstance = null;
    }
    const canvasEl = document.getElementById('pmgCamundaViewerCanvas');
    if (canvasEl) canvasEl.innerHTML = '';
  }
};

window.pmgCamundaSelectedProject = null;

window.pmgCamundaGetProjectFileEntries = function(projectId) {
  const entries = window.pmgCurrentFileEntries || [];
  if (!entries.length) return [];

  const batch = window.pmgBatchResult;
  const roots = (batch && batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch && batch.rootProcess ? [batch.rootProcess] : []);

  if (!roots.length || !projectId || projectId === '__all__') {
    return entries.map((e, i) => ({ entry: e, isParent: i === 0 }));
  }

  const entryByName = new Map();
  entries.forEach((e) => {
    const k = e.fileName || e.name || '';
    if (k && !entryByName.has(k)) entryByName.set(k, e);
  });

  if (projectId === '__orphans__') {
    const assigned = new Set();
    const summaries = (batch && batch.projectSummaries) || [];
    const catalog = (batch && batch.processCatalog) || null;
    summaries.forEach((p) => {
      if (p.fileName) assigned.add(p.fileName);
      const linked = p.linkedSubprocesses || p.resolvedSubprocessIds || [];
      linked.forEach((spId) => {
        const sp = catalog && typeof catalog.get === 'function' ? catalog.get(spId) : null;
        if (sp && sp.fileName) assigned.add(sp.fileName);
      });
    });
    (batch && batch.structuredActivities || []).forEach((a) => {
      if (a && a.rootParentId && a.fileName) assigned.add(a.fileName);
    });
    return entries
      .filter((e) => !assigned.has(e.fileName || e.name || ''))
      .map((e) => ({ entry: e, isParent: false }));
  }

  const rootProc = roots.find((r) => r && r.id === projectId);
  if (!rootProc) {
    return entries.map((e, i) => ({ entry: e, isParent: i === 0 }));
  }

  const orderedNames = [];
  const seen = new Set();
  const addFile = (fn) => {
    const key = String(fn || '').trim();
    if (!key || seen.has(key) || !entryByName.has(key)) return;
    seen.add(key);
    orderedNames.push(key);
  };

  // 1. Toujours le fichier du process père en premier
  if (rootProc.fileName) addFile(rootProc.fileName);

  // 2. Sous-processus liés de ce projet (linkedSubprocesses)
  const summaries = (batch && batch.projectSummaries) || [];
  const projSummary = summaries.find((p) => p && p.id === projectId);
  const catalog = (batch && batch.processCatalog) || null;
  if (projSummary) {
    if (projSummary.fileName) addFile(projSummary.fileName);
    const linked = projSummary.linkedSubprocesses || projSummary.resolvedSubprocessIds || [];
    linked.forEach((spId) => {
      const sp = catalog && typeof catalog.get === 'function' ? catalog.get(spId) : null;
      if (sp && sp.fileName) addFile(sp.fileName);
    });
  }

  // 3. Fichiers référencés par les activités rattachées à ce projet
  (batch && batch.structuredActivities || []).forEach((a) => {
    if (a && a.rootParentId === projectId && a.fileName) addFile(a.fileName);
  });
  (window.pmgTempSubprocesses || []).forEach((a) => {
    if (a && a.rootParentId === projectId && a.fileName) addFile(a.fileName);
  });

  if (!orderedNames.length) {
    return entries.map((e, i) => ({ entry: e, isParent: i === 0 }));
  }

  const parentFileName = rootProc.fileName || orderedNames[0];
  return orderedNames.map((fn) => ({
    entry: entryByName.get(fn),
    isParent: fn === parentFileName
  }));
};

window.pmgCamundaPopulateProjectSelect = function() {
  const projSelect = document.getElementById('pmgCamundaProjectSelect');
  const projGroup = document.getElementById('pmgCamundaProjectGroup');
  if (!projSelect) return;

  const batch = window.pmgBatchResult;
  const roots = (batch && batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch && batch.rootProcess ? [batch.rootProcess] : []);

  projSelect.innerHTML = '';

  if (!roots.length) {
    if (projGroup) projGroup.style.display = 'none';
    window.pmgCamundaSelectedProject = null;
    return;
  }

  if (projGroup) projGroup.style.display = '';

  // Déterminer le projet par défaut : projet actif sélectionné > filtre parent > précédent choix Camunda > 1er projet
  let preferredProj = '';
  const globalSel = window.pmgSelectedProjectId;
  const parentFilter = window.pmgParentFilter;
  if (globalSel && globalSel !== 'all' && roots.some((r) => r.id === globalSel)) {
    preferredProj = globalSel;
  } else if (parentFilter && parentFilter !== 'all' && parentFilter !== 'shared_only' && roots.some((r) => r.id === parentFilter)) {
    preferredProj = parentFilter;
  } else if (window.pmgCamundaSelectedProject && (window.pmgCamundaSelectedProject === '__orphans__' || roots.some((r) => r.id === window.pmgCamundaSelectedProject))) {
    preferredProj = window.pmgCamundaSelectedProject;
  } else {
    preferredProj = roots[0].id;
  }

  roots.forEach((r, idx) => {
    const filesForProj = window.pmgCamundaGetProjectFileEntries(r.id);
    const opt = document.createElement('option');
    opt.value = r.id;
    opt.textContent = `P${idx + 1} : ${r.name || r.id} (${filesForProj.length})`;
    if (r.id === preferredProj) opt.selected = true;
    projSelect.appendChild(opt);
  });

  // Ajouter les fichiers orphelins éventuels dans une option dédiée
  const orphanFiles = window.pmgCamundaGetProjectFileEntries('__orphans__');
  if (orphanFiles.length > 0) {
    const opt = document.createElement('option');
    opt.value = '__orphans__';
    opt.textContent = `📎 Fichiers non reliés (${orphanFiles.length})`;
    if (preferredProj === '__orphans__') opt.selected = true;
    projSelect.appendChild(opt);
  }

  window.pmgCamundaSelectedProject = projSelect.value || roots[0].id;
};

window.pmgCamundaOnProjectChange = function() {
  // Ignorer les change events déclenchés pendant le peuplement programmatique des <select>
  if (window._pmgCamundaSuppressSelectChange || window._pmgOpeningCamundaFromSummary) return;
  const projSelect = document.getElementById('pmgCamundaProjectSelect');
  if (projSelect) {
    window.pmgCamundaSelectedProject = projSelect.value || null;
  }
  // Réinitialiser le fichier sélectionné pour charger par défaut le process père du projet choisi
  window.pmgCamundaSelectedFile = null;
  window.pmgCamundaNavStack = [];
  window.pmgCamundaUpdateNavBackBtn();
  window.pmgCamundaPopulateFileSelect(true);
  window.pmgCamundaLoadSelectedFile();
};

window.pmgCamundaOnFileChange = function() {
  if (window._pmgCamundaSuppressSelectChange || window._pmgOpeningCamundaFromSummary) return;
  window.pmgCamundaNavStack = [];
  window.pmgCamundaUpdateNavBackBtn();
  window.pmgCamundaSyncFilePickerUI();
  window.pmgCamundaLoadSelectedFile();
};

window.pmgCamundaNavStack = [];

window.pmgCamundaUpdateNavBackBtn = function() {
  const btn = document.getElementById('pmgCamundaNavBackBtn');
  if (!btn) return;
  const stack = window.pmgCamundaNavStack || [];
  btn.style.display = stack.length ? '' : 'none';
  if (stack.length) {
    const top = stack[stack.length - 1];
    btn.title = top && top.fileName ? `Revenir à ${top.fileName}` : 'Revenir au processus parent';
  }
};

window.pmgCamundaGetFileLabel = function(fileName, isParent) {
  if (!fileName) return '— Aucun fichier —';
  return isParent ? `🏛️ [Père] ${fileName}` : `📄 ${fileName}`;
};

window.pmgCamundaSyncFilePickerUI = function() {
  const select = document.getElementById('pmgCamundaFileSelect');
  const trigger = document.getElementById('pmgCamundaFileTrigger');
  const list = document.getElementById('pmgCamundaFileList');
  if (!select || !trigger) return;

  const selected = select.value || window.pmgCamundaSelectedFile || '';
  const selectedOpt = Array.from(select.options).find((o) => o.value === selected);
  trigger.textContent = selectedOpt
    ? selectedOpt.textContent
    : (selected ? `📄 ${selected}` : 'Choisir un fichier BPMN…');
  trigger.title = selected || 'Fichier BPMN du projet';

  if (list) {
    list.querySelectorAll('.pmg-camunda-file-option').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.getAttribute('data-file') === selected);
    });
  }
  window.pmgCamundaUpdateNavBackBtn();
};

window.pmgCamundaToggleFileDropdown = function(ev) {
  if (ev) {
    ev.preventDefault();
    ev.stopPropagation();
  }
  const dd = document.getElementById('pmgCamundaFileDropdown');
  if (!dd) return;
  const open = dd.hasAttribute('hidden');
  if (open) {
    dd.removeAttribute('hidden');
    window.pmgCamundaFilterFileList();
    const search = document.getElementById('pmgCamundaFileSearch');
    if (search) {
      search.value = '';
      setTimeout(() => { try { search.focus(); } catch (_) {} }, 0);
    }
  } else {
    dd.setAttribute('hidden', '');
  }
};

window.pmgCamundaCloseFileDropdown = function() {
  const dd = document.getElementById('pmgCamundaFileDropdown');
  if (dd) dd.setAttribute('hidden', '');
};

window.pmgCamundaFilterFileList = function() {
  const search = document.getElementById('pmgCamundaFileSearch');
  const list = document.getElementById('pmgCamundaFileList');
  const select = document.getElementById('pmgCamundaFileSelect');
  if (!list || !select) return;

  const q = String(search && search.value || '').trim().toLowerCase();
  const selected = select.value || window.pmgCamundaSelectedFile || '';
  const options = Array.from(select.options).filter((o) => o.value);

  list.innerHTML = '';
  const filtered = options.filter((o) => {
    if (!q) return true;
    return String(o.textContent || '').toLowerCase().includes(q)
      || String(o.value || '').toLowerCase().includes(q);
  });

  if (!filtered.length) {
    list.innerHTML = '<li class="pmg-camunda-file-empty">Aucun fichier correspondant</li>';
    return;
  }

  filtered.forEach((opt) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pmg-camunda-file-option'
      + (opt.value === selected ? ' is-selected' : '');
    btn.setAttribute('data-file', opt.value);
    btn.textContent = opt.textContent;
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      window.pmgCamundaSelectFileFromPicker(opt.value);
    };
    li.appendChild(btn);
    list.appendChild(li);
  });
};

window.pmgCamundaSelectFileFromPicker = function(fileName) {
  if (!fileName) return;
  const select = document.getElementById('pmgCamundaFileSelect');
  if (!select || !Array.from(select.options).some((o) => o.value === fileName)) return;
  // Sélection manuelle = nouveau point d'entrée (reset pile de navigation)
  window.pmgCamundaNavStack = [];
  select.value = fileName;
  window.pmgCamundaSelectedFile = fileName;
  window.pmgCamundaCloseFileDropdown();
  window.pmgCamundaSyncFilePickerUI();
  if (!window._pmgCamundaSuppressSelectChange && !window._pmgOpeningCamundaFromSummary) {
    window.pmgCamundaLoadSelectedFile();
  }
};

window.pmgCamundaPopulateFileSelect = function(forceParentDefault = false) {
  const select = document.getElementById('pmgCamundaFileSelect');
  if (!select) return;

  window._pmgCamundaSuppressSelectChange = true;
  try {
    window.pmgCamundaPopulateProjectSelect();

    const entries = window.pmgCurrentFileEntries || [];
    select.innerHTML = '';
    if (!entries.length) {
      select.innerHTML = '<option value="">Aucun fichier BPMN importé</option>';
      window.pmgCamundaSelectedFile = null;
      window.pmgCamundaSyncFilePickerUI();
      window.pmgCamundaFilterFileList();
      return;
    }

    const scopedItems = window.pmgCamundaGetProjectFileEntries(window.pmgCamundaSelectedProject);
    const items = scopedItems.length ? scopedItems : entries.map((e, i) => ({ entry: e, isParent: i === 0 }));

    const prev = forceParentDefault ? '' : (window.pmgCamundaSelectedFile || select.value || '');
    const hasPrevInScope = prev && items.some((it) => it.entry && it.entry.fileName === prev);
    const parentItem = items.find((it) => it.isParent) || items[0];
    const preferred = hasPrevInScope ? prev : (parentItem && parentItem.entry ? parentItem.entry.fileName : '');

    items.forEach(({ entry, isParent }) => {
      if (!entry) return;
      const opt = document.createElement('option');
      opt.value = entry.fileName;
      opt.textContent = window.pmgCamundaGetFileLabel(entry.fileName, isParent);
      if (entry.fileName === preferred) opt.selected = true;
      select.appendChild(opt);
    });

    window.pmgCamundaSelectedFile = select.value || preferred || (items[0] && items[0].entry ? items[0].entry.fileName : null);
    window.pmgCamundaSyncFilePickerUI();
    window.pmgCamundaFilterFileList();
  } finally {
    window._pmgCamundaSuppressSelectChange = false;
  }
};

window.pmgCamundaGetViewerCtor = function() {
  return window.BpmnNavigatedViewer || window.BpmnJS || null;
};

/** Résout le fichier BPMN cible d'un Call Activity (calledElement → processCatalog). */
window.pmgCamundaResolveCallTarget = function(element) {
  if (!element) return null;
  const bo = element.businessObject || null;
  const elementId = element.id || '';
  let calledElement = '';
  let callName = (bo && bo.name) || elementId;

  if (bo) {
    calledElement = bo.calledElement || '';
    try {
      const ext = bo.extensionElements;
      const vals = ext && (ext.values || (typeof ext.get === 'function' ? ext.get('values') : null));
      if (Array.isArray(vals)) {
        vals.forEach((v) => {
          if (calledElement || !v) return;
          const t = String(v.$type || '');
          if (/calledElement/i.test(t) || v.processId) {
            calledElement = v.processId || calledElement;
          }
        });
      }
    } catch (_) {}
  }

  const batch = window.pmgBatchResult;
  const acts = (batch && batch.structuredActivities)
    || window.pmgTempSubprocesses
    || window.pmgActivities
    || [];
  const act = acts.find((a) => a && (a.id === elementId || a.bpmnElementId === elementId));
  if (act) {
    if (!calledElement) calledElement = act.calledElement || '';
    callName = act.name || callName;
  }

  const catalog = batch && batch.processCatalog;
  let fileName = '';
  let processId = calledElement || '';
  if (calledElement && catalog && typeof catalog.get === 'function') {
    let proc = catalog.get(calledElement);
    if (!proc) {
      // Match souple (id / name)
      for (const [k, v] of catalog.entries()) {
        if (!v) continue;
        if (String(k) === calledElement
          || String(v.id || '') === calledElement
          || String(v.name || '') === calledElement
          || String(v.processId || '') === calledElement) {
          proc = v;
          processId = k;
          break;
        }
      }
    }
    if (proc) {
      fileName = proc.fileName || '';
      processId = proc.id || processId;
    }
  }

  if (!fileName && calledElement) {
    const entries = window.pmgCurrentFileEntries || [];
    const hit = entries.find((e) => {
      const fn = String(e.fileName || e.name || '');
      return fn === calledElement
        || fn.replace(/\.bpmn$/i, '') === calledElement
        || fn.toLowerCase().includes(String(calledElement).toLowerCase());
    });
    if (hit) fileName = hit.fileName || hit.name || '';
  }

  // Dernier recours : activité enfant du call dans le lot → fileName du sous-processus
  if (!fileName && act && act.uniqueId) {
    const child = acts.find((a) => a && a.parentId === act.uniqueId && a.fileName && a.fileName !== act.fileName);
    if (child) fileName = child.fileName;
  }

  return {
    elementId,
    callName,
    calledElement: calledElement || processId || '',
    fileName: fileName || ''
  };
};

/** Navigue vers un fichier BPMN (met à jour le sélecteur + charge le diagramme). */
window.pmgCamundaNavigateToFile = async function(fileName, opts) {
  const options = opts || {};
  if (!fileName) return false;

  const select = document.getElementById('pmgCamundaFileSelect');
  const entries = window.pmgCurrentFileEntries || [];
  const exists = entries.some((e) => e && e.fileName === fileName);
  if (!exists) return false;

  // S'assurer que le fichier est dans les options du projet courant
  if (select && !Array.from(select.options).some((o) => o.value === fileName)) {
    // Élargir au projet qui contient le fichier, ou lister tout
    const batch = window.pmgBatchResult;
    const roots = (batch && batch.rootProcesses) || [];
    let foundProj = null;
    roots.forEach((r) => {
      if (foundProj) return;
      const files = window.pmgCamundaGetProjectFileEntries(r.id);
      if (files.some((it) => it.entry && it.entry.fileName === fileName)) foundProj = r.id;
    });
    if (foundProj) {
      window.pmgCamundaSelectedProject = foundProj;
      const projSelect = document.getElementById('pmgCamundaProjectSelect');
      if (projSelect) projSelect.value = foundProj;
    }
    window.pmgCamundaPopulateFileSelect(false);
  }

  if (select && !Array.from(select.options).some((o) => o.value === fileName)) {
    // Forcer l'ajout temporaire
    const opt = document.createElement('option');
    opt.value = fileName;
    opt.textContent = window.pmgCamundaGetFileLabel(fileName, false);
    select.appendChild(opt);
  }

  if (options.pushCurrent !== false) {
    const current = window.pmgCamundaSelectedFile || (select && select.value) || '';
    if (current && current !== fileName) {
      window.pmgCamundaNavStack = window.pmgCamundaNavStack || [];
      window.pmgCamundaNavStack.push({
        fileName: current,
        label: options.fromLabel || current
      });
    }
  }

  if (select) select.value = fileName;
  window.pmgCamundaSelectedFile = fileName;
  window.pmgCamundaCloseFileDropdown();
  window.pmgCamundaSyncFilePickerUI();

  const hint = document.getElementById('pmgCamundaSyncHint');
  if (hint) {
    const title = options.callName || options.calledElement || '';
    hint.textContent = title
      ? `📂 ${fileName} — sous-processus de « ${title} »`
      : `📂 ${fileName}`;
  }

  await window.pmgCamundaLoadSelectedFile();
  return true;
};

window.pmgCamundaNavigateBack = async function() {
  const stack = window.pmgCamundaNavStack || [];
  if (!stack.length) return;
  const prev = stack.pop();
  window.pmgCamundaUpdateNavBackBtn();
  if (!prev || !prev.fileName) return;
  await window.pmgCamundaNavigateToFile(prev.fileName, {
    pushCurrent: false,
    callName: prev.label || ''
  });
};

window.pmgCamundaActiveCallLink = null; // { elementId, target, io }

window.pmgCamundaEscHtml = function(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};

window.pmgCamundaHideCallLink = function() {
  const ov = document.getElementById('pmgCamundaCallLinkOverlay');
  if (ov) ov.remove();
  window.pmgCamundaHideIoPopup();
  window.pmgCamundaActiveCallLink = null;
};

window.pmgCamundaHideIoPopup = function() {
  const pop = document.getElementById('pmgCamundaIoPopup');
  if (pop) pop.remove();
  const veil = document.getElementById('pmgCamundaIoVeil');
  if (veil) veil.remove();
};

window.pmgCamundaGetElementTypeLabel = function(element) {
  const bo = element && element.businessObject;
  const raw = String((bo && bo.$type) || element.type || '').replace(/^bpmn:/i, '');
  const map = {
    CallActivity: 'Call Activity',
    UserTask: 'User Task',
    ServiceTask: 'Service Task',
    ScriptTask: 'Script Task',
    BusinessRuleTask: 'Business Rule Task',
    ManualTask: 'Manual Task',
    SendTask: 'Send Task',
    ReceiveTask: 'Receive Task',
    Task: 'Task',
    SubProcess: 'Sub-Process',
    StartEvent: 'Start Event',
    EndEvent: 'End Event',
    IntermediateThrowEvent: 'Intermediate Event',
    IntermediateCatchEvent: 'Intermediate Event',
    BoundaryEvent: 'Boundary Event',
    ExclusiveGateway: 'Exclusive Gateway',
    ParallelGateway: 'Parallel Gateway',
    InclusiveGateway: 'Inclusive Gateway',
    EventBasedGateway: 'Event Gateway'
  };
  return map[raw] || raw || 'Élément';
};

window.pmgCamundaIsInteractiveElement = function(element) {
  if (!element || element.waypoints) return false;
  const t = String(element.type || '') + ' ' + String((element.businessObject && element.businessObject.$type) || '');
  if (/Process|Collaboration|Participant|SequenceFlow|MessageFlow|Association|TextAnnotation|Group|Label|DataStore|DataObject/i.test(t)) {
    return false;
  }
  return /Task|Activity|Event|Gateway|callActivity|subProcess/i.test(t);
};

/** Inputs / Outputs depuis le lot PMG (+ fallback BO bpmn-js). */
window.pmgCamundaResolveElementIo = function(element) {
  if (!element) return null;
  const elementId = element.id || '';
  const bo = element.businessObject || null;
  const name = (bo && bo.name) || elementId;
  const typeLabel = window.pmgCamundaGetElementTypeLabel(element);

  const batch = window.pmgBatchResult;
  const acts = (batch && batch.structuredActivities)
    || window.pmgTempSubprocesses
    || window.pmgActivities
    || [];
  const currentFile = window.pmgCamundaSelectedFile || '';
  let act = acts.find((a) => a && a.id === elementId && (!currentFile || !a.fileName || a.fileName === currentFile));
  if (!act) act = acts.find((a) => a && a.id === elementId);

  let inputs = Array.isArray(act && act.inputs) ? act.inputs.slice() : [];
  let outputs = Array.isArray(act && act.outputs) ? act.outputs.slice() : [];

  // Fallback : lire zeebe/camunda depuis le businessObject
  if ((!inputs.length && !outputs.length) && bo && bo.extensionElements) {
    try {
      const vals = bo.extensionElements.values
        || (typeof bo.extensionElements.get === 'function' ? bo.extensionElements.get('values') : [])
        || [];
      vals.forEach((v) => {
        if (!v) return;
        const vt = String(v.$type || '');
        if (/ioMapping/i.test(vt) && Array.isArray(v.inputParameters || v.get?.('inputParameters'))) {
          const ins = v.inputParameters || v.get('inputParameters') || [];
          ins.forEach((p) => {
            const src = p.source || '';
            const tgt = p.target || '';
            const label = tgt || src;
            if (label) inputs.push(label);
          });
          const outs = v.outputParameters || v.get?.('outputParameters') || [];
          outs.forEach((p) => {
            const src = p.source || '';
            const tgt = p.target || '';
            const label = tgt || src;
            if (label) outputs.push(label);
          });
        }
        if (/ioMapping/i.test(vt)) {
          (v.inputs || []).forEach((p) => {
            const label = (p.target || p.source || '').trim();
            if (label) inputs.push(label);
          });
          (v.outputs || []).forEach((p) => {
            const label = (p.target || p.source || '').trim();
            if (label) outputs.push(label);
          });
        }
      });
    } catch (_) {}
  }

  const uniq = (arr) => Array.from(new Set(arr.map((x) => String(x || '').trim()).filter(Boolean)));
  return {
    elementId,
    name,
    typeLabel,
    inputs: uniq(inputs),
    outputs: uniq(outputs),
    entity: (act && act.entity) || '',
    userGroup: (act && act.userGroup) || '',
    calledElement: (act && act.calledElement) || (bo && bo.calledElement) || ''
  };
};

window.pmgCamundaPositionCallLink = function() {
  const state = window.pmgCamundaActiveCallLink;
  const ov = document.getElementById('pmgCamundaCallLinkOverlay');
  const viewer = window.pmgCamundaViewerInstance;
  const canvasEl = document.getElementById('pmgCamundaViewerCanvas');
  if (!viewer || typeof viewer.get !== 'function' || !canvasEl) return;
  if (!state) return;
  try {
    const elementRegistry = viewer.get('elementRegistry');
    const el = elementRegistry.get(state.elementId);
    if (!el) {
      window.pmgCamundaHideCallLink();
      return;
    }
    const gfx = elementRegistry.getGraphics(el);
    if (!gfx) return;
    const bbox = gfx.getBoundingClientRect();
    const crect = canvasEl.getBoundingClientRect();
    const relLeft = bbox.left - crect.left;
    const relTop = bbox.top - crect.top;
    const relRight = relLeft + bbox.width;
    const midY = relTop + bbox.height / 2;

    // Barre d'actions : au-dessus de l'activité (ne la masque pas)
    if (ov) {
      ov.style.left = `${Math.round(relLeft + bbox.width / 2)}px`;
      ov.style.top = `${Math.round(relTop - 6)}px`;
    }

    // Mini popup I/O : à droite de l'activité (ou à gauche si manque de place)
    const pop = document.getElementById('pmgCamundaIoPopup');
    if (pop) {
      const popW = pop.offsetWidth || 220;
      const gap = 12;
      const spaceRight = crect.width - relRight;
      const placeLeft = spaceRight < popW + gap && relLeft > popW + gap;
      pop.classList.toggle('pmg-camunda-io-popup--left', placeLeft);
      pop.classList.toggle('pmg-camunda-io-popup--right', !placeLeft);
      if (placeLeft) {
        pop.style.left = `${Math.round(relLeft - gap)}px`;
      } else {
        pop.style.left = `${Math.round(relRight + gap)}px`;
      }
      pop.style.top = `${Math.round(midY)}px`;
    }
  } catch (_) {}
};

/**
 * Clic élément → barre d'actions (Ouvrir sous-processus + Inputs/Outputs).
 * Aucune navigation / popup tant que l'utilisateur ne clique pas une action.
 */
window.pmgCamundaShowElementActions = function(element) {
  if (!element || !window.pmgCamundaIsInteractiveElement(element)) return;

  const isCall = /callActivity/i.test(
    String(element.type || '') + ' ' + String((element.businessObject && element.businessObject.$type) || '')
  );
  const callTarget = isCall ? window.pmgCamundaResolveCallTarget(element) : null;
  const ioInfo = window.pmgCamundaResolveElementIo(element);

  window.pmgCamundaFocusElement(element.id);
  // Sync inverse : Camunda → arborescence (même activité / event)
  if (typeof window.pmgHighlightActivityInTree === 'function') {
    window.pmgHighlightActivityInTree(element.id, window.pmgCamundaSelectedFile || '');
  }
  window.pmgCamundaHideCallLink();

  const canvasEl = document.getElementById('pmgCamundaViewerCanvas');
  if (!canvasEl) return;
  if (getComputedStyle(canvasEl).position === 'static') {
    canvasEl.style.position = 'relative';
  }

  const ov = document.createElement('div');
  ov.id = 'pmgCamundaCallLinkOverlay';
  ov.className = 'pmg-camunda-call-link-overlay pmg-camunda-actions-bar';
  ov.setAttribute('role', 'toolbar');
  ov.setAttribute('aria-label', 'Actions élément BPMN');

  const esc = window.pmgCamundaEscHtml;

  // Chip Inputs / Outputs
  const ioBtn = document.createElement('button');
  ioBtn.type = 'button';
  ioBtn.className = 'pmg-camunda-call-link pmg-camunda-action-chip pmg-camunda-action-chip--io';
  const inCount = (ioInfo && ioInfo.inputs.length) || 0;
  const outCount = (ioInfo && ioInfo.outputs.length) || 0;
  ioBtn.innerHTML = `<span class="pmg-camunda-call-link-icon" aria-hidden="true">⇄</span>`
    + `<span class="pmg-camunda-call-link-text">Inputs / Outputs</span>`
    + `<span class="pmg-camunda-action-count">${inCount + outCount}</span>`;
  ioBtn.title = 'Voir les inputs et outputs';
  ioBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.pmgCamundaShowIoPopup(element, ioInfo);
  };
  ov.appendChild(ioBtn);

  // Chip Ouvrir (Call Activity uniquement)
  if (isCall && callTarget) {
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    const shortFile = callTarget.fileName
      ? String(callTarget.fileName).replace(/^.*[\\/]/, '')
      : '';
    const label = callTarget.callName || callTarget.calledElement || 'sous-processus';
    openBtn.className = 'pmg-camunda-call-link pmg-camunda-action-chip pmg-camunda-action-chip--open'
      + (callTarget.fileName ? '' : ' is-disabled');
    if (callTarget.fileName) {
      openBtn.innerHTML = `<span class="pmg-camunda-call-link-icon" aria-hidden="true">↗</span>`
        + `<span class="pmg-camunda-call-link-text">Ouvrir <strong>${esc(label)}</strong></span>`
        + (shortFile ? `<span class="pmg-camunda-call-link-file">${esc(shortFile)}</span>` : '');
      openBtn.title = `Ouvrir le sous-processus : ${callTarget.fileName}`;
      openBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.pmgCamundaFollowCallLink(callTarget);
      };
    } else {
      openBtn.innerHTML = `<span class="pmg-camunda-call-link-icon">⚠️</span>`
        + `<span class="pmg-camunda-call-link-text">${callTarget.calledElement
          ? `Introuvable : ${esc(callTarget.calledElement)}`
          : 'Sans calledElement'}</span>`;
      openBtn.disabled = true;
    }
    ov.appendChild(openBtn);
  }

  ov.addEventListener('mousedown', (e) => e.stopPropagation());
  ov.addEventListener('click', (e) => e.stopPropagation());
  canvasEl.appendChild(ov);

  window.pmgCamundaActiveCallLink = {
    elementId: element.id,
    target: callTarget,
    io: ioInfo
  };
  window.pmgCamundaPositionCallLink();

  const hint = document.getElementById('pmgCamundaSyncHint');
  if (hint) {
    const parts = ['Actions affichées'];
    parts.push('⇄ Inputs/Outputs');
    if (isCall) parts.push('↗ Ouvrir sous-processus');
    hint.textContent = parts.join(' · ');
  }
};

/**
 * Mini popup Inputs / Outputs à côté de l'activité (ne la masque pas).
 * L'activité reste visible avec son animation de focus.
 */
window.pmgCamundaShowIoPopup = function(element, ioInfo) {
  const info = ioInfo || window.pmgCamundaResolveElementIo(element);
  if (!info) return;

  window.pmgCamundaHideIoPopup();
  const canvasEl = document.getElementById('pmgCamundaViewerCanvas');
  if (!canvasEl) return;
  if (getComputedStyle(canvasEl).position === 'static') {
    canvasEl.style.position = 'relative';
  }

  const esc = window.pmgCamundaEscHtml;
  const chipList = (items, kind) => {
    if (!items.length) {
      return `<div class="pmg-camunda-io-empty">—</div>`;
    }
    return `<ul class="pmg-camunda-io-chips">${items.map((v) =>
      `<li class="pmg-camunda-io-chip pmg-camunda-io-chip--${kind}"><code>${esc(v)}</code></li>`
    ).join('')}</ul>`;
  };

  const pop = document.createElement('div');
  pop.id = 'pmgCamundaIoPopup';
  pop.className = 'pmg-camunda-io-popup pmg-camunda-io-popup--mini';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Inputs et Outputs');
  pop.innerHTML = `
    <header class="pmg-camunda-io-popup-head pmg-camunda-io-popup-head--mini">
      <span class="pmg-camunda-io-mini-title">⇄ I/O</span>
      <button type="button" class="pmg-camunda-io-close" title="Fermer" aria-label="Fermer">✕</button>
    </header>
    <div class="pmg-camunda-io-popup-body pmg-camunda-io-popup-body--mini">
      <section class="pmg-camunda-io-col pmg-camunda-io-col--in">
        <div class="pmg-camunda-io-col-head">
          <span>In</span>
          <span class="pmg-camunda-io-badge">${info.inputs.length}</span>
        </div>
        ${chipList(info.inputs, 'in')}
      </section>
      <section class="pmg-camunda-io-col pmg-camunda-io-col--out">
        <div class="pmg-camunda-io-col-head">
          <span>Out</span>
          <span class="pmg-camunda-io-badge">${info.outputs.length}</span>
        </div>
        ${chipList(info.outputs, 'out')}
      </section>
    </div>
  `;

  pop.querySelector('.pmg-camunda-io-close').onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.pmgCamundaHideIoPopup();
  };
  pop.addEventListener('mousedown', (e) => e.stopPropagation());
  pop.addEventListener('click', (e) => e.stopPropagation());

  canvasEl.appendChild(pop);
  window.pmgCamundaPositionCallLink();

  requestAnimationFrame(() => {
    pop.classList.add('is-open');
  });
};

window.pmgCamundaFollowCallLink = async function(target) {
  const t = target || (window.pmgCamundaActiveCallLink && window.pmgCamundaActiveCallLink.target);
  window.pmgCamundaHideCallLink();
  if (!t || !t.fileName) return;
  if (t.fileName === window.pmgCamundaSelectedFile) {
    const hint = document.getElementById('pmgCamundaSyncHint');
    if (hint) hint.textContent = `📂 Déjà sur ${t.fileName}`;
    return;
  }
  await window.pmgCamundaNavigateToFile(t.fileName, {
    callName: t.callName,
    calledElement: t.calledElement,
    fromLabel: window.pmgCamundaSelectedFile || '',
    pushCurrent: true
  });
};

/** @deprecated alias */
window.pmgCamundaShowCallLink = function(element) {
  window.pmgCamundaShowElementActions(element);
};
window.pmgCamundaOpenCallActivity = function(element) {
  window.pmgCamundaShowElementActions(element);
};

window.pmgCamundaBindViewerInteractions = function(viewer) {
  if (!viewer || typeof viewer.get !== 'function') return;
  try {
    const eventBus = viewer.get('eventBus');
    const canvas = viewer.get('canvas');
    const elementRegistry = viewer.get('elementRegistry');
    if (!eventBus) return;

    window.pmgCamundaHideCallLink();

    if (elementRegistry && canvas) {
      elementRegistry.forEach((el) => {
        if (window.pmgCamundaIsInteractiveElement(el)) {
          try { canvas.addMarker(el.id, 'bpmn-call-drillable'); } catch (_) {}
        }
      });
    }

    eventBus.on('element.click', (e) => {
      const el = e && e.element;
      if (!el || el.waypoints) return;
      if (window.pmgCamundaIsInteractiveElement(el)) {
        window.pmgCamundaShowElementActions(el);
      } else {
        window.pmgCamundaHideCallLink();
      }
    });

    const reposition = () => window.pmgCamundaPositionCallLink();
    eventBus.on('canvas.viewbox.changed', reposition);
    eventBus.on('canvas.resized', reposition);
  } catch (err) {
    console.warn('Bind interactions Camunda PMG:', err);
  }
};

// Fermer le dropdown fichier au clic extérieur
if (!window._pmgCamundaFilePickerDocBound) {
  window._pmgCamundaFilePickerDocBound = true;
  document.addEventListener('click', (e) => {
    const picker = document.getElementById('pmgCamundaFilePicker');
    const dd = document.getElementById('pmgCamundaFileDropdown');
    if (!picker || !dd || dd.hasAttribute('hidden')) return;
    if (!picker.contains(e.target)) window.pmgCamundaCloseFileDropdown();
  });
}

window.pmgCamundaPendingFocusId = null;
window.pmgCamundaFocusedElementId = null;
window.pmgCamundaLoadGeneration = 0;

window.pmgCamundaLoadSelectedFile = async function() {
  if (window._pmgCamundaSuppressSelectChange) return;

  const select = document.getElementById('pmgCamundaFileSelect');
  const canvasEl = document.getElementById('pmgCamundaViewerCanvas');
  const viewerContainer = document.getElementById('pmgCamundaViewerContainer');
  if (!canvasEl) return;

  const loadId = ++window.pmgCamundaLoadGeneration;
  const fileName = (select && select.value) || window.pmgCamundaSelectedFile;
  window.pmgCamundaSelectedFile = fileName || null;

  const entries = window.pmgCurrentFileEntries || [];
  const entry = entries.find((e) => e.fileName === fileName) || entries[0];

  // Détacher l'ancienne instance AVANT clearFocus pour éviter .get() sur un viewer détruit
  window.pmgCamundaHideCallLink();
  const prevViewer = window.pmgCamundaViewerInstance;
  window.pmgCamundaViewerInstance = null;
  window.pmgCamundaFocusedElementId = null;
  canvasEl.classList.remove('bpmn-canvas-focused');
  if (prevViewer) {
    try { prevViewer.destroy(); } catch (e) {}
  }
  canvasEl.innerHTML = '';

  if (!entry || !entry.content) {
    canvasEl.innerHTML = '<div style="padding:40px; text-align:center; color:var(--text-tertiary);">Importez des fichiers BPMN à l’étape 1 pour afficher le diagramme.</div>';
    return;
  }

  const ViewerCtor = window.pmgCamundaGetViewerCtor();
  if (!ViewerCtor) {
    canvasEl.innerHTML = '<div style="padding:40px; text-align:center; color:var(--err);">Bibliothèque bpmn-js (NavigatedViewer) indisponible.</div>';
    return;
  }

  // S'assurer que le conteneur est visible avant d'instancier bpmn-js
  if (viewerContainer) viewerContainer.style.display = 'block';
  // Attendre 1-2 frames pour que le layout (camunda-only / split) calcule la taille
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if (loadId !== window.pmgCamundaLoadGeneration) return;

  let viewer = null;
  try {
    viewer = new ViewerCtor({ container: canvasEl });
    if (loadId !== window.pmgCamundaLoadGeneration) {
      try { viewer.destroy(); } catch (_) {}
      return;
    }
    // Ne PAS publier l'instance avant importXML — un load concurrent pourrait
    // la détruire pendant l'await et provoquer "Cannot read properties of null (reading 'get')"
    await viewer.importXML(entry.content);
    if (loadId !== window.pmgCamundaLoadGeneration) {
      try { viewer.destroy(); } catch (_) {}
      return;
    }

    if (!viewer || typeof viewer.get !== 'function') {
      throw new Error('Viewer bpmn-js indisponible après importXML.');
    }
    const canvas = viewer.get('canvas');
    if (!canvas) {
      throw new Error('Canvas bpmn-js indisponible après importXML.');
    }

    window.pmgCamundaViewerInstance = viewer;
    try {
      if (typeof canvas.resized === 'function') canvas.resized();
    } catch (_) {}
    canvas.zoom('fit-viewport');
    window.pmgCamundaBindViewerInteractions(viewer);
    window.pmgCamundaSyncFilePickerUI();

    const pending = window.pmgCamundaPendingFocusId;
    window.pmgCamundaPendingFocusId = null;
    if (pending) {
      setTimeout(() => {
        if (loadId === window.pmgCamundaLoadGeneration) {
          window.pmgCamundaFocusElement(pending);
        }
      }, 40);
    }
  } catch (err) {
    try { if (viewer) viewer.destroy(); } catch (_) {}
    if (window.pmgCamundaViewerInstance === viewer) {
      window.pmgCamundaViewerInstance = null;
    }
    if (loadId !== window.pmgCamundaLoadGeneration) return;
    console.error('Erreur vue Camunda PMG:', err);
    canvasEl.innerHTML = `<div style="padding:40px; text-align:center; color:#dc2626;"><strong>Erreur d’affichage :</strong><p>${String(err && err.message ? err.message : err)}</p></div>`;
  }
};

window.pmgCamundaZoomIn = function() {
  const viewer = window.pmgCamundaViewerInstance;
  if (!viewer || typeof viewer.get !== 'function') return;
  try {
    const canvas = viewer.get('canvas');
    if (canvas) canvas.zoom(canvas.zoom() * 1.25);
  } catch (_) {}
};

window.pmgCamundaZoomOut = function() {
  const viewer = window.pmgCamundaViewerInstance;
  if (!viewer || typeof viewer.get !== 'function') return;
  try {
    const canvas = viewer.get('canvas');
    if (canvas) canvas.zoom(canvas.zoom() * 0.8);
  } catch (_) {}
};

window.pmgCamundaZoomFit = function() {
  const viewer = window.pmgCamundaViewerInstance;
  if (!viewer || typeof viewer.get !== 'function') return;
  window.pmgCamundaClearFocus();
  try {
    const canvas = viewer.get('canvas');
    if (canvas) canvas.zoom('fit-viewport');
  } catch (_) {}
};

window.pmgCamundaClearFocus = function() {
  window.pmgCamundaFocusedElementId = null;
  window.pmgCamundaHideCallLink();
  const canvasEl = document.getElementById('pmgCamundaViewerCanvas');
  if (canvasEl) canvasEl.classList.remove('bpmn-canvas-focused');

  document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-card.is-camunda-focused')
    .forEach(el => el.classList.remove('is-camunda-focused'));

  const viewer = window.pmgCamundaViewerInstance;
  if (!viewer || typeof viewer.get !== 'function') return;
  try {
    const canvas = viewer.get('canvas');
    const elementRegistry = viewer.get('elementRegistry');
    if (!canvas || !elementRegistry) return;
    elementRegistry.forEach(el => {
      try { canvas.removeMarker(el.id, 'bpmn-highlight-focus'); } catch (_) {}
    });
  } catch (_) {}
};

/** Ancre le scroll de la page sur la barre Zoom / Ajuster / Focus. */
window.pmgCamundaScrollToZoomBar = function() {
  const zoomBar = document.getElementById('pmgCamundaZoomBar');
  const viewerContainer = document.getElementById('pmgCamundaViewerContainer');
  if (!zoomBar || !viewerContainer || viewerContainer.style.display === 'none') return;
  try {
    zoomBar.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (_) {
    try { zoomBar.scrollIntoView(true); } catch (__) {}
  }
};

/**
 * Depuis Camunda BPMN : surligne + scroll la carte correspondante dans l'arborescence.
 * @param {string} elementId id BPMN
 * @param {string} [fileName] fichier courant (désambiguïse les process partagés)
 * @returns {boolean}
 */
window.pmgHighlightActivityInTree = function(elementId, fileName) {
  const treeBox = document.getElementById('pmgVisualTreeBox');
  if (!treeBox || !elementId) return false;

  document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-card.is-camunda-focused')
    .forEach((el) => el.classList.remove('is-camunda-focused'));

  const cards = Array.from(treeBox.querySelectorAll('.pmg-tree-card[data-bpmn-id]'));
  const currentFile = fileName || window.pmgCamundaSelectedFile || '';
  let card = cards.find((c) =>
    c.getAttribute('data-bpmn-id') === elementId
    && currentFile
    && c.getAttribute('data-file-name') === currentFile
  );
  if (!card) {
    card = cards.find((c) => c.getAttribute('data-bpmn-id') === elementId);
  }
  if (!card) return false;

  // Déplier les ancêtres (ul repliés + carte projet)
  let node = card.closest('li.pmg-tree-node');
  while (node) {
    const parentUl = node.parentElement;
    if (parentUl && parentUl.tagName === 'UL') {
      parentUl.style.display = 'block';
      const parentLi = parentUl.closest('li.pmg-tree-node');
      if (parentLi) {
        const toggle = parentLi.querySelector(':scope > .pmg-tree-card .tree-toggle-btn, :scope > .pmg-tree-card button.tree-toggle-btn');
        if (toggle) toggle.textContent = '▼';
      }
    }
    const parentCard = node.closest('.pmg-tree-parent-card');
    if (parentCard) {
      parentCard.classList.remove('is-collapsed');
      const body = parentCard.querySelector('.pmg-tree-parent-body');
      if (body) body.style.display = 'block';
      const pToggle = parentCard.querySelector('.pmg-tree-parent-toggle');
      if (pToggle) {
        pToggle.textContent = '▼';
        pToggle.setAttribute('aria-expanded', 'true');
      }
    }
    node = parentUl ? parentUl.closest('li.pmg-tree-node') : null;
  }

  card.classList.add('is-camunda-focused');

  // Scroll dans le conteneur arbre (sans bouger le viewer Camunda)
  try {
    const boxRect = treeBox.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const offset = cardRect.top - boxRect.top - (boxRect.height / 2) + (cardRect.height / 2);
    treeBox.scrollTop += offset;
  } catch (_) {
    try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (__) {}
  }

  const hint = document.getElementById('pmgCamundaSyncHint');
  if (hint) {
    const nameEl = card.querySelector('strong');
    const label = nameEl ? nameEl.textContent.trim() : elementId;
    hint.textContent = `🌳 Pointé dans l'arborescence : ${label}`;
  }
  return true;
};

/** Centre et surligne un élément BPMN dans la vue Camunda (id technique BPMN). */
window.pmgCamundaFocusElement = function(elementId) {
  const viewer = window.pmgCamundaViewerInstance;
  if (!elementId || !viewer || typeof viewer.get !== 'function') return false;
  try {
    const canvas = viewer.get('canvas');
    const elementRegistry = viewer.get('elementRegistry');
    if (!canvas || !elementRegistry) return false;
    const canvasEl = document.getElementById('pmgCamundaViewerCanvas');

    elementRegistry.forEach(el => {
      try { canvas.removeMarker(el.id, 'bpmn-highlight-focus'); } catch (_) {}
    });

    const shape = elementRegistry.get(elementId);
    if (!shape) {
      if (canvasEl) canvasEl.classList.remove('bpmn-canvas-focused');
      return false;
    }

    if (canvasEl) canvasEl.classList.add('bpmn-canvas-focused');
    canvas.addMarker(elementId, 'bpmn-highlight-focus');
    window.pmgCamundaFocusedElementId = elementId;

    // Centrer uniquement dans le canvas bpmn-js (sans scroller la page / l'arbre)
    const pageX = window.scrollX || window.pageXOffset || 0;
    const pageY = window.scrollY || window.pageYOffset || 0;
    try {
      canvas.scrollToElement(shape);
    } catch (_) {
      if (shape.x !== undefined && shape.y !== undefined) {
        const w = Math.max((shape.width || 100) * 4, 480);
        const h = Math.max((shape.height || 80) * 4, 320);
        canvas.viewbox({
          x: shape.x - w * 0.35,
          y: shape.y - h * 0.35,
          width: w,
          height: h
        });
      }
    }
    // Restaurer la position de scroll de la page si le navigateur l'a déplacée
    window.scrollTo(pageX, pageY);
    return true;
  } catch (err) {
    console.warn('Focus Camunda PMG impossible:', err);
    return false;
  }
};

/** Retrouve une activité PMG par uniqueId / id BPMN (+ fichier optionnel). */
window.pmgFindActivityForCamundaFocus = function(elementId, uniqueId, fileName) {
  const pools = [
    window.pmgTempSubprocesses,
    window.pmgActivities,
    window.pmgBatchResult && window.pmgBatchResult.structuredActivities
  ].filter((arr) => Array.isArray(arr) && arr.length);
  const seen = new Set();
  for (let p = 0; p < pools.length; p++) {
    const list = pools[p];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a) continue;
      const key = a.uniqueId || `${a.id}|${a.fileName || ''}|${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (uniqueId && a.uniqueId === uniqueId) return a;
    }
  }
  for (let p = 0; p < pools.length; p++) {
    const list = pools[p];
    const hit = list.find((a) => a && a.id === elementId && (!fileName || !a.fileName || a.fileName === fileName));
    if (hit) return hit;
  }
  for (let p = 0; p < pools.length; p++) {
    const hit = pools[p].find((a) => a && a.id === elementId);
    if (hit) return hit;
  }
  return null;
};

/** Cherche quel fichier BPMN du lot contient l'id d'élément (scan texte XML rapide). */
window.pmgCamundaFindFileContainingElement = function(elementId, preferredFiles) {
  if (!elementId) return '';
  const entries = window.pmgCurrentFileEntries || [];
  if (!entries.length) return '';
  const needle = `id="${elementId}"`;
  const needle2 = `id='${elementId}'`;
  const prefer = Array.isArray(preferredFiles) ? preferredFiles.filter(Boolean) : [];
  const tryEntry = (e) => {
    if (!e || !e.content) return false;
    const c = String(e.content);
    return c.includes(needle) || c.includes(needle2);
  };
  for (let i = 0; i < prefer.length; i++) {
    const e = entries.find((x) => x && x.fileName === prefer[i]);
    if (tryEntry(e)) return e.fileName;
  }
  for (let i = 0; i < entries.length; i++) {
    if (tryEntry(entries[i])) return entries[i].fileName;
  }
  return '';
};

/**
 * Depuis l'arborescence : charge le bon fichier BPMN (tous niveaux), puis focus l'activité / event.
 * @param {string} elementId id BPMN (pas uniqueId)
 * @param {string} [fileName] fichier BPMN contenant l'élément
 * @param {string} [uniqueId] pour surligner la carte dans l'arbre
 * @param {string} [rootParentId] projet à sélectionner
 */
window.focusPmgActivityInCamundaView = async function(elementId, fileName, uniqueId, rootParentId) {
  if (!elementId) return;

  const pageX = window.scrollX || window.pageXOffset || 0;
  const pageY = window.scrollY || window.pageYOffset || 0;
  const treeBox = document.getElementById('pmgVisualTreeBox');
  const treeScroll = treeBox ? treeBox.scrollTop : 0;
  const restoreScroll = () => {
    window.scrollTo(pageX, pageY);
    if (treeBox) treeBox.scrollTop = treeScroll;
  };

  const viewerContainer = document.getElementById('pmgCamundaViewerContainer');
  const companionVisible = viewerContainer && viewerContainer.style.display !== 'none'
    && viewerContainer.classList.contains('pmg-camunda-viewer-container--companion');
  if (window.pmgUiViewMode !== 'camunda' && !companionVisible) {
    if (!window.isPmgCamundaCompanionMode()) {
      window.setPmgActivityOrderMode(window.pmgActivityOrderMode === 'xml' ? 'flow' : (window.pmgActivityOrderMode || 'flow'));
    } else if (typeof window.showPmgCamundaCompanion === 'function') {
      window.showPmgCamundaCompanion();
    }
  }

  // Surlignage arbre (uniqueId prioritaire, sinon id BPMN + fichier)
  document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-card.is-camunda-focused')
    .forEach((el) => el.classList.remove('is-camunda-focused'));
  if (uniqueId) {
    const cards = document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-card[data-unique-id]');
    let card = null;
    cards.forEach((el) => {
      if (!card && el.getAttribute('data-unique-id') === uniqueId) card = el;
    });
    if (card) {
      card.classList.add('is-camunda-focused');
      try {
        const treeBox = document.getElementById('pmgVisualTreeBox');
        if (treeBox) {
          const boxRect = treeBox.getBoundingClientRect();
          const cardRect = card.getBoundingClientRect();
          treeBox.scrollTop += cardRect.top - boxRect.top - (boxRect.height / 2) + (cardRect.height / 2);
        }
      } catch (_) {}
    } else if (typeof window.pmgHighlightActivityInTree === 'function') {
      window.pmgHighlightActivityInTree(elementId, fileName);
    }
  } else if (typeof window.pmgHighlightActivityInTree === 'function') {
    window.pmgHighlightActivityInTree(elementId, fileName);
  }

  const act = window.pmgFindActivityForCamundaFocus(elementId, uniqueId, fileName);
  const resolvedRoot = rootParentId || (act && act.rootParentId) || '';
  let targetFile = (act && act.fileName) || fileName || '';

  if (resolvedRoot && resolvedRoot !== window.pmgCamundaSelectedProject) {
    const projSelect = document.getElementById('pmgCamundaProjectSelect');
    if (projSelect && Array.from(projSelect.options).some((o) => o.value === resolvedRoot)) {
      projSelect.value = resolvedRoot;
      window.pmgCamundaSelectedProject = resolvedRoot;
      window.pmgCamundaPopulateFileSelect(false);
    }
  }

  if (!targetFile || !(window.pmgCurrentFileEntries || []).some((e) => e.fileName === targetFile)) {
    targetFile = window.pmgCamundaFindFileContainingElement(elementId, [targetFile, fileName, act && act.fileName])
      || targetFile
      || window.pmgCamundaSelectedFile;
  }

  const select = document.getElementById('pmgCamundaFileSelect');
  const ensureFileInSelect = (fn) => {
    if (!fn || !select) return false;
    if (Array.from(select.options).some((o) => o.value === fn)) return true;
    const entries = window.pmgCurrentFileEntries || [];
    const entry = entries.find((e) => e && e.fileName === fn);
    if (!entry) return false;
    // Recalculer la liste projet (linkedSubprocesses) puis ajouter l'option si besoin
    if (resolvedRoot) {
      window.pmgCamundaSelectedProject = resolvedRoot;
      window.pmgCamundaPopulateFileSelect(false);
    }
    if (!Array.from(select.options).some((o) => o.value === fn)) {
      const opt = document.createElement('option');
      opt.value = fn;
      opt.textContent = window.pmgCamundaGetFileLabel(fn, false);
      select.appendChild(opt);
    }
    return Array.from(select.options).some((o) => o.value === fn);
  };

  const loadAndFocus = async (fn) => {
    if (!fn) return false;
    if (!ensureFileInSelect(fn)) return false;
    select.value = fn;
    window.pmgCamundaSelectedFile = fn;
    window.pmgCamundaPendingFocusId = elementId;
    window.pmgCamundaSyncFilePickerUI();
    await window.pmgCamundaLoadSelectedFile();
    return true;
  };

  const currentFile = (select && select.value) || window.pmgCamundaSelectedFile;
  if (targetFile && targetFile !== currentFile) {
    const loaded = await loadAndFocus(targetFile);
    restoreScroll();
    requestAnimationFrame(restoreScroll);
    setTimeout(restoreScroll, 50);
    if (loaded) return;
  }

  if (!window.pmgCamundaViewerInstance) {
    window.pmgCamundaPendingFocusId = elementId;
    if (targetFile) {
      await loadAndFocus(targetFile);
    } else {
      await window.pmgCamundaLoadSelectedFile();
    }
    restoreScroll();
    requestAnimationFrame(restoreScroll);
    return;
  }

  let ok = window.pmgCamundaFocusElement(elementId);
  if (!ok) {
    // Mauvais diagramme chargé : retrouver le fichier qui contient vraiment l'élément
    const found = window.pmgCamundaFindFileContainingElement(elementId, [targetFile, currentFile, fileName]);
    if (found && found !== currentFile) {
      await loadAndFocus(found);
    } else if (targetFile && targetFile === currentFile) {
      // Réessayer après un tick (diagramme pas encore prêt)
      setTimeout(() => window.pmgCamundaFocusElement(elementId), 60);
    }
  }
  restoreScroll();
  requestAnimationFrame(restoreScroll);
  setTimeout(restoreScroll, 50);
};

/** Délégation de clic arbre → focus Camunda (tous niveaux, sans inline onclick fragile). */
window.pmgBindVisualTreeCamundaFocus = function() {
  const box = document.getElementById('pmgVisualTreeBox');
  if (!box || box._pmgCamundaFocusBound) return;
  box._pmgCamundaFocusBound = true;
  box.addEventListener('click', (ev) => {
    if (ev.target && ev.target.closest && ev.target.closest('.tree-toggle-btn')) return;
    const card = ev.target && ev.target.closest ? ev.target.closest('.pmg-tree-card[data-bpmn-id]') : null;
    if (!card) return;
    const elementId = card.getAttribute('data-bpmn-id') || '';
    if (!elementId) return;
    ev.preventDefault();
    window.focusPmgActivityInCamundaView(
      elementId,
      card.getAttribute('data-file-name') || '',
      card.getAttribute('data-unique-id') || '',
      card.getAttribute('data-root-parent-id') || ''
    );
  });
};

window.openPmgParentProcessModal = function() {
  const modal = document.getElementById('modalPmgParentProcesses');
  if (!modal) return;
  modal.style.display = 'flex';
  window.renderPmgParentProcessModalContent();
};

window.closePmgParentProcessModal = function() {
  const modal = document.getElementById('modalPmgParentProcesses');
  if (modal) modal.style.display = 'none';
};

window.renderPmgParentProcessModalContent = function() {
  const modalBody = document.getElementById('pmgParentProcessModalBody');
  if (!modalBody) return;

  const batch = window.pmgBatchResult;
  if (!batch || !batch.processCatalog || batch.processCatalog.size === 0) {
    modalBody.innerHTML = '<div style="padding:25px; text-align:center; color:var(--text-tertiary);">⚠️ Aucun processus BPMN chargé. Veuillez importer des fichiers BPMN à l\'étape 1.</div>';
    return;
  }

  const rootList = batch.rootProcesses || [];
  const rootOrder = new Map(rootList.map((r, i) => [r.id, i]));
  const shared = batch.sharedSubprocesses || [];
  const sharedMap = new Map(shared.map(s => [s.processId, s]));

  // Trier : 1) Processus parents sélectionnés (P1, P2, P3...) en tout premier,
  //         2) Sous-processus partagés, 3) Sous-processus dédiés par nom
  const sortedEntries = Array.from(batch.processCatalog.entries()).sort(([idA, procA], [idB, procB]) => {
    const isRootA = rootOrder.has(idA);
    const isRootB = rootOrder.has(idB);
    if (isRootA && isRootB) return rootOrder.get(idA) - rootOrder.get(idB);
    if (isRootA !== isRootB) return isRootA ? -1 : 1;

    const isSharedA = sharedMap.has(idA);
    const isSharedB = sharedMap.has(idB);
    if (isSharedA !== isSharedB) return isSharedA ? -1 : 1;

    return String(procA.name || idA).localeCompare(String(procB.name || idB), 'fr', { sensitivity: 'base' });
  });

  let rowsHtml = '';
  let parentIndex = 1;

  for (const [procId, proc] of sortedEntries) {
    const isRoot = rootOrder.has(procId);
    const sharedInfo = sharedMap.get(procId);
    const actCount = proc.activities ? proc.activities.length : 0;
    
    let statusBadge = '';
    if (isRoot) {
      statusBadge = `<span style="display:inline-block; background:rgba(99, 102, 241, 0.15); color:#6366f1; border:1px solid rgba(99, 102, 241, 0.3); padding:3px 10px; border-radius:12px; font-size:11px; font-weight:700; line-height:1.35;">🌟 Processus Parent (P${parentIndex++})</span>`;
    } else if (sharedInfo) {
      statusBadge = `<span class="pmg-shared-pill" style="display:inline-block; white-space:normal; line-height:1.35;">🔗 Sous-processus Partagé (${sharedInfo.callerCount} appelants : ${escHtml(sharedInfo.sharedParentNames.join(', '))})</span>`;
    } else {
      const callerNames = (proc.callers || []).map(c => c.callerProcName || c.callerProcId).join(', ') || 'Call Activity';
      statusBadge = `<span style="display:inline-block; background:rgba(59, 130, 246, 0.12); color:var(--brand-primary); padding:3px 8px; border-radius:12px; font-size:11px; font-weight:600; line-height:1.35;">📁 Sous-processus dédié (Appelé par : ${escHtml(callerNames)})</span>`;
    }

    rowsHtml += `
      <tr style="border-bottom:1px solid var(--border-color);${isRoot ? ' background:rgba(99, 102, 241, 0.04);' : ''}">
        <td style="padding:12px 10px; text-align:center;">
          <input type="checkbox" class="pmg-parent-select-cb" data-proc-id="${escAttr(procId)}" ${isRoot ? 'checked' : ''} style="transform:scale(1.25); cursor:pointer;">
        </td>
        <td style="padding:12px 10px;">
          <strong style="color:var(--text-primary); font-size:13px;">${escHtml(proc.name)}</strong>
          <div style="font-size:11px; color:var(--text-tertiary); font-family:var(--font-mono); margin-top:2px;">ID: <code>${escHtml(procId)}</code></div>
        </td>
        <td style="padding:12px 10px; text-align:center;">
          <span style="font-weight:700; color:var(--ok); font-size:12.5px; background:rgba(16, 185, 129, 0.1); padding:2px 8px; border-radius:10px;">${actCount}</span>
        </td>
        <td style="padding:12px 10px;">
          ${statusBadge}
        </td>
      </tr>
    `;
  }

  modalBody.innerHTML = `
    <div style="margin-bottom:14px; background:rgba(0, 156, 215, 0.05); border:1px solid rgba(0, 156, 215, 0.2); border-radius:6px; padding:12px 16px; font-size:12px; color:var(--text-secondary); line-height:1.5;">
      💡 <strong>Conseil d'Architecture BPMN &amp; Gouvernance :</strong> Cochez les processus qui constituent les <strong>Parents Principaux (P1, P2, P3...)</strong>. Leurs sous-processus et Call Activities seront automatiquement branchés. Les sous-processus appelés par plusieurs parents sont automatiquement détectés comme <strong>Sous-processus Partagés 🔗</strong>.
    </div>

    <div style="border:1px solid var(--border-color); border-radius:var(--border-radius-md); overflow-x:auto; background:var(--bg-card);">
      <table style="width:100%; font-size:12px; border-collapse:collapse;">
        <thead>
          <tr style="background:var(--bg-card); border-bottom:1px solid var(--border-color); text-align:left;">
            <th style="padding:10px; width:46px; text-align:center;"></th>
            <th style="padding:10px;">Nom du parent</th>
            <th style="padding:10px; width:90px; text-align:center;">Activités</th>
            <th style="padding:10px;">Statut / Dépendances</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
};

window.applyPmgParentProcessSelection = function() {
  const cbs = document.querySelectorAll('.pmg-parent-select-cb:checked');
  const selectedIds = Array.from(cbs).map(cb => cb.getAttribute('data-proc-id')).filter(Boolean);

  if (selectedIds.length === 0) {
    alert("Veuillez sélectionner au moins un processus parent racine.");
    return;
  }

  window.pmgExplicitParents = new Set(selectedIds);

  if (window.pmgCurrentFileEntries) {
    const batchResult = window.parseBpmnBatchForPmg(window.pmgCurrentFileEntries);
    window.populatePmgAllStepsFromBpmnBatch(batchResult);
  }

  window.closePmgParentProcessModal();
  alert(`✅ Configuration appliquée avec succès : ${selectedIds.length} processus parent(s) racine(s) configuré(s).`);
};

window.resetPmgParentDetectionToAuto = function() {
  window.pmgExplicitParents = null;
  if (window.pmgCurrentFileEntries) {
    const batchResult = window.parseBpmnBatchForPmg(window.pmgCurrentFileEntries);
    window.populatePmgAllStepsFromBpmnBatch(batchResult);
  }
  window.renderPmgParentProcessModalContent();
};

window.toggleAllPmgProcessesAsParents = function(selectAll) {
  document.querySelectorAll('.pmg-parent-select-cb').forEach(cb => {
    cb.checked = selectAll;
  });
};

window.renderPmgParentFilterBar = function() {
  const container = document.getElementById('pmgParentChipsList');
  const badge = document.getElementById('pmgParentCountBadge');
  if (!container) return;

  const batch = window.pmgBatchResult;
  if (!batch || !batch.rootProcesses || batch.rootProcesses.length === 0) {
    container.innerHTML = '<span style="color: var(--text-tertiary); font-size: 11.5px;">Chargez des fichiers BPMN pour voir les filtres par processus parent...</span>';
    if (badge) badge.textContent = 'En attente de BPMN';
    return;
  }

  const roots = batch.rootProcesses;
  const allActs = window.pmgTempSubprocesses || window.pmgActivities || [];

  if (window.pmgParentFilter === 'shared_only') {
    window.pmgParentFilter = 'all';
  }

  if (badge) {
    const pLabel = roots.map((r, i) => `P${i + 1}`).join(', ');
    badge.classList.remove('pmg-parent-count-badge-btn');
    badge.removeAttribute('role');
    badge.removeAttribute('tabindex');
    badge.removeAttribute('title');
    badge.onclick = null;
    badge.onkeydown = null;
    badge.textContent = `${roots.length} Parent${roots.length > 1 ? 's' : ''} (${pLabel})`;
  }

  const currentFilter = window.pmgParentFilter || 'all';

  let html = `
    <button class="pmg-filter-chip ${currentFilter === 'all' ? 'active' : ''}" onclick="setPmgParentFilter('all')">
      🌐 Tous les Processus Parents (${allActs.length})
    </button>
  `;

  roots.forEach((root, idx) => {
    const rootActs = allActs.filter(a => a.rootParentId === root.id);
    const isAct = currentFilter === root.id;
    html += `
      <button class="pmg-filter-chip ${isAct ? 'active' : ''}" onclick="setPmgParentFilter('${escAttr(root.id)}')">
        🏛️ P${idx + 1}: ${escHtml(root.name)} (${rootActs.length})
      </button>
    `;
  });

  container.innerHTML = html;
};

window.closePmgSharedGuideModal = function() {
  const existing = document.getElementById('pmgSharedGuideModalContainer');
  if (existing) existing.remove();
  if (window._pmgSharedGuideEscHandler) {
    document.removeEventListener('keydown', window._pmgSharedGuideEscHandler);
    window._pmgSharedGuideEscHandler = null;
  }
};

window.openPmgSharedGuideModal = function(focusMode = 'overview') {
  window.closePmgSharedGuideModal();

  const batch = window.pmgBatchResult || {};
  const roots = batch.rootProcesses || [];
  const shared = batch.sharedSubprocesses || [];
  const catalog = batch.processCatalog || null;
  const allActs = window.pmgTempSubprocesses || window.pmgActivities || [];
  const sharedActs = allActs.filter(a => a && a.isSharedSubprocess);

  // Compter les activités extraites dans l'arborescence par sous-processus partagé
  const actsCountBySharedProc = new Map();
  sharedActs.forEach(a => {
    const pid = a.parentProcessId || a.calledElement || '';
    if (pid) actsCountBySharedProc.set(pid, (actsCountBySharedProc.get(pid) || 0) + 1);
  });

  const sharedRowsData = shared.map(s => {
    const procData = catalog && typeof catalog.get === 'function' ? catalog.get(s.processId) : null;
    const displayName = s.processName || (procData && procData.name) || s.name || s.processId;
    const modelActsCount = procData && Array.isArray(procData.activities) ? procData.activities.length : 0;
    const callerCount = s.callerCount || (s.callers ? s.callers.length : 2);
    const treeActsCount = actsCountBySharedProc.get(s.processId) || 0;
    return { s, displayName, modelActsCount, callerCount, treeActsCount };
  });

  const exampleRow = sharedRowsData.find(r => r.modelActsCount > 0 && r.treeActsCount > 0) || sharedRowsData[0] || null;
  const exampleTextCard1 = exampleRow
    ? `<div style="margin-top:6px; font-size:11px; color:#4f46e5; background:rgba(99, 102, 241, 0.08); padding:5px 8px; border-radius:6px;">Ex. : <strong>${escHtml(exampleRow.displayName)}</strong> (${exampleRow.modelActsCount} activités) est appelé <strong>${exampleRow.callerCount} fois</strong>.</div>`
    : '';
  const exampleTextCard2 = exampleRow
    ? `<div style="margin-top:6px; font-size:11px; color:#be185d; background:rgba(236, 72, 153, 0.08); padding:5px 8px; border-radius:6px;">Ex. : ${exampleRow.modelActsCount} act. × ${exampleRow.callerCount} appels = <strong>${exampleRow.treeActsCount}</strong>. Somme des ${shared.length} lignes = <strong>${sharedActs.length}</strong>.</div>`
    : '';

  const rowsHtml = sharedRowsData.length > 0
    ? sharedRowsData.map(({ s, displayName, modelActsCount, callerCount, treeActsCount }) => {
        const callersList = (s.sharedParentNames && s.sharedParentNames.length)
          ? s.sharedParentNames.map(n => `<span style="display:inline-block; margin:2px 4px 2px 0; padding:2px 8px; border-radius:999px; font-size:11px; background:rgba(99, 102, 241, 0.1); color:#4f46e5; border:1px solid rgba(99, 102, 241, 0.22);">${escHtml(n)}</span>`).join('')
          : '<span style="color:var(--text-tertiary);">Plusieurs appelants</span>';
        const formulaSub = modelActsCount > 0
          ? `<div style="font-size:10.5px; color:var(--text-tertiary); margin-top:3px; white-space:nowrap;">${modelActsCount} × ${callerCount} appels</div>`
          : '';
        return `
          <tr style="border-bottom:1px solid var(--border-color);">
            <td style="padding:10px 12px;">
              <strong style="color:var(--text-primary); font-size:12.5px;">${escHtml(displayName)}</strong>
            </td>
            <td style="padding:10px 12px;">
              <div style="font-size:11px; font-weight:700; color:#be185d; margin-bottom:3px;">${callerCount} appel${callerCount > 1 ? 's' : ''}</div>
              <div>${callersList}</div>
            </td>
            <td style="padding:10px 12px; text-align:center;">
              <span style="font-weight:700; color:var(--ok); font-size:12px; background:rgba(16, 185, 129, 0.1); padding:3px 10px; border-radius:999px;">${treeActsCount}</span>
              ${formulaSub}
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="3" style="padding:18px; text-align:center; color:var(--text-tertiary); font-size:12px;">Aucun sous-processus partagé détecté dans les projets actuellement importés.</td></tr>`;

  const totalFooterHtml = sharedRowsData.length > 0
    ? `<tfoot>
        <tr style="background:rgba(15, 23, 42, 0.03); border-top:1px solid var(--border-color); font-weight:700;">
          <td colspan="2" style="padding:9px 12px; font-size:12px; color:var(--text-primary);">Total (${shared.length} sous-processus partagés)</td>
          <td style="padding:9px 12px; text-align:center; font-size:12.5px; color:#db2777;">${sharedActs.length} act.</td>
        </tr>
      </tfoot>`
    : '';

  const host = document.createElement('div');
  host.id = 'pmgSharedGuideModalContainer';
  host.className = 'pmg-shared-guide-backdrop';
  host.onclick = (e) => {
    if (e.target === host) window.closePmgSharedGuideModal();
  };

  host.innerHTML = `
    <div class="pmg-shared-guide-dialog" role="dialog" aria-modal="true" aria-labelledby="pmgSharedGuideTitle">
      <div class="pmg-shared-guide-header">
        <div>
          <div id="pmgSharedGuideTitle" style="font-size:15px; font-weight:800; color:var(--text-primary);">
            🔗 Guide : Sous-processus Partagés (${roots.length} projet${roots.length > 1 ? 's' : ''} analysé${roots.length > 1 ? 's' : ''})
          </div>
          <div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">
            D'où viennent les chiffres <strong>${shared.length}</strong> et <strong>${sharedActs.length}</strong> dans votre import ?
          </div>
        </div>
        <button type="button" class="btn-ghost" style="padding:4px 9px; font-size:14px; line-height:1;" onclick="closePmgSharedGuideModal()" aria-label="Fermer">✕</button>
      </div>

      <div class="pmg-shared-guide-body">
        <div class="pmg-shared-guide-cards">
          <div class="pmg-shared-guide-card ${focusMode === 'overview' ? 'is-highlighted' : ''}">
            <div class="pmg-shared-guide-card-num" style="color:#6366f1;">${shared.length}</div>
            <div class="pmg-shared-guide-card-title">Sous-processus BPMN réutilisés</div>
            <div class="pmg-shared-guide-card-desc">
              Ce sont les <strong>${shared.length} fichiers/sous-processus distincts</strong> qui sont appelés <strong>au moins 2 fois</strong> dans vos ${roots.length} projets (listés dans le tableau ci-dessous).
            </div>
            ${exampleTextCard1}
          </div>

          <div class="pmg-shared-guide-card ${focusMode === 'activities' ? 'is-highlighted' : ''}">
            <div class="pmg-shared-guide-card-num" style="color:#db2777;">${sharedActs.length}</div>
            <div class="pmg-shared-guide-card-title">Total d'activités dans l'arbre</div>
            <div class="pmg-shared-guide-card-desc">
              À chaque appel d'un sous-processus partagé, ses activités sont déployées dans l'arborescence. <strong>${sharedActs.length}</strong> est la somme de toutes ces activités (sur ${allActs.length} au total).
            </div>
            ${exampleTextCard2}
          </div>
        </div>

        <div>
          <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:8px;">
            📋 Détail des ${shared.length} sous-processus partagés détectés dans votre import
          </div>
          <div style="border:1px solid var(--border-color); border-radius:8px; overflow-x:auto; background:var(--bg-card);">
            <table style="width:100%; border-collapse:collapse; font-size:12px;">
              <thead>
                <tr style="background:rgba(15, 23, 42, 0.03); border-bottom:1px solid var(--border-color); text-align:left;">
                  <th style="padding:9px 12px; white-space:normal;">Sous-processus partagé</th>
                  <th style="padding:9px 12px; white-space:normal;">Appelé par</th>
                  <th style="padding:9px 12px; width:135px; text-align:center; white-space:normal;">Activités</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
              ${totalFooterHtml}
            </table>
          </div>
        </div>
      </div>

      <div class="pmg-shared-guide-footer">
        <div style="font-size:11.5px; color:var(--text-tertiary);">
          💡 Astuce : cliquez sur le filtre rose <strong>🔗 Sous-processus Partagés</strong> pour isoler ces activités dans l'arbre.
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          ${shared.length > 0 ? `<button type="button" class="btn-primary" style="padding:7px 14px; font-size:12px;" onclick="setPmgParentFilter('shared_only'); closePmgSharedGuideModal();">🔗 Voir les ${sharedActs.length} activités dans l'arbre</button>` : ''}
          <button type="button" class="btn-ghost" style="padding:7px 14px; font-size:12px;" onclick="closePmgSharedGuideModal()">Fermer</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);
  window._pmgSharedGuideEscHandler = (e) => {
    if (e.key === 'Escape') window.closePmgSharedGuideModal();
  };
  document.addEventListener('keydown', window._pmgSharedGuideEscHandler);
};

window.setPmgParentFilter = function(filterVal) {
  window.pmgParentFilter = filterVal;
  window.renderPmgParentFilterBar();
  if (!window._pmgOpeningCamundaFromSummary
      && (window.pmgUiViewMode === 'camunda' || (window.isPmgCamundaCompanionMode && window.isPmgCamundaCompanionMode()))) {
    window.pmgCamundaSelectedProject = (filterVal && filterVal !== 'all' && filterVal !== 'shared_only') ? filterVal : null;
    window.pmgCamundaSelectedFile = null;
    window.pmgCamundaPopulateFileSelect(true);
    window.pmgCamundaLoadSelectedFile();
  }
  if (window.pmgUiViewMode !== 'camunda' && window.renderPmgVisualTree) {
    window.renderPmgVisualTree();
  }
  if (window.renderPmgStep2Kpis) window.renderPmgStep2Kpis();
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
};

// Custom CSV/Excel PMG Import state
window.pmgImportMode = 'excel'; // Always 'excel' (BPMN direct removed)
window.pmgImportMethod = 'steps'; // 'steps' or 'bulk'
window.pmgUseSingleFile = true;
window.pmgActiveStep = 1;

window.pmgRealizationModes = ['SP0', 'Call Activity', 'Manuelle', 'Automatique'];

window.exportPmgStepTemplate = function(step) {
  let filename = `Template_PMG_Etape_${step}.csv`;
  let csvContent = "";

  if (step === 1) {
    csvContent = "ID Activite;Nom Activite;Parent;Type\n" +
                 "ACT_01;Validation Inscription;;Sous-processus\n" +
                 "ACT_02;Vérifier pièces justificatives;Validation Inscription;User Task\n" +
                 "ACT_03;Valider dossier;Validation Inscription;User Task\n";
  } else if (step === 2) {
    csvContent = "ID Activite;Entite Role;Groupe Utilisateurs\n" +
                 "ACT_01;Direction RH;Gestionnaires_RH\n" +
                 "ACT_02;Service Contrôle;Auditeurs_N1\n";
  } else if (step === 3) {
    csvContent = "ID Activite;Variables Entrees;Variables Sorties\n" +
                 "ACT_01;dossierId, demandeurNom;statutValidation, rapportId\n" +
                 "ACT_02;dossierId, piecesArray;piecesConformesFlag\n";
  } else if (step === 4) {
    csvContent = "ID Activite;Mode Realisation;Applicable Dans Quel Cas;Commentaire\n" +
                 "ACT_01;Call Activity;Si dossier complet;Processus sous-traité RH\n" +
                 "ACT_02;Manuelle;Uniquement dossiers prioritaires;Traitement physique requis\n";
  }

  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// Modal Handlers for Realization Modes
window.openPmgRealizationModeModal = function() {
  const modal = document.getElementById('modalPmgRealizationModes');
  if (!modal) return;
  modal.style.display = 'flex';
  window.renderPmgRealizationModesList();
};

window.closePmgRealizationModeModal = function() {
  const modal = document.getElementById('modalPmgRealizationModes');
  if (modal) modal.style.display = 'none';
};

window.renderPmgRealizationModesList = function() {
  const container = document.getElementById('pmgRealizationModesListContainer');
  if (!container) return;

  const defaults = ['SP0', 'Call Activity', 'Manuelle', 'Automatique'];
  let html = '';

  window.pmgRealizationModes.forEach((mode, idx) => {
    const isDefault = defaults.includes(mode);
    html += `
      <div style="display:flex; justify-content:space-between; align-items:center; background:var(--bg-card); padding:6px 10px; border-radius:4px; border:1px solid var(--border-color);">
        <span style="font-size:12px; font-weight:600; color:var(--text-primary);">${mode}</span>
        ${!isDefault ? `<button class="btn-ghost" style="padding:2px 6px; font-size:10px; color:var(--err);" onclick="removeCustomPmgRealizationMode(${idx})">Supprimer</button>` : `<span style="font-size:10px; color:var(--text-tertiary); font-style:italic;">Défaut</span>`}
      </div>
    `;
  });

  container.innerHTML = html;
};

window.addCustomPmgRealizationMode = function() {
  const input = document.getElementById('pmgNewRealizationModeInput');
  if (!input) return;
  const val = input.value.trim();
  if (!val) return;

  if (window.pmgRealizationModes.includes(val)) {
    alert("Ce mode de réalisation existe déjà.");
    return;
  }

  window.pmgRealizationModes.push(val);
  input.value = '';
  window.renderPmgRealizationModesList();

  if (document.getElementById('pmgStep4ManualContainer')?.style.display === 'block') {
    window.renderPmgStep4ManualTable();
  }
};

window.removeCustomPmgRealizationMode = function(index) {
  if (index >= 0 && index < window.pmgRealizationModes.length) {
    window.pmgRealizationModes.splice(index, 1);
    window.renderPmgRealizationModesList();
    if (document.getElementById('pmgStep4ManualContainer')?.style.display === 'block') {
      window.renderPmgStep4ManualTable();
    }
  }
};

window.pmgStepGoBack = function(targetStep) {
  for (let i = 1; i <= 5; i++) {
    const panel = document.getElementById(`pmg-step-panel-${i}`);
    const node = document.getElementById(`step-node-${i}`);
    if (panel) panel.style.display = i === targetStep ? 'block' : 'none';
    if (node) {
      if (i < targetStep) node.className = 'step-node completed';
      else if (i === targetStep) node.className = 'step-node active';
      else node.className = 'step-node disabled';
    }
  }

  window.pmgActiveStep = targetStep;

  const progressWidths = { 1: '0%', 2: '25%', 3: '50%', 4: '75%', 5: '100%' };
  const progressBar = document.getElementById('pmgStepperProgress');
  if (progressBar) progressBar.style.width = progressWidths[targetStep] || '0%';

  if (targetStep === 2 && window.pmgUiViewMode !== 'camunda'
      && window.isPmgCamundaCompanionMode && window.isPmgCamundaCompanionMode()
      && window.showPmgCamundaCompanion) {
    window.showPmgCamundaCompanion();
  }

  if (typeof window.renderAllPmgStepKpis === 'function') {
    window.renderAllPmgStepKpis();
  }
};

window.pmgUploadedFiles = {
  step1: { raw: [], headers: [], name: '' },
  step2: { raw: [], headers: [], name: '' },
  step3: { raw: [], headers: [], name: '' },
  step4: { raw: [], headers: [], name: '' },
  bulk: { raw: [], headers: [], name: '' }
};

window.pmgTempSubprocesses = [];

// Event handlers for mode changes
window.setPmgImportMode = function(mode) {
  window.pmgImportMode = 'excel';
  const customContainer = document.getElementById('pmg-custom-import-container');
  if (customContainer) customContainer.style.display = 'block';
};

window.onChangePmgImportMethod = function() {
  const method = document.querySelector('input[name="pmgImportMethod"]:checked').value;
  window.pmgImportMethod = method;
  
  document.getElementById('pmg-wizard-container').style.display = method === 'steps' ? 'block' : 'none';
  document.getElementById('pmg-bulk-container').style.display = method === 'bulk' ? 'block' : 'none';
  
  if (method === 'steps') {
    window.onChangePmgUseSingleFile();
  }
};

window.onChangePmgUseSingleFile = function() {
  const single = document.getElementById('pmgUseSingleFile')?.checked;
  window.pmgUseSingleFile = single;
  
  if (document.getElementById('dropZonePmgStep2')) document.getElementById('dropZonePmgStep2').style.display = single ? 'none' : 'block';
  if (document.getElementById('dropZonePmgStep3')) document.getElementById('dropZonePmgStep3').style.display = single ? 'none' : 'block';
  if (document.getElementById('dropZonePmgStep4')) document.getElementById('dropZonePmgStep4').style.display = single ? 'none' : 'block';
  
  const uploadSub = document.getElementById('uploadSubPmgStep1');
  if (uploadSub) {
    uploadSub.textContent = single 
      ? 'Fichier unique pour toutes les étapes (.xlsx, .xls, .csv)'
      : 'Fichier pour l\'étape 1 : sous-processus (.xlsx, .xls, .csv)';
  }
};

window.onChangePmgVarMappingStyle = function() {
  const style = document.getElementById('pmgVarMappingStyle').value;
  document.getElementById('mappingGridPmgStep2Separate').style.display = style === 'separate' ? 'grid' : 'none';
  document.getElementById('mappingGridPmgStep2RowByRow').style.display = style === 'rowByRow' ? 'grid' : 'none';
  window.updatePmgStepPreview(3);
};

window.onChangePmgBulkVarMappingStyle = function() {
  const style = document.getElementById('pmgBulkVarMappingStyle').value;
  document.getElementById('pmgBulkMappingGridSeparate').style.display = style === 'separate' ? 'grid' : 'none';
  document.getElementById('pmgBulkMappingGridRowByRow').style.display = style === 'rowByRow' ? 'grid' : 'none';
  window.updatePmgBulkPreview();
};

window.pmgStepGoBack = function(targetStep) {
  for (let s = 1; s <= 5; s++) {
    const node = document.getElementById('step-node-' + s);
    const panel = document.getElementById('pmg-step-panel-' + s);
    if (panel) {
      if (s === targetStep) {
        if (node) node.className = 'step-node active';
        panel.style.display = 'block';
      } else {
        panel.style.display = 'none';
        if (node) {
          if (s < targetStep) {
            node.className = 'step-node completed';
          } else {
            node.className = 'step-node disabled';
          }
        }
      }
    }
  }
  window.pmgActiveStep = targetStep;
  const progressWidths = { 1: '0%', 2: '25%', 3: '50%', 4: '75%', 5: '100%' };
  const progressBar = document.getElementById('pmgStepperProgress');
  if (progressBar) progressBar.style.width = progressWidths[targetStep] || '0%';

  if (targetStep === 2 && window.pmgUiViewMode !== 'camunda'
      && window.isPmgCamundaCompanionMode && window.isPmgCamundaCompanionMode()
      && window.showPmgCamundaCompanion) {
    window.showPmgCamundaCompanion();
  }
};

// ---------- PMG LocalStorage Auto-Save & Persistence Module ----------
const PMG_PERSISTENCE_KEY = 'pmg_workspace_state_backup_v1';

window.savePmgStateToLocalStorage = function() {
  try {
    const meta = {
      name: document.getElementById('pmgProcessNameStep')?.value || document.getElementById('pmgProcessName')?.value || '',
      id: document.getElementById('pmgProcessIdStep')?.value || document.getElementById('pmgProcessId')?.value || '',
      owner: document.getElementById('pmgProcessOwnerStep')?.value || document.getElementById('pmgProcessOwner')?.value || '',
      exporter: document.getElementById('pmgExporterStep')?.value || document.getElementById('pmgExporter')?.value || '',
      version: document.getElementById('pmgProcessVersionStep')?.value || document.getElementById('pmgProcessVersion')?.value || '',
      platformVersion: document.getElementById('pmgPlatformVersionStep')?.value || document.getElementById('pmgPlatformVersion')?.value || '',
      badges: document.getElementById('pmgProjectBadgesStep')?.value || '',
      defaultFille: document.getElementById('pmgDefaultProcessFilleStep')?.value || '',
      desc: document.getElementById('pmgProcessDescStep')?.value || document.getElementById('pmgProcessDesc')?.value || ''
    };

    const state = {
      meta: meta,
      activeStep: window.pmgActiveStep || 1,
      tempSubprocesses: window.pmgTempSubprocesses || [],
      activities: window.pmgActivities || [],
      processDetails: window.pmgProcessDetails || {},
      realizationModes: window.pmgRealizationModes || ['SP0', 'Call Activity', 'Manuelle', 'Automatique'],
      maxDisplayLevel: window.pmgMaxDisplayLevel == null ? null : window.pmgMaxDisplayLevel,
      timestamp: new Date().toISOString()
    };

    window.inMemoryPmgState = state;
    window.updatePmgAutoSaveBadge();
  } catch (e) {
    console.warn("Erreur d'auto-sauvegarde mémoire PMG:", e);
  }
};

window.loadPmgStateFromLocalStorage = function() {
  try {
    const state = window.inMemoryPmgState;
    if (!state) return false;

    if (!state || (!state.tempSubprocesses?.length && !state.meta?.name)) return false;

    // Restore metadata
    if (state.meta) {
      if (document.getElementById('pmgProcessNameStep')) document.getElementById('pmgProcessNameStep').value = state.meta.name || '';
      if (document.getElementById('pmgProcessIdStep')) document.getElementById('pmgProcessIdStep').value = state.meta.id || '';
      if (document.getElementById('pmgProcessOwnerStep')) document.getElementById('pmgProcessOwnerStep').value = state.meta.owner || '';
      if (document.getElementById('pmgExporterStep')) document.getElementById('pmgExporterStep').value = state.meta.exporter || '';
      if (document.getElementById('pmgProcessVersionStep')) document.getElementById('pmgProcessVersionStep').value = state.meta.version || '';
      if (document.getElementById('pmgPlatformVersionStep')) document.getElementById('pmgPlatformVersionStep').value = state.meta.platformVersion || '';
      if (document.getElementById('pmgProjectBadgesStep')) document.getElementById('pmgProjectBadgesStep').value = state.meta.badges || '';
      if (document.getElementById('pmgDefaultProcessFilleStep')) document.getElementById('pmgDefaultProcessFilleStep').value = state.meta.defaultFille || '';
      if (document.getElementById('pmgProcessDescStep')) document.getElementById('pmgProcessDescStep').value = state.meta.desc || '';
      window.syncPmgStep1Metadata();
    }

    if (state.realizationModes) {
      window.pmgRealizationModes = state.realizationModes;
    }
    if (state.maxDisplayLevel !== undefined) {
      window.pmgMaxDisplayLevel = state.maxDisplayLevel == null ? null : parseInt(state.maxDisplayLevel, 10) || null;
    }

    if (state.tempSubprocesses && state.tempSubprocesses.length > 0) {
      window.pmgTempSubprocesses = state.tempSubprocesses;

      // Render Tree View in Step 2 if container exists
      const treeContainer = document.getElementById('pmgVisualTreeContainer');
      if (treeContainer) treeContainer.style.display = 'block';
      if (window.renderPmgVisualTree) window.renderPmgVisualTree(state.tempSubprocesses);

      // Enable step nodes in Stepper
      for (let s = 1; s <= 5; s++) {
        const node = document.getElementById('step-node-' + s);
        if (node) node.classList.remove('disabled');
      }

      const btnNext1 = document.getElementById('btnPmgStep1Next');
      if (btnNext1) btnNext1.disabled = false;

      // Populate manual tables for Steps 3, 4, 5
      if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
      if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
      if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
    }

    if (state.activities && state.activities.length > 0) {
      window.pmgActivities = state.activities;
      window.pmgProcessDetails = state.processDetails || {};
    }

    if (state.activeStep && state.activeStep > 1) {
      window.pmgStepGoBack(state.activeStep);
    }

    window.updatePmgAutoSaveBadge(state.timestamp);
    return true;
  } catch (e) {
    console.warn("Erreur lors de la restauration localstorage PMG:", e);
    return false;
  }
};

window.closePmgResetConfirmModal = function() {
  const container = document.getElementById('pmgResetConfirmModalContainer');
  if (container) container.innerHTML = '';
};

window.clearPmgStateLocalStorage = function() {
  let container = document.getElementById('pmgResetConfirmModalContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'pmgResetConfirmModalContainer';
    document.body.appendChild(container);
  }

  container.innerHTML = `
    <div style="position:fixed; inset:0; background:rgba(15, 23, 42, 0.55); z-index:10000; display:flex; align-items:center; justify-content:center; padding:20px; backdrop-filter:blur(3px);" onclick="if(event.target===this) closePmgResetConfirmModal();">
      <div style="background:var(--bg-card, #ffffff); border:1px solid var(--border-color, #e2e8f0); border-radius:14px; max-width:460px; width:100%; box-shadow:0 24px 60px rgba(15, 23, 42, 0.28); overflow:hidden; animation:fadeIn 0.16s ease-out;">
        <div style="display:flex; align-items:flex-start; gap:14px; padding:20px 22px 16px;">
          <div style="width:42px; height:42px; border-radius:12px; background:rgba(239, 68, 68, 0.12); color:#dc2626; display:flex; align-items:center; justify-content:center; font-size:20px; flex-shrink:0;">
            🔄
          </div>
          <div style="flex:1; min-width:0;">
            <div style="font-size:15.5px; font-weight:700; color:var(--text-primary, #0f172a); line-height:1.35;">
              Réinitialiser le module PMG ?
            </div>
            <div style="margin-top:6px; font-size:13px; color:var(--text-secondary, #475569); line-height:1.5;">
              Cette action effacera les fichiers BPMN importés, les 5 étapes du wizard et la sauvegarde locale, tout en restant sur l’écran d’importation PMG.
            </div>
          </div>
          <button type="button" class="btn-ghost" onclick="closePmgResetConfirmModal()" style="width:30px; height:30px; padding:0; justify-content:center; flex-shrink:0; font-size:14px;" aria-label="Fermer">✕</button>
        </div>

        <div style="display:flex; justify-content:flex-end; align-items:center; gap:10px; padding:14px 22px; border-top:1px solid var(--border-color, #e2e8f0); background:var(--bg-hover, #f8fafc);">
          <button type="button" class="btn-ghost" onclick="closePmgResetConfirmModal()">Annuler</button>
          <button type="button" class="pmg-btn-danger" onclick="performPmgStateReset()">🔄 Réinitialiser</button>
        </div>
      </div>
    </div>
  `;
};

window.performPmgStateReset = function() {
  window.closePmgResetConfirmModal();

  // 1. Effacer la sauvegarde locale
  try { localStorage.removeItem(PMG_PERSISTENCE_KEY); } catch (_) { /* ignore */ }

  // 2. Réinitialiser l'état mémoire PMG
  window.pmgXmlDoc = null;
  window.pmgFileName = '';
  window.pmgTempSubprocesses = [];
  window.pmgActivities = [];
  window.pmgProcessDetails = {};
  window.pmgCurrentFileEntries = null;
  window.pmgIsDemoBatch = false;
  window.pmgBatchResult = null;
  window.pmgRootProcesses = [];
  window.pmgExplicitParents = null;
  window.pmgParentFilter = 'all';
  window.pmgSelectedProjectId = 'all';
  window.pmgProjectMetadataById = {};
  window.pmgSharedSubprocesses = [];
  window.pmgUploadedFiles = { step1: null, step2: null, step3: null, step4: null, bulk: null };
  window.pmgActiveStep = 1;
  window.pmgUiViewMode = 'order';
  window.pmgCamundaSelectedFile = null;

  if (window.pmgCamundaViewerInstance && typeof window.pmgCamundaViewerInstance.destroy === 'function') {
    try { window.pmgCamundaViewerInstance.destroy(); } catch (_) { /* ignore */ }
  }
  window.pmgCamundaViewerInstance = null;
  if (typeof window.hidePmgCamundaView === 'function') {
    try { window.hidePmgCamundaView(); } catch (_) { /* ignore */ }
  }
  if (typeof window.closePmgIoJsonModal === 'function') {
    try { window.closePmgIoJsonModal(); } catch (_) { /* ignore */ }
  }
  const inspModal = document.getElementById('pmgActivityInspectorModalContainer');
  if (inspModal) inspModal.innerHTML = '';

  // 3. Réinitialiser la zone de dépôt One-Shot et la synthèse
  const fileOneShot = document.getElementById('fileInputPmgOneShot');
  if (fileOneShot) fileOneShot.value = '';
  const importJsonInput = document.getElementById('importPmgJsonFileInput');
  if (importJsonInput) importJsonInput.value = '';

  const uploadTitle = document.getElementById('uploadTitlePmgOneShot');
  if (uploadTitle) {
    uploadTitle.textContent = 'Glissez-déposez ici vos fichiers BPMN (Parent + Sous-processus)';
  }
  const uploadSub = document.getElementById('uploadSubPmgOneShot');
  if (uploadSub) {
    uploadSub.innerHTML = 'Formats acceptés : <strong>.bpmn</strong>, <strong>.xml</strong> — <em>Sélectionnez plusieurs fichiers simultanément ou glissez tout le dossier</em>';
  }

  const summaryEl = document.getElementById('pmgOneShotSummaryContainer');
  if (summaryEl) {
    summaryEl.style.display = 'none';
    summaryEl.innerHTML = '';
  }

  const autoSaveBadge = document.getElementById('pmgAutoSaveBadge');
  if (autoSaveBadge) {
    autoSaveBadge.innerHTML = '💾 Auto-sauvegarde locale active (Anti-perte de données)';
  }

  // 4. Réinitialiser les métadonnées Étape 1 (et miroirs)
  const resetFieldValues = {
    pmgProcessNameStep: '',
    pmgProcessIdStep: '',
    pmgProcessOwnerStep: '',
    pmgExporterStep: '',
    pmgProcessVersionStep: '',
    pmgPlatformVersionStep: '',
    pmgProjectBadgesStep: '',
    pmgDefaultProcessFilleStep: '',
    pmgProcessDescStep: '',
    pmgProcessName: '',
    pmgProcessId: '',
    pmgProcessOwner: '',
    pmgExporter: '',
    pmgProcessVersion: '',
    pmgPlatformVersion: '',
    pmgProcessDesc: ''
  };
  Object.keys(resetFieldValues).forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = resetFieldValues[id];
  });

  // 5. Réinitialiser les KPIs, filtres, arborescence et tableaux des 5 étapes + matrice
  ['pmgStep1Kpis', 'pmgStep2Kpis', 'pmgStep3Kpis', 'pmgStep4Kpis', 'pmgStep5Kpis'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  const parentFilterContainer = document.getElementById('pmgParentFilterContainer');
  if (parentFilterContainer) parentFilterContainer.style.display = 'none';
  const parentChipsList = document.getElementById('pmgParentChipsList');
  if (parentChipsList) parentChipsList.innerHTML = '';
  const typeCheckboxesList = document.getElementById('pmgTypeCheckboxesList');
  if (typeCheckboxesList) typeCheckboxesList.innerHTML = '';
  const visualTreeBox = document.getElementById('pmgVisualTreeBox');
  if (visualTreeBox) visualTreeBox.innerHTML = '';
  const treeSearchInput = document.getElementById('pmgTreeSearchInput');
  if (treeSearchInput) treeSearchInput.value = '';

  ['pmgStep2ManualTableBody', 'pmgStep3ManualTableBody', 'pmgStep4ManualTableBody', 'pmgMatrixTableBody'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  ['pmgStep3FilterCount', 'pmgStep4FilterCount', 'pmgStep5FilterCount'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '🎯 <strong>0</strong> activités affichées';
  });

  if (typeof window.resetPmgStep3Filters === 'function') { try { window.resetPmgStep3Filters(); } catch (_) {} }
  if (typeof window.resetPmgStep4Filters === 'function') { try { window.resetPmgStep4Filters(); } catch (_) {} }
  if (typeof window.resetPmgStep5Filters === 'function') { try { window.resetPmgStep5Filters(); } catch (_) {} }
  if (typeof window.resetPmgMatrixFilters === 'function') { try { window.resetPmgMatrixFilters(); } catch (_) {} }

  const pmgMatrixTab = document.getElementById('pmgMatrixTab');
  if (pmgMatrixTab) pmgMatrixTab.style.display = 'none';
  const pmgDashboardTab = document.getElementById('pmgDashboardTab');
  if (pmgDashboardTab) pmgDashboardTab.style.display = 'none';

  // 6. Revenir proprement à l'étape 1 du wizard, sans quitter le module PMG
  for (let s = 1; s <= 5; s++) {
    const node = document.getElementById('step-node-' + s);
    if (node) node.className = s === 1 ? 'step-node active' : 'step-node disabled';
    const panel = document.getElementById('pmg-step-panel-' + s);
    if (panel) panel.style.display = s === 1 ? 'block' : 'none';
  }
  const progress = document.getElementById('pmgStepperProgress');
  if (progress) progress.style.width = '0%';

  // S'assurer qu'on reste bien sur la vue Importation PMG
  const importView = document.getElementById('view-pmg-import');
  if (importView && typeof importView.scrollIntoView === 'function') {
    try { importView.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
  }
};

window.syncPmgStep1Metadata = function() {
  window.pmgProcessDetails = {
    name: (document.getElementById('pmgProcessNameStep')?.value || '').trim(),
    id: (document.getElementById('pmgProcessIdStep')?.value || '').trim(),
    owner: (document.getElementById('pmgProcessOwnerStep')?.value || '').trim(),
    exporter: (document.getElementById('pmgExporterStep')?.value || '').trim(),
    version: (document.getElementById('pmgProcessVersionStep')?.value || '').trim(),
    platformVersion: (document.getElementById('pmgPlatformVersionStep')?.value || '').trim(),
    badges: (document.getElementById('pmgProjectBadgesStep')?.value || '').trim(),
    defaultFille: (document.getElementById('pmgDefaultProcessFilleStep')?.value || '').trim(),
    desc: (document.getElementById('pmgProcessDescStep')?.value || '').trim()
  };

  // Mémoriser les métadonnées spécifiquement pour le projet actif
  if (!window.pmgProjectMetadataById || typeof window.pmgProjectMetadataById !== 'object') {
    window.pmgProjectMetadataById = {};
  }
  const activeProjKey = window.pmgSelectedProjectId || 'all';
  window.pmgProjectMetadataById[activeProjKey] = { ...window.pmgProcessDetails };

  [
    ['pmgProcessNameStep', window.pmgProcessDetails.name],
    ['pmgProcessIdStep', window.pmgProcessDetails.id],
    ['pmgProcessOwnerStep', window.pmgProcessDetails.owner],
    ['pmgExporterStep', window.pmgProcessDetails.exporter],
    ['pmgProcessVersionStep', window.pmgProcessDetails.version],
    ['pmgPlatformVersionStep', window.pmgProcessDetails.platformVersion],
    ['pmgProjectBadgesStep', window.pmgProcessDetails.badges],
    ['pmgDefaultProcessFilleStep', window.pmgProcessDetails.defaultFille],
    ['pmgProcessDescStep', window.pmgProcessDetails.desc]
  ].forEach(([elId, val]) => {
    const el = document.getElementById(elId);
    if (el) el.title = val || '';
  });

  if (document.getElementById('pmgProcessName')) document.getElementById('pmgProcessName').value = window.pmgProcessDetails.name;
  if (document.getElementById('pmgProcessId')) document.getElementById('pmgProcessId').value = window.pmgProcessDetails.id;
  if (document.getElementById('pmgProcessOwner')) document.getElementById('pmgProcessOwner').value = window.pmgProcessDetails.owner;
  if (document.getElementById('pmgExporter')) document.getElementById('pmgExporter').value = window.pmgProcessDetails.exporter;
  if (document.getElementById('pmgProcessVersion')) document.getElementById('pmgProcessVersion').value = window.pmgProcessDetails.version;
  if (document.getElementById('pmgPlatformVersion')) document.getElementById('pmgPlatformVersion').value = window.pmgProcessDetails.platformVersion || '';
  if (document.getElementById('pmgProcessDesc')) document.getElementById('pmgProcessDesc').value = window.pmgProcessDetails.desc;

  if (typeof window.renderPmgStep1Kpis === 'function') {
    window.renderPmgStep1Kpis();
  }
  window.savePmgStateToLocalStorage();
};

window.validatePmgStep1Metadata = function() {
  window.syncPmgStep1Metadata();

  const name = (document.getElementById('pmgProcessNameStep')?.value || '').trim();
  const id = (document.getElementById('pmgProcessIdStep')?.value || '').trim();

  if (!name || !id) {
    alert("Veuillez renseigner au moins le Nom du Processus et l'ID Technique.");
    return;
  }

  const node1 = document.getElementById('step-node-1');
  const node2 = document.getElementById('step-node-2');
  const panel1 = document.getElementById('pmg-step-panel-1');
  const panel2 = document.getElementById('pmg-step-panel-2');

  if (node1) node1.className = 'step-node completed';
  if (node2) node2.className = 'step-node active';
  if (panel1) panel1.style.display = 'none';
  if (panel2) panel2.style.display = 'block';

  window.pmgActiveStep = 2;
  const progressBar = document.getElementById('pmgStepperProgress');
  if (progressBar) progressBar.style.width = '25%';

  window.savePmgStateToLocalStorage();
};

window.updatePmgAutoSaveBadge = function(timeStr) {
  const badge = document.getElementById('pmgAutoSaveBadge');
  if (!badge) return;

  const date = timeStr ? new Date(timeStr) : new Date();
  const formattedTime = date.toLocaleTimeString();
  badge.innerHTML = `💾 Auto-sauvegarde active (Dernière: ${formattedTime})`;
};

// Auto-restore on page load
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
      window.loadPmgStateFromLocalStorage();
    }, 250);
  });
}

window.loadPmgDemoData = function() {
  // 1. Set Coherent Process Metadata in Step 1
  if (document.getElementById('pmgProcessNameStep')) document.getElementById('pmgProcessNameStep').value = "Lancement & Qualification des Sites (VDR)";
  if (document.getElementById('pmgProcessIdStep')) document.getElementById('pmgProcessIdStep').value = "lancement-vdr-site";
  if (document.getElementById('pmgProcessOwnerStep')) document.getElementById('pmgProcessOwnerStep').value = "Direction Réseau & Opérations";
  if (document.getElementById('pmgExporterStep')) document.getElementById('pmgExporterStep').value = "Ayoub BENKHIROUN (Consultant PMG)";
  if (document.getElementById('pmgProcessVersionStep')) document.getElementById('pmgProcessVersionStep').value = "v2.4.0";
  if (document.getElementById('pmgProjectBadgesStep')) document.getElementById('pmgProjectBadgesStep').value = "CDD / CPE / SGP / SP0 / DMN";
  if (document.getElementById('pmgDefaultProcessFilleStep')) document.getElementById('pmgDefaultProcessFilleStep').value = "NA";
  if (document.getElementById('pmgProcessDescStep')) document.getElementById('pmgProcessDescStep').value = "Processus complet d'instruction des demandes d'allumage et remédiation 4G/5G.";

  window.syncPmgStep1Metadata();

  // 2. Build Coherent Demo Activities Hierarchy (Multi-Level N0..N4)
  const demoActivities = [
    // Brique 1: Lancement projet (Level 1 / N0)
    { id: 'act_101', name: 'Lancement projet', parentId: '', level: 1, type: 'Sous-processus', entity: 'Direction Métier', userGroup: 'Chefs de projet', inputs: ['idProjet', 'codeSite'], outputs: ['projetInitie'], realizationMode: 'Call Activity', applicableCase: 'Tous les projets', comment: 'Brique primaire d\'initialisation' },
    
    // Macro 1.1: Vérifier le dépôt COMSIS (Level 2 / N1)
    { id: 'act_102', name: 'Vérifier le dépôt COMSIS', parentId: 'Lancement projet', level: 2, type: 'Sous-processus', entity: 'Service Administration', userGroup: 'Gestionnaires COMSIS', inputs: ['numDossier', 'docIdentite'], outputs: ['statutDepot'], realizationMode: 'Call Activity', applicableCase: 'Dossiers COMSIS', comment: 'Vérification documentaire' },
    
    // Task 1.1.1 (Level 3 / N2)
    { id: 'act_103', name: 'Contrôler la conformité du dossier', parentId: 'Vérifier le dépôt COMSIS', level: 3, type: 'User Task', entity: 'Service Client', userGroup: 'Analystes COMSIS', inputs: ['numDossier', 'attestationBDD'], outputs: ['dossierValide'], realizationMode: 'Manuelle', applicableCase: 'Dossier déposé', comment: 'Examen manuel des pièces' },

    // Macro 1.2: Vérifier le réglementaire (Level 2 / N1)
    { id: 'act_104', name: 'Vérifier le réglementaire', parentId: 'Lancement projet', level: 2, type: 'Sous-processus', entity: 'Direction Juridique & Réglementaire', userGroup: 'Juristes ANFR', inputs: ['idSite', 'freqBand'], outputs: ['accordReglementaire'], realizationMode: 'Call Activity', applicableCase: 'Sites radio 4G/5G', comment: 'Instruction réglementaire' },

    // Subprocess 1.2.1: Notifier ANFR Date allumage 4G 700 (Level 3 / N2)
    { id: 'act_105', name: 'Notifier ANFR Date allumage 4G 700', parentId: 'Vérifier le réglementaire', level: 3, type: 'Service Task', entity: 'Équipe Réglementaire', userGroup: 'Administrateurs ANFR', inputs: ['idSite', 'dateAllumage700'], outputs: ['ackANFR700'], realizationMode: 'Automatique', applicableCase: 'Bande 700 MHz', comment: 'Flux API ANFR' },

    // Subprocess 1.2.2: Notifier ANFR Date allumage 4G 800 (Level 3 / N2)
    { id: 'act_106', name: 'Notifier ANFR Date allumage 4G 800', parentId: 'Vérifier le réglementaire', level: 3, type: 'Service Task', entity: 'Équipe Réglementaire', userGroup: 'Administrateurs ANFR', inputs: ['idSite', 'dateAllumage800'], outputs: ['ackANFR800'], realizationMode: 'Automatique', applicableCase: 'Bande 800 MHz', comment: 'Flux API ANFR' },

    // Subprocess 1.2.3: Réaliser Remédiation 4G (Level 3 / N2)
    { id: 'act_107', name: 'Réaliser Remédiation 4G', parentId: 'Vérifier le réglementaire', level: 3, type: 'Sous-processus', entity: 'Support Technique', userGroup: 'Techniciens Réseau', inputs: ['ticketRemediation'], outputs: ['rapportRemediation'], realizationMode: 'SP0', applicableCase: 'Anomalie détectée', comment: 'Remédiation technique site' },

    // Task 1.2.3.1 (Level 4 / N3)
    { id: 'act_108', name: 'Préciser le groupe responsable', parentId: 'Réaliser Remédiation 4G', level: 4, type: 'User Task', entity: 'Support Technique', userGroup: 'Superviseurs NOC', inputs: ['ticketRemediation'], outputs: ['groupeAffecte'], realizationMode: 'Manuelle', applicableCase: 'Remédiation requise', comment: 'Affectation au prestataire' },

    // Brique 2: Instruction et Raccordement (Level 1 / N0)
    { id: 'act_109', name: 'Négocier le type de Bail', parentId: '', level: 1, type: 'Sous-processus', entity: 'Direction Immobilière', userGroup: 'Négociateurs Baux', inputs: ['nomBailleur', 'adresseSite'], outputs: ['bailSigne'], realizationMode: 'Call Activity', applicableCase: 'Nouveau site', comment: 'Négociation contractuelle' },

    // Subprocess 2.1 (Level 2 / N1)
    { id: 'act_110', name: 'Identifier type de Bailleur VDR', parentId: 'Négocier le type de Bail', level: 2, type: 'Call Activity', entity: 'Direction Juridique', userGroup: 'Juristes Immobilier', inputs: ['nomBailleur', 'typeBailleur'], outputs: ['conventionBail'], realizationMode: 'Call Activity', applicableCase: 'Bailleur privé/public', comment: 'Validation modèle convention' }
  ];

  window.pmgTempSubprocesses = demoActivities;

  // Render Visual Tree View in Step 2
  const treeContainer = document.getElementById('pmgVisualTreeContainer');
  if (treeContainer) treeContainer.style.display = 'block';
  if (window.renderPmgVisualTree) window.renderPmgVisualTree(demoActivities);

  // Enable Next button in Step 2
  const btnNext1 = document.getElementById('btnPmgStep1Next');
  if (btnNext1) btnNext1.disabled = false;

  // Pre-populate manual tables for Steps 3, 4, 5
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();

  // Enable all step nodes in Stepper
  for (let s = 1; s <= 5; s++) {
    const node = document.getElementById('step-node-' + s);
    if (node) node.classList.remove('disabled');
  }

  // Pre-build window.pmgActivities & window.pmgProcessDetails for immediate Excel export or Matrix display
  window.pmgActivities = demoActivities.map(sub => {
    const isSub = sub.type.toLowerCase().includes('sous-processus') || sub.type.toLowerCase().includes('call');
    return {
      id: sub.id,
      name: sub.name,
      type: isSub ? 'callactivity' : 'userTask',
      typeLabel: sub.type,
      entity: sub.entity,
      userGroup: sub.userGroup,
      inputs: sub.inputs,
      outputs: sub.outputs,
      applicableCase: sub.applicableCase,
      comment: sub.comment,
      realizationMode: sub.realizationMode,
      parentId: sub.parentId,
      level: sub.level
    };
  });

  window.pmgProcessDetails = {
    id: "lancement-vdr-site",
    name: "Lancement & Qualification des Sites (VDR)",
    isExecutable: 'false',
    exporter: "Ayoub BENKHIROUN (Consultant PMG)",
    exporterVersion: '2.4.0',
    version: "v2.4.0",
    owner: "Direction Réseau & Opérations",
    desc: "Processus complet d'instruction des demandes d'allumage et remédiation 4G/5G."
  };

  alert("✨ Données de démonstration PMG chargées avec succès !\n\n10 activités cohérentes structurées sur 4 niveaux ont été pré-remplies (Lancement projet, COMSIS, ANFR 4G, Remédiation, Baux VDR).\n\nVous pouvez parcourir les étapes 1 à 5 du Wizard ou générer directement l'export Excel stylisé !");
};

// File handlers
window.handlePmgStepFile = function(step, file) {
  if (!file) return;
  if (!window.XLSX) {
    alert("La bibliothèque Excel (XLSX) n'est pas chargée.");
    return;
  }
  
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const sheetData = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      
      let raw = [];
      let headers = [];
      
      if (sheetData.length > 0) {
        headers = sheetData[0].map((h, i) => h ? String(h).trim() : `Colonne ${i}`);
        raw = sheetData.slice(1);
      }
      
      window.pmgUploadedFiles['step' + step] = {
        raw: raw,
        headers: headers,
        name: file.name
      };
      
      document.getElementById(`uploadTitlePmgStep${step}`).textContent = file.name;
      document.getElementById(`uploadSubPmgStep${step}`).textContent = `${raw.length} lignes chargées.`;
      document.getElementById(`mappingSectionPmgStep${step}`).style.display = 'block';
      
      window.populatePmgStepMappingDropdowns(step);
      
    } catch (err) {
      console.error(err);
      alert("Erreur lors du décodage du fichier : " + err.message);
    }
  };
  reader.readAsArrayBuffer(file);
};

window.handlePmgBulkFile = function(file) {
  if (!file) return;
  if (!window.XLSX) {
    alert("La bibliothèque Excel (XLSX) n'est pas chargée.");
    return;
  }
  
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const sheetData = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      
      let raw = [];
      let headers = [];
      
      if (sheetData.length > 0) {
        headers = sheetData[0].map((h, i) => h ? String(h).trim() : `Colonne ${i}`);
        raw = sheetData.slice(1);
      }
      
      window.pmgUploadedFiles['bulk'] = {
        raw: raw,
        headers: headers,
        name: file.name
      };
      
      document.getElementById('uploadTitlePmgBulk').textContent = file.name;
      document.getElementById('uploadSubPmgBulk').textContent = `${raw.length} lignes chargées.`;
      
      document.getElementById('pmgBulkVarStyleWrapper').style.display = 'block';
      document.getElementById('mappingSectionPmgBulk').style.display = 'block';
      
      window.populatePmgBulkMappingDropdowns();
      
    } catch (err) {
      console.error(err);
      alert("Erreur lors du décodage du fichier : " + err.message);
    }
  };
  reader.readAsArrayBuffer(file);
};

// Mappings dropdown managers
window.populatePmgStepMappingDropdowns = function(step) {
  const fileData = window.pmgUploadedFiles['step' + step];
  if (!fileData) return;
  
  const headers = fileData.headers;
  
  if (step === 1) {
    const selects = [
      document.getElementById('colPmgSubId'),
      document.getElementById('colPmgSubName'),
      document.getElementById('colPmgSubParent'),
      document.getElementById('colPmgActivityType')
    ];
    
    selects.forEach(sel => {
      if (!sel) return;
      const hasDef = sel.querySelector('option[value="-1"]');
      sel.innerHTML = hasDef ? `<option value="-1">${hasDef.textContent}</option>` : '';
      headers.forEach((h, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${h} (Col ${idx})`;
        sel.appendChild(opt);
      });
    });
    
    const headersLower = headers.map(h => h.toLowerCase());
    
    const idIdx = headersLower.findIndex(h => h === 'id' || h.includes('id_sous') || h.includes('id sous') || h.includes('subprocess_id') || h.includes('code') || h.includes('id_activit'));
    if (idIdx >= 0) document.getElementById('colPmgSubId').value = idIdx;
    
    const nameIdx = headersLower.findIndex(h => h.includes('activit') || h.includes('tâche') || h.includes('tache') || h.includes('user task') || h.includes('nom') || h.includes('name') || h.includes('libelle') || h.includes('libellé') || h.includes('processus'));
    if (nameIdx >= 0) document.getElementById('colPmgSubName').value = nameIdx;
    else if (headers.length > 0) document.getElementById('colPmgSubName').value = 0;
    
    const parentIdx = headersLower.findIndex(h => h.includes('parent') || h.includes('processus parent') || h.includes('parent_id') || h.includes('englobant'));
    if (parentIdx >= 0) document.getElementById('colPmgSubParent').value = parentIdx;
    
    const typeIdx = headersLower.findIndex(h => h.includes('type') || h.includes('nature') || h.includes('composant'));
    if (typeIdx >= 0 && document.getElementById('colPmgActivityType')) document.getElementById('colPmgActivityType').value = typeIdx;
    
    document.getElementById('btnPmgStep1Next').disabled = false;
    window.updatePmgStepPreview(1);
    
  } else if (step === 2) {
    const selects = [
      document.getElementById('colPmgStakeholderSubId'),
      document.getElementById('colPmgStakeholderName'),
      document.getElementById('colPmgStakeholderGroup')
    ];
    
    selects.forEach(sel => {
      if (!sel) return;
      const hasDef = sel.querySelector('option[value="-1"]');
      sel.innerHTML = hasDef ? `<option value="-1">${hasDef.textContent}</option>` : '';
      headers.forEach((h, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${h} (Col ${idx})`;
        sel.appendChild(opt);
      });
    });
    
    const headersLower = headers.map(h => h.toLowerCase());
    
    const idIdx = headersLower.findIndex(h => h === 'id' || h.includes('id_sous') || h.includes('code') || h.includes('activit') || h.includes('nom'));
    if (idIdx >= 0 && document.getElementById('colPmgStakeholderSubId')) document.getElementById('colPmgStakeholderSubId').value = idIdx;
    
    const actorIdx = headersLower.findIndex(h => h.includes('entite') || h.includes('entité') || h.includes('partie') || h.includes('acteur') || h.includes('role') || h.includes('rôle') || h.includes('stakeholder') || h.includes('entity'));
    if (actorIdx >= 0 && document.getElementById('colPmgStakeholderName')) document.getElementById('colPmgStakeholderName').value = actorIdx;

    const groupIdx = headersLower.findIndex(h => h.includes('groupe') || h.includes('group') || h.includes('usergroup') || h.includes('utilisateurs'));
    if (groupIdx >= 0 && document.getElementById('colPmgStakeholderGroup')) document.getElementById('colPmgStakeholderGroup').value = groupIdx;
    
    document.getElementById('btnPmgStep2Next').disabled = false;
    window.updatePmgStepPreview(2);
    
  } else if (step === 3) {
    const selects = [
      document.getElementById('colPmgVarSubIdSep'),
      document.getElementById('colPmgVarInputs'),
      document.getElementById('colPmgVarOutputs'),
      document.getElementById('colPmgVarSubIdRow'),
      document.getElementById('colPmgVarName'),
      document.getElementById('colPmgVarType')
    ];
    
    selects.forEach(sel => {
      if (!sel) return;
      const hasDef = sel.querySelector('option[value="-1"]');
      sel.innerHTML = hasDef ? `<option value="-1">${hasDef.textContent}</option>` : '';
      headers.forEach((h, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${h} (Col ${idx})`;
        sel.appendChild(opt);
      });
    });
    
    const headersLower = headers.map(h => h.toLowerCase());
    
    const idSepIdx = headersLower.findIndex(h => h === 'id' || h.includes('id_sous') || h.includes('code') || h.includes('activit') || h.includes('nom'));
    if (idSepIdx >= 0) {
      if (document.getElementById('colPmgVarSubIdSep')) document.getElementById('colPmgVarSubIdSep').value = idSepIdx;
      if (document.getElementById('colPmgVarSubIdRow')) document.getElementById('colPmgVarSubIdRow').value = idSepIdx;
    }
    
    const inputsIdx = headersLower.findIndex(h => h.includes('input') || h.includes('entrée') || h.includes('entree') || h.includes('var_in'));
    if (inputsIdx >= 0 && document.getElementById('colPmgVarInputs')) document.getElementById('colPmgVarInputs').value = inputsIdx;
    
    const outputsIdx = headersLower.findIndex(h => h.includes('output') || h.includes('sortie') || h.includes('sorties') || h.includes('var_out'));
    if (outputsIdx >= 0 && document.getElementById('colPmgVarOutputs')) document.getElementById('colPmgVarOutputs').value = outputsIdx;
    
    const varNameIdx = headersLower.findIndex(h => h.includes('variable') || h.includes('var') || h.includes('nom_var') || h.includes('nom variable'));
    if (varNameIdx >= 0 && document.getElementById('colPmgVarName')) document.getElementById('colPmgVarName').value = varNameIdx;
    
    const typeIdx = headersLower.findIndex(h => h.includes('type') || h.includes('flux') || h.includes('direction'));
    if (typeIdx >= 0 && document.getElementById('colPmgVarType')) document.getElementById('colPmgVarType').value = typeIdx;
    
    document.getElementById('btnPmgStep3Next').disabled = false;
    window.updatePmgStepPreview(3);

  } else if (step === 4) {
    const selects = [
      document.getElementById('colPmgStep4SubId'),
      document.getElementById('colPmgStep4RealizationMode'),
      document.getElementById('colPmgStep4ApplicableCase'),
      document.getElementById('colPmgStep4Comment')
    ];
    
    selects.forEach(sel => {
      if (!sel) return;
      const hasDef = sel.querySelector('option[value="-1"]');
      sel.innerHTML = hasDef ? `<option value="-1">${hasDef.textContent}</option>` : '';
      headers.forEach((h, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${h} (Col ${idx})`;
        sel.appendChild(opt);
      });
    });
    
    const headersLower = headers.map(h => h.toLowerCase());
    
    const idIdx = headersLower.findIndex(h => h === 'id' || h.includes('id_sous') || h.includes('code') || h.includes('activit') || h.includes('nom'));
    if (idIdx >= 0 && document.getElementById('colPmgStep4SubId')) document.getElementById('colPmgStep4SubId').value = idIdx;
    
    const modeIdx = headersLower.findIndex(h => h.includes('mode') || h.includes('realisation') || h.includes('réalisation'));
    if (modeIdx >= 0 && document.getElementById('colPmgStep4RealizationMode')) document.getElementById('colPmgStep4RealizationMode').value = modeIdx;

    const caseIdx = headersLower.findIndex(h => h.includes('cas') || h.includes('applicable') || h.includes('condition'));
    if (caseIdx >= 0 && document.getElementById('colPmgStep4ApplicableCase')) document.getElementById('colPmgStep4ApplicableCase').value = caseIdx;

    const commentIdx = headersLower.findIndex(h => h.includes('comment') || h.includes('remarque') || h.includes('note'));
    if (commentIdx >= 0 && document.getElementById('colPmgStep4Comment')) document.getElementById('colPmgStep4Comment').value = commentIdx;
    
    document.getElementById('btnPmgStep4Finish').disabled = false;
    window.updatePmgStepPreview(4);
  }
};

window.populatePmgBulkMappingDropdowns = function() {
  const fileData = window.pmgUploadedFiles['bulk'];
  if (!fileData) return;
  
  const headers = fileData.headers;
  const selects = [
    document.getElementById('colPmgBulkSubId'),
    document.getElementById('colPmgBulkSubName'),
    document.getElementById('colPmgBulkSubParent'),
    document.getElementById('colPmgBulkSubLevel'),
    document.getElementById('colPmgBulkStakeholder'),
    document.getElementById('colPmgBulkVarInputs'),
    document.getElementById('colPmgBulkVarOutputs'),
    document.getElementById('colPmgBulkVarName'),
    document.getElementById('colPmgBulkVarType')
  ];
  
  selects.forEach(sel => {
    const hasDef = sel.querySelector('option[value="-1"]');
    sel.innerHTML = hasDef ? '<option value="-1">-- Non défini --</option>' : '';
    headers.forEach((h, idx) => {
      const opt = document.createElement('option');
      opt.value = idx;
      opt.textContent = `${h} (Col ${idx})`;
      sel.appendChild(opt);
    });
  });
  
  const headersLower = headers.map(h => h.toLowerCase());
  
  const idIdx = headersLower.findIndex(h => h === 'id' || h.includes('id_sous') || h.includes('id sous') || h.includes('subprocess_id') || h.includes('subprocessid') || h.includes('code'));
  if (idIdx >= 0) document.getElementById('colPmgBulkSubId').value = idIdx;
  
  const nameIdx = headersLower.findIndex(h => h.includes('nom') || h.includes('name') || h.includes('libelle') || h.includes('libellé') || h.includes('processus') || h.includes('label'));
  if (nameIdx >= 0) document.getElementById('colPmgBulkSubName').value = nameIdx;
  
  const parentIdx = headersLower.findIndex(h => h.includes('parent') || h.includes('parent_id') || h.includes('parentid') || h.includes('parent_process'));
  if (parentIdx >= 0) document.getElementById('colPmgBulkSubParent').value = parentIdx;
  
  const levelIdx = headersLower.findIndex(h => h.includes('level') || h.includes('niveau') || h.includes('hiérarchie') || h.includes('hierarchie'));
  if (levelIdx >= 0) document.getElementById('colPmgBulkSubLevel').value = levelIdx;
  
  const stakeholderIdx = headersLower.findIndex(h => h.includes('partie') || h.includes('acteur') || h.includes('role') || h.includes('rôle') || h.includes('entite') || h.includes('entité') || h.includes('stakeholder') || h.includes('entity'));
  if (stakeholderIdx >= 0) document.getElementById('colPmgBulkStakeholder').value = stakeholderIdx;
  
  const inputsIdx = headersLower.findIndex(h => h.includes('input') || h.includes('entrée') || h.includes('entree'));
  if (inputsIdx >= 0) document.getElementById('colPmgBulkVarInputs').value = inputsIdx;
  
  const outputsIdx = headersLower.findIndex(h => h.includes('output') || h.includes('sortie') || h.includes('sorties'));
  if (outputsIdx >= 0) document.getElementById('colPmgBulkVarOutputs').value = outputsIdx;
  
  const varNameIdx = headersLower.findIndex(h => h.includes('variable') || h.includes('var') || h.includes('nom_var') || h.includes('nom variable'));
  if (varNameIdx >= 0) document.getElementById('colPmgBulkVarName').value = varNameIdx;
  
  const typeIdx = headersLower.findIndex(h => h.includes('type') || h.includes('flux') || h.includes('direction'));
  if (typeIdx >= 0) document.getElementById('colPmgBulkVarType').value = typeIdx;

  const caseIdx = headersLower.findIndex(h => h.includes('cas') || h.includes('condition') || h.includes('règle') || h.includes('rule'));
  if (caseIdx >= 0) document.getElementById('colPmgBulkCase').value = caseIdx;

  const commentIdx = headersLower.findIndex(h => h.includes('commentaire') || h.includes('comment') || h.includes('note'));
  if (commentIdx >= 0) document.getElementById('colPmgBulkComment').value = commentIdx;
  
  document.getElementById('btnPmgBulkFinish').disabled = false;
  window.updatePmgBulkPreview();
};

// Helper function to parse activities for Step 1 with multi-level hierarchy resolution and multi-activity cell splitting
window.parsePmgStep1Activities = function(fileData) {
  if (!fileData || !fileData.raw) return [];
  
  const colId = parseInt(document.getElementById('colPmgSubId')?.value, 10);
  const colName = parseInt(document.getElementById('colPmgSubName')?.value, 10);
  const colParent = parseInt(document.getElementById('colPmgSubParent')?.value, 10);
  const colType = parseInt(document.getElementById('colPmgActivityType')?.value, 10);
  const sepInput = document.getElementById('pmgMultiActivitySeparator')?.value || ',';

  if (isNaN(colName) || colName < 0) return [];

  let rawItems = [];
  let itemCounter = 1;
  const createdIds = new Set();

  // Pass 1: Raw Extraction & Splitting Multi-activity Cells
  fileData.raw.forEach((row, rowIndex) => {
    const rawActivityCell = String(row[colName] || '').trim();
    if (!rawActivityCell) return;

    const parentVal = colParent >= 0 ? String(row[colParent] || '').trim() : '';
    const typeValRaw = colType >= 0 ? String(row[colType] || '').trim() : '';

    const escapedSep = sepInput.replace(/[-[\]{}()*+?.:\\^$|#\s]/g, '\\$&');
    const sepRegex = new RegExp(`[${escapedSep}\n\r;]+`);
    const actNames = rawActivityCell.split(sepRegex).map(s => s.trim()).filter(s => s.length > 0);

    actNames.forEach((actName) => {
      let idVal = colId >= 0 ? String(row[colId] || '').trim() : '';
      if (!idVal || actNames.length > 1 || createdIds.has(idVal)) {
        idVal = `act_${itemCounter}_${actName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      }
      createdIds.add(idVal);

      rawItems.push({
        id: idVal,
        name: actName,
        parentVal: parentVal,
        typeValRaw: typeValRaw,
        originalRow: rowIndex + 1,
        inputs: [],
        outputs: [],
        entity: 'Non défini'
      });

      itemCounter++;
    });
  });

  if (rawItems.length === 0) return [];

  // Pass 2: Build Lookup Maps & Parent Reference Counters
  const mapByName = new Map();
  const mapById = new Map();
  const parentRefCounts = new Map();

  rawItems.forEach(item => {
    mapByName.set(item.name.toLowerCase(), item);
    mapById.set(item.id.toLowerCase(), item);
    if (item.parentVal) {
      const pKey = item.parentVal.toLowerCase();
      parentRefCounts.set(pKey, (parentRefCounts.get(pKey) || 0) + 1);
    }
  });

  const findParentItem = (pVal) => {
    if (!pVal) return null;
    const key = pVal.toLowerCase();
    return mapByName.get(key) || mapById.get(key) || null;
  };

  // Pass 3: Multi-level Recursive Level Computation & Smart Type Auto-Detection
  const levelCache = new Map();

  const getLevel = (item, visited = new Set()) => {
    if (!item || !item.parentVal) return 1;
    if (visited.has(item.id)) return 1; // Prevent circular dependency deadlock
    if (levelCache.has(item.id)) return levelCache.get(item.id);

    visited.add(item.id);
    const pItem = findParentItem(item.parentVal);
    
    let lvl = 1;
    if (pItem) {
      lvl = 1 + getLevel(pItem, visited);
    } else {
      // Parent is an external parent name (not listed as a row name) -> Level 2
      lvl = 2;
    }
    
    levelCache.set(item.id, lvl);
    return lvl;
  };

  let parsedList = rawItems.map(item => {
    const isRoot = !item.parentVal;
    const parentName = isRoot ? 'Processus Parent (Racine)' : item.parentVal;
    const level = getLevel(item);

    // Type resolution:
    // 1) Explicit type if mapped and non-empty
    // 2) Auto-detect: if referenced as a parent by other items -> Sous-processus
    // 3) Fallback -> User Task
    let actType = item.typeValRaw;
    if (!actType) {
      const lowerName = item.name.toLowerCase();
      const hasChildren = (parentRefCounts.get(item.name.toLowerCase()) || 0) > 0 || (parentRefCounts.get(item.id.toLowerCase()) || 0) > 0;

      if (hasChildren || lowerName.includes('sous-processus') || lowerName.includes('sous processus') || lowerName.includes('subprocess') || lowerName.includes('call activity')) {
        actType = 'Sous-processus';
      } else if (lowerName.includes('service')) {
        actType = 'Service Task';
      } else if (lowerName.includes('script')) {
        actType = 'Script Task';
      } else if (lowerName.includes('manuel') || lowerName.includes('manual')) {
        actType = 'Manual Task';
      } else {
        actType = 'User Task';
      }
    } else {
      const lowerT = actType.toLowerCase();
      if (lowerT.includes('sous') || lowerT.includes('subprocess') || lowerT.includes('call')) {
        actType = 'Sous-processus';
      } else if (lowerT.includes('user')) {
        actType = 'User Task';
      } else if (lowerT.includes('service')) {
        actType = 'Service Task';
      } else if (lowerT.includes('script')) {
        actType = 'Script Task';
      } else if (lowerT.includes('manu')) {
        actType = 'Manual Task';
      }
    }

    return {
      id: item.id,
      name: item.name,
      parentId: isRoot ? '' : item.parentVal,
      parentName: parentName,
      type: actType,
      typeLabel: actType,
      level: level,
      originalRow: item.originalRow,
      inputs: [],
      outputs: [],
      entity: 'Non défini'
    };
  });

  return parsedList;
};

// Previews
window.updatePmgStepPreview = function(step) {
  const fileData = window.pmgUploadedFiles['step' + step];
  if (!fileData) return;
  
  const raw = fileData.raw;
  const previewBox = document.getElementById(`previewBoxPmgStep${step}`);
  if (!previewBox) return;
  
  let html = '';
  
  if (step === 1) {
    const activities = window.parsePmgStep1Activities(fileData);
    
    if (activities.length === 0) {
      previewBox.innerHTML = '<span style="color: var(--text-tertiary);">Veuillez sélectionner la colonne contenant le nom des activités.</span>';
      return;
    }

    const maxLevel = Math.max(...activities.map(a => a.level));
    const subProcCount = activities.filter(a => a.type.toLowerCase().includes('sous-processus') || a.type.toLowerCase().includes('call')).length;
    const taskCount = activities.length - subProcCount;

    const levelColors = [
      '#3b82f6', // Level 1 (Blue)
      '#06b6d4', // Level 2 (Cyan)
      '#f59e0b', // Level 3 (Amber)
      '#8b5cf6', // Level 4 (Purple)
      '#ec4899', // Level 5 (Pink)
      '#ef4444', // Level 6 (Red)
      '#10b981', // Level 7 (Emerald)
      '#6366f1'  // Level 8 (Indigo)
    ];

    html = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
        <span style="font-weight:600; color:var(--text-primary);">
          Total activités extraites : <span style="color:var(--brand-primary);">${activities.length}</span>
        </span>
        <span style="font-size:11px; color:var(--text-secondary); background:var(--bg-card); padding:4px 8px; border-radius:4px; border:1px solid var(--border-color);">
          Profond. max : <strong>Niveau ${maxLevel}</strong> | ${subProcCount} sous-processus, ${taskCount} tâches
        </span>
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead>
            <tr style="border-bottom:1px solid var(--border-color); text-align:left; background:var(--bg-card);">
              <th style="padding:6px; width:40px;">N°</th>
              <th style="padding:6px;">Nom de l'Activité</th>
              <th style="padding:6px; width:130px;">Type</th>
              <th style="padding:6px;">Parent Direct</th>
              <th style="padding:6px; width:100px;">Niveau</th>
            </tr>
          </thead>
          <tbody>
    `;

    activities.slice(0, 30).forEach((act, i) => {
      const isRoot = act.parentId === '';
      const isSub = act.type.toLowerCase().includes('sous-processus') || act.type.toLowerCase().includes('call');
      const typeBg = isSub ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.15)';
      const typeColor = isSub ? 'var(--brand-primary)' : 'var(--ok)';
      const lvlColor = levelColors[(act.level - 1) % levelColors.length];

      html += `
        <tr style="border-bottom:1px solid var(--border-color);">
          <td style="padding:6px; color:var(--text-tertiary);">${i + 1}</td>
          <td style="padding:6px; font-weight:500;">
            <span style="display:inline-block; margin-left:${(act.level - 1) * 16}px;">
              ${act.level > 1 ? '<span style="color:' + lvlColor + ';">└─ </span>' : ''}<strong>${escHtml(act.name)}</strong>
            </span>
          </td>
          <td style="padding:6px;">
            <span style="background:${typeBg}; color:${typeColor}; padding:2px 8px; border-radius:10px; font-size:10px; font-weight:600;">
              ${escHtml(act.type)}
            </span>
          </td>
          <td style="padding:6px; color:${isRoot ? 'var(--text-tertiary)' : 'var(--text-primary)'}; font-style:${isRoot ? 'italic' : 'normal'};">
            ${escHtml(act.parentName)}
          </td>
          <td style="padding:6px;">
            <span style="background:rgba(255,255,255,0.05); color:${lvlColor}; padding:2px 6px; border-radius:4px; font-size:11px; font-weight:600; border:1px solid ${lvlColor}44;">
              Niveau ${escHtml(act.level)}
            </span>
          </td>
        </tr>
      `;
    });

    if (activities.length > 30) {
      html += `
        <tr>
          <td colspan="5" style="padding:8px; text-align:center; color:var(--text-tertiary); font-style:italic;">
            ... et ${activities.length - 30} autres activités (visibles après validation).
          </td>
        </tr>
      `;
    }

    html += `
          </tbody>
        </table>
      </div>
    `;

    previewBox.innerHTML = html;

    // Render Interactive Visual Tree View component
    window.renderPmgVisualTree(activities);

  } else if (step === 2) {
    const colSubId = parseInt(document.getElementById('colPmgStakeholderSubId')?.value, 10);
    const colEntity = parseInt(document.getElementById('colPmgStakeholderName')?.value, 10);
    const colGroup = parseInt(document.getElementById('colPmgStakeholderGroup')?.value, 10);
    
    html = `<strong>Total lignes : ${raw.length}</strong><br>`;
    const count = Math.min(raw.length, 5);
    
    for (let i = 0; i < count; i++) {
      const subIdVal = colSubId >= 0 ? raw[i][colSubId] || '' : '';
      const entityVal = colEntity >= 0 ? raw[i][colEntity] || 'Non défini' : 'Non défini';
      const groupVal = colGroup >= 0 ? raw[i][colGroup] || 'Aucun' : 'Aucun';
      html += `• Activité/ID: <span style="color:var(--brand-primary);">${escHtml(subIdVal || 'Ligne ' + (i+1))}</span> | Entité: <span>${escHtml(entityVal)}</span> | Groupe: <span>${escHtml(groupVal)}</span><br>`;
    }
    previewBox.innerHTML = html;
    
  } else if (step === 3) {
    const count = Math.min(raw.length, 5);
    const style = document.getElementById('pmgVarMappingStyle')?.value || 'separate';
    html = `<strong>Total lignes : ${raw.length}</strong><br>`;
    
    if (style === 'separate') {
      const colSubId = parseInt(document.getElementById('colPmgVarSubIdSep')?.value, 10);
      const colIn = parseInt(document.getElementById('colPmgVarInputs')?.value, 10);
      const colOut = parseInt(document.getElementById('colPmgVarOutputs')?.value, 10);
      
      for (let i = 0; i < count; i++) {
        const subIdVal = colSubId >= 0 ? raw[i][colSubId] || '' : '';
        const inVal = colIn >= 0 ? raw[i][colIn] || 'Aucune' : 'Aucune';
        const outVal = colOut >= 0 ? raw[i][colOut] || 'Aucune' : 'Aucune';
        html += `• Activité/ID: <span style="color:var(--brand-primary);">${escHtml(subIdVal || 'Ligne ' + (i+1))}</span> | Inputs: <span>${escHtml(inVal)}</span> | Outputs: <span>${escHtml(outVal)}</span><br>`;
      }
    } else {
      const colSubId = parseInt(document.getElementById('colPmgVarSubIdRow')?.value, 10);
      const colName = parseInt(document.getElementById('colPmgVarName')?.value, 10);
      const colType = parseInt(document.getElementById('colPmgVarType')?.value, 10);
      
      for (let i = 0; i < count; i++) {
        const subIdVal = colSubId >= 0 ? raw[i][colSubId] || '' : '';
        const varNameVal = colName >= 0 ? raw[i][colName] || '' : '';
        const typeVal = colType >= 0 ? raw[i][colType] || '' : '';
        html += `• Activité/ID: <span style="color:var(--brand-primary);">${escHtml(subIdVal || 'Ligne ' + (i+1))}</span> | Variable: <span>${escHtml(varNameVal)}</span> | Type: <span>${escHtml(typeVal)}</span><br>`;
      }
    }
    previewBox.innerHTML = html;

  } else if (step === 4) {
    const count = Math.min(raw.length, 5);
    const colSubId = parseInt(document.getElementById('colPmgStep4SubId')?.value, 10);
    const colMode = parseInt(document.getElementById('colPmgStep4RealizationMode')?.value, 10);
    const colCase = parseInt(document.getElementById('colPmgStep4ApplicableCase')?.value, 10);
    const colComment = parseInt(document.getElementById('colPmgStep4Comment')?.value, 10);
    
    html = `<strong>Total lignes : ${raw.length}</strong><br>`;
    for (let i = 0; i < count; i++) {
      const subIdVal = colSubId >= 0 ? raw[i][colSubId] || '' : '';
      const modeVal = colMode >= 0 ? raw[i][colMode] || 'Par défaut' : 'Par défaut';
      const caseVal = colCase >= 0 ? raw[i][colCase] || 'Aucun' : 'Aucun';
      const commentVal = colComment >= 0 ? raw[i][colComment] || 'Aucun' : 'Aucun';
      html += `• Activité/ID: <span style="color:var(--brand-primary);">${escHtml(subIdVal || 'Ligne ' + (i+1))}</span> | Mode: <span>${escHtml(modeVal)}</span> | Cas: <span>${escHtml(caseVal)}</span> | Commentaire: <span>${escHtml(commentVal)}</span><br>`;
    }
    previewBox.innerHTML = html;
  }
};

window.updatePmgBulkPreview = function() {
  const fileData = window.pmgUploadedFiles['bulk'];
  if (!fileData) return;
  
  const raw = fileData.raw;
  const previewBox = document.getElementById('previewBoxPmgBulk');
  if (!previewBox) return;
  
  const colId = parseInt(document.getElementById('colPmgBulkSubId').value, 10);
  const colName = parseInt(document.getElementById('colPmgBulkSubName').value, 10);
  const colParent = parseInt(document.getElementById('colPmgBulkSubParent').value, 10);
  const colLevel = parseInt(document.getElementById('colPmgBulkSubLevel').value, 10);
  const colStake = parseInt(document.getElementById('colPmgBulkStakeholder').value, 10);
  
  let html = `<strong>Total lignes : ${raw.length}</strong><br>`;
  const count = Math.min(raw.length, 4);
  
  for (let i = 0; i < count; i++) {
    const idVal = raw[i][colId] || '';
    const nameVal = raw[i][colName] || '';
    const parentVal = colParent >= 0 ? raw[i][colParent] || 'Aucun' : 'Aucun';
    const levelVal = colLevel >= 0 ? raw[i][colLevel] || '1' : '1';
    const stakeVal = colStake >= 0 ? raw[i][colStake] || 'Non défini' : 'Non défini';
    html += `• ID: <span style="color:var(--brand-primary);">${escHtml(idVal)}</span> | Nom: <span>${escHtml(nameVal)}</span> | Parent: <span>${escHtml(parentVal)}</span> | Niveau: <span>${escHtml(levelVal)}</span> | Acteur: <span>${escHtml(stakeVal)}</span><br>`;
  }
  
  previewBox.innerHTML = html;
};

// Step 2 Mode switcher (Excel vs Manual)
window.onChangePmgStep2AssignMode = function() {
  const mode = document.querySelector('input[name="pmgStep2AssignMode"]:checked')?.value || 'excel';
  const excelContainer = document.getElementById('pmgStep2ExcelContainer');
  const manualContainer = document.getElementById('pmgStep2ManualContainer');
  if (excelContainer) excelContainer.style.display = mode === 'excel' ? 'block' : 'none';
  if (manualContainer) manualContainer.style.display = mode === 'manual' ? 'block' : 'none';
  
  if (mode === 'manual') {
    window.renderPmgStep2ManualTable();
  }
};


// =========================================================================
// PMG USER GROUP <-> POOL/LANE MAPPING & ENTITY INHERITANCE SYSTEM
// =========================================================================

window.pmgUserGroupMappings = {}; // Map of userGroupName -> { targetEntity: '...', isCustom: true }

window.openPmgUserGroupMappingModal = function() {
  const modal = document.getElementById('modalPmgUserGroupMapping');
  if (!modal) return;
  modal.style.display = 'flex';
  window.renderPmgUserGroupMappingContent();
};

window.closePmgUserGroupMappingModal = function() {
  const modal = document.getElementById('modalPmgUserGroupMapping');
  if (modal) modal.style.display = 'none';
};

window.PMG_STANDARD_ACTORS = ['DCI', 'CDD', 'OPS'];

window.isPmgStandardActor = function(val) {
  if (!val) return false;
  return window.PMG_STANDARD_ACTORS.includes(String(val).trim().toUpperCase());
};

/** Préfère un acteur couleur (CDD/DCI/OPS) parmi une liste d'entités */
window.pickPmgPreferredActor = function(actors) {
  const list = (actors || []).map(a => String(a || '').trim()).filter(Boolean);
  if (!list.length) return '';
  const preferred = window.PMG_STANDARD_ACTORS
    .map(code => list.find(a => a.toUpperCase() === code))
    .find(Boolean);
  return preferred || list[0];
};

/** Entités proposées : DCI/CDD/OPS + entités custom (ex. CPLM) — sans « Hérité » */
window.getPmgActorEntityOptions = function() {
  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const set = new Set();

  const addEntity = function(raw) {
    const e = String(raw || '').trim();
    if (!e) return;
    if (/^non\s*défini$/i.test(e) || /^hérit/i.test(e)) return;
    // Ignore les noms de processus trop longs (ex. "Process VDR …")
    if (e.length > 40 || /^process\b/i.test(e)) return;
    if (window.isPmgStandardActor(e)) set.add(e.toUpperCase());
    else set.add(e);
  };

  window.PMG_STANDARD_ACTORS.forEach(addEntity);
  activities.forEach(a => addEntity(a.entity));

  // Inclure aussi les cibles saisies dans le mappage Groupes & Acteurs
  Object.keys(window.pmgUserGroupMappings || {}).forEach(g => {
    addEntity(window.pmgUserGroupMappings[g]?.targetEntity);
  });

  return Array.from(set).sort((a, b) => {
    const ia = window.PMG_STANDARD_ACTORS.indexOf(a.toUpperCase());
    const ib = window.PMG_STANDARD_ACTORS.indexOf(b.toUpperCase());
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b, 'fr', { sensitivity: 'base' });
  });
};

window.pmgUgMapSelectedProjects = null; // null = tous les projets, sinon Set<rootProcId>

window._isPmgActivityInUgMapScope = function(act) {
  if (!window.pmgUgMapSelectedProjects || window.pmgUgMapSelectedProjects.size === 0) return true;
  return Boolean(act && act.rootParentId && window.pmgUgMapSelectedProjects.has(act.rootParentId));
};

window.togglePmgUgMapProject = function(projId) {
  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);

  if (!projId || projId === 'all') {
    window.pmgUgMapSelectedProjects = null;
  } else {
    if (!window.pmgUgMapSelectedProjects) {
      window.pmgUgMapSelectedProjects = new Set([projId]);
    } else {
      if (window.pmgUgMapSelectedProjects.has(projId)) {
        window.pmgUgMapSelectedProjects.delete(projId);
      } else {
        window.pmgUgMapSelectedProjects.add(projId);
      }
      if (window.pmgUgMapSelectedProjects.size === 0 || (roots.length > 0 && window.pmgUgMapSelectedProjects.size >= roots.length)) {
        window.pmgUgMapSelectedProjects = null;
      }
    }
  }
  window.renderPmgUserGroupMappingContent();
};

window.renderPmgUserGroupMappingContent = function() {
  const container = document.getElementById('pmgUserGroupMappingModalBody');
  if (!container) return;

  const allActivities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);

  // Nettoyer les éventuels IDs obsolètes dans la sélection
  if (window.pmgUgMapSelectedProjects && roots.length > 0) {
    const validIds = new Set(roots.map(r => r && r.id).filter(Boolean));
    Array.from(window.pmgUgMapSelectedProjects).forEach(id => {
      if (!validIds.has(id)) window.pmgUgMapSelectedProjects.delete(id);
    });
    if (window.pmgUgMapSelectedProjects.size === 0) window.pmgUgMapSelectedProjects = null;
  }

  // Construire la barre de sélection de projet(s)
  let scopeBarHtml = '';
  if (roots.length > 0) {
    const isAllSelected = !window.pmgUgMapSelectedProjects;
    const totalUserTasksWithGroup = allActivities.filter(a => (a.type || '').toLowerCase().includes('user') && (a.userGroup || '').trim().length > 0).length;
    const projChipsHtml = roots.map((r, idx) => {
      const cnt = allActivities.filter(a => a && a.rootParentId === r.id && (a.type || '').toLowerCase().includes('user') && (a.userGroup || '').trim().length > 0).length;
      const isAct = !isAllSelected && window.pmgUgMapSelectedProjects.has(r.id);
      return `<button type="button" class="pmg-filter-chip ${isAct ? 'active' : ''}" onclick="togglePmgUgMapProject('${escAttr(r.id)}')" title="Cliquer pour inclure / exclure ce projet">
        ${isAct ? '✓ ' : ''}🏛️ P${idx + 1} : ${escHtml(r.name || r.id)} (${cnt})
      </button>`;
    }).join('');

    const scopeSummary = isAllSelected
      ? `Tous les projets (${roots.length})`
      : `${window.pmgUgMapSelectedProjects.size} projet${window.pmgUgMapSelectedProjects.size > 1 ? 's' : ''} sélectionné${window.pmgUgMapSelectedProjects.size > 1 ? 's' : ''} (sélection multiple possible)`;

    scopeBarHtml = `
      <div class="pmg-ugmap-scope-bar">
        <div class="pmg-ugmap-scope-title">
          <span>🎯 Périmètre d'application (Projets) :</span>
          <span style="font-size:11px; font-weight:600; color:var(--brand-primary);">${escHtml(scopeSummary)}</span>
        </div>
        <div class="pmg-ugmap-scope-chips">
          <button type="button" class="pmg-filter-chip ${isAllSelected ? 'active' : ''}" onclick="togglePmgUgMapProject('all')">
            🌐 Tous les projets (${totalUserTasksWithGroup})
          </button>
          ${projChipsHtml}
        </div>
      </div>
    `;
  }

  // Mettre à jour le libellé du bouton Appliquer selon le périmètre choisi
  const applyBtn = document.getElementById('btnApplyPmgUgMapping');
  if (applyBtn) {
    if (!window.pmgUgMapSelectedProjects) {
      applyBtn.textContent = '🚀 Appliquer le Mappage à Toutes les User Tasks';
    } else {
      const n = window.pmgUgMapSelectedProjects.size;
      applyBtn.textContent = `🚀 Appliquer aux User Tasks (${n} projet${n > 1 ? 's' : ''})`;
    }
  }

  const activities = allActivities.filter(a => window._isPmgActivityInUgMapScope(a));

  // 1. Collect distinct candidateGroups + acteurs couleurs (entity) associés
  const groupStats = new Map(); // groupName -> { count, associatedLanes, sampleActs, candidateDisplay, candidateEditable }

  activities.forEach(act => {
    const isUser = (act.type || '').toLowerCase().includes('user');
    if (isUser && act.userGroup && act.userGroup.trim().length > 0) {
      const gName = act.userGroup.trim();
      const rawSource = act.candidateGroupsRaw || act.userGroup;
      if (!groupStats.has(gName)) {
        const display = (typeof window.formatPmgCandidateGroupsDisplay === 'function')
          ? window.formatPmgCandidateGroupsDisplay(rawSource)
          : `[${gName}]`;
        groupStats.set(gName, {
          count: 0,
          associatedLanes: new Set(),
          sampleActs: [],
          candidateDisplay: display || `[${gName}]`,
          candidateEditable: gName
        });
      }
      const st = groupStats.get(gName);
      st.count++;
      // Acteurs issus des codes couleur BPMN (DCI / CDD / OPS)
      if (act.entity && act.entity !== 'Non défini' && window.isPmgStandardActor(act.entity)) {
        st.associatedLanes.add(String(act.entity).trim().toUpperCase());
      }
      if (st.sampleActs.length < 3) st.sampleActs.push(act.name);
    }
  });

  if (groupStats.size === 0) {
    container.innerHTML = scopeBarHtml + '<div style="padding:25px; text-align:center; color:var(--text-tertiary); font-size:12.5px;">⚠️ Aucun groupe candidat (camunda:candidateGroups / zeebe:assignmentDefinition) n\'a été trouvé sur les User Tasks du périmètre sélectionné.</div>';
    return;
  }

  let rowsHtml = '';
  let rowIdx = 0;

  groupStats.forEach((st, gName) => {
    const preferredActor = window.pickPmgPreferredActor(Array.from(st.associatedLanes)) || 'CDD';
    const stored = window.pmgUserGroupMappings[gName];
    // Défaut = Acteur (jamais le groupe candidat) ; si custom, garder le nom saisi librement
    let currentMapped = preferredActor;
    if (stored?.isCustom && (stored.targetEntity || '').trim()) {
      currentMapped = String(stored.targetEntity).trim();
    } else if (stored?.targetEntity && window.isPmgStandardActor(stored.targetEntity)) {
      currentMapped = String(stored.targetEntity).trim().toUpperCase();
    } else if (stored?.targetEntity && stored.targetEntity !== st.candidateEditable) {
      currentMapped = String(stored.targetEntity).trim();
    }

    const lanesStr = Array.from(st.associatedLanes).map(l =>
      `<span style="display:inline-block; margin:1px 3px 1px 0; padding:1px 7px; border-radius:10px; font-size:10.5px; font-weight:700; background:rgba(0,156,215,0.1); color:var(--brand-primary); border:1px solid rgba(0,156,215,0.25);">${escHtml(l)}</span>`
    ).join('') || '<span style="color:var(--text-tertiary); font-style:italic;">Aucun acteur</span>';

    // Auto-persist défaut = Acteur si pas encore de saisie custom
    if (!stored || (!stored.isCustom && (!stored.targetEntity || stored.targetEntity === st.candidateEditable))) {
      window.pmgUserGroupMappings[gName] = { targetEntity: currentMapped, isCustom: false };
    }

    const gNameJs = gName.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    rowsHtml += `
      <tr>
        <td>
          <div class="pmg-ugmap-group-name">
            <span>👤</span>
            <strong>${escHtml(gName)}</strong>
          </div>
          <div class="pmg-ugmap-group-ex">Ex: ${escHtml(st.sampleActs.join(', '))}</div>
        </td>
        <td class="pmg-ugmap-center">
          <span class="pmg-ugmap-count">${st.count} tâche(s)</span>
        </td>
        <td>${lanesStr}</td>
        <td>
          <code class="pmg-ugmap-cand" title="Valeur camunda:candidateGroups / zeebe:assignmentDefinition">${escHtml(st.candidateDisplay)}</code>
        </td>
        <td>
          ${window.pmgEditableField(`<input type="text" id="pmgMappedEntity_${rowIdx}" class="pmg-ugmap-input" value="${escAttr(currentMapped)}" readonly onblur="lockPmgEditableField(this)" onchange="savePmgSingleGroupMapping('${gNameJs}', this.value)" oninput="savePmgSingleGroupMapping('${gNameJs}', this.value)">`)}
        </td>
      </tr>
    `;
    rowIdx++;
  });

  container.innerHTML = scopeBarHtml + `
    <div class="pmg-ugmap-table-wrap">
      <table class="pmg-ugmap-table">
        <colgroup>
          <col style="width:22%">
          <col style="width:10%">
          <col style="width:14%">
          <col style="width:26%">
          <col style="width:28%">
        </colgroup>
        <thead>
          <tr>
            <th>Groupe Utilisateur BPMN</th>
            <th class="pmg-ugmap-center">Occurrences</th>
            <th>Acteurs</th>
            <th>Groupes candidats</th>
            <th>Entité / Cible (Acteur)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
};

window.syncPmgMappedEntityToActivities = function(groupName, entityVal) {
  if (!groupName) return;
  let newEntity = String(entityVal || '').trim();
  if (window.isPmgStandardActor(newEntity)) newEntity = newEntity.toUpperCase();
  if (!newEntity) return;

  const applyToList = function(list) {
    if (!Array.isArray(list)) return 0;
    let n = 0;
    list.forEach((act, idx) => {
      if (!window._isPmgActivityInUgMapScope(act)) return;
      const isUser = (act.type || '').toLowerCase().includes('user');
      if (!isUser || (act.userGroup || '').trim() !== groupName) return;
      act.entity = newEntity;
      act.isInheritedEntity = false;
      act.entityFromColor = window.isPmgStandardActor(newEntity);
      const entityInput = document.getElementById(`pmgEntityInput_${idx}`);
      if (entityInput) entityInput.value = newEntity;
      n++;
    });
    return n;
  };

  applyToList(window.pmgTempSubprocesses);
  if (window.pmgActivities && window.pmgActivities !== window.pmgTempSubprocesses) {
    applyToList(window.pmgActivities);
  }
};

window.savePmgSingleGroupMapping = function(groupName, entityVal) {
  if (!groupName) return;
  let actor = (entityVal || '').trim();
  // Normalise uniquement les acteurs standards (CDD/DCI/OPS)
  if (window.isPmgStandardActor(actor)) actor = actor.toUpperCase();
  window.pmgUserGroupMappings[groupName] = {
    targetEntity: actor,
    isCustom: true
  };
  // Sync live → Acteur / Entité (étape 3) + filtre select
  window.syncPmgMappedEntityToActivities(groupName, actor);
  if (typeof window.refreshPmgStep3EntityFilterOptions === 'function') {
    window.refreshPmgStep3EntityFilterOptions();
  }
};

window.applyPmgUserGroupMappings = function() {
  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  let updatedCount = 0;

  activities.forEach((act, idx) => {
    if (!window._isPmgActivityInUgMapScope(act)) return;
    const isUser = (act.type || '').toLowerCase().includes('user');
    if (isUser && act.userGroup && act.userGroup.trim().length > 0) {
      const gName = act.userGroup.trim();
      const mapping = window.pmgUserGroupMappings[gName];
      if (mapping && mapping.targetEntity) {
        let newEntity = String(mapping.targetEntity).trim();
        if (window.isPmgStandardActor(newEntity)) newEntity = newEntity.toUpperCase();
        // Met à jour Acteur / Entité (étape 3) — conserve les groupes candidats
        act.entity = newEntity;
        act.isInheritedEntity = false;
        act.entityFromColor = window.isPmgStandardActor(newEntity);

        const entityInput = document.getElementById(`pmgEntityInput_${idx}`);
        if (entityInput) entityInput.value = newEntity;
        updatedCount++;
      }
    }
  });

  // Sync aussi pmgActivities si distinct
  if (window.pmgActivities && window.pmgActivities !== activities) {
    window.pmgActivities.forEach(act => {
      if (!window._isPmgActivityInUgMapScope(act)) return;
      const isUser = (act.type || '').toLowerCase().includes('user');
      if (!isUser || !act.userGroup) return;
      const mapping = window.pmgUserGroupMappings[act.userGroup.trim()];
      if (mapping && mapping.targetEntity) {
        let newEntity = String(mapping.targetEntity).trim();
        if (window.isPmgStandardActor(newEntity)) newEntity = newEntity.toUpperCase();
        act.entity = newEntity;
        act.isInheritedEntity = false;
      }
    });
  }

  if (typeof window.refreshPmgStep3EntityFilterOptions === 'function') {
    window.refreshPmgStep3EntityFilterOptions();
  }
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep3Kpis) window.renderPmgStep3Kpis();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();
  window.closePmgUserGroupMappingModal();
  const scopeMsg = window.pmgUgMapSelectedProjects
    ? ` sur ${window.pmgUgMapSelectedProjects.size} projet(s) sélectionné(s)`
    : ' sur tous les projets';
  alert(`📌 Mappage appliqué avec succès${scopeMsg} : ${updatedCount} tâche(s) utilisateur(s) mise(s) à jour (Acteur / Entité). Les groupes candidats sont conservés.`);
};


// =========================================================================
// 🎯 PMG ADVANCED COLUMN FILTER ENGINE (Step 3, 4, 5 & Dynamic Sync)
// =========================================================================

window.pmgColFilters = {
  step3: { act: '', type: 'all', parent: '', entity: 'all', groupStatus: 'all', groupText: '', preset: null },
  step4: { act: '', type: 'all', parent: '', inStatus: 'all', inText: '', outStatus: 'all', outText: '', preset: null },
  step5: { act: '', parent: '', mode: 'all', case: '', caseCount: '', comment: '', preset: null }
};

/**
 * Enveloppe un champ en mode consultation + icône crayon pour éditer.
 * Usage: pmgEditableField(`<input ...>`) ou pmgEditableField(`<textarea>...</textarea>`)
 */
window.pmgEditableField = function(controlHtml, extraBeforeEditHtml = '') {
  return `<div class="pmg-editable-wrap">
    ${controlHtml}
    ${extraBeforeEditHtml || ''}
    <button type="button" class="pmg-edit-toggle" onclick="event.preventDefault(); event.stopPropagation(); togglePmgEditableField(this);" title="Modifier ce champ" aria-label="Modifier ce champ">✏️</button>
  </div>`;
};

window.togglePmgEditableField = function(btn) {
  const wrap = btn && btn.closest ? btn.closest('.pmg-editable-wrap') : null;
  if (!wrap) return;
  const field = wrap.querySelector('input, textarea, select');
  if (!field) return;

  if (wrap.classList.contains('is-editing')) {
    window.lockPmgEditableField(field, true);
    return;
  }

  wrap.classList.add('is-editing');
  field.readOnly = false;
  field.removeAttribute('readonly');
  if (field.tagName === 'SELECT') {
    field.disabled = false;
    field.removeAttribute('disabled');
  }
  btn.classList.add('is-active');
  btn.title = 'Verrouiller le champ';
  btn.setAttribute('aria-label', 'Verrouiller le champ');
  try {
    field.focus();
    if (field.tagName === 'INPUT' && typeof field.select === 'function') field.select();
  } catch (_) { /* ignore */ }
};

window.lockPmgEditableField = function(field, force) {
  if (!field) return;
  const wrap = field.closest('.pmg-editable-wrap');
  if (!wrap) return;

  const doLock = function() {
    if (!force && wrap.contains(document.activeElement)) return;
    wrap.classList.remove('is-editing');
    if (field.tagName === 'SELECT') {
      field.disabled = true;
      field.setAttribute('disabled', 'disabled');
    } else {
      field.readOnly = true;
      field.setAttribute('readonly', 'readonly');
    }
    const btn = wrap.querySelector('.pmg-edit-toggle');
    if (btn) {
      btn.classList.remove('is-active');
      btn.title = 'Modifier ce champ';
      btn.setAttribute('aria-label', 'Modifier ce champ');
    }
  };

  if (force) doLock();
  else setTimeout(doLock, 120);
};

window.splitPmgVarList = function(val) {
  if (Array.isArray(val)) {
    const seen = new Set();
    const res = [];
    val.forEach(item => {
      const s = String(item || '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        res.push(s);
      }
    });
    return res;
  }
  const raw = String(val || '');
  const parts = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      const trimmed = buf.trim();
      if (trimmed) parts.push(trimmed);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) parts.push(last);
  const seen = new Set();
  return parts.filter(s => {
    if (seen.has(s)) return false;
    seen.add(s);
    return true;
  });
};

window.normalizePmgEditableValue = function(field, val) {
  if (field === 'inputs' || field === 'outputs') {
    return window.splitPmgVarList(val);
  }
  let v = String(val ?? '').trim();
  if (field === 'userGroup' && /^—?\s*N\/A$/i.test(v)) v = '';
  if (field === 'userGroup' && typeof window.cleanPmgUserGroupName === 'function') {
    v = window.cleanPmgUserGroupName(v);
  }
  return v;
};

/** Met à jour un champ activité (étapes + matrice + grille) — toujours éditable */
window.syncPmgStepActivityField = function(actId, field, val) {
  const normalized = window.normalizePmgEditableValue(field, val);
  const lists = [window.pmgTempSubprocesses, window.pmgActivities].filter(Array.isArray);
  lists.forEach(list => {
    list.forEach(act => {
      if (!act) return;
      if (act.id !== actId && act.uniqueId !== actId) return;
      act[field] = normalized;
      if (field === 'entity') act.isInheritedEntity = false;
      if (field === 'userGroup') act.userGroupWarning = !(act.userGroup || '').trim();
    });
  });
  if ((field === 'entity' || field === 'userGroup') && typeof window.renderPmgStep3Kpis === 'function') {
    try { window.renderPmgStep3Kpis(); } catch (_) { /* ignore */ }
  }
  if ((field === 'inputs' || field === 'outputs') && typeof window.renderPmgStep4Kpis === 'function') {
    try { window.renderPmgStep4Kpis(); } catch (_) { /* ignore */ }
  }
  if ((field === 'comment' || field === 'applicableCase' || field === 'realizationMode') && typeof window.renderPmgStep5Kpis === 'function') {
    try { window.renderPmgStep5Kpis(); } catch (_) { /* ignore */ }
  }
  if (typeof window.savePmgStateToLocalStorage === 'function') {
    try { window.savePmgStateToLocalStorage(); } catch (_) { /* ignore */ }
  }
};

// ---------- Combobox Processus père (liste + recherche dynamique) — étapes 3/4/5 ----------
window.getPmgRootParentOptions = function() {
  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  // Uniquement les vrais processus père (racines effectives), pas les sous-processus orphelins
  const roots = (window.pmgRootProcesses && window.pmgRootProcesses.length)
    ? window.pmgRootProcesses
    : ((window.pmgBatchResult && window.pmgBatchResult.rootProcesses) || []);

  if (roots.length > 0) {
    return roots.map(r => {
      const name = (r.name || r.id || '').trim();
      const id = r.id || '';
      const count = activities.filter(a =>
        (id && a.rootParentId === id) ||
        ((a.rootParentName || '').trim() === name)
      ).length;
      return { name, count, id };
    }).filter(o => o.name)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
  }

  // Fallback si pas de batch : noms racine distincts hors orphelins évidents
  const map = new Map();
  activities.forEach(a => {
    const name = (a.rootParentName || '').trim();
    if (!name) return;
    map.set(name, (map.get(name) || 0) + 1);
  });
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
};

window._pmgParentComboState = window._pmgParentComboState || { openStep: null, activeIndex: -1 };

window._pmgParentComboIds = function(step) {
  return {
    input: `pmgFilterStep${step}Parent`,
    list: `pmgFilterStep${step}ParentList`,
    combo: null
  };
};

window._pmgParentComboTriggerFilter = function(step) {
  if (step === 3 && typeof window.onPmgStep3FilterChange === 'function') window.onPmgStep3FilterChange();
  else if (step === 4 && typeof window.onPmgStep4FilterChange === 'function') window.onPmgStep4FilterChange();
  else if (step === 5 && typeof window.onPmgStep5FilterChange === 'function') window.onPmgStep5FilterChange();
};

window.renderPmgParentComboList = function(step, filterText) {
  const list = document.getElementById(`pmgFilterStep${step}ParentList`);
  if (!list) return;
  const input = document.getElementById(`pmgFilterStep${step}Parent`);
  const currentVal = String((input && input.value) || '').trim().toLowerCase();
  const q = String(filterText || '').trim().toLowerCase();
  const options = window.getPmgRootParentOptions();
  // Si la valeur saisie correspond exactement à un processus père déjà sélectionné,
  // afficher TOUS les processus père afin de pouvoir basculer directement vers un autre projet
  const isExactSelected = Boolean(q) && options.some(o => o.name.toLowerCase() === q);
  const filtered = (q && !isExactSelected)
    ? options.filter(o => o.name.toLowerCase().includes(q))
    : options;

  if (!filtered.length) {
    list.innerHTML = `<div class="pmg-parent-combo-empty">${options.length ? 'Aucun processus père ne correspond' : 'Aucun processus père détecté'}</div>`;
    return;
  }

  const totalActs = options.reduce((sum, o) => sum + (o.count || 0), 0);
  let html = `<button type="button" class="pmg-parent-combo-item pmg-parent-combo-item--all${!currentVal ? ' is-active' : ''}" role="option" data-value="" onclick="selectPmgParentCombo(${step}, '')">
      <span>Tous les processus père</span>
      <span class="pmg-parent-combo-count">${totalActs}</span>
    </button>`;

  filtered.forEach((o, idx) => {
    const isSel = currentVal && o.name.toLowerCase() === currentVal;
    html += `<button type="button" class="pmg-parent-combo-item${isSel ? ' is-active' : ''}" role="option" data-value="${escAttr(o.name)}" data-idx="${idx}" onclick="selectPmgParentCombo(${step}, this.getAttribute('data-value'))">
        <span title="${escAttr(o.name)}">${isSel ? '✓ ' : ''}🏛️ ${escHtml(o.name)}</span>
        <span class="pmg-parent-combo-count">${o.count}</span>
      </button>`;
  });
  list.innerHTML = html;
};

window.openPmgParentCombo = function(step) {
  // Fermer les autres
  [3, 4, 5].forEach(s => {
    if (s !== step) window.closePmgParentCombo(s);
  });
  if (typeof window.closePmgGroupCombo === 'function') window.closePmgGroupCombo();
  if (typeof window.closePmgIoCombo === 'function') window.closePmgIoCombo();
  const input = document.getElementById(`pmgFilterStep${step}Parent`);
  const list = document.getElementById(`pmgFilterStep${step}ParentList`);
  if (!input || !list) return;
  // Toujours montrer tous les processus père à l'ouverture au clic/focus
  window.renderPmgParentComboList(step, '');
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  window._pmgParentComboState.openStep = step;
  window._pmgParentComboState.activeIndex = -1;
};

window.closePmgParentCombo = function(step) {
  const input = document.getElementById(`pmgFilterStep${step}Parent`);
  const list = document.getElementById(`pmgFilterStep${step}ParentList`);
  if (list) list.hidden = true;
  if (input) input.setAttribute('aria-expanded', 'false');
  if (window._pmgParentComboState.openStep === step) {
    window._pmgParentComboState.openStep = null;
    window._pmgParentComboState.activeIndex = -1;
  }
};

window.togglePmgParentCombo = function(step) {
  const list = document.getElementById(`pmgFilterStep${step}ParentList`);
  if (!list) return;
  if (list.hidden) {
    window.openPmgParentCombo(step);
    const input = document.getElementById(`pmgFilterStep${step}Parent`);
    if (input) input.focus();
  } else {
    window.closePmgParentCombo(step);
  }
};

window.onPmgParentComboInput = function(step) {
  const input = document.getElementById(`pmgFilterStep${step}Parent`);
  window.openPmgParentCombo(step);
  window.renderPmgParentComboList(step, input ? input.value : '');
  window._pmgParentComboTriggerFilter(step);
};

window.pmgTableCollapsedProjects = { 3: new Set(), 4: new Set(), 5: new Set() };

window._getPmgTableBodyByStep = function(step) {
  const idMap = {
    3: 'pmgStep2ManualTableBody',
    4: 'pmgStep3ManualTableBody',
    5: 'pmgStep4ManualTableBody'
  };
  return document.getElementById(idMap[step] || '');
};

window.groupPmgTableRowsByProject = function(treeRows) {
  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);
  const orphanIds = new Set((batch.orphanProcesses || []).map(o => o && o.id).filter(Boolean));
  const orphanNames = new Set((batch.orphanProcesses || []).map(o => o && String(o.name || '').toLowerCase()).filter(Boolean));

  const rootMetaById = new Map();
  const rootMetaByName = new Map();
  roots.forEach((r, idx) => {
    const info = { key: r.id || r.name || `P${idx + 1}`, label: r.name || r.id || `Projet ${idx + 1}`, pTag: `Processus Parent P${idx + 1}`, isOrphan: false, order: idx };
    if (r.id) rootMetaById.set(r.id, info);
    if (r.name) rootMetaByName.set(String(r.name).toLowerCase(), info);
  });

  const groupsMap = new Map();
  (treeRows || []).forEach(row => {
    const act = row.act || {};
    const rid = act.rootParentId || '';
    const rname = act.rootParentName || '';
    const isOrphanAct = Boolean(
      (rid && orphanIds.has(rid)) ||
      (rname && orphanNames.has(String(rname).toLowerCase())) ||
      (act.uniqueId && String(act.uniqueId).startsWith('orphan_'))
    );
    const meta = (rid && rootMetaById.get(rid))
      || (rname && rootMetaByName.get(String(rname).toLowerCase()))
      || {
        key: rid || rname || '__default__',
        label: rname || rid || 'Processus principal',
        pTag: '',
        isOrphan: isOrphanAct,
        order: isOrphanAct ? 1000 : 999
      };
    if (!groupsMap.has(meta.key)) {
      groupsMap.set(meta.key, { ...meta, rows: [] });
    }
    groupsMap.get(meta.key).rows.push(row);
  });

  return Array.from(groupsMap.values()).sort((a, b) => a.order - b.order);
};

window.renderPmgTableProjectGroupRow = function(step, group, colSpan, isCollapsed) {
  const keyAttr = escAttr(group.key);
  const titleText = group.pTag ? `${group.pTag} : ${group.label}` : group.label;
  const icon = group.isOrphan ? '📎' : '🏛️';
  const orphanPill = group.isOrphan
    ? '<span class="pmg-table-proj-orphan-pill" title="Processus BPMN importé mais non appelé par un processus parent (orphelin)">Orphelin (non relié)</span>'
    : '';
  return `
    <tr class="pmg-table-proj-group-row${group.isOrphan ? ' pmg-table-proj-group-row--orphan' : ''}${isCollapsed ? ' is-collapsed' : ''}" data-step="${step}" data-proj-group-header="${keyAttr}" onclick="togglePmgTableProjectGroup(${step}, this.getAttribute('data-proj-group-header'))" title="Cliquer pour replier / déplier ce ${group.isOrphan ? 'processus orphelin' : 'projet'}">
      <td colspan="${colSpan}">
        <div class="pmg-table-proj-group-bar">
          <div class="pmg-table-proj-group-left">
            <button type="button" class="pmg-tree-parent-toggle" onclick="event.stopPropagation(); togglePmgTableProjectGroup(${step}, this.closest('tr').getAttribute('data-proj-group-header'));" aria-expanded="${isCollapsed ? 'false' : 'true'}">${isCollapsed ? '▶' : '▼'}</button>
            <span style="font-size:15px;">${icon}</span>
            <strong class="pmg-table-proj-group-title">${escHtml(titleText)}</strong>
            ${orphanPill}
          </div>
          <span class="pmg-table-proj-group-badge">${group.rows.length} activité(s)</span>
        </div>
      </td>
    </tr>
  `;
};

window.togglePmgTableProjectGroup = function(step, groupKey) {
  const tbody = window._getPmgTableBodyByStep(step);
  if (!tbody || !groupKey) return;
  if (!window.pmgTableCollapsedProjects[step]) window.pmgTableCollapsedProjects[step] = new Set();
  const collapsedSet = window.pmgTableCollapsedProjects[step];
  const willCollapse = !collapsedSet.has(groupKey);
  if (willCollapse) collapsedSet.add(groupKey);
  else collapsedSet.delete(groupKey);

  Array.from(tbody.querySelectorAll('tr[data-proj-group-header]')).forEach(tr => {
    if (tr.getAttribute('data-proj-group-header') === groupKey) {
      tr.classList.toggle('is-collapsed', willCollapse);
      const btn = tr.querySelector('.pmg-tree-parent-toggle');
      if (btn) {
        btn.textContent = willCollapse ? '▶' : '▼';
        btn.setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
      }
    }
  });
  Array.from(tbody.querySelectorAll('tr[data-proj-group]')).forEach(tr => {
    if (tr.getAttribute('data-proj-group') === groupKey) {
      tr.style.display = willCollapse ? 'none' : '';
    }
  });
};

window.expandAllPmgTableProjects = function(step) {
  const tbody = window._getPmgTableBodyByStep(step);
  if (!window.pmgTableCollapsedProjects[step]) window.pmgTableCollapsedProjects[step] = new Set();
  window.pmgTableCollapsedProjects[step].clear();
  if (!tbody) return;
  tbody.querySelectorAll('tr[data-proj-group-header]').forEach(tr => {
    tr.classList.remove('is-collapsed');
    const btn = tr.querySelector('.pmg-tree-parent-toggle');
    if (btn) {
      btn.textContent = '▼';
      btn.setAttribute('aria-expanded', 'true');
    }
  });
  tbody.querySelectorAll('tr[data-proj-group]').forEach(tr => {
    tr.style.display = '';
  });
};

window.collapseAllPmgTableProjects = function(step) {
  const tbody = window._getPmgTableBodyByStep(step);
  if (!window.pmgTableCollapsedProjects[step]) window.pmgTableCollapsedProjects[step] = new Set();
  const collapsedSet = window.pmgTableCollapsedProjects[step];
  if (!tbody) return;
  tbody.querySelectorAll('tr[data-proj-group-header]').forEach(tr => {
    const key = tr.getAttribute('data-proj-group-header');
    if (key) collapsedSet.add(key);
    tr.classList.add('is-collapsed');
    const btn = tr.querySelector('.pmg-tree-parent-toggle');
    if (btn) {
      btn.textContent = '▶';
      btn.setAttribute('aria-expanded', 'false');
    }
  });
  tbody.querySelectorAll('tr[data-proj-group]').forEach(tr => {
    tr.style.display = 'none';
  });
};

window.selectPmgParentCombo = function(step, value) {
  const input = document.getElementById(`pmgFilterStep${step}Parent`);
  if (input) {
    input.value = value || '';
    input.classList.toggle('has-filter', Boolean(value));
  }
  // Si un projet précis est choisi dans "Processus père", le déplier dynamiquement
  if (value && window.pmgTableCollapsedProjects && window.pmgTableCollapsedProjects[step]) {
    const valLow = String(value).trim().toLowerCase();
    const batch = window.pmgBatchResult || {};
    const roots = batch.rootProcesses || [];
    const matchedRoot = roots.find(r => r && (String(r.name || '').toLowerCase() === valLow || String(r.id || '').toLowerCase() === valLow));
    if (matchedRoot && matchedRoot.id) window.pmgTableCollapsedProjects[step].delete(matchedRoot.id);
    window.pmgTableCollapsedProjects[step].delete(value);
  }
  window.closePmgParentCombo(step);
  window._pmgParentComboTriggerFilter(step);

  // Pointer directement sur le projet déplié en haut du tableau
  const tbody = window._getPmgTableBodyByStep(step);
  const wrap = tbody ? tbody.closest('.tbl-wrap') : null;
  if (wrap) wrap.scrollTop = 0;
};

window.onPmgParentComboKeydown = function(event, step) {
  const list = document.getElementById(`pmgFilterStep${step}ParentList`);
  if (!list) return;
  const items = Array.from(list.querySelectorAll('.pmg-parent-combo-item'));
  if (event.key === 'Escape') {
    event.preventDefault();
    window.closePmgParentCombo(step);
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (list.hidden) window.openPmgParentCombo(step);
    if (!items.length) return;
    let idx = window._pmgParentComboState.activeIndex;
    if (event.key === 'ArrowDown') idx = Math.min(items.length - 1, idx + 1);
    else idx = Math.max(0, idx <= 0 ? 0 : idx - 1);
    window._pmgParentComboState.activeIndex = idx;
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    items[idx].scrollIntoView({ block: 'nearest' });
    return;
  }
  if (event.key === 'Enter') {
    const idx = window._pmgParentComboState.activeIndex;
    if (!list.hidden && idx >= 0 && items[idx]) {
      event.preventDefault();
      const val = items[idx].getAttribute('data-value') || '';
      window.selectPmgParentCombo(step, val);
    } else {
      window.closePmgParentCombo(step);
      window._pmgParentComboTriggerFilter(step);
    }
  }
};

// ---------- Combobox Groupes candidats (liste + recherche) — étape 3 ----------
window.getPmgCandidateGroupOptions = function() {
  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const map = new Map();
  let withGroup = 0;
  let noGroup = 0;
  let notApplicable = 0;

  activities.forEach(a => {
    const isUser = (a.type || '').toLowerCase().includes('user');
    const g = (typeof window.cleanPmgUserGroupName === 'function')
      ? window.cleanPmgUserGroupName(a.userGroup)
      : String(a.userGroup || '').trim();
    if (!isUser) {
      notApplicable++;
      return;
    }
    if (g) {
      withGroup++;
      map.set(g, (map.get(g) || 0) + 1);
    } else {
      noGroup++;
    }
  });

  return {
    groups: Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })),
    withGroup,
    noGroup,
    notApplicable,
    total: activities.length
  };
};

window._pmgGroupComboState = window._pmgGroupComboState || { open: false, activeIndex: -1 };

window.renderPmgGroupComboList = function(filterText) {
  const list = document.getElementById('pmgFilterStep3GroupList');
  if (!list) return;
  const q = String(filterText || '').trim().toLowerCase();
  const data = window.getPmgCandidateGroupOptions();
  const filteredGroups = q
    ? data.groups.filter(g => g.name.toLowerCase().includes(q))
    : data.groups;

  const statusItems = [
    { value: '', status: 'all', label: 'Tous les groupes', count: data.total, cls: 'pmg-parent-combo-item--all' },
    { value: '__with_group__', status: 'with_group', label: '👤 Avec groupe', count: data.withGroup, cls: '' },
    { value: '__no_group__', status: 'no_group', label: '⚠️ Sans groupe', count: data.noGroup, cls: '' },
    { value: '__na__', status: 'not_applicable', label: '— N/A', count: data.notApplicable, cls: '' }
  ];

  let html = '';
  statusItems.forEach((it, idx) => {
    // En recherche texte, ne garder "Tous" + groupes matchés (pas les statuts sauf si label match)
    if (q && it.status !== 'all' && !it.label.toLowerCase().includes(q)) return;
    html += `<button type="button" class="pmg-parent-combo-item ${it.cls}" role="option" data-value="${escAttr(it.value)}" data-status="${escAttr(it.status)}" data-idx="${idx}" onclick="selectPmgGroupCombo(this.getAttribute('data-value'), this.getAttribute('data-status'), this.textContent)">
        <span>${escHtml(it.label)}</span>
        <span class="pmg-parent-combo-count">${it.count}</span>
      </button>`;
  });

  if (!filteredGroups.length && q) {
    html += `<div class="pmg-parent-combo-empty">Aucun groupe ne correspond</div>`;
  } else {
    filteredGroups.forEach((g, idx) => {
      html += `<button type="button" class="pmg-parent-combo-item" role="option" data-value="${escAttr(g.name)}" data-status="all" data-idx="${idx}" onclick="selectPmgGroupCombo(this.getAttribute('data-value'), 'all', '')">
          <span title="${escAttr(g.name)}">👤 ${escHtml(g.name)}</span>
          <span class="pmg-parent-combo-count">${g.count}</span>
        </button>`;
    });
  }

  list.innerHTML = html;
};

window.openPmgGroupCombo = function() {
  [3, 4, 5].forEach(s => {
    if (typeof window.closePmgParentCombo === 'function') window.closePmgParentCombo(s);
  });
  if (typeof window.closePmgIoCombo === 'function') window.closePmgIoCombo();
  const input = document.getElementById('pmgFilterStep3GroupText');
  const list = document.getElementById('pmgFilterStep3GroupList');
  const statusEl = document.getElementById('pmgFilterStep3GroupStatus');
  if (!input || !list) return;
  // Si un statut (Avec/Sans/N/A) est actif, afficher la liste complète (pas le libellé comme filtre)
  const status = statusEl?.value || 'all';
  window.renderPmgGroupComboList(status !== 'all' ? '' : (input.value || ''));
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  window._pmgGroupComboState.open = true;
  window._pmgGroupComboState.activeIndex = -1;
};

window.closePmgGroupCombo = function() {
  const input = document.getElementById('pmgFilterStep3GroupText');
  const list = document.getElementById('pmgFilterStep3GroupList');
  if (list) list.hidden = true;
  if (input) input.setAttribute('aria-expanded', 'false');
  window._pmgGroupComboState.open = false;
  window._pmgGroupComboState.activeIndex = -1;
};

window.togglePmgGroupCombo = function() {
  const list = document.getElementById('pmgFilterStep3GroupList');
  if (!list) return;
  if (list.hidden) {
    window.openPmgGroupCombo();
    const input = document.getElementById('pmgFilterStep3GroupText');
    if (input) input.focus();
  } else {
    window.closePmgGroupCombo();
  }
};

window.onPmgGroupComboInput = function() {
  const input = document.getElementById('pmgFilterStep3GroupText');
  const statusEl = document.getElementById('pmgFilterStep3GroupStatus');
  // Saisie libre = recherche dynamique sur le nom du groupe
  if (statusEl) statusEl.value = 'all';
  window.openPmgGroupCombo();
  window.renderPmgGroupComboList(input ? input.value : '');
  if (typeof window.onPmgStep3FilterChange === 'function') window.onPmgStep3FilterChange();
};

window.selectPmgGroupCombo = function(value, status, labelText) {
  const input = document.getElementById('pmgFilterStep3GroupText');
  const statusEl = document.getElementById('pmgFilterStep3GroupStatus');
  const st = status || 'all';
  if (statusEl) statusEl.value = st;

  if (input) {
    if (st === 'all' && !value) {
      input.value = '';
    } else if (st === 'with_group') {
      input.value = '👤 Avec groupe';
    } else if (st === 'no_group') {
      input.value = '⚠️ Sans groupe';
    } else if (st === 'not_applicable') {
      input.value = '— N/A';
    } else {
      input.value = value || '';
    }
    input.classList.toggle('has-filter', Boolean(input.value));
  }

  // Pour les statuts spéciaux, ne pas filtrer aussi par texte du libellé
  if (st !== 'all' && input) {
    // groupText vidé dans onPmgStep3FilterChange si status != all — géré ci-dessous via flag
    input.dataset.statusFilter = st;
  } else if (input) {
    delete input.dataset.statusFilter;
  }

  window.closePmgGroupCombo();
  if (typeof window.onPmgStep3FilterChange === 'function') window.onPmgStep3FilterChange();
};

window.onPmgGroupComboKeydown = function(event) {
  const list = document.getElementById('pmgFilterStep3GroupList');
  if (!list) return;
  const items = Array.from(list.querySelectorAll('.pmg-parent-combo-item'));
  if (event.key === 'Escape') {
    event.preventDefault();
    window.closePmgGroupCombo();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (list.hidden) window.openPmgGroupCombo();
    if (!items.length) return;
    let idx = window._pmgGroupComboState.activeIndex;
    if (event.key === 'ArrowDown') idx = Math.min(items.length - 1, idx + 1);
    else idx = Math.max(0, idx <= 0 ? 0 : idx - 1);
    window._pmgGroupComboState.activeIndex = idx;
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    items[idx].scrollIntoView({ block: 'nearest' });
    return;
  }
  if (event.key === 'Enter') {
    const idx = window._pmgGroupComboState.activeIndex;
    if (!list.hidden && idx >= 0 && items[idx]) {
      event.preventDefault();
      const val = items[idx].getAttribute('data-value') || '';
      const st = items[idx].getAttribute('data-status') || 'all';
      window.selectPmgGroupCombo(val, st, '');
    } else {
      window.closePmgGroupCombo();
      if (typeof window.onPmgStep3FilterChange === 'function') window.onPmgStep3FilterChange();
    }
  }
};

// ---------- Combobox Variables In/Out (liste + recherche) — étape 4 ----------
window._pmgIoComboState = window._pmgIoComboState || { openKind: null, activeIndex: -1 };

window._pmgIoComboIds = function(kind) {
  const k = kind === 'out' ? 'out' : 'in';
  const Cap = k === 'out' ? 'Out' : 'In';
  return {
    kind: k,
    statusId: `pmgFilterStep4${Cap}Status`,
    textId: `pmgFilterStep4${Cap}Text`,
    listId: `pmgFilterStep4${Cap}List`,
    statusKey: `${k}Status`,
    textKey: `${k}Text`,
    fieldLabel: k === 'out' ? 'sortie' : 'entrée',
    icon: k === 'out' ? '📤' : '📥'
  };
};

window.getPmgIoVariableOptions = function(kind) {
  const ids = window._pmgIoComboIds(kind);
  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const map = new Map();
  let withVars = 0;
  let withoutVars = 0;

  activities.forEach(a => {
    const arr = (ids.kind === 'out' ? a.outputs : a.inputs) || [];
    const cleaned = arr.map(v => String(v || '').trim()).filter(Boolean);
    if (cleaned.length) {
      withVars++;
      cleaned.forEach(name => map.set(name, (map.get(name) || 0) + 1));
    } else {
      withoutVars++;
    }
  });

  return {
    vars: Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })),
    withVars,
    withoutVars,
    total: activities.length
  };
};

window.renderPmgIoComboList = function(kind, filterText) {
  const ids = window._pmgIoComboIds(kind);
  const list = document.getElementById(ids.listId);
  if (!list) return;
  const q = String(filterText || '').trim().toLowerCase();
  const data = window.getPmgIoVariableOptions(ids.kind);
  const filtered = q
    ? data.vars.filter(v => v.name.toLowerCase().includes(q))
    : data.vars;

  const statusItems = [
    { value: '', status: 'all', label: `Toutes les variables ${ids.fieldLabel}`, count: data.total, cls: 'pmg-parent-combo-item--all' },
    { value: '__has__', status: 'has', label: `${ids.icon} Avec variable`, count: data.withVars, cls: '' },
    { value: '__none__', status: 'none', label: `⚠️ Sans variable`, count: data.withoutVars, cls: '' }
  ];

  let html = '';
  statusItems.forEach((it) => {
    if (q && it.status !== 'all' && !it.label.toLowerCase().includes(q)) return;
    html += `<button type="button" class="pmg-parent-combo-item ${it.cls}" role="option" data-value="${escAttr(it.value)}" data-status="${escAttr(it.status)}" onclick="selectPmgIoCombo('${ids.kind}', this.getAttribute('data-value'), this.getAttribute('data-status'))">
        <span>${escHtml(it.label)}</span>
        <span class="pmg-parent-combo-count">${it.count}</span>
      </button>`;
  });

  if (!filtered.length && q) {
    html += `<div class="pmg-parent-combo-empty">Aucune variable ne correspond</div>`;
  } else {
    filtered.forEach((v) => {
      html += `<button type="button" class="pmg-parent-combo-item" role="option" data-value="${escAttr(v.name)}" data-status="all" onclick="selectPmgIoCombo('${ids.kind}', this.getAttribute('data-value'), 'all')">
          <span title="${escAttr(v.name)}">${ids.icon} ${escHtml(v.name)}</span>
          <span class="pmg-parent-combo-count">${v.count}</span>
        </button>`;
    });
  }

  list.innerHTML = html;
};

window.closePmgIoCombo = function(kind) {
  const closeOne = (k) => {
    const ids = window._pmgIoComboIds(k);
    const input = document.getElementById(ids.textId);
    const list = document.getElementById(ids.listId);
    if (list) list.hidden = true;
    if (input) input.setAttribute('aria-expanded', 'false');
    if (window._pmgIoComboState.openKind === k) {
      window._pmgIoComboState.openKind = null;
      window._pmgIoComboState.activeIndex = -1;
    }
  };
  if (kind) closeOne(kind);
  else { closeOne('in'); closeOne('out'); }
};

window.openPmgIoCombo = function(kind) {
  const ids = window._pmgIoComboIds(kind);
  [3, 4, 5].forEach(s => {
    if (typeof window.closePmgParentCombo === 'function') window.closePmgParentCombo(s);
  });
  if (typeof window.closePmgGroupCombo === 'function') window.closePmgGroupCombo();
  window.closePmgIoCombo(ids.kind === 'in' ? 'out' : 'in');

  const input = document.getElementById(ids.textId);
  const list = document.getElementById(ids.listId);
  const statusEl = document.getElementById(ids.statusId);
  if (!input || !list) return;
  const status = statusEl?.value || 'all';
  window.renderPmgIoComboList(ids.kind, status !== 'all' ? '' : (input.value || ''));
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  window._pmgIoComboState.openKind = ids.kind;
  window._pmgIoComboState.activeIndex = -1;
};

window.togglePmgIoCombo = function(kind) {
  const ids = window._pmgIoComboIds(kind);
  const list = document.getElementById(ids.listId);
  if (!list) return;
  if (list.hidden) {
    window.openPmgIoCombo(ids.kind);
    const input = document.getElementById(ids.textId);
    if (input) input.focus();
  } else {
    window.closePmgIoCombo(ids.kind);
  }
};

window.onPmgIoComboInput = function(kind) {
  const ids = window._pmgIoComboIds(kind);
  const input = document.getElementById(ids.textId);
  const statusEl = document.getElementById(ids.statusId);
  if (statusEl) statusEl.value = 'all';
  if (input) delete input.dataset.statusFilter;
  window.openPmgIoCombo(ids.kind);
  window.renderPmgIoComboList(ids.kind, input ? input.value : '');
  if (typeof window.onPmgStep4FilterChange === 'function') window.onPmgStep4FilterChange();
};

window.selectPmgIoCombo = function(kind, value, status) {
  const ids = window._pmgIoComboIds(kind);
  const input = document.getElementById(ids.textId);
  const statusEl = document.getElementById(ids.statusId);
  const st = status || 'all';
  if (statusEl) statusEl.value = st;

  if (input) {
    if (st === 'all' && !value) {
      input.value = '';
    } else if (st === 'has') {
      input.value = `${ids.icon} Avec variable`;
    } else if (st === 'none') {
      input.value = '⚠️ Sans variable';
    } else {
      input.value = value || '';
    }
    input.classList.toggle('has-filter', Boolean(input.value));
    if (st !== 'all') input.dataset.statusFilter = st;
    else delete input.dataset.statusFilter;
  }

  window.closePmgIoCombo(ids.kind);
  if (typeof window.onPmgStep4FilterChange === 'function') window.onPmgStep4FilterChange();
};

window.onPmgIoComboKeydown = function(event, kind) {
  const ids = window._pmgIoComboIds(kind);
  const list = document.getElementById(ids.listId);
  if (!list) return;
  const items = Array.from(list.querySelectorAll('.pmg-parent-combo-item'));
  if (event.key === 'Escape') {
    event.preventDefault();
    window.closePmgIoCombo(ids.kind);
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (list.hidden) window.openPmgIoCombo(ids.kind);
    if (!items.length) return;
    let idx = window._pmgIoComboState.activeIndex;
    if (event.key === 'ArrowDown') idx = Math.min(items.length - 1, idx + 1);
    else idx = Math.max(0, idx <= 0 ? 0 : idx - 1);
    window._pmgIoComboState.activeIndex = idx;
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    items[idx].scrollIntoView({ block: 'nearest' });
    return;
  }
  if (event.key === 'Enter') {
    const idx = window._pmgIoComboState.activeIndex;
    if (!list.hidden && idx >= 0 && items[idx]) {
      event.preventDefault();
      const val = items[idx].getAttribute('data-value') || '';
      const st = items[idx].getAttribute('data-status') || 'all';
      window.selectPmgIoCombo(ids.kind, val, st);
    } else {
      window.closePmgIoCombo(ids.kind);
      if (typeof window.onPmgStep4FilterChange === 'function') window.onPmgStep4FilterChange();
    }
  }
};

// Fermer les listes au clic extérieur
if (!window.__pmgParentComboDocBound) {
  window.__pmgParentComboDocBound = true;
  document.addEventListener('click', function(e) {
    const t = e.target;
    if (t && t.closest && t.closest('.pmg-parent-combo')) return;
    [3, 4, 5].forEach(s => window.closePmgParentCombo(s));
    if (typeof window.closePmgGroupCombo === 'function') window.closePmgGroupCombo();
    if (typeof window.closePmgIoCombo === 'function') window.closePmgIoCombo();
  });
}

/** Rafraîchit le select Acteur / Entité (étape 3) avec DCI/CDD/OPS + entités custom (CPLM…) */
window.refreshPmgStep3EntityFilterOptions = function() {
  const entitySelect = document.getElementById('pmgFilterStep3Entity');
  if (!entitySelect) return;

  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const currentVal = window.pmgColFilters?.step3?.entity || entitySelect.value || 'all';

  const entityMap = new Map();
  activities.forEach(a => {
    const e = (a.entity || '').trim();
    if (!e || /^non\s*défini$/i.test(e) || /^hérit/i.test(e)) return;
    if (e.length > 40 || /^process\b/i.test(e)) return;
    const key = window.isPmgStandardActor(e) ? e.toUpperCase() : e;
    entityMap.set(key, (entityMap.get(key) || 0) + 1);
  });

  const actorOpts = (typeof window.getPmgActorEntityOptions === 'function')
    ? window.getPmgActorEntityOptions()
    : ['DCI', 'CDD', 'OPS'];

  let entOpts = '<option value="all">Tous (' + activities.length + ')</option>';
  actorOpts.forEach(code => {
    const count = entityMap.get(code)
      || entityMap.get(String(code).toUpperCase())
      || 0;
    const selected = (String(currentVal) === String(code)
      || String(currentVal).toUpperCase() === String(code).toUpperCase()) ? 'selected' : '';
    entOpts += '<option value="' + escAttr(code) + '" ' + selected + '>'
      + escHtml(code) + (count ? ' (' + count + ')' : '') + '</option>';
  });
  entitySelect.innerHTML = entOpts;

  if (currentVal === '__inherited__') {
    entitySelect.value = 'all';
    if (window.pmgColFilters?.step3) window.pmgColFilters.step3.entity = 'all';
  } else {
    // Conserver la sélection si toujours présente
    const stillThere = Array.from(entitySelect.options).some(o => o.value === currentVal
      || o.value.toUpperCase() === String(currentVal).toUpperCase());
    if (stillThere) {
      const match = Array.from(entitySelect.options).find(o =>
        o.value === currentVal || o.value.toUpperCase() === String(currentVal).toUpperCase());
      if (match) entitySelect.value = match.value;
    }
  }
};

// Step 3 Filtering & Helpers
window.onPmgStep3FilterChange = function() {
  const actInput = document.getElementById('pmgFilterStep3Act');
  const typeSelect = document.getElementById('pmgFilterStep3Type');
  const parentInput = document.getElementById('pmgFilterStep3Parent');
  const entitySelect = document.getElementById('pmgFilterStep3Entity');
  const groupStatusSelect = document.getElementById('pmgFilterStep3GroupStatus');
  const groupTextInput = document.getElementById('pmgFilterStep3GroupText');

  window.pmgColFilters.step3.act = (actInput?.value || '').trim().toLowerCase();
  window.pmgColFilters.step3.type = typeSelect?.value || 'all';
  window.pmgColFilters.step3.parent = (parentInput?.value || '').trim().toLowerCase();
  window.pmgColFilters.step3.entity = entitySelect?.value || 'all';

  const groupStatus = groupStatusSelect?.value || 'all';
  window.pmgColFilters.step3.groupStatus = groupStatus;
  // Statut spécial (Avec/Sans/N/A) : ne pas filtrer aussi sur le libellé affiché
  if (groupStatus !== 'all') {
    window.pmgColFilters.step3.groupText = '';
  } else {
    window.pmgColFilters.step3.groupText = (groupTextInput?.value || '').trim().toLowerCase();
  }

  // Highlight active filters
  if (actInput) actInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step3.act));
  if (typeSelect) typeSelect.classList.toggle('has-filter', window.pmgColFilters.step3.type !== 'all');
  if (parentInput) parentInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step3.parent));
  if (entitySelect) entitySelect.classList.toggle('has-filter', window.pmgColFilters.step3.entity !== 'all');
  if (groupTextInput) {
    groupTextInput.classList.toggle(
      'has-filter',
      groupStatus !== 'all' || Boolean(window.pmgColFilters.step3.groupText)
    );
  }

  window.renderPmgStep2ManualTable();
};

window.clearPmgStep3ColFilter = function(field) {
  if (field === 'act') {
    const el = document.getElementById('pmgFilterStep3Act');
    if (el) el.value = '';
  } else if (field === 'parent') {
    const el = document.getElementById('pmgFilterStep3Parent');
    if (el) el.value = '';
    if (typeof window.closePmgParentCombo === 'function') window.closePmgParentCombo(3);
  } else if (field === 'groupText' || field === 'group') {
    const el = document.getElementById('pmgFilterStep3GroupText');
    const statusEl = document.getElementById('pmgFilterStep3GroupStatus');
    if (el) { el.value = ''; delete el.dataset.statusFilter; }
    if (statusEl) statusEl.value = 'all';
    if (typeof window.closePmgGroupCombo === 'function') window.closePmgGroupCombo();
  }
  window.onPmgStep3FilterChange();
};

window.resetPmgStep3Filters = function() {
  window.pmgColFilters.step3 = { act: '', type: 'all', parent: '', entity: 'all', groupStatus: 'all', groupText: '', preset: null };
  const actInput = document.getElementById('pmgFilterStep3Act');
  const typeSelect = document.getElementById('pmgFilterStep3Type');
  const parentInput = document.getElementById('pmgFilterStep3Parent');
  const entitySelect = document.getElementById('pmgFilterStep3Entity');
  const groupStatusSelect = document.getElementById('pmgFilterStep3GroupStatus');
  const groupTextInput = document.getElementById('pmgFilterStep3GroupText');

  if (actInput) { actInput.value = ''; actInput.classList.remove('has-filter'); }
  if (typeSelect) { typeSelect.value = 'all'; typeSelect.classList.remove('has-filter'); }
  if (parentInput) { parentInput.value = ''; parentInput.classList.remove('has-filter'); }
  if (entitySelect) { entitySelect.value = 'all'; entitySelect.classList.remove('has-filter'); }
  if (groupStatusSelect) { groupStatusSelect.value = 'all'; }
  if (groupTextInput) {
    groupTextInput.value = '';
    groupTextInput.classList.remove('has-filter');
    delete groupTextInput.dataset.statusFilter;
  }
  if (typeof window.closePmgGroupCombo === 'function') window.closePmgGroupCombo();

  document.querySelectorAll('#pmgStep3FilterToolbar .pmg-filter-pill-btn').forEach(b => b.classList.remove('active'));

  window.renderPmgStep2ManualTable();
};

window.togglePmgStep3Preset = function(presetKey) {
  const current = window.pmgColFilters.step3.preset;
  window.resetPmgStep3Filters();

  if (current === presetKey) {
    window.pmgColFilters.step3.preset = null;
    return;
  }

  window.pmgColFilters.step3.preset = presetKey;
  const chipBtn = document.getElementById('pmgChipStep3' + presetKey.charAt(0).toUpperCase() + presetKey.slice(1));
  if (chipBtn) chipBtn.classList.add('active');

  if (presetKey === 'userTasks') {
    window.pmgColFilters.step3.type = 'usertask';
    const typeSelect = document.getElementById('pmgFilterStep3Type');
    if (typeSelect) { typeSelect.value = 'usertask'; typeSelect.classList.add('has-filter'); }
  } else if (presetKey === 'noGroup') {
    // User Tasks sans candidateGroups
    window.pmgColFilters.step3.type = 'usertask';
    window.pmgColFilters.step3.groupStatus = 'no_group';
    window.pmgColFilters.step3.groupText = '';
    const typeSelect = document.getElementById('pmgFilterStep3Type');
    const groupStatusSelect = document.getElementById('pmgFilterStep3GroupStatus');
    const groupTextInput = document.getElementById('pmgFilterStep3GroupText');
    if (typeSelect) { typeSelect.value = 'usertask'; typeSelect.classList.add('has-filter'); }
    if (groupStatusSelect) groupStatusSelect.value = 'no_group';
    if (groupTextInput) {
      groupTextInput.value = '⚠️ Sans groupe';
      groupTextInput.classList.add('has-filter');
      groupTextInput.dataset.statusFilter = 'no_group';
    }
  } else if (presetKey === 'inherited') {
    window.pmgColFilters.step3.entity = '__inherited__';
    const entitySelect = document.getElementById('pmgFilterStep3Entity');
    if (entitySelect) { entitySelect.value = '__inherited__'; entitySelect.classList.add('has-filter'); }
  }

  window.renderPmgStep2ManualTable();
};

// Step 4 Filtering & Helpers
window.onPmgStep4FilterChange = function() {
  const actInput = document.getElementById('pmgFilterStep4Act');
  const typeSelect = document.getElementById('pmgFilterStep4Type');
  const parentInput = document.getElementById('pmgFilterStep4Parent');
  const inStatusSelect = document.getElementById('pmgFilterStep4InStatus');
  const inTextInput = document.getElementById('pmgFilterStep4InText');
  const outStatusSelect = document.getElementById('pmgFilterStep4OutStatus');
  const outTextInput = document.getElementById('pmgFilterStep4OutText');

  window.pmgColFilters.step4.act = (actInput?.value || '').trim().toLowerCase();
  window.pmgColFilters.step4.type = typeSelect?.value || 'all';
  window.pmgColFilters.step4.parent = (parentInput?.value || '').trim().toLowerCase();

  const inStatus = inStatusSelect?.value || 'all';
  const outStatus = outStatusSelect?.value || 'all';
  window.pmgColFilters.step4.inStatus = inStatus;
  window.pmgColFilters.step4.outStatus = outStatus;
  // Statut spécial (Avec/Sans) : ne pas filtrer aussi sur le libellé affiché
  window.pmgColFilters.step4.inText = inStatus !== 'all' ? '' : (inTextInput?.value || '').trim().toLowerCase();
  window.pmgColFilters.step4.outText = outStatus !== 'all' ? '' : (outTextInput?.value || '').trim().toLowerCase();

  if (actInput) actInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step4.act));
  if (typeSelect) typeSelect.classList.toggle('has-filter', window.pmgColFilters.step4.type !== 'all');
  if (parentInput) parentInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step4.parent));
  if (inTextInput) {
    inTextInput.classList.toggle('has-filter', inStatus !== 'all' || Boolean(window.pmgColFilters.step4.inText));
  }
  if (outTextInput) {
    outTextInput.classList.toggle('has-filter', outStatus !== 'all' || Boolean(window.pmgColFilters.step4.outText));
  }

  window.renderPmgStep3ManualTable();
};

window.clearPmgStep4ColFilter = function(field) {
  if (field === 'act') {
    const el = document.getElementById('pmgFilterStep4Act');
    if (el) el.value = '';
  } else if (field === 'parent') {
    const el = document.getElementById('pmgFilterStep4Parent');
    if (el) el.value = '';
    if (typeof window.closePmgParentCombo === 'function') window.closePmgParentCombo(4);
  } else if (field === 'inText' || field === 'in') {
    const el = document.getElementById('pmgFilterStep4InText');
    const statusEl = document.getElementById('pmgFilterStep4InStatus');
    if (el) { el.value = ''; delete el.dataset.statusFilter; }
    if (statusEl) statusEl.value = 'all';
    if (typeof window.closePmgIoCombo === 'function') window.closePmgIoCombo('in');
  } else if (field === 'outText' || field === 'out') {
    const el = document.getElementById('pmgFilterStep4OutText');
    const statusEl = document.getElementById('pmgFilterStep4OutStatus');
    if (el) { el.value = ''; delete el.dataset.statusFilter; }
    if (statusEl) statusEl.value = 'all';
    if (typeof window.closePmgIoCombo === 'function') window.closePmgIoCombo('out');
  }
  window.onPmgStep4FilterChange();
};

window.resetPmgStep4Filters = function() {
  window.pmgColFilters.step4 = { act: '', type: 'all', parent: '', inStatus: 'all', inText: '', outStatus: 'all', outText: '', preset: null };
  const actInput = document.getElementById('pmgFilterStep4Act');
  const typeSelect = document.getElementById('pmgFilterStep4Type');
  const parentInput = document.getElementById('pmgFilterStep4Parent');
  const inStatusSelect = document.getElementById('pmgFilterStep4InStatus');
  const inTextInput = document.getElementById('pmgFilterStep4InText');
  const outStatusSelect = document.getElementById('pmgFilterStep4OutStatus');
  const outTextInput = document.getElementById('pmgFilterStep4OutText');

  if (actInput) { actInput.value = ''; actInput.classList.remove('has-filter'); }
  if (typeSelect) { typeSelect.value = 'all'; typeSelect.classList.remove('has-filter'); }
  if (parentInput) { parentInput.value = ''; parentInput.classList.remove('has-filter'); }
  if (inStatusSelect) inStatusSelect.value = 'all';
  if (outStatusSelect) outStatusSelect.value = 'all';
  if (inTextInput) {
    inTextInput.value = '';
    inTextInput.classList.remove('has-filter');
    delete inTextInput.dataset.statusFilter;
  }
  if (outTextInput) {
    outTextInput.value = '';
    outTextInput.classList.remove('has-filter');
    delete outTextInput.dataset.statusFilter;
  }
  if (typeof window.closePmgIoCombo === 'function') window.closePmgIoCombo();

  document.querySelectorAll('#pmgStep4FilterToolbar .pmg-filter-pill-btn').forEach(b => b.classList.remove('active'));

  window.renderPmgStep3ManualTable();
};

window.togglePmgStep4Preset = function(presetKey) {
  const current = window.pmgColFilters.step4.preset;
  window.resetPmgStep4Filters();

  if (current === presetKey) {
    window.pmgColFilters.step4.preset = null;
    return;
  }

  window.pmgColFilters.step4.preset = presetKey;
  const chipBtn = document.getElementById('pmgChipStep4' + presetKey.charAt(0).toUpperCase() + presetKey.slice(1));
  if (chipBtn) chipBtn.classList.add('active');

  const applyIoStatus = (kind, status) => {
    const ids = window._pmgIoComboIds(kind);
    const statusEl = document.getElementById(ids.statusId);
    const textEl = document.getElementById(ids.textId);
    if (statusEl) statusEl.value = status;
    if (textEl) {
      textEl.value = status === 'has'
        ? `${ids.icon} Avec variable`
        : (status === 'none' ? '⚠️ Sans variable' : '');
      textEl.classList.toggle('has-filter', status !== 'all');
      if (status !== 'all') textEl.dataset.statusFilter = status;
      else delete textEl.dataset.statusFilter;
    }
    if (kind === 'in') {
      window.pmgColFilters.step4.inStatus = status;
      window.pmgColFilters.step4.inText = '';
    } else {
      window.pmgColFilters.step4.outStatus = status;
      window.pmgColFilters.step4.outText = '';
    }
  };

  if (presetKey === 'withInputs') {
    applyIoStatus('in', 'has');
  } else if (presetKey === 'withOutputs') {
    applyIoStatus('out', 'has');
  } else if (presetKey === 'noVars') {
    applyIoStatus('in', 'none');
    applyIoStatus('out', 'none');
  }

  window.renderPmgStep3ManualTable();
};

// Step 5 Filtering & Helpers
window.renderPmgStep5CaseComboList = function() {
  const list = document.getElementById('pmgFilterStep5CaseList');
  if (!list) return;

  const activities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const parentFilter = (window.pmgColFilters?.step5?.parent || '').trim().toLowerCase();
  const scoped = parentFilter
    ? activities.filter(a => (a.rootParentName || '').toLowerCase().includes(parentFilter))
    : activities;

  const countByChain = new Map();
  let withAny = 0;
  let withoutAny = 0;
  scoped.forEach(a => {
    const gwLen = Array.isArray(a.gatewayConditions) ? a.gatewayConditions.length : 0;
    const hasText = Boolean((a.applicableCase || '').trim());
    if (gwLen > 0) {
      countByChain.set(gwLen, (countByChain.get(gwLen) || 0) + 1);
    }
    if (gwLen > 0 || hasText) withAny++;
    else withoutAny++;
  });

  const activeCode = window.pmgColFilters?.step5?.caseCount || '';
  const sortedCounts = Array.from(countByChain.keys()).sort((a, b) => a - b);

  let html = `
    <button type="button" class="pmg-parent-combo-item pmg-parent-combo-item--all${!activeCode ? ' is-active' : ''}" role="option" onclick="selectPmgStep5CaseCombo('', '')">
      <span>Toutes les conditions</span>
      <span class="pmg-parent-combo-count">${scoped.length}</span>
    </button>
  `;

  sortedCounts.forEach(n => {
    const label = n === 1 ? '1 condition enchaînée' : `${n} conditions enchaînées`;
    const isSel = activeCode === String(n);
    html += `
      <button type="button" class="pmg-parent-combo-item${isSel ? ' is-active' : ''}" role="option" onclick="selectPmgStep5CaseCombo('${n}', '${escAttr(label)}')">
        <span>${isSel ? '✓ ' : ''}🔀 ${escHtml(label)}</span>
        <span class="pmg-parent-combo-count">${countByChain.get(n)}</span>
      </button>
    `;
  });

  if (withAny > 0) {
    const isSel = activeCode === 'with';
    html += `
      <button type="button" class="pmg-parent-combo-item${isSel ? ' is-active' : ''}" role="option" onclick="selectPmgStep5CaseCombo('with', 'Avec condition(s)')">
        <span>${isSel ? '✓ ' : ''}✅ Avec condition(s)</span>
        <span class="pmg-parent-combo-count">${withAny}</span>
      </button>
    `;
  }
  if (withoutAny > 0) {
    const isSel = activeCode === 'none';
    html += `
      <button type="button" class="pmg-parent-combo-item${isSel ? ' is-active' : ''}" role="option" onclick="selectPmgStep5CaseCombo('none', 'Sans condition')">
        <span>${isSel ? '✓ ' : ''}— Sans condition</span>
        <span class="pmg-parent-combo-count">${withoutAny}</span>
      </button>
    `;
  }

  list.innerHTML = html;
};

window.openPmgStep5CaseCombo = function() {
  if (typeof window.closePmgParentCombo === 'function') [3, 4, 5].forEach(s => window.closePmgParentCombo(s));
  const input = document.getElementById('pmgFilterStep5Case');
  const list = document.getElementById('pmgFilterStep5CaseList');
  if (!input || !list) return;
  window.renderPmgStep5CaseComboList();
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
};

window.closePmgStep5CaseCombo = function() {
  const input = document.getElementById('pmgFilterStep5Case');
  const list = document.getElementById('pmgFilterStep5CaseList');
  if (list) list.hidden = true;
  if (input) input.setAttribute('aria-expanded', 'false');
};

window.togglePmgStep5CaseCombo = function() {
  const list = document.getElementById('pmgFilterStep5CaseList');
  if (!list) return;
  if (list.hidden) {
    window.openPmgStep5CaseCombo();
    const input = document.getElementById('pmgFilterStep5Case');
    if (input) input.focus();
  } else {
    window.closePmgStep5CaseCombo();
  }
};

window.selectPmgStep5CaseCombo = function(code, label) {
  const input = document.getElementById('pmgFilterStep5Case');
  window.pmgColFilters.step5.caseCount = code || '';
  if (input) {
    input.value = label || '';
    input.classList.toggle('has-filter', Boolean(code));
  }
  window.pmgColFilters.step5.case = '';
  window.closePmgStep5CaseCombo();
  window.renderPmgStep4ManualTable();
};

window.onPmgStep5CaseComboInput = function() {
  // Saisie libre : réinitialise le mode compteur et filtre par texte
  window.pmgColFilters.step5.caseCount = '';
  window.onPmgStep5FilterChange();
};

document.addEventListener('click', (e) => {
  if (!e.target.closest('#pmgStep5CaseCombo')) {
    if (typeof window.closePmgStep5CaseCombo === 'function') window.closePmgStep5CaseCombo();
  }
});

window.onPmgStep5FilterChange = function() {
  const actInput = document.getElementById('pmgFilterStep5Act');
  const parentInput = document.getElementById('pmgFilterStep5Parent');
  const modeSelect = document.getElementById('pmgFilterStep5Mode');
  const caseInput = document.getElementById('pmgFilterStep5Case');
  const commentInput = document.getElementById('pmgFilterStep5Comment');

  window.pmgColFilters.step5.act = (actInput?.value || '').trim().toLowerCase();
  window.pmgColFilters.step5.parent = (parentInput?.value || '').trim().toLowerCase();
  window.pmgColFilters.step5.mode = modeSelect?.value || 'all';
  if (!window.pmgColFilters.step5.caseCount) {
    window.pmgColFilters.step5.case = (caseInput?.value || '').trim().toLowerCase();
  }
  window.pmgColFilters.step5.comment = (commentInput?.value || '').trim().toLowerCase();

  if (actInput) actInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step5.act));
  if (parentInput) parentInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step5.parent));
  if (modeSelect) modeSelect.classList.toggle('has-filter', window.pmgColFilters.step5.mode !== 'all');
  if (caseInput) caseInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step5.case || window.pmgColFilters.step5.caseCount));
  if (commentInput) commentInput.classList.toggle('has-filter', Boolean(window.pmgColFilters.step5.comment));

  window.renderPmgStep4ManualTable();
};

window.clearPmgStep5ColFilter = function(field) {
  if (field === 'act') {
    const el = document.getElementById('pmgFilterStep5Act');
    if (el) el.value = '';
  } else if (field === 'parent') {
    const el = document.getElementById('pmgFilterStep5Parent');
    if (el) el.value = '';
    if (typeof window.closePmgParentCombo === 'function') window.closePmgParentCombo(5);
  } else if (field === 'case') {
    const el = document.getElementById('pmgFilterStep5Case');
    if (el) el.value = '';
    window.pmgColFilters.step5.caseCount = '';
    window.closePmgStep5CaseCombo();
  } else if (field === 'comment') {
    const el = document.getElementById('pmgFilterStep5Comment');
    if (el) el.value = '';
  }
  window.onPmgStep5FilterChange();
};

window.resetPmgStep5Filters = function() {
  window.pmgColFilters.step5 = { act: '', parent: '', mode: 'all', case: '', caseCount: '', comment: '', preset: null };
  const actInput = document.getElementById('pmgFilterStep5Act');
  const parentInput = document.getElementById('pmgFilterStep5Parent');
  const modeSelect = document.getElementById('pmgFilterStep5Mode');
  const caseInput = document.getElementById('pmgFilterStep5Case');
  const commentInput = document.getElementById('pmgFilterStep5Comment');

  if (actInput) { actInput.value = ''; actInput.classList.remove('has-filter'); }
  if (parentInput) { parentInput.value = ''; parentInput.classList.remove('has-filter'); }
  if (modeSelect) { modeSelect.value = 'all'; modeSelect.classList.remove('has-filter'); }
  if (caseInput) { caseInput.value = ''; caseInput.classList.remove('has-filter'); }
  if (commentInput) { commentInput.value = ''; commentInput.classList.remove('has-filter'); }
  window.closePmgStep5CaseCombo();

  document.querySelectorAll('#pmgStep5FilterToolbar .pmg-filter-pill-btn').forEach(b => b.classList.remove('active'));

  window.renderPmgStep4ManualTable();
};

window.togglePmgStep5Preset = function(presetKey) {
  const current = window.pmgColFilters.step5.preset;
  window.resetPmgStep5Filters();

  if (current === presetKey) {
    window.pmgColFilters.step5.preset = null;
    return;
  }

  window.pmgColFilters.step5.preset = presetKey;
  const chipBtn = document.getElementById('pmgChipStep5' + (presetKey === 'Call Activity' ? 'Call' : presetKey === 'Automatique' ? 'Auto' : presetKey === 'Manuelle' ? 'Manual' : presetKey));
  if (chipBtn) chipBtn.classList.add('active');

  if (presetKey === 'noDoc') {
    window.pmgColFilters.step5.comment = '__no_doc__';
  } else {
    window.pmgColFilters.step5.mode = presetKey;
    const modeSelect = document.getElementById('pmgFilterStep5Mode');
    if (modeSelect) { modeSelect.value = presetKey; modeSelect.classList.add('has-filter'); }
  }

  window.renderPmgStep4ManualTable();
};

window.renderPmgStep2ManualTable = function() {
  const tbody = document.getElementById('pmgStep2ManualTableBody');
  if (!tbody) return;

  const allActivities = window.pmgTempSubprocesses || [];
  if (allActivities.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:15px; text-align:center; color:var(--text-tertiary);">Veuillez d\'abord charger des activités.</td></tr>';
    return;
  }
  const activities = window.filterPmgActivitiesByDisplayLevel(allActivities);
  if (activities.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:15px; text-align:center; color:var(--text-tertiary);">Aucune activité dans la profondeur sélectionnée. Augmentez la limite de niveaux.</td></tr>';
    return;
  }

  // Populate dynamic select options in filters if not already done or updated
  const typeSelect = document.getElementById('pmgFilterStep3Type');
  if (typeSelect) {
    const currentVal = window.pmgColFilters.step3.type || 'all';
    const typeMap = new Map();
    activities.forEach(a => {
      const k = window.getPmgTypeKey(a.type || a.typeLabel);
      const l = a.typeLabel || a.type || 'Tâche';
      typeMap.set(k, { label: l, count: (typeMap.get(k)?.count || 0) + 1 });
    });
    let typeOpts = '<option value="all">Tous (' + activities.length + ')</option>';
    for (const [k, v] of typeMap.entries()) {
      typeOpts += '<option value="' + escAttr(k) + '" ' + (k === currentVal ? 'selected' : '') + '>' + escHtml(v.label) + ' (' + v.count + ')</option>';
    }
    typeSelect.innerHTML = typeOpts;
  }

  if (typeof window.refreshPmgStep3EntityFilterOptions === 'function') {
    window.refreshPmgStep3EntityFilterOptions();
  }

  // Filtre = prédicat de match (même logique qu'avant)
  const f = window.pmgColFilters.step3;
  const matchesStep3Filter = function(act) {
    if (f.act) {
      const name = (act.name || '').toLowerCase();
      const id = (act.id || '').toLowerCase();
      const p = (act.parentProcessName || '').toLowerCase();
      if (!name.includes(f.act) && !id.includes(f.act) && !p.includes(f.act)) return false;
    }

    if (f.parent) {
      const root = (act.rootParentName || '').toLowerCase();
      if (!root.includes(f.parent)) return false;
    }

    if (f.type !== 'all') {
      const k = window.getPmgTypeKey(act.type || act.typeLabel);
      if (k !== f.type) return false;
    }

    if (f.entity !== 'all') {
      if (f.entity === '__inherited__') {
        const isColorEnt = window.isPmgStandardActor
          ? window.isPmgStandardActor(act.entity)
          : ['DCI', 'CDD', 'OPS'].includes(String(act.entity || '').toUpperCase());
        if (!isColorEnt && !act.isInheritedEntity) return false;
      } else {
        const ent = (act.entity && act.entity !== 'Non défini') ? String(act.entity).trim() : '';
        if (String(ent).toUpperCase() !== String(f.entity).toUpperCase()) return false;
      }
    }

    const isUserTask = (act.type || '').toLowerCase().includes('user');
    const groupVal = (typeof window.cleanPmgUserGroupName === 'function')
      ? window.cleanPmgUserGroupName(act.userGroup)
      : String(act.userGroup || '').trim();
    const hasGroup = groupVal.length > 0;
    if (f.groupStatus !== 'all') {
      if (f.groupStatus === 'with_group' && (!isUserTask || !hasGroup)) return false;
      if (f.groupStatus === 'no_group' && (!isUserTask || hasGroup)) return false;
      if (f.groupStatus === 'not_applicable' && isUserTask) return false;
    }

    if (f.groupText) {
      if (!groupVal.toLowerCase().includes(f.groupText)) return false;
    }

    return true;
  };

  // Même arborescence que l'étape 2 : ordre DFS + ancêtres Call Activity conservés en contexte
  const treeRows = window.flattenPmgForestForTable(activities, matchesStep3Filter);
  const matchedCount = treeRows.filter(r => r.isMatch).length;

  const countBadge = document.getElementById('pmgStep3FilterCount');
  if (countBadge) {
    countBadge.innerHTML = '🎯 <strong>' + matchedCount + '</strong> / ' + activities.length + ' activités affichées';
  }

  if (treeRows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:25px; text-align:center; color:var(--text-tertiary); font-style:italic;">Aucune activité ne correspond aux filtres sélectionnés. <button class="btn-ghost" style="margin-left:8px; font-size:11px;" onclick="resetPmgStep3Filters()">Réinitialiser</button></td></tr>';
    return;
  }

  const colorActors = new Set(['DCI', 'CDD', 'OPS']);
  const levelColors = ['#3b82f6', '#06b6d4', '#f59e0b', '#8b5cf6', '#ec4899', '#ef4444', '#10b981', '#6366f1'];

  const projectGroups = window.groupPmgTableRowsByProject(treeRows);
  const collapsedSet3 = (window.pmgTableCollapsedProjects && window.pmgTableCollapsedProjects[3]) || new Set();
  const hasExplicitParentFilter3 = Boolean(f && f.parent);

  let html = '';
  projectGroups.forEach((group) => {
    const isCollapsed = !hasExplicitParentFilter3 && collapsedSet3.has(group.key);
    html += window.renderPmgTableProjectGroupRow(3, group, 5, isCollapsed);
    group.rows.forEach((row) => {
    const act = row.act;
    const origIdx = activities.findIndex(a => (a.uniqueId || a.id) === (act.uniqueId || act.id));
    const safeIdx = origIdx >= 0 ? origIdx : 0;
    const typeKey = window.getPmgTypeKey ? window.getPmgTypeKey(act.type || act.typeLabel) : '';
    const meta = (typeof PMG_TYPE_META !== 'undefined' && PMG_TYPE_META[typeKey])
      ? PMG_TYPE_META[typeKey]
      : { icon: '📄', color: '#64748b' };
    const isUserTask = typeKey === 'usertask' || (act.type || '').toLowerCase().includes('user');
    const isCallAct = typeKey === 'callactivity' || (act.type || '').toLowerCase().includes('call');
    const isSub = typeKey === 'subprocess' || (act.type || '').toLowerCase().includes('sous-processus') || isCallAct;
    const entityVal = act.entity && act.entity !== 'Non défini' ? act.entity : '';
    const groupVal = (typeof window.cleanPmgUserGroupName === 'function') ? window.cleanPmgUserGroupName(act.userGroup) : (act.userGroup || '');
    const hasGroup = groupVal.trim().length > 0;
    const depth = row.depth || 0;
    const isContextOnly = !!row.isContextOnly;
    const displayLevel = act.level || (depth + 1);
    const lvlColor = levelColors[(displayLevel - 1) % levelColors.length];
    const icon = isSub ? '📁' : (meta.icon || (isUserTask ? '👤' : '📄'));
    const borderColor = isContextOnly
      ? 'rgba(59, 130, 246, 0.45)'
      : (meta.color || 'var(--border-color)');
    const cardBorder = isContextOnly
      ? `1px dashed ${borderColor}`
      : `1px solid ${borderColor}`;

    // Appelle → dans la carte ; Processus père = root (niveau 1) pour repérer P1 / P2 au scroll
    let appelleInCard = '';
    if (isCallAct) {
      if (act.calledElement) {
        if (act.targetMissing) {
          appelleInCard = `<span class="pmg-step3-appelle pmg-step3-appelle--missing" title="Sous-processus introuvable : ${escAttr(act.calledElement)}">⚠️ Appelle : ${escHtml(act.calledElement)}</span>`;
        } else {
          appelleInCard = `<span class="pmg-step3-appelle" title="Processus appelé : ${escAttr(act.calledElement)}">Appelle : ${escHtml(act.calledElement)}</span>`;
        }
      } else {
        appelleInCard = '<span class="pmg-step3-empty pmg-step3-appelle--undefined" title="Call Activity sans calledElement">Appel non défini</span>';
      }
    }

    const rootParentName = act.rootParentName || '';
    const parentCell = rootParentName
      ? `<span class="pmg-step3-parent-cell" title="Processus père (niveau 1) : ${escAttr(rootParentName)}">🏛️ ${escHtml(rootParentName)}</span>`
      : '<span class="pmg-step3-empty" title="Aucun processus père détecté">Processus père inconnu</span>';

    const actKey = escAttr(act.uniqueId || act.id);
    let groupCellHtml = '';
    if (isUserTask) {
      if (hasGroup) {
        groupCellHtml = `
          <div style="display:flex; flex-direction:column; gap:4px;">
            ${window.pmgEditableField(`<input type="text" id="pmgGroupInput_${safeIdx}" class="pmg-step3-field-input" value="${escAttr(groupVal)}" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'userGroup', this.value)">`)}
            <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">
              <span class="pmg-badge-ok" style="font-size:10px; width:fit-content;">👤 Groupe candidat défini</span>
            </div>
          </div>
        `;
      } else {
        groupCellHtml = `
          <div style="display:flex; flex-direction:column; gap:4px;">
            ${window.pmgEditableField(`<input type="text" id="pmgGroupInput_${safeIdx}" class="pmg-step3-field-input pmg-input-warn" value="" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'userGroup', this.value)">`)}
            <span class="pmg-badge-warn" style="font-size:10px; width:fit-content;">⚠️ Warning : User Task sans groupe candidat</span>
          </div>
        `;
      }
    } else {
      groupCellHtml = window.pmgEditableField(
        `<input type="text" id="pmgGroupInput_${safeIdx}" class="pmg-step3-field-input" value="${escAttr(groupVal)}" title="Modifiable pour tous les types BPMN" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'userGroup', this.value)">`
      );
    }

    const isColorActor = entityVal && colorActors.has(String(entityVal).toUpperCase());
    const inRootParent = !!(act.rootParentId && act.parentProcessId === act.rootParentId);
    // Règle unique :
    // - activité / Call Activity dans le process père (niveau 1) → Parent racine
    // - activité / Call Activity à un autre niveau → Hérité du parent
    // - jamais « Acteur (couleur) »
    let inheritedPill;
    if (isColorActor) {
      if (inRootParent) {
        inheritedPill = '<span class="pmg-badge-parent-racine" title="Activité / Call Activity située dans le processus père (niveau 1)">Parent racine</span>';
      } else {
        inheritedPill = '<span class="pmg-badge-herite-parent" title="Activité / Call Activity hors processus père (niveau > 1)">Hérité du parent</span>';
      }
    } else if (act.isInheritedEntity) {
      inheritedPill = '<span class="pmg-badge-herite-parent" title="Entité héritée du processus parent">Hérité du parent</span>';
    } else if (entityVal) {
      inheritedPill = '<span class="pmg-badge-info" style="font-size:10px; width:fit-content;">🏢 Entité</span>';
    } else {
      inheritedPill = '';
    }

    const typeColors = window.getPmgTypeBadgeColors
      ? window.getPmgTypeBadgeColors(act.type || act.typeLabel)
      : { color: borderColor, background: borderColor + '26', borderColor };

    // Carte hiérarchie : nom en consultation seule (pas d'action de modification)
    const treeCard = `
      <div class="pmg-step3-tree-indent" style="padding-left:${Math.min(depth, 6) * 16}px;">
        <div class="pmg-step3-tree-card${isContextOnly ? ' pmg-step3-tree-card--context' : ''}" style="border:${cardBorder};">
          <div class="pmg-step3-tree-card-main">
            <span class="pmg-order-pill" title="Position #${act.orderIndex || (safeIdx + 1)}">#${act.orderIndex || (safeIdx + 1)}</span>
            <span class="pmg-step3-tree-icon">${icon}</span>
            <div class="pmg-step3-tree-body">
              <div class="pmg-step3-tree-title-row">
                <strong class="pmg-step3-tree-name" title="${escAttr(act.name)}">${escHtml(act.name)}</strong>
                <span class="pmg-step3-tree-level" style="color:${lvlColor}; border-color:${lvlColor}44;">N${displayLevel}</span>
              </div>
              ${appelleInCard ? `<div class="pmg-step3-tree-meta">${appelleInCard}</div>` : ''}
            </div>
          </div>
        </div>
      </div>
    `;

    html += `
      <tr class="pmg-step3-tree-row" data-context="${isContextOnly ? '1' : '0'}" data-depth="${depth}" data-root-parent="${escAttr(act.rootParentId || '')}" data-proj-group="${escAttr(group.key)}"${isCollapsed ? ' style="display:none;"' : ''}>
        <td class="pmg-step3-tree-cell">${treeCard}</td>
        <td class="pmg-step3-type-cell">
          <span class="pmg-step3-type-pill" style="background:${typeColors.background}; color:${typeColors.color}; border-color:${typeColors.borderColor};">
            ${escHtml(act.typeLabel || act.type)}
          </span>
        </td>
        <td class="pmg-step3-meta-cell">${parentCell}</td>
        <td class="pmg-step3-field-cell">
          <div class="pmg-entity-inline-row">
            ${window.pmgEditableField(`<input type="text" id="pmgEntityInput_${safeIdx}" class="pmg-step3-field-input" value="${escAttr(entityVal)}" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'entity', this.value)">`)}
            ${inheritedPill}
          </div>
        </td>
        <td class="pmg-step3-field-cell">
          ${groupCellHtml}
        </td>
      </tr>
    `;
    });
  });

  tbody.innerHTML = html;
};

window.applyDefaultEntityToAllPmg = function() {
  const def = prompt("Saisissez le nom de l'Entité / Rôle par défaut à appliquer à toutes les activités :", "Équipe Métier");
  if (!def) return;

  const activities = window.pmgTempSubprocesses || [];
  activities.forEach((act, idx) => {
    const input = document.getElementById(`pmgEntityInput_${idx}`);
    if (input) input.value = def;
  });
};

// =========================================================================
// PMG COMPONENT TYPE FILTER SYSTEM (Display & Export)
// =========================================================================

window.pmgTypeFilters = window.pmgTypeFilters || {};

const PMG_TYPE_META = {
  'usertask': { label: 'User Task', icon: '👤', color: '#10b981', category: 'human' },
  'callactivity': { label: 'Call Activity', icon: '📁', color: '#3b82f6', category: 'sub' },
  'subprocess': { label: 'Sous-processus', icon: '📁', color: '#06b6d4', category: 'sub' },
  'scripttask': { label: 'Script Task', icon: '📜', color: '#f59e0b', category: 'auto' },
  'servicetask': { label: 'Service Task', icon: '⚙️', color: '#8b5cf6', category: 'auto' },
  'manualtask': { label: 'Manual Task', icon: '🛠️', color: '#ec4899', category: 'human' },
  'businessruletask': { label: 'Business Rule Task', icon: '📋', color: '#6366f1', category: 'auto' },
  'sendtask': { label: 'Send Task', icon: '📤', color: '#14b8a6', category: 'auto' },
  'receivetask': { label: 'Receive Task', icon: '📥', color: '#0ea5e9', category: 'auto' },
  'task': { label: 'Task (Générique)', icon: '📄', color: '#64748b', category: 'other' },
  'intermediatecatchevent': { label: 'Catch Event', icon: '◯', color: '#0ea5e9', category: 'event' },
  'intermediatethrowevent': { label: 'Throw Event', icon: '⬤', color: '#0284c7', category: 'event' },
  'messagecatchevent': { label: 'Message Catch Event', icon: '✉️', color: '#0ea5e9', category: 'event' },
  'messagethrowevent': { label: 'Message Throw Event', icon: '📤', color: '#0369a1', category: 'event' }
};

/** Types BPMN extraits pour PMG (tâches + call + events intermédiaires). */
window.PMG_EXTRACTABLE_BPMN_LOCALNAMES = [
  'usertask', 'servicetask', 'manualtask', 'scripttask', 'sendtask', 'receivetask',
  'businessruletask', 'task', 'callactivity', 'subprocess',
  'intermediatecatchevent', 'intermediatethrowevent'
];

window.getPmgTypeKey = function(rawType) {
  if (!rawType) return 'task';
  const t = String(rawType).toLowerCase().replace(/[^a-z]/g, '');
  if (t.includes('messagecatch') || (t.includes('catch') && t.includes('message'))) return 'messagecatchevent';
  if (t.includes('messagethrow') || (t.includes('throw') && t.includes('message'))) return 'messagethrowevent';
  if (t.includes('catch') && t.includes('event')) return 'intermediatecatchevent';
  if (t.includes('throw') && t.includes('event')) return 'intermediatethrowevent';
  if (t.includes('user')) return 'usertask';
  if (t.includes('call')) return 'callactivity';
  if (t.includes('sous') || t.includes('sub')) return 'subprocess';
  if (t.includes('script')) return 'scripttask';
  if (t.includes('service')) return 'servicetask';
  if (t.includes('manual') || t.includes('manuelle')) return 'manualtask';
  if (t.includes('business') || t.includes('rule') || t.includes('dmn')) return 'businessruletask';
  if (t.includes('send')) return 'sendtask';
  if (t.includes('receive')) return 'receivetask';
  return 'task';
};

/** Couleurs Type BPMN = même palette que la bordure des cartes Activité (Hiérarchie) */
window.getPmgTypeBadgeColors = function(rawType) {
  const typeKey = window.getPmgTypeKey ? window.getPmgTypeKey(rawType) : 'task';
  const meta = (typeof PMG_TYPE_META !== 'undefined' && PMG_TYPE_META[typeKey])
    ? PMG_TYPE_META[typeKey]
    : { color: '#64748b' };
  const color = meta.color || '#64748b';
  return {
    color,
    background: color + '26',
    borderColor: color
  };
};

window.isPmgTypeVisible = function(rawType) {
  if (!window.pmgTypeFilters) return true;
  const key = window.getPmgTypeKey(rawType);
  return window.pmgTypeFilters[key] !== false;
};

/** True si au moins un type de composant est désactivé dans la barre de filtres. */
window.isPmgTypeFilterActive = function() {
  const filters = window.pmgTypeFilters || {};
  const keys = Object.keys(filters);
  if (keys.length === 0) return false;
  return keys.some(k => filters[k] === false);
};

window.getPmgTreeMaxLevel = function(acts) {
  const list = acts || window.pmgTempSubprocesses || window.pmgActivities || [];
  if (!list.length) return 1;
  return Math.max(1, ...list.map(a => a.level || 1));
};

/** Activités visibles selon la limite de profondeur (niveaux > limite masqués). */
window.filterPmgActivitiesByDisplayLevel = function(acts) {
  const list = Array.isArray(acts) ? acts : [];
  const lim = window.pmgMaxDisplayLevel;
  if (lim == null || lim === '' || lim === 'all') return list.slice();
  const max = parseInt(lim, 10);
  if (!Number.isFinite(max) || max < 1) return list.slice();
  return list.filter(a => (a.level || 1) <= max);
};

window.getPmgMaxDisplayLevel = function() {
  const treeMax = window.getPmgTreeMaxLevel();
  const lim = window.pmgMaxDisplayLevel;
  if (lim == null || lim === '' || lim === 'all') return treeMax;
  const n = parseInt(lim, 10);
  if (!Number.isFinite(n) || n < 1) return treeMax;
  return Math.min(n, treeMax);
};

window.onPmgMaxDisplayLevelChange = function(value) {
  if (value === 'all' || value === '' || value == null) {
    window.pmgMaxDisplayLevel = null;
  } else {
    const n = parseInt(value, 10);
    window.pmgMaxDisplayLevel = Number.isFinite(n) && n > 0 ? n : null;
  }

  if (typeof window.renderPmgStep2Kpis === 'function') window.renderPmgStep2Kpis();
  if (typeof window.renderPmgVisualTree === 'function') window.renderPmgVisualTree();
  if (typeof window.renderPmgStep2ManualTable === 'function') window.renderPmgStep2ManualTable();
  if (typeof window.renderPmgStep3ManualTable === 'function') window.renderPmgStep3ManualTable();
  if (typeof window.renderPmgStep4ManualTable === 'function') window.renderPmgStep4ManualTable();
  if (typeof window.renderAllPmgStepKpis === 'function') window.renderAllPmgStepKpis();
  if (typeof window.savePmgStateToLocalStorage === 'function') window.savePmgStateToLocalStorage();
};

window.getPmgFilteredActivities = function() {
  const all = (window.pmgTempSubprocesses && window.pmgTempSubprocesses.length)
    ? window.pmgTempSubprocesses
    : (window.pmgActivities || []);
  let list = all;
  if (window.pmgTypeFilters) {
    list = list.filter(act => window.isPmgTypeVisible(act.type || act.typeLabel));
  }
  return window.filterPmgActivitiesByDisplayLevel(list);
};

window.renderPmgTypeFilterBar = function() {
  const listContainer = document.getElementById('pmgTypeCheckboxesList');
  const summaryBadge = document.getElementById('pmgTypeFilterSummaryBadge');
  if (!listContainer) return;

  const acts = window.pmgTempSubprocesses || window.pmgActivities || [];
  if (acts.length === 0) {
    listContainer.innerHTML = '<span style="color:var(--text-tertiary); font-size:11.5px;">Chargez un BPMN pour afficher les filtres par type...</span>';
    if (summaryBadge) summaryBadge.textContent = 'En attente de BPMN';
    return;
  }

  // Count items by type
  const counts = {};
  acts.forEach(act => {
    const key = window.getPmgTypeKey(act.type || act.typeLabel);
    counts[key] = (counts[key] || 0) + 1;
    if (window.pmgTypeFilters[key] === undefined) {
      window.pmgTypeFilters[key] = true;
    }
  });

  // Calculate totals
  const allKeys = Object.keys(counts);
  let visibleCount = 0;
  acts.forEach(act => {
    if (window.isPmgTypeVisible(act.type || act.typeLabel)) visibleCount++;
  });

  if (summaryBadge) {
    if (visibleCount === acts.length) {
      summaryBadge.textContent = `Tous les types actifs (${acts.length} act.)`;
      summaryBadge.style.background = 'rgba(16, 185, 129, 0.12)';
      summaryBadge.style.color = 'var(--ok)';
      summaryBadge.style.borderColor = 'rgba(16, 185, 129, 0.25)';
    } else {
      summaryBadge.textContent = `${visibleCount} / ${acts.length} act. actives`;
      summaryBadge.style.background = 'rgba(245, 158, 11, 0.12)';
      summaryBadge.style.color = 'var(--warn)';
      summaryBadge.style.borderColor = 'rgba(245, 158, 11, 0.25)';
    }
  }

  // Render chips
  let chipsHtml = '';
  allKeys.forEach(typeKey => {
    const meta = PMG_TYPE_META[typeKey] || { label: typeKey, icon: '📄', color: '#64748b' };
    const count = counts[typeKey] || 0;
    const isChecked = window.pmgTypeFilters[typeKey] !== false;
    const chipBg = isChecked ? 'var(--bg-card)' : 'rgba(148, 163, 184, 0.08)';
    const chipBorder = isChecked ? meta.color : 'var(--border-color)';
    const chipOpacity = isChecked ? '1' : '0.6';

    chipsHtml += `
      <label class="pmg-type-chip-item" style="display:inline-flex; align-items:center; gap:6px; padding:5px 11px; border-radius:8px; background:${chipBg}; border:1px solid ${chipBorder}; font-size:11.5px; font-weight:600; cursor:pointer; user-select:none; opacity:${chipOpacity}; transition:all 0.15s ease;">
        <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="togglePmgTypeFilter('${typeKey}', this.checked)" style="cursor:pointer; accent-color:${meta.color};">
        <span>${meta.icon} ${meta.label}</span>
        <span style="font-size:10px; padding:1px 6px; border-radius:10px; background:${meta.color}22; color:${meta.color}; border:1px solid ${meta.color}44; font-weight:700;">${count}</span>
      </label>
    `;
  });

  listContainer.innerHTML = chipsHtml;
};

window.togglePmgTypeFilter = function(typeKey, isChecked) {
  window.pmgTypeFilters[typeKey] = isChecked;
  window.renderPmgTypeFilterBar();
  window.renderPmgVisualTree();
  window.renderPmgStep2Kpis();
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();
};

window.selectAllPmgTypeFilters = function(selectAll) {
  const acts = window.pmgTempSubprocesses || window.pmgActivities || [];
  acts.forEach(act => {
    const key = window.getPmgTypeKey(act.type || act.typeLabel);
    window.pmgTypeFilters[key] = selectAll;
  });
  window.renderPmgTypeFilterBar();
  window.renderPmgVisualTree();
  window.renderPmgStep2Kpis();
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();
};

window.selectPmgPreset = function(preset) {
  const acts = window.pmgTempSubprocesses || window.pmgActivities || [];
  acts.forEach(act => {
    const key = window.getPmgTypeKey(act.type || act.typeLabel);
    const meta = PMG_TYPE_META[key] || {};
    if (preset === 'humans') {
      // Uniquement User Task — pas Manual / Call / Sous-processus
      window.pmgTypeFilters[key] = (key === 'usertask');
    } else if (preset === 'automations') {
      window.pmgTypeFilters[key] = (meta.category === 'auto' || meta.category === 'sub' || meta.category === 'event');
    }
  });
  window.renderPmgTypeFilterBar();
  window.renderPmgVisualTree();
  window.renderPmgStep2Kpis();
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();
};

// Visual Tree View Component Logic
window.renderPmgVisualTree = function(activities) {
  const container = document.getElementById('pmgVisualTreeContainer');
  const treeBox = document.getElementById('pmgVisualTreeBox');
  if (!container || !treeBox) return;

  let allActs = activities || window.pmgTempSubprocesses || window.pmgActivities || [];
  if (!allActs || allActs.length === 0) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';

  // Render filter bars
  if (window.renderPmgTypeFilterBar) window.renderPmgTypeFilterBar();
  if (window.renderPmgParentFilterBar) window.renderPmgParentFilterBar();

  // Sort activities based on active order mode
  allActs = window.sortPmgActivities(allActs, window.pmgActivityOrderMode);

  // Filter according to parent process selection
  const parentFilter = window.pmgParentFilter || 'all';
  let filteredByParentActs = allActs;
  if (parentFilter === 'shared_only') {
    filteredByParentActs = allActs.filter(a => a.isSharedSubprocess);
  } else if (parentFilter !== 'all') {
    filteredByParentActs = allActs.filter(a => a.rootParentId === parentFilter || a.parentProcessId === parentFilter);
  }
  // Limite de profondeur (Profondeur d'Arbre) — masque les niveaux > limite
  filteredByParentActs = window.filterPmgActivitiesByDisplayLevel(filteredByParentActs);

  const batch = window.pmgBatchResult;
  const rootProcesses = (batch && batch.rootProcesses && batch.rootProcesses.length > 0)
    ? batch.rootProcesses
    : (window.pmgRootProcesses || []);

  const levelColors = [
    '#3b82f6', '#06b6d4', '#f59e0b', '#8b5cf6',
    '#ec4899', '#ef4444', '#10b981', '#6366f1'
  ];

  // Helper function to build a sub-tree of nodes
  // Règle de filtrage :
  // - nœuds du type sélectionné → pleinement visibles
  // - ancêtres (ex: Call Activity parent d'un User Task) → conservés nets pour l'arborescence (plus de flou)
  // - feuilles hors filtre sans descendant matchant → masquées
  function buildTreeHTML(nodes) {
    const filteredNodes = nodes.filter(hasVisibleDescendant);
    if (filteredNodes.length === 0) return '';

    let html = '<ul class="pmg-tree-ul" style="list-style:none; padding-left:16px; margin:0; border-left:1px solid rgba(148,163,184,0.25);">';
    filteredNodes.forEach(node => {
      const visibleChildren = (node.children || []).filter(hasVisibleDescendant);
      const hasChildren = visibleChildren.length > 0;
      const isCallAct = (node.type || '').toLowerCase().includes('call');
      const isSub = (node.type || '').toLowerCase().includes('sous-processus') || isCallAct;
      const lvlColor = levelColors[((node.level || 1) - 1) % levelColors.length];
      
      const typeKey = window.getPmgTypeKey(node.type || node.typeLabel);
      const meta = PMG_TYPE_META[typeKey] || { icon: '📄', color: '#64748b' };
      const icon = isSub ? '📁' : meta.icon;
      const safeId = node.uniqueId || node.id || node.name || '';

      // Contexte hiérarchique (parent hors filtre) : net, jamais flou
      const isContextOnly = !node.isVisible;
      const nodeBg = node.isVisible
        ? 'var(--bg-card)'
        : (isCallAct || isSub ? 'rgba(59, 130, 246, 0.06)' : 'rgba(148, 163, 184, 0.06)');
      const nodeBorder = node.isVisible
        ? `1px solid ${meta.color || 'var(--border-color)'}`
        : '1px dashed rgba(59, 130, 246, 0.45)';
      const contextPill = isContextOnly
        ? `<span style="background:rgba(59, 130, 246, 0.12); color:var(--brand-primary); padding:1px 6px; border-radius:4px; font-size:9.5px; font-weight:700; border:1px solid rgba(59, 130, 246, 0.3);" title="Conservé pour afficher la hiérarchie sous filtre">↳ Contexte</span>`
        : '';

      // Call Activity calledElement badge — toujours lisible
      let calledElementBadge = '';
      if (isCallAct && node.calledElement) {
        if (node.targetMissing) {
          calledElementBadge = `<span style="background:rgba(239, 68, 68, 0.12); color:#ef4444; padding:2px 7px; border-radius:4px; font-size:11px; font-weight:600; font-family:var(--font-mono); border:1px solid rgba(239, 68, 68, 0.3);" title="Sous-processus introuvable dans le lot importé">⚠️ Appelle: ${escHtml(node.calledElement)} (Non trouvé)</span>`;
        } else {
          calledElementBadge = `<span style="background:rgba(59, 130, 246, 0.14); color:var(--brand-primary); padding:2px 7px; border-radius:4px; font-size:11px; font-weight:700; font-family:var(--font-mono); border:1px solid rgba(59, 130, 246, 0.35);" title="Process / Formulaire ID appelé (calledElement)">Appelle: ${escHtml(node.calledElement)}</span>`;
        }
      }

      // Explicit Parent Process Name Badge
      const parentName = node.parentProcessName || node.rootParentName || 'Processus Racine';
      const parentBadge = `<span class="pmg-parent-badge" title="Nom du Processus Parent Référent">🏛️ Parent : ${escHtml(parentName)}</span>`;

      // Shared Subprocess Indicator Badge
      let sharedBadge = '';
      if (node.isSharedSubprocess) {
        const sharedParents = node.sharedParentNames && node.sharedParentNames.length > 0 ? node.sharedParentNames.join(', ') : 'Multi-parents';
        sharedBadge = `<span class="pmg-shared-pill" title="Sous-processus partagé par : ${escHtml(sharedParents)}">🔗 Partagé (${(node.sharedParentNames || []).length} parents : ${escHtml(sharedParents)})</span>`;
      }

      // Order Index Pill
      const orderPill = `<span class="pmg-order-pill" title="Position d\'ordonnancement ${window.pmgActivityOrderMode} : #${node.orderIndex || 1}">#${node.orderIndex || 1}</span>`;

      const typeColors = window.getPmgTypeBadgeColors
        ? window.getPmgTypeBadgeColors(node.type || node.typeLabel)
        : { color: meta.color || '#64748b', background: (meta.color || '#64748b') + '26', borderColor: meta.color || '#64748b' };

      const bpmnElementId = node.id || '';
      const bpmnFileName = node.fileName || '';
      const rootParentId = node.rootParentId || '';
      const focusTitle = bpmnElementId
        ? ' title="Centrer cette activité dans la vue Camunda BPMN"'
        : '';

      html += `
        <li class="pmg-tree-node${isContextOnly ? ' pmg-tree-node--context' : ' pmg-tree-node--match'}" data-name="${escAttr((node.name || '').toLowerCase())}" data-id="${escAttr(safeId)}" data-type="${escAttr(typeKey)}" data-context="${isContextOnly ? '1' : '0'}" style="margin:6px 0; opacity:1;">
          <div class="pmg-tree-card${bpmnElementId ? ' pmg-tree-card--focusable' : ''}" data-unique-id="${escAttr(safeId)}" data-bpmn-id="${escAttr(bpmnElementId)}" data-file-name="${escAttr(bpmnFileName)}" data-root-parent-id="${escAttr(rootParentId)}"${focusTitle} style="display:flex; align-items:flex-start; gap:8px; background:${nodeBg}; padding:8px 10px; border-radius:6px; border:${nodeBorder}; flex-wrap:wrap; ${bpmnElementId ? 'cursor:pointer;' : ''}">
            ${hasChildren ? `<button class="tree-toggle-btn" onclick="event.stopPropagation(); togglePmgTreeNode(this)" style="background:none; border:none; color:var(--text-primary); cursor:pointer; font-weight:bold; font-size:12px; padding:0 4px; margin-top:2px;">▼</button>` : `<span style="width:14px; display:inline-block;"></span>`}
            ${orderPill}
            <span style="font-size:15px; line-height:1.2;">${icon}</span>
            <div style="display:flex; flex-direction:column; gap:4px; min-width:0; flex:1;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <strong style="color:var(--text-primary); font-size:12.5px;">${escHtml(node.name)}</strong>
                <span style="background:${typeColors.background}; color:${typeColors.color}; border:1px solid ${typeColors.borderColor}; padding:2px 7px; border-radius:10px; font-size:10.5px; font-weight:700;">${escHtml(node.typeLabel || node.type)}</span>
                ${contextPill}
                <span style="background:rgba(255,255,255,0.05); color:${lvlColor}; padding:1px 6px; border-radius:4px; font-size:10px; font-weight:600; border:1px solid ${lvlColor}44; margin-left:auto;">Niveau ${node.level || 1}</span>
              </div>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                ${calledElementBadge}
                ${parentBadge}
                ${sharedBadge}
              </div>
            </div>
          </div>
          ${hasChildren ? buildTreeHTML(visibleChildren) : ''}
        </li>
      `;
    });
    html += '</ul>';
    return html;
  }

  function hasVisibleDescendant(node) {
    if (node.isVisible) return true;
    if (node.children && node.children.length > 0) {
      return node.children.some(hasVisibleDescendant);
    }
    return false;
  }

  // Determine effective roots to group by
  let targetRoots = rootProcesses;
  if (parentFilter !== 'all' && parentFilter !== 'shared_only') {
    targetRoots = rootProcesses.filter(r => r.id === parentFilter);
  }

  // If no root processes metadata exists, render flat tree
  if (!targetRoots || targetRoots.length === 0 || parentFilter === 'shared_only') {
    const nodeMap = new Map();
    filteredByParentActs.forEach(act => {
      const isVisible = window.isPmgTypeVisible ? window.isPmgTypeVisible(act.type || act.typeLabel) : true;
      const key = act.uniqueId || act.id || act.name;
      nodeMap.set(key, { ...act, isVisible, children: [] });
    });

    const roots = [];
    filteredByParentActs.forEach(act => {
      const key = act.uniqueId || act.id || act.name;
      const node = nodeMap.get(key);
      if (!node) return;
      if (act.parentId && nodeMap.has(act.parentId) && nodeMap.get(act.parentId) !== node) {
        nodeMap.get(act.parentId).children.push(node);
      } else {
        roots.push(node);
      }
    });

    const finalHtml = buildTreeHTML(roots);
    treeBox.innerHTML = finalHtml || '<div style="padding:25px; text-align:center; color:var(--text-tertiary); font-size:12px;">⚠️ Aucun composant ne correspond aux filtres sélectionnés.</div>';
    if (window.isPmgTypeFilterActive && window.isPmgTypeFilterActive()) {
      window.expandAllPmgTree();
    }
    return;
  }

  // Render Structured Multi-Parent Sections
  let multiParentHtml = '';

  targetRoots.forEach((rootProc, rIdx) => {
    const parentActs = filteredByParentActs.filter(a => a.rootParentId === rootProc.id);
    if (parentActs.length === 0) return;

    // Build node map for this root parent branch
    const nodeMap = new Map();
    parentActs.forEach(act => {
      const isVisible = window.isPmgTypeVisible ? window.isPmgTypeVisible(act.type || act.typeLabel) : true;
      const key = act.uniqueId || act.id || act.name;
      nodeMap.set(key, { ...act, isVisible, children: [] });
    });

    const branchRoots = [];
    parentActs.forEach(act => {
      const key = act.uniqueId || act.id || act.name;
      const node = nodeMap.get(key);
      if (!node) return;

      if (act.parentId) {
        let parentNode = nodeMap.get(act.parentId);
        if (!parentNode) {
          for (const [k, n] of nodeMap.entries()) {
            if (n.uniqueId === act.parentId || n.id === act.parentId || (n.name && n.name.toLowerCase() === act.parentId.toLowerCase())) {
              parentNode = n;
              break;
            }
          }
        }
        if (parentNode && parentNode !== node) {
          if (!parentNode.children.includes(node)) {
            parentNode.children.push(node);
          }
        } else {
          if (!branchRoots.includes(node)) branchRoots.push(node);
        }
      } else {
        if (!branchRoots.includes(node)) branchRoots.push(node);
      }
    });

    const branchHtml = buildTreeHTML(branchRoots);
    if (!branchHtml) return;

    multiParentHtml += `
      <div class="pmg-tree-parent-card" data-root-id="${escAttr(rootProc.id)}" style="margin-bottom:14px; border:1px solid rgba(99, 102, 241, 0.3); border-radius:8px; overflow:hidden; background:var(--bg-card); box-shadow:0 2px 8px rgba(0,0,0,0.05);">
        <div class="pmg-tree-parent-header" onclick="togglePmgTreeParent(this.querySelector('.pmg-tree-parent-toggle'))" title="Cliquer pour replier / déplier ce projet">
          <div style="display:flex; align-items:center; gap:8px; min-width:0;">
            <button type="button" class="pmg-tree-parent-toggle" onclick="event.stopPropagation(); togglePmgTreeParent(this);" title="Replier / déplier ce projet" aria-expanded="true">▼</button>
            <span style="font-size:17px;">🏛️</span>
            <div style="min-width:0;">
              <strong style="color:var(--text-primary); font-size:13px;">Processus Parent P${rIdx + 1} : ${escHtml(rootProc.name)}</strong>
              <div style="font-size:11px; color:var(--text-tertiary); font-family:var(--font-mono); margin-top:1px;">Process ID: <code>${escHtml(rootProc.id)}</code> • Fichier: <em>${escHtml(rootProc.fileName || 'source.bpmn')}</em></div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:11px; padding:3px 10px; border-radius:12px; background:rgba(99, 102, 241, 0.2); color:#6366f1; font-weight:700; border:1px solid rgba(99, 102, 241, 0.35);">
              ${parentActs.length} activité(s)
            </span>
          </div>
        </div>
        <div class="pmg-tree-parent-body" style="padding:10px 12px 14px 12px;">
          ${branchHtml}
        </div>
      </div>
    `;
  });

  if (!multiParentHtml) {
    treeBox.innerHTML = '<div style="padding:25px; text-align:center; color:var(--text-tertiary); font-size:12px;">⚠️ Aucun composant ne correspond aux filtres de processus ou types sélectionnés.</div>';
  } else {
    treeBox.innerHTML = multiParentHtml;
  }
  if (typeof window.pmgBindVisualTreeCamundaFocus === 'function') {
    window.pmgBindVisualTreeCamundaFocus();
  }
  // Sous filtre de types : déplier toute l'arborescence pour bien voir parents (Call Activity) + enfants matchés
  if (window.isPmgTypeFilterActive && window.isPmgTypeFilterActive()) {
    window.expandAllPmgTree();
  }
};

window.togglePmgTreeParent = function(btn) {
  if (!btn) return;
  const card = btn.closest('.pmg-tree-parent-card');
  const body = card ? card.querySelector('.pmg-tree-parent-body') : null;
  if (!card || !body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'block' : 'none';
  btn.textContent = isHidden ? '▼' : '▶';
  btn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
  card.classList.toggle('is-collapsed', !isHidden);
};

window.togglePmgTreeNode = function(btn) {
  const li = btn.closest('li');
  const ul = li.querySelector('ul');
  if (ul) {
    if (ul.style.display === 'none') {
      ul.style.display = 'block';
      btn.textContent = '▼';
    } else {
      ul.style.display = 'none';
      btn.textContent = '▶';
    }
  }
};

window.expandAllPmgTree = function() {
  document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-parent-card').forEach(card => {
    card.classList.remove('is-collapsed');
    const body = card.querySelector('.pmg-tree-parent-body');
    if (body) body.style.display = 'block';
    const toggle = card.querySelector('.pmg-tree-parent-toggle');
    if (toggle) {
      toggle.textContent = '▼';
      toggle.setAttribute('aria-expanded', 'true');
    }
  });
  document.querySelectorAll('#pmgVisualTreeBox ul').forEach(ul => ul.style.display = 'block');
  document.querySelectorAll('#pmgVisualTreeBox .tree-toggle-btn').forEach(btn => btn.textContent = '▼');
};

window.collapseAllPmgTree = function() {
  const parentCards = document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-parent-card');
  if (parentCards.length > 1) {
    parentCards.forEach(card => {
      card.classList.add('is-collapsed');
      const body = card.querySelector('.pmg-tree-parent-body');
      if (body) body.style.display = 'none';
      const toggle = card.querySelector('.pmg-tree-parent-toggle');
      if (toggle) {
        toggle.textContent = '▶';
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }
  // Garder le <ul> racine de chaque projet visible quand on rouvre le projet,
  // et replier uniquement les sous-listes imbriquées (enfants des Call Activities / sous-processus)
  document.querySelectorAll('#pmgVisualTreeBox .pmg-tree-parent-body > ul').forEach(ul => {
    ul.style.display = 'block';
  });
  document.querySelectorAll('#pmgVisualTreeBox li ul').forEach(ul => {
    ul.style.display = 'none';
  });
  document.querySelectorAll('#pmgVisualTreeBox .tree-toggle-btn').forEach(btn => btn.textContent = '▶');
};

window.filterPmgVisualTree = function() {
  const query = (document.getElementById('pmgTreeSearchInput')?.value || '').toLowerCase();
  document.querySelectorAll('#pmgVisualTreeBox li.pmg-tree-node').forEach(li => {
    const name = li.getAttribute('data-name') || '';
    if (!query || name.includes(query)) {
      li.style.display = 'block';
    } else {
      li.style.display = 'none';
    }
  });
};

window.validatePmgStep2Activities = function() {
  const fileData = window.pmgUploadedFiles['step1'];
  if (!fileData) {
    alert("Veuillez d'abord charger un fichier pour les activités à l'étape 2.");
    return;
  }
  
  const activities = window.parsePmgStep1Activities(fileData);
  
  if (activities.length === 0) {
    alert("Aucune activité valide trouvée dans le fichier. Veuillez vérifier le mappage de la colonne 'Nom de l'Activité'.");
    return;
  }
  
  window.pmgTempSubprocesses = activities;
  
  alert(`${activities.length} activités extraites et structurées avec succès pour l'étape 2.`);
  
  // Update UI node classes
  document.getElementById('step-node-2').className = 'step-node completed';
  document.getElementById('step-node-3').className = 'step-node active';
  document.getElementById('pmg-step-panel-2').style.display = 'none';
  document.getElementById('pmg-step-panel-3').style.display = 'block';
  window.pmgActiveStep = 3;
  document.getElementById('pmgStepperProgress').style.width = '50%';
  
  if (window.pmgUseSingleFile) {
    window.pmgUploadedFiles['step2'] = { ...fileData };
    document.getElementById('mappingSectionPmgStep2').style.display = 'block';
    window.populatePmgStepMappingDropdowns(2);
  }

  // Pre-populate Step 3 manual table if user switches to manual mode
  window.renderPmgStep2ManualTable();
};

window.validatePmgStep1 = window.validatePmgStep2Activities; // backward alias


// =========================================================================
// 🧹 CLEAN PMG USER GROUP NAME & SMART ENTITY ASSIGNMENT
// =========================================================================

/**
 * Parse camunda:candidateGroups / zeebe assignment values, including FEEL lists:
 * =["CDD_SUPPORT_CENTRAL",groupeCPL] → ["CDD_SUPPORT_CENTRAL", "groupeCPL"]
 */
window.parsePmgCandidateGroups = function(raw) {
  if (raw == null) return [];
  let str = String(raw).trim();
  if (!str) return [];

  if (str.startsWith('=')) str = str.substring(1).trim();

  const stripQuotes = (s) => String(s || '').trim().replace(/^["']+|["']+$/g, '').trim();

  if (str.startsWith('[') && str.endsWith(']')) {
    const inner = str.slice(1, -1).trim();
    if (!inner) return [];
    const parts = [];
    let cur = '';
    let inQuote = null;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if ((ch === '"' || ch === "'") && !inQuote) {
        inQuote = ch;
        continue;
      }
      if (inQuote && ch === inQuote) {
        inQuote = null;
        continue;
      }
      if (ch === ',' && !inQuote) {
        const token = stripQuotes(cur);
        if (token) parts.push(token);
        cur = '';
        continue;
      }
      cur += ch;
    }
    const last = stripQuotes(cur);
    if (last) parts.push(last);
    return parts;
  }

  if (str.includes(',')) {
    return str.split(',').map(stripQuotes).filter(Boolean);
  }

  const single = stripQuotes(str);
  return single ? [single] : [];
};

/** Affichage type BPMN/FEEL : ["CDD_SUPPORT_CENTRAL",groupeCPL] */
window.formatPmgCandidateGroupsDisplay = function(raw) {
  const list = window.parsePmgCandidateGroups(raw);
  if (!list.length) return '';
  return '[' + list.map(g => {
    if (/^[A-Z][A-Z0-9_]*$/.test(g) && g.includes('_')) return `"${g}"`;
    if (/[\s,]/.test(g)) return JSON.stringify(g);
    return g;
  }).join(',') + ']';
};

window.cleanPmgUserGroupName = function(raw) {
  return window.parsePmgCandidateGroups(raw).join(', ');
};

window.openPmgSmartEntityAssignModal = function() {
  const modal = document.getElementById('modalPmgSmartEntityAssign');
  if (!modal) return;
  modal.style.display = 'flex';
  window.renderPmgSmartEntityAssignContent();
};

window.closePmgSmartEntityAssignModal = function() {
  const modal = document.getElementById('modalPmgSmartEntityAssign');
  if (modal) modal.style.display = 'none';
};

window.pmgSmartSelectedProjectId = null;

window.onPmgSmartProjectChange = function(newProjectId) {
  const prevMode = document.querySelector('input[name="pmgSmartScopeMode"]:checked')?.value || 'subprocess_cascade';
  const prevTargetEntity = document.getElementById('pmgSmartTargetEntityInput')?.value || '';
  window.pmgSmartSelectedProjectId = newProjectId || 'all';
  window.renderPmgSmartEntityAssignContent(window.pmgSmartSelectedProjectId, {
    preserveMode: prevMode,
    preserveTargetEntity: prevTargetEntity
  });
};

window.renderPmgSmartEntityAssignContent = function(forcedProjectId, options = {}) {
  const container = document.getElementById('pmgSmartEntityAssignModalBody');
  if (!container) return;

  const allActivities = window.pmgTempSubprocesses || window.pmgActivities || [];
  if (allActivities.length === 0) {
    container.innerHTML = '<div style="padding:25px; text-align:center; color:var(--text-tertiary);">⚠️ Aucune activité chargée. Veuillez importer des fichiers BPMN à l\'étape 1.</div>';
    return;
  }

  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);

  // Déterminer le projet sélectionné dans l'assistant
  let activeProjId = forcedProjectId;
  if (!activeProjId) {
    if (window.pmgSelectedProjectId && window.pmgSelectedProjectId !== 'all' && roots.some(r => r && r.id === window.pmgSelectedProjectId)) {
      activeProjId = window.pmgSelectedProjectId;
    } else if (roots.length === 1) {
      activeProjId = roots[0].id;
    } else {
      activeProjId = 'all';
    }
  }
  window.pmgSmartSelectedProjectId = activeProjId;

  const activities = activeProjId === 'all'
    ? allActivities
    : allActivities.filter(a => a && a.rootParentId === activeProjId);

  // Extract known entities for quick suggestion chips
  const knownEntities = new Set();
  let emptyEntityCount = 0;

  activities.forEach(act => {
    if (act.entity && act.entity !== 'Non défini' && act.entity.trim()) {
      knownEntities.add(act.entity.trim());
    } else {
      emptyEntityCount++;
    }
  });

  // Suggestion chips HTML
  let suggestionsHtml = '';
  knownEntities.forEach(ent => {
    suggestionsHtml += `<button type="button" class="pmg-filter-pill-btn" onclick="document.getElementById('pmgSmartTargetEntityInput').value='${escAttr(ent)}'; updatePmgSmartEntityPreview();" style="font-size:11px;">🏢 ${escHtml(ent)}</button>`;
  });
  if (!suggestionsHtml) {
    suggestionsHtml = '<span style="font-size:11.5px; color:var(--text-tertiary); font-style:italic;">Aucune entité déjà déclarée sur ce périmètre</span>';
  }

  // Options de la section 1 : Choisissez le projet
  let projectOptionsHtml = '';
  if (roots.length > 1) {
    projectOptionsHtml += `<option value="all"${activeProjId === 'all' ? ' selected' : ''}>🌐 Tous les projets (${allActivities.length} activités)</option>`;
  }
  roots.forEach((r, idx) => {
    const cnt = allActivities.filter(a => a && a.rootParentId === r.id).length;
    projectOptionsHtml += `<option value="${escAttr(r.id)}"${activeProjId === r.id ? ' selected' : ''}>🏛️ P${idx + 1} : ${escHtml(r.name || r.id)} (${cnt} activités)</option>`;
  });
  if (!projectOptionsHtml) {
    projectOptionsHtml = `<option value="all" selected>🌐 Projet actif (${allActivities.length} activités)</option>`;
  }

  // Options de la liste Sous-processus, Call Activities et activités par niveau du projet sélectionné
  const formatActivityOption = (act) => {
    const lvl = Math.max(1, Number(act.level || 1));
    const indent = lvl > 1 ? '\u00A0\u00A0'.repeat(Math.min(lvl - 1, 5)) + '↳ ' : '';
    const tLow = String(act.type || act.typeLabel || '').toLowerCase();
    const isCallOrSub = tLow.includes('call') || tLow.includes('sous-processus') || tLow.includes('subprocess');
    const icon = isCallOrSub
      ? '📁'
      : (tLow.includes('user') ? '👤' : (tLow.includes('service') || tLow.includes('script') ? '⚙️' : '🔹'));
    const typeTag = act.typeLabel || act.type || 'Activité';
    const optVal = act.uniqueId || act.id;
    return `<option value="${escAttr(optVal)}">${indent}${icon} [Niv. ${lvl}] ${escHtml(act.name || act.id)} — ${escHtml(typeTag)}</option>`;
  };

  let subOptionsHtml = '<option value="">-- Choisir un sous-processus, call activity ou activité --</option>';
  if (activeProjId === 'all' && roots.length > 1) {
    roots.forEach((r, idx) => {
      const projActs = allActivities.filter(a => a && a.rootParentId === r.id);
      if (!projActs.length) return;
      subOptionsHtml += `<optgroup label="${escAttr(`🏛️ P${idx + 1} : ${r.name || r.id} (${projActs.length} act.)`)}">`;
      projActs.forEach(act => {
        subOptionsHtml += formatActivityOption(act);
      });
      subOptionsHtml += '</optgroup>';
    });
  } else {
    activities.forEach(act => {
      subOptionsHtml += formatActivityOption(act);
    });
  }

  // Unique types
  const typesSet = new Set(activities.map(a => a.typeLabel || a.type).filter(Boolean));
  let typeOptionsHtml = '';
  typesSet.forEach(t => {
    typeOptionsHtml += `<option value="${escAttr(t)}">${escHtml(t)}</option>`;
  });

  // Existing entities to replace
  let replaceOptionsHtml = '';
  knownEntities.forEach(ent => {
    replaceOptionsHtml += `<option value="${escAttr(ent)}">${escHtml(ent)}</option>`;
  });

  const activeMode = options.preserveMode || 'subprocess_cascade';
  const activeTargetEntity = options.preserveTargetEntity || '';

  container.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:16px;">

      <!-- Section 1 : Choix du projet -->
      <div style="background:linear-gradient(90deg, rgba(0, 156, 215, 0.06), rgba(99, 102, 241, 0.05)); border:1px solid rgba(0, 156, 215, 0.25); border-radius:var(--border-radius-md); padding:14px;">
        <label for="pmgSmartProjectSelect" style="font-size:13px; font-weight:700; color:var(--text-primary); margin-bottom:8px; display:block;">
          1. Choisissez le projet :
        </label>
        <select id="pmgSmartProjectSelect" class="pmg-smart-select" onchange="onPmgSmartProjectChange(this.value)">
          ${projectOptionsHtml}
        </select>
        <div style="font-size:11.5px; color:var(--text-secondary); margin-top:6px;">
          Les sous-processus, Call Activities et activités de tous les niveaux ci-dessous sont filtrés sur ce projet (<strong>${activities.length}</strong> activité(s)).
        </div>
      </div>

      <!-- Section 2 : Périmètre & Stratégie -->
      <div style="background:var(--bg-hover); border:1px solid var(--border-color); border-radius:var(--border-radius-md); padding:14px;">
        <label style="font-size:13px; font-weight:700; color:var(--text-primary); margin-bottom:8px; display:block;">
          2. Choisissez la cible / stratégie d'affectation :
        </label>
        
        <div style="display:flex; flex-direction:column; gap:10px; font-size:12.5px;">
          
          <!-- Option 1: Sous-Processus et sa cascade -->
          <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
            <input type="radio" name="pmgSmartScopeMode" value="subprocess_cascade" ${activeMode === 'subprocess_cascade' ? 'checked' : ''} onchange="updatePmgSmartEntityPreview()" style="margin-top:3px;">
            <div style="flex:1; min-width:0;">
              <strong>🌳 Par Sous-Processus / Call Activity &amp; Cascade sur toute sa branche descendante</strong>
              <div style="color:var(--text-secondary); font-size:11.5px; margin-top:2px;">Applique l'entité à l'élément sélectionné (sous-processus, Call Activity ou activité de tout niveau) ainsi qu'à tous ses enfants.</div>
              <div id="pmgSmartSubprocessSelectWrap" style="margin-top:8px;">
                <select id="pmgSmartScopeSubprocess" class="pmg-smart-select" onchange="updatePmgSmartEntityPreview()">
                  ${subOptionsHtml}
                </select>
              </div>
            </div>
          </label>

          <!-- Option 2: Seulement les cases vides -->
          <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
            <input type="radio" name="pmgSmartScopeMode" value="empty_only" ${activeMode === 'empty_only' ? 'checked' : ''} onchange="updatePmgSmartEntityPreview()" style="margin-top:3px;">
            <div style="flex:1;">
              <strong>⚠️ Uniquement les activités sans entité (Vides / Non défini)</strong>
              <div style="color:var(--text-secondary); font-size:11.5px; margin-top:2px;">Préserve toutes les entités existantes et ne remplit que les <strong>${emptyEntityCount}</strong> case(s) vide(s).</div>
            </div>
          </label>

          <!-- Option 3: Auto-Déduction d'après les Groupes Candidats -->
          <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
            <input type="radio" name="pmgSmartScopeMode" value="group_deduction" ${activeMode === 'group_deduction' ? 'checked' : ''} onchange="updatePmgSmartEntityPreview()" style="margin-top:3px;">
            <div style="flex:1;">
              <strong>🧠 Auto-Déduction Intelligente d'après les Groupes Utilisateurs</strong>
              <div style="color:var(--text-secondary); font-size:11.5px; margin-top:2px;">Déduit l'entité directement depuis le préfixe du groupe (ex: <code>CDD_SUPPORT_CENTRAL</code> &rarr; <strong>CDD</strong>, <code>ADV_N1</code> &rarr; <strong>ADV</strong>).</div>
            </div>
          </label>

          <!-- Option 4: Par Type BPMN -->
          <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
            <input type="radio" name="pmgSmartScopeMode" value="by_type" ${activeMode === 'by_type' ? 'checked' : ''} onchange="updatePmgSmartEntityPreview()" style="margin-top:3px;">
            <div style="flex:1; min-width:0;">
              <strong>🏷️ Par Type de Composant BPMN</strong>
              <div style="color:var(--text-secondary); font-size:11.5px; margin-top:2px;">Appliquer l'entité à un type de tâche spécifique.</div>
              <div id="pmgSmartTypeSelectWrap" style="margin-top:8px; display:none;">
                <select id="pmgSmartScopeType" class="pmg-smart-select" onchange="updatePmgSmartEntityPreview()">
                  ${typeOptionsHtml}
                </select>
              </div>
            </div>
          </label>

          <!-- Option 5: Remplacer une entité -->
          <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
            <input type="radio" name="pmgSmartScopeMode" value="replace_entity" ${activeMode === 'replace_entity' ? 'checked' : ''} onchange="updatePmgSmartEntityPreview()" style="margin-top:3px;">
            <div style="flex:1; min-width:0;">
              <strong>🔄 Remplacer une entité existante</strong>
              <div style="color:var(--text-secondary); font-size:11.5px; margin-top:2px;">Remplace toutes les occurrences d'une entité par une nouvelle.</div>
              <div id="pmgSmartReplaceSelectWrap" style="margin-top:8px; display:none;">
                <select id="pmgSmartScopeReplaceSource" class="pmg-smart-select" onchange="updatePmgSmartEntityPreview()">
                  ${replaceOptionsHtml}
                </select>
              </div>
            </div>
          </label>

          <!-- Option 6: Global à toutes les activités -->
          <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
            <input type="radio" name="pmgSmartScopeMode" value="all" ${activeMode === 'all' ? 'checked' : ''} onchange="updatePmgSmartEntityPreview()" style="margin-top:3px;">
            <div style="flex:1;">
              <strong>🌐 Toutes les activités du périmètre (${activities.length} activités)</strong>
              <div style="color:var(--text-secondary); font-size:11.5px; margin-top:2px;">Écrase et applique la même entité à toutes les lignes du projet sélectionné.</div>
            </div>
          </label>

        </div>
      </div>

      <!-- Section 3 : Entité cible -->
      <div id="pmgSmartTargetEntitySection" style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--border-radius-md); padding:14px;">
        <label style="font-size:13px; font-weight:700; color:var(--text-primary); margin-bottom:6px; display:block;">
          3. Entité / Acteur cible à affecter :
        </label>
        
        <input type="text" id="pmgSmartTargetEntityInput" value="${escAttr(activeTargetEntity)}" placeholder="Ex: CDD, Direction Métier, Support Client..." oninput="updatePmgSmartEntityPreview()" style="width:100%; height:36px; font-size:13px; border-radius:var(--border-radius-md); border:1px solid var(--border-color); background:var(--bg-primary); color:var(--text-primary); padding:6px 10px; box-sizing:border-box;">

        <div style="margin-top:10px;">
          <div style="font-size:11px; font-weight:600; color:var(--text-secondary); margin-bottom:4px;">Suggestions rapides (entités détectées) :</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${suggestionsHtml}
          </div>
        </div>
      </div>

      <!-- Aperçu des activités impactées -->
      <div style="border:1px solid var(--border-color); border-radius:var(--border-radius-md); padding:12px; background:var(--bg-primary); max-height:160px; overflow-y:auto;">
        <div style="font-size:11.5px; font-weight:700; color:var(--text-primary); margin-bottom:6px;">
          👁️ Aperçu des activités qui seront modifiées :
        </div>
        <div id="pmgSmartPreviewList" style="font-size:11.5px; color:var(--text-secondary); line-height:1.5;">
          Sélectionnez un sous-processus ou un mode ci-dessus...
        </div>
      </div>

    </div>
  `;

  window.updatePmgSmartEntityPreview();
};

window.getPmgImpactedActivities = function() {
  const allActivities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const projId = document.getElementById('pmgSmartProjectSelect')?.value || window.pmgSmartSelectedProjectId || 'all';
  const activities = projId === 'all'
    ? allActivities
    : allActivities.filter(a => a && a.rootParentId === projId);

  const mode = document.querySelector('input[name="pmgSmartScopeMode"]:checked')?.value || 'subprocess_cascade';
  const targetEntity = (document.getElementById('pmgSmartTargetEntityInput')?.value || '').trim();

  let impacted = [];

  if (mode === 'subprocess_cascade') {
    const subKey = document.getElementById('pmgSmartScopeSubprocess')?.value;
    if (subKey) {
      const targetSub = activities.find(a => (a.uniqueId || a.id) === subKey || a.id === subKey);
      if (targetSub) {
        impacted.push(targetSub);

        // Find all descendants strictly inside this project's hierarchy
        const parentKeys = new Set([targetSub.uniqueId, targetSub.id, targetSub.name, targetSub.calledElement].filter(Boolean));
        const targetRoot = targetSub.rootParentId;
        let addedNew = true;
        while (addedNew) {
          addedNew = false;
          activities.forEach(act => {
            if (!impacted.includes(act)) {
              if (targetRoot && act.rootParentId && act.rootParentId !== targetRoot) return;
              if (
                parentKeys.has(act.parentId) ||
                parentKeys.has(act.embeddedParentId) ||
                (act.parentProcessId && parentKeys.has(act.parentProcessId))
              ) {
                impacted.push(act);
                if (act.uniqueId) parentKeys.add(act.uniqueId);
                if (act.id) parentKeys.add(act.id);
                if (act.name) parentKeys.add(act.name);
                if (act.calledElement) parentKeys.add(act.calledElement);
                addedNew = true;
              }
            }
          });
        }
      }
    }
  } else if (mode === 'empty_only') {
    impacted = activities.filter(a => !a.entity || a.entity === 'Non défini' || a.entity.trim() === '');
  } else if (mode === 'group_deduction') {
    impacted = activities.filter(a => {
      const g = (a.userGroup || '').trim();
      return g.length > 0;
    });
  } else if (mode === 'by_type') {
    const t = document.getElementById('pmgSmartScopeType')?.value || '';
    impacted = activities.filter(a => (a.typeLabel || a.type) === t);
  } else if (mode === 'replace_entity') {
    const src = document.getElementById('pmgSmartScopeReplaceSource')?.value || '';
    impacted = activities.filter(a => a.entity === src);
  } else if (mode === 'all') {
    impacted = [...activities];
  }

  return { mode, targetEntity, impacted };
};

window.updatePmgSmartEntityPreview = function() {
  const mode = document.querySelector('input[name="pmgSmartScopeMode"]:checked')?.value || 'subprocess_cascade';

  // Toggle sub-selects visibility
  const typeWrap = document.getElementById('pmgSmartTypeSelectWrap');
  const replaceWrap = document.getElementById('pmgSmartReplaceSelectWrap');
  const targetSec = document.getElementById('pmgSmartTargetEntitySection');

  if (typeWrap) typeWrap.style.display = mode === 'by_type' ? 'block' : 'none';
  if (replaceWrap) replaceWrap.style.display = mode === 'replace_entity' ? 'block' : 'none';
  if (targetSec) targetSec.style.display = mode === 'group_deduction' ? 'none' : 'block';

  const { targetEntity, impacted } = window.getPmgImpactedActivities();

  const impactCountEl = document.getElementById('pmgSmartEntityImpactCount');
  if (impactCountEl) {
    impactCountEl.innerHTML = `📊 Impact : <strong>${impacted.length}</strong> activité(s) sélectionnée(s)`;
  }

  const previewListEl = document.getElementById('pmgSmartPreviewList');
  if (previewListEl) {
    if (impacted.length === 0) {
      previewListEl.innerHTML = '<span style="color:var(--text-tertiary); font-style:italic;">Aucune activité ciblée par ce critère.</span>';
    } else {
      let itemsHtml = impacted.slice(0, 15).map(a => {
        let dest = targetEntity || 'Entité cible';
        if (mode === 'group_deduction') {
          const gClean = window.cleanPmgUserGroupName(a.userGroup);
          const prefix = gClean.split('_')[0] || gClean;
          dest = prefix.toUpperCase();
        }
        return `<div style="margin-bottom:3px;">• <strong>${escHtml(a.name)}</strong> (${escHtml(a.typeLabel || a.type)}) : <span style="text-decoration:line-through; color:var(--text-tertiary);">${escHtml(a.entity || 'Non défini')}</span> &rarr; <span style="color:var(--ok); font-weight:700;">${escHtml(dest)}</span></div>`;
      }).join('');

      if (impacted.length > 15) {
        itemsHtml += `<div style="color:var(--brand-primary); font-weight:600; margin-top:4px;">... et ${impacted.length - 15} autre(s) activité(s)</div>`;
      }
      previewListEl.innerHTML = itemsHtml;
    }
  }
};

window.applyPmgSmartEntityAssignment = function() {
  const { mode, targetEntity, impacted } = window.getPmgImpactedActivities();

  if (impacted.length === 0) {
    alert("Aucune activité n'a été sélectionnée.");
    return;
  }

  if (mode !== 'group_deduction' && !targetEntity) {
    alert("Veuillez saisir le nom de l'entité cible à affecter.");
    return;
  }

  let count = 0;
  impacted.forEach(act => {
    if (mode === 'group_deduction') {
      const gClean = window.cleanPmgUserGroupName(act.userGroup);
      const prefix = (gClean.split('_')[0] || gClean).trim().toUpperCase();
      act.entity = prefix || 'Non défini';
      act.isInheritedEntity = false;
      count++;
    } else {
      act.entity = targetEntity;
      act.isInheritedEntity = false;
      count++;
    }
  });

  window.closePmgSmartEntityAssignModal();

  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3Kpis) window.renderPmgStep3Kpis();
  if (window.renderPmgMatrix) window.renderPmgMatrix();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();

  alert(`🎉 Affectation réussie ! ${count} activité(s) mise(s) à jour avec succès.`);
};

window.validatePmgStep3Entities = function() {
  const mode = document.querySelector('input[name="pmgStep2AssignMode"]:checked')?.value || 'excel';

  if (mode === 'manual') {
    const activities = window.pmgTempSubprocesses || [];
    let updatedCount = 0;

    activities.forEach((act, idx) => {
      const entityVal = (document.getElementById(`pmgEntityInput_${idx}`)?.value || '').trim();
      let groupVal = (document.getElementById(`pmgGroupInput_${idx}`)?.value || '').trim();
      if (/^—?\s*N\/A$/i.test(groupVal)) groupVal = '';

      act.entity = entityVal || 'Non défini';
      act.userGroup = window.normalizePmgEditableValue
        ? window.normalizePmgEditableValue('userGroup', groupVal)
        : (groupVal || '');
      if (entityVal || groupVal) updatedCount++;
    });

    alert(`Parties prenantes enregistrées pour les activités (${updatedCount} renseignées).`);
  } else {
    const fileData = window.pmgUploadedFiles['step2'] || window.pmgUploadedFiles['step1'];
    if (!fileData) {
      alert("Veuillez charger un fichier pour l'étape 3 ou utiliser la saisie manuelle.");
      return;
    }

    const colSubId = parseInt(document.getElementById('colPmgStakeholderSubId')?.value, 10);
    const colEntity = parseInt(document.getElementById('colPmgStakeholderName')?.value, 10);
    const colGroup = parseInt(document.getElementById('colPmgStakeholderGroup')?.value, 10);

    if (isNaN(colEntity) || colEntity < 0) {
      alert("Veuillez mapper la colonne Entité / Rôle.");
      return;
    }

    let stCount = 0;
    fileData.raw.forEach(row => {
      const subKey = colSubId >= 0 ? String(row[colSubId] || '').trim().toLowerCase() : '';
      const entityVal = String(row[colEntity] || '').trim();
      const groupVal = colGroup >= 0 ? String(row[colGroup] || '').trim() : '';

      if (!entityVal && !groupVal) return;

      const matchedActs = window.pmgTempSubprocesses.filter(s => {
        if (subKey) {
          return s.id.toLowerCase() === subKey || s.name.toLowerCase() === subKey;
        }
        return true;
      });

      matchedActs.forEach(sub => {
        if (entityVal) sub.entity = entityVal;
        if (groupVal) sub.userGroup = groupVal;
        stCount++;
      });
    });

    alert(`Parties prenantes associées via le fichier.`);
  }

  // Advance to Step 4
  document.getElementById('step-node-3').className = 'step-node completed';
  document.getElementById('step-node-4').className = 'step-node active';
  document.getElementById('pmg-step-panel-3').style.display = 'none';
  document.getElementById('pmg-step-panel-4').style.display = 'block';
  window.pmgActiveStep = 4;
  document.getElementById('pmgStepperProgress').style.width = '75%';

  if (window.pmgUseSingleFile) {
    window.pmgUploadedFiles['step3'] = { ...(window.pmgUploadedFiles['step1'] || window.pmgUploadedFiles['step2']) };
    document.getElementById('mappingSectionPmgStep3').style.display = 'block';
    window.populatePmgStepMappingDropdowns(3);
  }

  if (window.renderPmgDataLineageAudit) window.renderPmgDataLineageAudit();
};

window.validatePmgStep2 = window.validatePmgStep3Entities; // backward alias

window.onChangePmgStep3AssignMode = function() {
  const mode = document.querySelector('input[name="pmgStep3AssignMode"]:checked')?.value || 'excel';
  const excelContainer = document.getElementById('pmgStep3ExcelContainer');
  const manualContainer = document.getElementById('pmgStep3ManualContainer');
  if (excelContainer) excelContainer.style.display = mode === 'excel' ? 'block' : 'none';
  if (manualContainer) manualContainer.style.display = mode === 'manual' ? 'block' : 'none';

  if (mode === 'manual') {
    window.renderPmgStep3ManualTable();
  }
};

window.renderPmgStep3ManualTable = function() {
  const tbody = document.getElementById('pmgStep3ManualTableBody');
  if (!tbody) return;

  const allActivities = window.pmgTempSubprocesses || [];
  if (allActivities.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:15px; text-align:center; color:var(--text-tertiary);">Veuillez d\'abord charger les activités dans l\'étape 2.</td></tr>';
    return;
  }
  const activities = window.filterPmgActivitiesByDisplayLevel(allActivities);
  if (activities.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:15px; text-align:center; color:var(--text-tertiary);">Aucune activité dans la profondeur sélectionnée. Augmentez la limite de niveaux.</td></tr>';
    return;
  }

  // Populate dynamic types in filter
  const typeSelect = document.getElementById('pmgFilterStep4Type');
  if (typeSelect) {
    const currentVal = window.pmgColFilters.step4.type || 'all';
    const typeMap = new Map();
    activities.forEach(a => {
      const k = window.getPmgTypeKey(a.type || a.typeLabel);
      const l = a.typeLabel || a.type || 'Tâche';
      typeMap.set(k, { label: l, count: (typeMap.get(k)?.count || 0) + 1 });
    });
    let typeOpts = '<option value="all">Tous (' + activities.length + ')</option>';
    for (const [k, v] of typeMap.entries()) {
      typeOpts += '<option value="' + escAttr(k) + '" ' + (k === currentVal ? 'selected' : '') + '>' + escHtml(v.label) + ' (' + v.count + ')</option>';
    }
    typeSelect.innerHTML = typeOpts;
  }

  // Même prédicat + arborescence forest que l'étape 3
  const f = window.pmgColFilters.step4;
  const matchesStep4Filter = function(act) {
    if (f.act) {
      const name = (act.name || '').toLowerCase();
      const id = (act.id || '').toLowerCase();
      if (!name.includes(f.act) && !id.includes(f.act)) return false;
    }

    if (f.parent) {
      const root = (act.rootParentName || '').toLowerCase();
      if (!root.includes(f.parent)) return false;
    }

    if (f.type !== 'all') {
      const k = window.getPmgTypeKey(act.type || act.typeLabel);
      if (k !== f.type) return false;
    }

    const ins = act.inputs || [];
    const outs = act.outputs || [];

    if (f.inStatus === 'has' && ins.length === 0) return false;
    if (f.inStatus === 'none' && ins.length > 0) return false;
    if (f.inText && !ins.some(v => String(v).toLowerCase().includes(f.inText))) return false;

    if (f.outStatus === 'has' && outs.length === 0) return false;
    if (f.outStatus === 'none' && outs.length > 0) return false;
    if (f.outText && !outs.some(v => String(v).toLowerCase().includes(f.outText))) return false;

    return true;
  };

  const treeRows = window.flattenPmgForestForTable(activities, matchesStep4Filter);
  const matchedCount = treeRows.filter(r => r.isMatch).length;

  const countBadge = document.getElementById('pmgStep4FilterCount');
  if (countBadge) {
    countBadge.innerHTML = '🎯 <strong>' + matchedCount + '</strong> / ' + activities.length + ' activités affichées';
  }

  if (treeRows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:25px; text-align:center; color:var(--text-tertiary); font-style:italic;">Aucune activité ne correspond aux filtres variables. <button class="btn-ghost" style="margin-left:8px; font-size:11px;" onclick="resetPmgStep4Filters()">Réinitialiser</button></td></tr>';
    return;
  }

  const projectGroups4 = window.groupPmgTableRowsByProject(treeRows);
  const collapsedSet4 = (window.pmgTableCollapsedProjects && window.pmgTableCollapsedProjects[4]) || new Set();
  const hasExplicitParentFilter4 = Boolean(f && f.parent);

  let html = '';
  projectGroups4.forEach((group) => {
    const isCollapsed = !hasExplicitParentFilter4 && collapsedSet4.has(group.key);
    html += window.renderPmgTableProjectGroupRow(4, group, 5, isCollapsed);
    group.rows.forEach((row) => {
    const act = row.act;
    const origIdx = activities.findIndex(a => (a.uniqueId || a.id) === (act.uniqueId || act.id));
    const safeIdx = origIdx >= 0 ? origIdx : 0;
    const depth = row.depth || 0;
    const isContextOnly = !!row.isContextOnly;
    const inputsVal = (act.inputs || []).join(', ');
    const outputsVal = (act.outputs || []).join(', ');
    const typeColors = window.getPmgTypeBadgeColors
      ? window.getPmgTypeBadgeColors(act.type || act.typeLabel)
      : { color: '#64748b', background: '#64748b26', borderColor: '#64748b' };
    const rootParentName = act.rootParentName || '';
    const parentCell = rootParentName
      ? `<span class="pmg-step3-parent-cell" title="Processus père (niveau 1) : ${escAttr(rootParentName)}">🏛️ ${escHtml(rootParentName)}</span>`
      : '<span class="pmg-step3-empty" title="Aucun processus père détecté">Processus père inconnu</span>';

    const actKey = escAttr(act.uniqueId || act.id);
    const treeCard = window.buildPmgStepHierarchyCard(act, {
      depth,
      isContextOnly,
      safeIdx,
      showAppelle: true,
      showRootParent: false
    });

    html += `
      <tr class="pmg-step3-tree-row" data-context="${isContextOnly ? '1' : '0'}" data-depth="${depth}" data-root-parent="${escAttr(act.rootParentId || '')}" data-proj-group="${escAttr(group.key)}"${isCollapsed ? ' style="display:none;"' : ''}>
        <td class="pmg-step3-tree-cell">${treeCard}</td>
        <td class="pmg-step3-type-cell">
          <span class="pmg-step3-type-pill" style="background:${typeColors.background}; color:${typeColors.color}; border-color:${typeColors.borderColor};">
            ${escHtml(act.typeLabel || act.type)}
          </span>
        </td>
        <td class="pmg-step3-meta-cell">${parentCell}</td>
        <td class="pmg-step3-field-cell">
          ${window.pmgEditableField(
            `<input type="text" id="pmgInputsInput_${safeIdx}" class="pmg-step3-field-input" value="${escAttr(inputsVal)}" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'inputs', this.value)">`,
            `<button type="button" class="pmg-edit-toggle pmg-io-view-btn" onclick="event.preventDefault(); event.stopPropagation(); openPmgIoJsonModal('${actKey}', 'inputs');" title="Afficher les inputs mapping en JSON" aria-label="Afficher les inputs mapping en JSON">👁️</button>`
          )}
        </td>
        <td class="pmg-step3-field-cell">
          ${window.pmgEditableField(
            `<input type="text" id="pmgOutputsInput_${safeIdx}" class="pmg-step3-field-input" value="${escAttr(outputsVal)}" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'outputs', this.value)">`,
            `<button type="button" class="pmg-edit-toggle pmg-io-view-btn" onclick="event.preventDefault(); event.stopPropagation(); openPmgIoJsonModal('${actKey}', 'outputs');" title="Afficher les outputs mapping en JSON" aria-label="Afficher les outputs mapping en JSON">👁️</button>`
          )}
        </td>
      </tr>
    `;
    });
  });

  tbody.innerHTML = html;
};

window.validatePmgStep4Variables = function() {
  const mode = document.querySelector('input[name="pmgStep3AssignMode"]:checked')?.value || 'excel';

  if (mode === 'manual') {
    const activities = window.pmgTempSubprocesses || [];
    let updatedCount = 0;

    activities.forEach((act, idx) => {
      const inText = (document.getElementById(`pmgInputsInput_${idx}`)?.value || '').trim();
      const outText = (document.getElementById(`pmgOutputsInput_${idx}`)?.value || '').trim();

      act.inputs = inText ? window.splitPmgVarList(inText) : [];
      act.outputs = outText ? window.splitPmgVarList(outText) : [];
      if (act.inputs.length > 0 || act.outputs.length > 0) updatedCount++;
    });

    alert(`Variables enregistrées pour les activités (${updatedCount} renseignées).`);
  } else {
    const fileData = window.pmgUploadedFiles['step3'] || window.pmgUploadedFiles['step1'];
    if (!fileData) {
      alert("Veuillez charger un fichier pour l'étape 4 ou utiliser la saisie manuelle.");
      return;
    }

    const style = document.getElementById('pmgVarMappingStyle')?.value || 'separate';
    let importedCount = 0;

    if (style === 'separate') {
      const colSubId = parseInt(document.getElementById('colPmgVarSubIdSep')?.value, 10);
      const colIn = parseInt(document.getElementById('colPmgVarInputs')?.value, 10);
      const colOut = parseInt(document.getElementById('colPmgVarOutputs')?.value, 10);
      const sep = document.getElementById('pmgVarSeparator')?.value || ',';

      fileData.raw.forEach(row => {
        const subKey = colSubId >= 0 ? String(row[colSubId] || '').trim().toLowerCase() : '';
        const matchedSubs = window.pmgTempSubprocesses.filter(s => {
          if (!subKey) return true;
          return s.id.toLowerCase() === subKey || s.name.toLowerCase() === subKey;
        });

        if (matchedSubs.length === 0) return;

        matchedSubs.forEach(sub => {
          if (colIn >= 0) {
            const inText = String(row[colIn] || '');
            const inVars = inText.split(sep).map(v => v.trim()).filter(v => v);
            inVars.forEach(v => {
              if (!sub.inputs.includes(v)) {
                sub.inputs.push(v);
                importedCount++;
              }
            });
          }

          if (colOut >= 0) {
            const outText = String(row[colOut] || '');
            const outVars = outText.split(sep).map(v => v.trim()).filter(v => v);
            outVars.forEach(v => {
              if (!sub.outputs.includes(v)) {
                sub.outputs.push(v);
                importedCount++;
              }
            });
          }
        });
      });
    }

    alert(`Variables associées via le fichier.`);
  }

  if (typeof window.renderPmgStep4Kpis === 'function') {
    window.renderPmgStep4Kpis();
  }

  // Advance to Step 5
  document.getElementById('step-node-4').className = 'step-node completed';
  document.getElementById('step-node-5').className = 'step-node active';
  document.getElementById('pmg-step-panel-4').style.display = 'none';
  document.getElementById('pmg-step-panel-5').style.display = 'block';
  window.pmgActiveStep = 5;
  document.getElementById('pmgStepperProgress').style.width = '100%';

  if (window.pmgUseSingleFile) {
    window.pmgUploadedFiles['step4'] = { ...(window.pmgUploadedFiles['step1'] || window.pmgUploadedFiles['step3']) };
    document.getElementById('mappingSectionPmgStep4').style.display = 'block';
    window.populatePmgStepMappingDropdowns(4);
  }

  // Pre-populate Step 5 manual table
  window.renderPmgStep4ManualTable();
};

window.validatePmgStep3 = window.validatePmgStep4Variables; // backward alias

window.onChangePmgStep4AssignMode = function() {
  const mode = document.querySelector('input[name="pmgStep4AssignMode"]:checked')?.value || 'excel';
  const excelContainer = document.getElementById('pmgStep4ExcelContainer');
  const manualContainer = document.getElementById('pmgStep4ManualContainer');
  if (excelContainer) excelContainer.style.display = mode === 'excel' ? 'block' : 'none';
  if (manualContainer) manualContainer.style.display = mode === 'manual' ? 'block' : 'none';

  if (mode === 'manual') {
    window.renderPmgStep4ManualTable();
  }
};

window.renderPmgStep4ManualTable = function() {
  const tbody = document.getElementById('pmgStep4ManualTableBody');
  if (!tbody) return;

  const allActivities = window.pmgTempSubprocesses || [];
  if (allActivities.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:15px; text-align:center; color:var(--text-tertiary);">Veuillez d\'abord valider les activités dans l\'étape 2.</td></tr>';
    return;
  }
  const activities = window.filterPmgActivitiesByDisplayLevel(allActivities);
  if (activities.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:15px; text-align:center; color:var(--text-tertiary);">Aucune activité dans la profondeur sélectionnée. Augmentez la limite de niveaux.</td></tr>';
    return;
  }

  const modes = window.pmgRealizationModes || ['SP0', 'Call Activity', 'Manuelle', 'Automatique'];

  // Populate mode filter dropdown
  const modeSelectFilter = document.getElementById('pmgFilterStep5Mode');
  if (modeSelectFilter) {
    const currentVal = window.pmgColFilters.step5.mode || 'all';
    let modeOpts = '<option value="all">Tous (' + activities.length + ')</option>';
    modes.forEach(m => {
      const cnt = activities.filter(a => (a.realizationMode || '').toLowerCase() === m.toLowerCase()).length;
      modeOpts += '<option value="' + escAttr(m) + '" ' + (m.toLowerCase() === currentVal.toLowerCase() ? 'selected' : '') + '>' + escHtml(m) + ' (' + cnt + ')</option>';
    });
    modeSelectFilter.innerHTML = modeOpts;
  }

  // Même prédicat + arborescence forest que l'étape 3
  const f = window.pmgColFilters.step5;
  const matchesStep5Filter = function(act) {
    if (f.act) {
      const name = (act.name || '').toLowerCase();
      const id = (act.id || '').toLowerCase();
      if (!name.includes(f.act) && !id.includes(f.act)) return false;
    }

    if (f.parent) {
      const root = (act.rootParentName || '').toLowerCase();
      if (!root.includes(f.parent)) return false;
    }

    if (f.mode !== 'all') {
      const curMode = (act.realizationMode || '').toLowerCase();
      if (curMode !== f.mode.toLowerCase()) return false;
    }

    if (f.caseCount) {
      const gwLen = Array.isArray(act.gatewayConditions) ? act.gatewayConditions.length : 0;
      const hasText = Boolean((act.applicableCase || '').trim());
      if (f.caseCount === 'with') {
        if (gwLen === 0 && !hasText) return false;
      } else if (f.caseCount === 'none') {
        if (gwLen > 0 || hasText) return false;
      } else {
        const expected = parseInt(f.caseCount, 10);
        if (!isNaN(expected) && gwLen !== expected) return false;
      }
    } else if (f.case) {
      const c = (act.applicableCase || '').toLowerCase();
      if (!c.includes(f.case)) return false;
    }

    if (f.comment) {
      const c = (act.comment || '').toLowerCase();
      if (f.comment === '__no_doc__') {
        if (c.trim().length > 0) return false;
      } else {
        if (!c.includes(f.comment)) return false;
      }
    }

    return true;
  };

  const treeRows = window.flattenPmgForestForTable(activities, matchesStep5Filter);
  const matchedCount = treeRows.filter(r => r.isMatch).length;

  const countBadge = document.getElementById('pmgStep5FilterCount');
  if (countBadge) {
    countBadge.innerHTML = '🎯 <strong>' + matchedCount + '</strong> / ' + activities.length + ' activités affichées';
  }

  if (treeRows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="padding:25px; text-align:center; color:var(--text-tertiary); font-style:italic;">Aucune activité ne correspond aux filtres. <button class="btn-ghost" style="margin-left:8px; font-size:11px;" onclick="resetPmgStep5Filters()">Réinitialiser</button></td></tr>';
    return;
  }

  const projectGroups5 = window.groupPmgTableRowsByProject(treeRows);
  const collapsedSet5 = (window.pmgTableCollapsedProjects && window.pmgTableCollapsedProjects[5]) || new Set();
  const hasExplicitParentFilter5 = Boolean(f && f.parent);

  let html = '';
  projectGroups5.forEach((group) => {
    const isCollapsed = !hasExplicitParentFilter5 && collapsedSet5.has(group.key);
    html += window.renderPmgTableProjectGroupRow(5, group, 5, isCollapsed);
    group.rows.forEach((row) => {
    const act = row.act;
    const origIdx = activities.findIndex(a => (a.uniqueId || a.id) === (act.uniqueId || act.id));
    const safeIdx = origIdx >= 0 ? origIdx : 0;
    const depth = row.depth || 0;
    const isContextOnly = !!row.isContextOnly;
    const typeKey = window.getPmgTypeKey ? window.getPmgTypeKey(act.type || act.typeLabel) : '';
    const isUserTask = typeKey === 'usertask' || typeKey === 'manualtask';
    const isSub = typeKey === 'callactivity' || typeKey === 'subprocess'
      || (act.type || '').toLowerCase().includes('sous-processus')
      || (act.type || '').toLowerCase().includes('call');
    // User / Manual Task → Manuelle (corrige l'ancien défaut erroné SP0)
    let defaultMode = act.realizationMode || '';
    if (isUserTask && (!defaultMode || defaultMode.toLowerCase() === 'sp0')) {
      defaultMode = 'Manuelle';
      act.realizationMode = 'Manuelle';
    } else if (!defaultMode) {
      defaultMode = isSub ? 'Call Activity' : 'Manuelle';
      act.realizationMode = defaultMode;
    }
    const gwConds = Array.isArray(act.gatewayConditions) ? act.gatewayConditions : [];
    const caseVal = act.applicableCase || window.buildPmgApplicableCaseLabel(gwConds, act.precedingActivityNames || act.precedingActivityName) || '';
    if (!act.applicableCase && caseVal) act.applicableCase = caseVal;
    const commentVal = act.comment || '';
    const rootParentName = act.rootParentName || '';
    const parentCell = rootParentName
      ? `<span class="pmg-step3-parent-cell" title="Processus père (niveau 1) : ${escAttr(rootParentName)}">🏛️ ${escHtml(rootParentName)}</span>`
      : '<span class="pmg-step3-empty" title="Aucun processus père détecté">Processus père inconnu</span>';
    const gwCount = gwConds.length;
    const caseHint = gwCount > 1
      ? `<span class="pmg-gateway-cond-hint" title="${escAttr(caseVal)}">${gwCount} conditions enchaînées</span>`
      : (gwCount === 1 ? '<span class="pmg-gateway-cond-hint">1 condition enchaînée</span>' : '');

    let optionsHtml = '';
    modes.forEach(m => {
      const selected = m.toLowerCase() === defaultMode.toLowerCase() ? 'selected' : '';
      optionsHtml += '<option value="' + escAttr(m) + '" ' + selected + '>' + escHtml(m) + '</option>';
    });

    const actKey = escAttr(act.uniqueId || act.id);
    const treeCard = window.buildPmgStepHierarchyCard(act, {
      depth,
      isContextOnly,
      safeIdx,
      showAppelle: true,
      showRootParent: false
    });

    html += `
      <tr class="pmg-step3-tree-row" data-context="${isContextOnly ? '1' : '0'}" data-depth="${depth}" data-root-parent="${escAttr(act.rootParentId || '')}" data-proj-group="${escAttr(group.key)}"${isCollapsed ? ' style="display:none;"' : ''}>
        <td class="pmg-step3-tree-cell">${treeCard}</td>
        <td class="pmg-step3-meta-cell">${parentCell}</td>
        <td class="pmg-step3-field-cell" style="vertical-align:middle;">
          ${window.pmgEditableField(`<select id="pmgModeSelect_${safeIdx}" class="pmg-mode-select" disabled onblur="lockPmgEditableField(this)" onchange="syncPmgStepActivityField('${actKey}', 'realizationMode', this.value)">${optionsHtml}</select>`)}
        </td>
        <td class="pmg-step3-field-cell" style="vertical-align:middle;">
          <div class="pmg-step5-case-wrap">
            ${window.pmgEditableField(
              `<textarea id="pmgCaseInput_${safeIdx}" class="pmg-step5-input pmg-step5-case-input" rows="${Math.min(Math.max(gwCount, 1), 4)}" title="${escAttr(caseVal)}" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'applicableCase', this.value)">${escHtml(caseVal)}</textarea>`,
              `<button type="button" class="pmg-edit-toggle pmg-io-view-btn" onclick="event.preventDefault(); event.stopPropagation(); openPmgApplicableCaseModal('${actKey}');" title="Afficher la condition complète" aria-label="Afficher la condition complète">👁️</button>`
            )}
            ${caseHint}
          </div>
        </td>
        <td class="pmg-step3-field-cell" style="vertical-align:middle;">
          ${window.pmgEditableField(`<input type="text" id="pmgCommentInput_${safeIdx}" class="pmg-step5-input" value="${escAttr(commentVal)}" readonly onblur="lockPmgEditableField(this)" oninput="syncPmgStepActivityField('${actKey}', 'comment', this.value)">`)}
        </td>
      </tr>
    `;
    });
  });

  tbody.innerHTML = html;
};

window.applyDefaultModeToAllPmg = function() {
  const modes = window.pmgRealizationModes || ['SP0', 'Call Activity', 'Manuelle', 'Automatique'];
  const choice = prompt(`Saisissez le Mode de Réalisation par défaut à appliquer :\nOptions : ${modes.join(', ')}`, modes[0]);
  if (!choice) return;

  const activities = window.pmgTempSubprocesses || [];
  activities.forEach((act, idx) => {
    const sel = document.getElementById(`pmgModeSelect_${idx}`);
    if (sel) sel.value = choice;
  });
};

window.validatePmgStep5AndFinish = function() {
  const activities = window.pmgTempSubprocesses || [];
  
  // Collect data directly from DOM step inputs if present
  activities.forEach((act, idx) => {
    // Step 3 (Entities & Groups)
    const entityInput = document.getElementById(`pmgEntityInput_${idx}`);
    if (entityInput) act.entity = entityInput.value.trim() || 'Non défini';
    
    const groupInput = document.getElementById(`pmgGroupInput_${idx}`);
    if (groupInput) {
      act.userGroup = window.normalizePmgEditableValue
        ? window.normalizePmgEditableValue('userGroup', groupInput.value)
        : groupInput.value.trim().replace(/^—?\s*N\/A$/i, '');
    }

    // Step 4 (Inputs & Outputs)
    const inInput = document.getElementById(`pmgInputsInput_${idx}`);
    if (inInput) {
      const val = inInput.value.trim();
      act.inputs = val ? window.splitPmgVarList(val) : [];
    }

    const outInput = document.getElementById(`pmgOutputsInput_${idx}`);
    if (outInput) {
      const val = outInput.value.trim();
      act.outputs = val ? window.splitPmgVarList(val) : [];
    }

    // Step 5 (Realization Mode, Cases, Comments)
    const modeSel = document.getElementById(`pmgModeSelect_${idx}`);
    if (modeSel) act.realizationMode = modeSel.value.trim();

    const caseIn = document.getElementById(`pmgCaseInput_${idx}`);
    if (caseIn) act.applicableCase = caseIn.value.trim();

    const commIn = document.getElementById(`pmgCommentInput_${idx}`);
    if (commIn) act.comment = commIn.value.trim();
  });

  // Build final window.pmgActivities
  window.pmgActivities = activities.map(sub => {
    const isSub = (sub.type || '').toLowerCase().includes('sous-processus') || (sub.type || '').toLowerCase().includes('call');
    return {
      id: sub.id,
      name: sub.name,
      type: isSub ? 'callactivity' : (sub.type || 'userTask'),
      typeLabel: sub.typeLabel || sub.type || (isSub ? 'Call Activity' : 'User Task'),
      entity: sub.entity || 'Non défini',
      userGroup: sub.userGroup || '',
      inputs: sub.inputs || [],
      outputs: sub.outputs || [],
      applicableCase: sub.applicableCase || '',
      comment: sub.comment || '',
      realizationMode: sub.realizationMode || (isSub ? 'Call Activity' : 'Manuelle'),
      parentId: sub.parentId || '',
      level: sub.level || 1,
      parentProcessId: sub.parentProcessId || '',
      parentProcessName: sub.parentProcessName || ''
    };
  });

  const name = document.getElementById('pmgProcessNameStep')?.value || document.getElementById('pmgProcessName')?.value || 'Processus Principal';
  const id = document.getElementById('pmgProcessIdStep')?.value || document.getElementById('pmgProcessId')?.value || 'process-principal';
  const owner = document.getElementById('pmgProcessOwnerStep')?.value || document.getElementById('pmgProcessOwner')?.value || 'Direction Métier';
  const exporter = document.getElementById('pmgExporterStep')?.value || document.getElementById('pmgExporter')?.value || 'Équipe PMG / Modélisateur';
  const version = document.getElementById('pmgProcessVersionStep')?.value || document.getElementById('pmgProcessVersion')?.value || 'v1.0.0';
  const desc = document.getElementById('pmgProcessDescStep')?.value || document.getElementById('pmgProcessDesc')?.value || 'Cartographie d\'activités PMG.';

  window.pmgProcessDetails = {
    id: id,
    name: name,
    isExecutable: 'false',
    exporter: exporter,
    exporterVersion: '1.0.0',
    version: version,
    owner: owner,
    desc: desc
  };

  window.savePmgStateToLocalStorage();
  window.analyzePmg();
};

window.validatePmgStep4AndFinish = window.validatePmgStep5AndFinish; // backward alias

// =========================================================================
// ONE-SHOT BPMN BATCH IMPORT & MULTI-PROCESS HIERARCHY RESOLUTION ENGINE
// =========================================================================

/** Normalise <zeebe:versionTag value="version 17.2.0" /> → "v17.2.0". */
window.normalizePmgZeebeVersionTag = function(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const withoutPrefix = s.replace(/^version\s+/i, '').trim();
  if (!withoutPrefix) return '';
  return /^v/i.test(withoutPrefix) ? withoutPrefix : `v${withoutPrefix}`;
};

/** Extrait zeebe:versionTag depuis un élément <process> (niveau process uniquement). */
window.extractPmgProcessVersionTag = function(procEl) {
  if (!procEl) return '';

  const local = (el) => (el.localName || el.nodeName || '').replace(/^.*:/, '').toLowerCase();

  // process > extensionElements > versionTag (enfants directs uniquement)
  const children = procEl.children || procEl.childNodes || [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (!child || child.nodeType !== 1) continue;
    if (local(child) !== 'extensionelements') continue;
    const extKids = child.children || child.childNodes || [];
    for (let j = 0; j < extKids.length; j++) {
      const tag = extKids[j];
      if (!tag || tag.nodeType !== 1) continue;
      if (local(tag) !== 'versiontag') continue;
      const raw = (tag.getAttribute('value') || tag.textContent || '').trim();
      return window.normalizePmgZeebeVersionTag(raw);
    }
  }

  // Fallback querySelector
  if (procEl.querySelector) {
    const q = procEl.querySelector(
      ':scope > extensionElements > versionTag, :scope > extensionElements > zeebe\\:versionTag, :scope > bpmn\\:extensionElements > zeebe\\:versionTag'
    );
    if (q) {
      return window.normalizePmgZeebeVersionTag((q.getAttribute('value') || q.textContent || '').trim());
    }
  }
  return '';
};

window.handlePmgOneShotBpmnFiles = function(files, options = {}) {
  if (!files || files.length === 0) return;
  const hasExistingRealFiles = Array.isArray(window.pmgCurrentFileEntries)
    && window.pmgCurrentFileEntries.length > 0
    && !window.pmgIsDemoBatch;
  const appendMode = (options && typeof options.append === 'boolean')
    ? options.append
    : hasExistingRealFiles;

  const fileList = Array.from(files);
  const validFiles = fileList.filter(f => {
    if (window.validateFileSize && !window.validateFileSize(f)) return false;
    const n = f.name.toLowerCase();
    return n.endsWith('.bpmn') || n.endsWith('.xml');
  });

  if (validFiles.length === 0) {
    alert("Veuillez importer des fichiers BPMN valides (.bpmn ou .xml).");
    return;
  }

  const uploadTitle = document.getElementById('uploadTitlePmgOneShot');
  const uploadSub = document.getElementById('uploadSubPmgOneShot');
  if (uploadTitle) {
    uploadTitle.textContent = appendMode
      ? `Ajout de ${validFiles.length} fichier(s) BPMN au lot multi-projets...`
      : `Chargement & Analyse de ${validFiles.length} fichier(s) BPMN...`;
  }
  if (uploadSub) uploadSub.textContent = `Traitement des dépendances et extraction multi-projets en cours...`;

  const filePromises = validFiles.map(file => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => resolve({ fileName: file.name, content: e.target.result });
      reader.onerror = err => reject(err);
      reader.readAsText(file);
    });
  });

  Promise.all(filePromises)
    .then(newEntries => {
      let mergedEntries = newEntries;
      if (appendMode && Array.isArray(window.pmgCurrentFileEntries) && window.pmgCurrentFileEntries.length > 0) {
        const byName = new Map();
        window.pmgCurrentFileEntries.forEach(entry => {
          const key = entry.fileName || entry.name || '';
          if (key) byName.set(key, { ...entry, fileName: key });
        });
        newEntries.forEach(entry => {
          const key = entry.fileName || entry.name || '';
          if (key) byName.set(key, { ...entry, fileName: key });
        });
        mergedEntries = Array.from(byName.values());
      }

      window.pmgCurrentFileEntries = mergedEntries;
      window.pmgIsDemoBatch = false;
      window.pmgExplicitParents = null;
      const batchResult = window.parseBpmnBatchForPmg(mergedEntries);
      window.populatePmgAllStepsFromBpmnBatch(batchResult);
      if (uploadTitle) {
        uploadTitle.textContent = batchResult.rootProcesses.length > 1
          ? `✅ Multi-Projets BPMN : ${batchResult.rootProcesses.length} projets (${mergedEntries.length} fichiers) importés !`
          : `✅ ${mergedEntries.length} fichier(s) BPMN importé(s) avec succès !`;
      }
      const rootNames = batchResult.rootProcesses.map((r, i) => `P${i + 1}: ${r.name}`).join(', ');
      if (uploadSub) {
        uploadSub.textContent = `${batchResult.rootProcesses.length} processus parent(s) racine(s) (${rootNames}) — ${batchResult.structuredActivities.length} activités extraites`;
      }
    })
    .catch(err => {
      console.error("Erreur lors de l'import BPMN One-Shot :", err);
      alert("Erreur lors de l'analyse des fichiers BPMN : " + (err.message || err));
      if (uploadTitle) uploadTitle.textContent = "Glissez-déposez ici vos fichiers BPMN (Parent + Sous-processus)";
    });
};

window.triggerPmgAddProjectFiles = function() {
  let input = document.getElementById('fileInputPmgAddProject');
  if (!input) {
    input = document.createElement('input');
    input.type = 'file';
    input.id = 'fileInputPmgAddProject';
    input.accept = '.bpmn,.xml';
    input.multiple = true;
    input.style.display = 'none';
    input.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        window.handlePmgOneShotBpmnFiles(e.target.files, { append: true });
      }
      input.value = '';
    });
    document.body.appendChild(input);
  }
  input.value = '';
  input.click();
};

window.getPmgProjectScopedActivities = function() {
  const acts = window.pmgTempSubprocesses || window.pmgActivities || [];
  const sel = window.pmgSelectedProjectId || window.pmgParentFilter || 'all';
  if (!sel || sel === 'all' || sel === 'shared_only') return acts;
  return acts.filter(a => a && a.rootParentId === sel);
};

window.formatPmgExporterLabel = function(exporter, exporterVersion) {
  const exp = String(exporter || '').trim();
  const ver = String(exporterVersion || '').trim();
  if (!exp) return '';
  // Ne conserver la version que si c'est un numéro de version lisible (ex: 5.44.0, v1.2.3),
  // et masquer les hashes techniques de commit (ex: e787c33, 61bf0ec) de Camunda Web Modeler
  const isReadableVersion = /^v?\d+(?:\.\d+)+(?:[-._][0-9A-Za-z]+)*$/i.test(ver);
  return isReadableVersion ? `${exp} ${ver}` : exp;
};

window.aggregatePmgMultiProjectField = function(roots, valueExtractor, options = {}) {
  const list = Array.isArray(roots) ? roots : [];
  if (!list.length) return '';
  const entries = list.map((r, i) => ({
    idx: i,
    tag: `P${i + 1}`,
    name: (r && (r.name || r.id)) || `P${i + 1}`,
    val: String(valueExtractor(r, i) || '').trim()
  }));
  const present = entries.filter(e => e.val.length > 0);
  if (!present.length) return '';

  const groups = [];
  const byKey = new Map();
  present.forEach(e => {
    const k = e.val.toLowerCase();
    if (!byKey.has(k)) {
      const grp = { val: e.val, items: [e] };
      byKey.set(k, grp);
      groups.push(grp);
    } else {
      byKey.get(k).items.push(e);
    }
  });

  // Si tous les projets ont exactement la même valeur, n'en afficher qu'une seule
  if (present.length === list.length && groups.length === 1) {
    return groups[0].val;
  }

  // Si un seul projet sur N possède une valeur et qu'on demande de préciser son nom
  if (options.includeProjectNameWhenSingle && present.length === 1) {
    return `${present[0].tag} (${present[0].name}): ${present[0].val}`;
  }

  return groups
    .map(g => `${g.items.map(it => it.tag).join(', ')}: ${g.val}`)
    .join(' | ');
};

window.buildPmgMetadataForScope = function(batch, scopeId, scopedActs) {
  const roots = (batch && batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch && batch.rootProcess ? [batch.rootProcess] : []);
  const isAll = !scopeId || scopeId === 'all';
  const selectedRoot = isAll ? null : (roots.find(r => r && r.id === scopeId) || null);
  const acts = Array.isArray(scopedActs)
    ? scopedActs
    : (typeof window.getPmgProjectScopedActivities === 'function' ? window.getPmgProjectScopedActivities() : []);

  const joinUnique = (vals, sep = ' | ') => {
    const seen = new Set();
    const out = [];
    (vals || []).forEach(v => {
      const s = String(v || '').trim();
      if (!s) return;
      const k = s.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(s);
    });
    return out.join(sep);
  };

  if (isAll && roots.length > 1) {
    const perProjectCounts = new Map();
    acts.forEach(a => {
      if (a && a.rootParentId) {
        perProjectCounts.set(a.rootParentId, (perProjectCounts.get(a.rootParentId) || 0) + 1);
      }
    });

    const parentNamesTitle = roots.map((r, i) => `P${i + 1}: ${r.name || r.id || 'Projet'}`).join(' & ');
    const allIds = joinUnique(roots.map(r => r.id), ' | ');
    const allExporters = window.aggregatePmgMultiProjectField(
      roots,
      r => window.formatPmgExporterLabel(r.exporter, r.exporterVersion)
    );
    const allVersions = window.aggregatePmgMultiProjectField(
      roots,
      r => r.versionTag || '',
      { includeProjectNameWhenSingle: true }
    );
    const allPlatforms = window.aggregatePmgMultiProjectField(
      roots,
      r => r.platformVersion || [r.executionPlatform, r.executionPlatformVersion].filter(Boolean).join(' ').trim()
    );
    const savedOwners = roots.map(r => (window.pmgProjectMetadataById && window.pmgProjectMetadataById[r.id]?.owner) || '');
    const savedFilles = roots.map(r => (window.pmgProjectMetadataById && window.pmgProjectMetadataById[r.id]?.defaultFille) || '');
    const breakdown = roots
      .map((r, i) => `P${i + 1}: ${r.name || r.id} (${perProjectCounts.get(r.id) || 0} act.)`)
      .join(' · ');

    return {
      id: allIds,
      name: parentNamesTitle || 'Processus Multi-Projets',
      owner: joinUnique(savedOwners, ' | '),
      exporter: allExporters,
      version: allVersions,
      platformVersion: allPlatforms,
      badges: `Multi-Projets (${roots.length}) : ${roots.map((_, i) => `P${i + 1}`).join(' / ')}`,
      defaultFille: joinUnique(savedFilles, ' | '),
      desc: `Cartographie globale multi-projets (${roots.length} projets, ${acts.length} activités au total) : ${breakdown}.`
    };
  }

  const singleRoot = selectedRoot || roots[0] || {};
  return {
    id: singleRoot.id || '',
    name: singleRoot.name || '',
    owner: '',
    exporter: window.formatPmgExporterLabel(singleRoot.exporter, singleRoot.exporterVersion),
    version: singleRoot.versionTag || '',
    platformVersion: singleRoot.platformVersion || [singleRoot.executionPlatform, singleRoot.executionPlatformVersion].filter(Boolean).join(' ').trim(),
    badges: 'CDD / CPE / SGP / SP0',
    defaultFille: '',
    desc: singleRoot.description || `Cartographie du projet ${singleRoot.name || ''} (${acts.length} activités).`
  };
};

window.selectPmgProject = function(rootProcId, targetStep = 1, shouldScroll = true) {
  const batch = window.pmgBatchResult;
  if (!batch) return;

  const isAll = !rootProcId || rootProcId === 'all';
  const roots = batch.rootProcesses || (batch.rootProcess ? [batch.rootProcess] : []);
  const selectedRoot = isAll ? null : roots.find(r => r && r.id === rootProcId);
  if (!isAll && !selectedRoot) return;

  window.pmgSelectedProjectId = isAll ? 'all' : selectedRoot.id;

  // 1. Mettre à jour l'étape 1 (Métadonnées du Processus) selon la portée (globale ou projet sélectionné)
  const acts = window.pmgTempSubprocesses || window.pmgActivities || [];
  const scopedActs = isAll ? acts : acts.filter(a => a && a.rootParentId === selectedRoot.id);
  const defaultMeta = window.buildPmgMetadataForScope(batch, window.pmgSelectedProjectId, scopedActs);

  const savedMeta = (window.pmgProjectMetadataById && window.pmgProjectMetadataById[window.pmgSelectedProjectId]) || null;
  const meta = savedMeta ? { ...defaultMeta, ...savedMeta } : defaultMeta;

  if (document.getElementById('pmgProcessNameStep')) document.getElementById('pmgProcessNameStep').value = meta.name || '';
  if (document.getElementById('pmgProcessIdStep')) document.getElementById('pmgProcessIdStep').value = meta.id || '';
  if (document.getElementById('pmgProcessOwnerStep')) document.getElementById('pmgProcessOwnerStep').value = meta.owner || '';
  if (document.getElementById('pmgExporterStep')) document.getElementById('pmgExporterStep').value = meta.exporter || '';
  if (document.getElementById('pmgProcessVersionStep')) document.getElementById('pmgProcessVersionStep').value = meta.version || '';
  if (document.getElementById('pmgPlatformVersionStep')) document.getElementById('pmgPlatformVersionStep').value = meta.platformVersion || '';
  if (document.getElementById('pmgProjectBadgesStep')) document.getElementById('pmgProjectBadgesStep').value = meta.badges || '';
  if (document.getElementById('pmgDefaultProcessFilleStep')) document.getElementById('pmgDefaultProcessFilleStep').value = meta.defaultFille || '';
  if (document.getElementById('pmgProcessDescStep')) document.getElementById('pmgProcessDescStep').value = meta.desc || '';
  if (typeof window.syncPmgStep1Metadata === 'function') window.syncPmgStep1Metadata();

  // 2. Filtrer l'étape 2 (Arborescence + Camunda BPMN) sur ce projet
  if (typeof window.setPmgParentFilter === 'function') {
    window.setPmgParentFilter(isAll ? 'all' : selectedRoot.id);
  }

  // 3. Filtrer les étapes 3, 4 et 5 sur ce projet via leur filtre Processus père
  const parentNameVal = isAll ? '' : (selectedRoot.name || '');
  const parentNameLower = parentNameVal.trim().toLowerCase();
  [
    { inputId: 'pmgFilterStep3Parent', key: 'step3' },
    { inputId: 'pmgFilterStep4Parent', key: 'step4' },
    { inputId: 'pmgFilterStep5Parent', key: 'step5' }
  ].forEach(({ inputId, key }) => {
    const inp = document.getElementById(inputId);
    if (inp) {
      inp.value = parentNameVal;
      inp.classList.toggle('has-filter', Boolean(parentNameLower));
    }
    if (window.pmgColFilters && window.pmgColFilters[key]) {
      window.pmgColFilters[key].parent = parentNameLower;
    }
  });

  if (typeof window.renderPmgStep2ManualTable === 'function') window.renderPmgStep2ManualTable();
  if (typeof window.renderPmgStep3ManualTable === 'function') window.renderPmgStep3ManualTable();
  if (typeof window.renderPmgStep4ManualTable === 'function') window.renderPmgStep4ManualTable();

  // 4. Rafraîchir les KPIs des 5 étapes
  if (typeof window.renderPmgStep1Kpis === 'function') window.renderPmgStep1Kpis();
  if (typeof window.renderPmgStep2Kpis === 'function') window.renderPmgStep2Kpis();
  if (typeof window.renderPmgStep3Kpis === 'function') window.renderPmgStep3Kpis();
  if (typeof window.renderPmgStep4Kpis === 'function') window.renderPmgStep4Kpis();
  if (typeof window.renderPmgStep5Kpis === 'function') window.renderPmgStep5Kpis();


  // 5. Mettre en surbrillance la carte projet sélectionnée
  if (typeof window.renderPmgBatchSummary === 'function') {
    window.renderPmgBatchSummary(batch);
  }

  // 6. Revenir à l'étape cible (par défaut étape 1 : 1. Métadonnées du Processus)
  if (typeof window.pmgStepGoBack === 'function') {
    window.pmgStepGoBack(targetStep);
  }
  if (shouldScroll) {
    const wizardEl = document.getElementById('pmg-wizard-container');
    if (wizardEl && typeof wizardEl.scrollIntoView === 'function') {
      try { wizardEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
    }
  }
};

window.focusPmgProject = function(rootProcId) {
  // Préparer la vue Camunda exclusive avant les effets de bord de selectPmgProject
  // (évite la course companion load vs camunda-only load → erreur .get() null)
  window.pmgUiViewMode = 'camunda';
  window.pmgCamundaSelectedProject = rootProcId || null;
  window.pmgCamundaSelectedFile = null;
  window._pmgOpeningCamundaFromSummary = true;
  window._pmgCamundaSuppressSelectChange = true;

  // shouldScroll=false : on scrolle vers Camunda, pas vers le haut du wizard / synthèse
  if (typeof window.selectPmgProject === 'function') {
    window.selectPmgProject(rootProcId, 2, false);
  } else if (typeof window.pmgStepGoBack === 'function') {
    window.pmgStepGoBack(2);
  }

  // Laisser le panneau étape 2 s'afficher, puis ouvrir Camunda et scroller dessus
  setTimeout(() => {
    window._pmgCamundaSuppressSelectChange = false;
    if (typeof window.setPmgCamundaView === 'function') {
      window.setPmgCamundaView();
    }
    // _pmgOpeningCamundaFromSummary est levé dans setPmgCamundaView juste avant le load

    setTimeout(() => {
      const target = document.getElementById('pmgCamundaZoomBar')
        || document.getElementById('pmgCamundaViewerContainer')
        || document.getElementById('btnOrderCamunda');
      if (target && typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
      }
    }, 180);
  }, 80);
};

window.togglePmgSummaryProjectMenu = function() {
  const menu = document.getElementById('pmgSummaryProjectMenu');
  const btn = document.getElementById('pmgSummaryProjectSelect');
  if (!menu) return;
  const willOpen = menu.hasAttribute('hidden');
  if (willOpen) {
    menu.removeAttribute('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'true');
  } else {
    menu.setAttribute('hidden', '');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
};

window.closePmgSummaryProjectMenu = function() {
  const menu = document.getElementById('pmgSummaryProjectMenu');
  const btn = document.getElementById('pmgSummaryProjectSelect');
  if (menu) menu.setAttribute('hidden', '');
  if (btn) btn.setAttribute('aria-expanded', 'false');
};

if (typeof document !== 'undefined' && !window.__pmgSummaryMenuOutsideBound) {
  window.__pmgSummaryMenuOutsideBound = true;
  document.addEventListener('click', (e) => {
    const dd = document.getElementById('pmgSummaryProjectDropdown');
    if (dd && e.target && !dd.contains(e.target)) {
      window.closePmgSummaryProjectMenu();
    }
  });
}

window.removePmgProject = function(rootProcId) {
  const entries = window.pmgCurrentFileEntries || [];
  const batch = window.pmgBatchResult;
  if (!batch || !Array.isArray(batch.projectSummaries) || batch.projectSummaries.length <= 1) return;

  const targetProj = batch.projectSummaries.find(p => p.id === rootProcId);
  if (!targetProj) return;

  // Fichiers utilisés par les autres projets restants (pour préserver les sous-processus partagés)
  const keptFileNames = new Set();
  const procCatalog = batch.processCatalog || new Map();
  batch.projectSummaries.forEach(p => {
    if (p.id === rootProcId) return;
    if (p.fileName) keptFileNames.add(p.fileName);
    (p.linkedSubprocesses || []).forEach(spId => {
      const sp = procCatalog.get(spId);
      if (sp && sp.fileName) keptFileNames.add(sp.fileName);
    });
  });

  // Retirer le fichier du projet ciblé + les fichiers de sous-processus exclusifs à ce projet
  const filesToDrop = new Set();
  if (targetProj.fileName && !keptFileNames.has(targetProj.fileName)) {
    filesToDrop.add(targetProj.fileName);
  }
  (targetProj.linkedSubprocesses || []).forEach(spId => {
    const sp = procCatalog.get(spId);
    if (sp && sp.fileName && !keptFileNames.has(sp.fileName)) {
      filesToDrop.add(sp.fileName);
    }
  });

  const remaining = entries.filter(e => !filesToDrop.has(e.fileName || e.name || ''));
  if (remaining.length === 0) return;

  if (window.pmgParentFilter === rootProcId) {
    window.pmgParentFilter = 'all';
  }
  if (window.pmgSelectedProjectId === rootProcId) {
    window.pmgSelectedProjectId = 'all';
  }
  if (window.pmgProjectMetadataById && window.pmgProjectMetadataById[rootProcId]) {
    delete window.pmgProjectMetadataById[rootProcId];
  }
  window.pmgCurrentFileEntries = remaining;
  window.pmgExplicitParents = null;
  const newBatch = window.parseBpmnBatchForPmg(remaining);
  window.populatePmgAllStepsFromBpmnBatch(newBatch);

  const uploadTitle = document.getElementById('uploadTitlePmgOneShot');
  const uploadSub = document.getElementById('uploadSubPmgOneShot');
  if (uploadTitle) {
    uploadTitle.textContent = newBatch.rootProcesses.length > 1
      ? `✅ Multi-Projets BPMN : ${newBatch.rootProcesses.length} projets (${remaining.length} fichiers) importés !`
      : `✅ ${remaining.length} fichier(s) BPMN importé(s) avec succès !`;
  }
  if (uploadSub) {
    const rootNames = newBatch.rootProcesses.map((r, i) => `P${i + 1}: ${r.name}`).join(', ');
    uploadSub.textContent = `${newBatch.rootProcesses.length} processus parent(s) racine(s) (${rootNames}) — ${newBatch.structuredActivities.length} activités extraites`;
  }
};


// Détecteur intelligent de type d'activité BPMN (Camunda 7, Camunda 8 Zeebe, BPMN 2.0 standard)
window.detectBpmnElementType = function(el, fallbackName) {
  if (!el) return fallbackName || 'task';
  const rawLn = (fallbackName || el.localName || '').toLowerCase();

  // 1. Déjà explicitement balisé
  if (rawLn === 'scripttask') return 'scripttask';
  if (rawLn === 'usertask') return 'usertask';
  if (rawLn === 'businessruletask') return 'businessruletask';
  if (rawLn === 'manualtask') return 'manualtask';
  if (rawLn === 'callactivity') return 'callactivity';
  if (rawLn === 'subprocess' || rawLn === 'sub-process') return 'subprocess';
  if (rawLn === 'sendtask') return 'sendtask';
  if (rawLn === 'receivetask') return 'receivetask';

  // 2. Inspection des balises enfants et extensions Camunda 7 / Zeebe 8
  // A. Script Task (FEEL, Zeebe Script, Groovy, JS)
  const hasScriptTag = !!el.querySelector('script, zeebe\\:script, camunda\\:script');
  const hasScriptFormat = el.hasAttribute('scriptFormat') || el.hasAttribute('camunda:scriptFormat');
  const taskDef = el.querySelector('taskDefinition, zeebe\\:taskDefinition');
  const taskDefType = taskDef ? (taskDef.getAttribute('type') || '').toLowerCase() : '';

  if (hasScriptTag || hasScriptFormat || taskDefType.includes('script') || taskDefType.includes('feel')) {
    return 'scripttask';
  }

  // B. User Task (Zeebe UserTask, FormDefinition, CandidateGroups, Assignee)
  const hasUserTaskTag = !!el.querySelector('userTask, zeebe\\:userTask, formDefinition, zeebe\\:formDefinition, assignmentDefinition, zeebe\\:assignmentDefinition');
  const hasUserAttrs = el.hasAttribute('camunda:candidateGroups') || el.hasAttribute('candidateGroups') || el.hasAttribute('camunda:assignee') || el.hasAttribute('assignee') || el.hasAttribute('camunda:formKey');
  if (hasUserTaskTag || hasUserAttrs) {
    return 'usertask';
  }

  // C. Business Rule / DMN
  const hasDmn = !!el.querySelector('calledDecision, zeebe\\:calledDecision') || el.hasAttribute('camunda:decisionRef') || el.hasAttribute('decisionRef') || taskDefType.includes('dmn') || taskDefType.includes('decision');
  if (hasDmn) {
    return 'businessruletask';
  }

  // D. Call Activity
  const hasCall = !!el.querySelector('calledElement, zeebe\\:calledElement') || el.hasAttribute('calledElement');
  if (hasCall) {
    return 'callactivity';
  }

  // E. Service Task
  if (rawLn === 'servicetask' || taskDef || el.hasAttribute('camunda:delegateExpression') || el.hasAttribute('camunda:topic') || el.hasAttribute('camunda:class') || el.getAttribute('camunda:type') === 'external') {
    return 'servicetask';
  }

  // F. Events intermédiaires (ne pas confondre avec Send Task)
  if (rawLn === 'intermediatecatchevent' || rawLn === 'intermediatethrowevent') {
    const hasMsg = !!el.querySelector('messageEventDefinition, bpmn\\:messageEventDefinition');
    if (rawLn === 'intermediatecatchevent') return hasMsg ? 'messagecatchevent' : 'intermediatecatchevent';
    return hasMsg ? 'messagethrowevent' : 'intermediatethrowevent';
  }

  // G. Send / Receive tasks (pas les events)
  if (rawLn === 'sendtask' || rawLn === 'receivetask') return rawLn;

  return rawLn;
};

/**
 * Mapping codes couleur Camunda Modeler (BPMNDI) → Acteurs métier.
 * Bleu (tous degrés) = DCI, Vert (tous degrés) = CDD, Violet & Rouge/Rose/Bordeaux (tous degrés) = OPS.
 */
window.PMG_COLOR_ACTOR_MAP = {
  '#0d4372': 'DCI',
  '#bbdefb': 'DCI',
  '#205022': 'CDD',
  '#c8e6c9': 'CDD',
  '#5b176d': 'OPS',
  '#e1bee7': 'OPS',
  '#e6e6fa': 'OPS',
  '#831311': 'OPS',
  '#ffcdd2': 'OPS'
};

window.PMG_NAMED_COLOR_HEX = {
  blue: '#0000ff', navy: '#000080', royalblue: '#4169e1', dodgerblue: '#1e90ff',
  deepskyblue: '#00bfff', skyblue: '#87ceeb', lightskyblue: '#87cefa', lightblue: '#add8e6',
  steelblue: '#4682b4', cornflowerblue: '#6495ed', powderblue: '#b0e0e6', mediumblue: '#0000cd',
  darkblue: '#00008b', midnightblue: '#191970', cadetblue: '#5f9ea0', slateblue: '#6a5acd',
  cyan: '#00ffff', aqua: '#00ffff', turquoise: '#40e0d0',
  green: '#008000', lime: '#00ff00', limegreen: '#32cd32', forestgreen: '#228b22',
  seagreen: '#2e8b57', mediumseagreen: '#3cb371', lightgreen: '#90ee90', palegreen: '#98fb98',
  darkgreen: '#006400', springgreen: '#00ff7f', mediumspringgreen: '#00fa9a', yellowgreen: '#9acd32',
  olivedrab: '#6b8e23', darkseagreen: '#8fbc8f', lawngreen: '#7cfc00', chartreuse: '#7fff00',
  purple: '#800080', violet: '#ee82ee', indigo: '#4b0082', magenta: '#ff00ff',
  fuchsia: '#ff00ff', orchid: '#da70d6', plum: '#dda0dd', lavender: '#e6e6fa',
  thistle: '#d8bfd8', mediumpurple: '#9370db', blueviolet: '#8a2be2', darkviolet: '#9400d3',
  darkorchid: '#9932cc', mediumorchid: '#ba55d3', rebeccapurple: '#663399', darkmagenta: '#8b008b',
  red: '#ff0000', darkred: '#8b0000', maroon: '#800000', crimson: '#dc143c',
  firebrick: '#b22222', indianred: '#cd5c5c', pink: '#ffc0cb', lightpink: '#ffb6c1',
  hotpink: '#ff69b4', deeppink: '#ff1493', palevioletred: '#db7093', mediumvioletred: '#c71585'
};

window.normalizePmgHexColor = function(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let c = raw.trim().toLowerCase();
  if (!c) return '';
  if (window.PMG_NAMED_COLOR_HEX[c]) return window.PMG_NAMED_COLOR_HEX[c];
  if (c.startsWith('rgb')) {
    const m = c.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
    if (m) {
      const toHex = n => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0');
      return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
    }
    return '';
  }
  if (!c.startsWith('#')) c = '#' + c;
  if (/^#[0-9a-f]{3}$/.test(c)) {
    c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  } else if (/^#[0-9a-f]{8}$/.test(c)) {
    c = c.slice(0, 7);
  }
  return /^#[0-9a-f]{6}$/.test(c) ? c : '';
};

window.classifyPmgHexToActor = function(hex) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return '';
  const low = hex.toLowerCase();
  if (window.PMG_COLOR_ACTOR_MAP[low]) return window.PMG_COLOR_ACTOR_MAP[low];

  const r = parseInt(low.slice(1, 3), 16);
  const g = parseInt(low.slice(3, 5), 16);
  const b = parseInt(low.slice(5, 7), 16);

  // Ignorer les neutres (blanc, noir, gris)
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const deltaC = maxC - minC;
  if (deltaC < 6) return '';

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (s < 0.08 || l < 0.04 || l > 0.985) return '';

  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d) % 6;
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h = Math.round(h * 60);
  if (h < 0) h += 360;

  // Vert (tous degrés : vert clair, pastel, menthe, émeraude, forêt, foncé) → CDD
  if (h >= 75 && h < 170) return 'CDD';
  // Bleu (tous degrés : cyan-bleu, ciel, pastel, azur, royal, marine, indigo-bleu) → DCI
  if (h >= 170 && h < 252) return 'DCI';
  // Violet + Rose / Rouge / Bordeaux (tous degrés : lavande, mauve, violet, pourpre, rose, bordeaux, rouge) → OPS
  if (h >= 252 || h <= 16) return 'OPS';

  return '';
};

window.extractPmgShapeColors = function(shapeEl) {
  const result = { fill: '', stroke: '', background: '', border: '' };
  if (!shapeEl) return result;

  const tryGet = (...names) => {
    for (const n of names) {
      const v = shapeEl.getAttribute(n);
      if (v) return v;
    }
    return '';
  };

  result.fill = tryGet('bioc:fill', 'fill');
  result.stroke = tryGet('bioc:stroke', 'stroke');
  result.background = tryGet('color:background-color', 'background-color');
  result.border = tryGet('color:border-color', 'border-color');

  if ((!result.fill || !result.stroke || !result.background || !result.border) && shapeEl.attributes) {
    for (const attr of Array.from(shapeEl.attributes)) {
      const name = (attr.name || '').toLowerCase();
      const val = attr.value || '';
      if (!result.fill && (name === 'fill' || name.endsWith(':fill'))) result.fill = val;
      if (!result.stroke && (name === 'stroke' || name.endsWith(':stroke'))) result.stroke = val;
      if (!result.background && name.includes('background-color')) result.background = val;
      if (!result.border && name.includes('border-color')) result.border = val;
    }
  }
  return result;
};

window.resolvePmgActorFromColors = function(colors) {
  if (!colors) return '';
  const candidates = [colors.fill, colors.background, colors.stroke, colors.border]
    .map(window.normalizePmgHexColor)
    .filter(Boolean);
  for (const hex of candidates) {
    const actor = window.classifyPmgHexToActor(hex);
    if (actor) return actor;
  }
  return '';
};

window.parseBpmnBatchForPmg = function(fileEntries) {
  const parser = new DOMParser();
  const processCatalog = new Map(); // processId -> ProcessData
  const allCalledElements = new Set();
  const callersMap = new Map(); // calledElementId -> Array of { callerProcId, callerProcName, callActId, callActName, fileName }
  const parsedFiles = [];

  const TYPE_LABELS = {
    'usertask': 'User Task',
    'servicetask': 'Service Task',
    'manualtask': 'Manual Task',
    'scripttask': 'Script Task',
    'sendtask': 'Send Task',
    'receivetask': 'Receive Task',
    'businessruletask': 'Business Rule Task',
    'task': 'Task (Générique)',
    'callactivity': 'Call Activity',
    'subprocess': 'Sous-processus',
    'intermediatecatchevent': 'Intermediate Catch Event',
    'intermediatethrowevent': 'Intermediate Throw Event',
    'messagecatchevent': 'Message Catch Event',
    'messagethrowevent': 'Message Throw Event'
  };
  const EXTRACTABLE = window.PMG_EXTRACTABLE_BPMN_LOCALNAMES || [
    'usertask', 'servicetask', 'manualtask', 'scripttask', 'sendtask', 'receivetask',
    'businessruletask', 'task', 'callactivity', 'subprocess',
    'intermediatecatchevent', 'intermediatethrowevent'
  ];

  fileEntries.forEach(entry => {
    try {
      const xmlDoc = parser.parseFromString(entry.content, "application/xml");
      const parserError = xmlDoc.querySelector('parsererror');
      if (parserError) {
        console.warn(`Erreur de parsing XML dans ${entry.fileName}:`, parserError.textContent);
        return;
      }

      parsedFiles.push(entry.fileName);

      // Extract BPMNDI Coordinates (X, Y, Width, Height) + codes couleur → acteurs
      const shapeMap = new Map();
      const shapes = xmlDoc.querySelectorAll('BPMNShape, bpmndi\\:BPMNShape');
      shapes.forEach(sh => {
        const bpmnEl = sh.getAttribute('bpmnElement');
        if (!bpmnEl) return;
        const colors = window.extractPmgShapeColors(sh);
        const actorFromColor = window.resolvePmgActorFromColors(colors);
        const bounds = sh.querySelector('Bounds, dc\\:Bounds, bpmndi\\:Bounds');
        const x = bounds ? (parseFloat(bounds.getAttribute('x')) || 0) : 0;
        const y = bounds ? (parseFloat(bounds.getAttribute('y')) || 0) : 0;
        const w = bounds ? (parseFloat(bounds.getAttribute('width')) || 0) : 0;
        const h = bounds ? (parseFloat(bounds.getAttribute('height')) || 0) : 0;
        shapeMap.set(bpmnEl, { x, y, width: w, height: h, colors, actorFromColor });
      });

      // 1. Participant / Pool mapping
      const processIdToPool = new Map();
      const participants = xmlDoc.querySelectorAll('participant, bpmn\\:participant');
      participants.forEach(p => {
        const procRef = p.getAttribute('processRef');
        const partName = p.getAttribute('name') || p.getAttribute('id') || '';
        if (procRef && partName) processIdToPool.set(procRef, partName);
      });

      // 2. Extract each Process in this XML
      const processes = xmlDoc.querySelectorAll('process, bpmn\\:process');
      processes.forEach(procEl => {
        const procId = procEl.getAttribute('id') || `Process_${Math.random().toString(36).substr(2, 5)}`;
        const procName = procEl.getAttribute('name') || entry.fileName.replace(/\.(bpmn|xml)$/i, '') || procId;
        const isExecutable = procEl.getAttribute('isExecutable') || 'false';
        
        const procDocEl = procEl.querySelector(':scope > documentation, :scope > bpmn\\:documentation');
        const procDoc = procDocEl ? procDocEl.textContent.trim() : '';

        const defs = xmlDoc.documentElement;
        const exporter = defs.getAttribute('exporter') || 'Camunda Modeler';
        const exporterVersion = defs.getAttribute('exporterVersion') || '5.x';
        const executionPlatform =
          defs.getAttribute('modeler:executionPlatform') ||
          defs.getAttribute('executionPlatform') ||
          (typeof defs.getAttributeNS === 'function'
            ? (defs.getAttributeNS('http://camunda.org/schema/modeler/1.0', 'executionPlatform') || '')
            : '');
        const executionPlatformVersion =
          defs.getAttribute('modeler:executionPlatformVersion') ||
          defs.getAttribute('executionPlatformVersion') ||
          (typeof defs.getAttributeNS === 'function'
            ? (defs.getAttributeNS('http://camunda.org/schema/modeler/1.0', 'executionPlatformVersion') || '')
            : '');
        const platformVersionLabel = [executionPlatform, executionPlatformVersion].filter(Boolean).join(' ').trim();

        // Version métier Zeebe : <zeebe:versionTag value="version 17.2.0" />
        const versionTag = window.extractPmgProcessVersionTag(procEl);

        // 3. Lane Mapping
        const nodeToLane = new Map();
        const lanes = procEl.querySelectorAll('lane, bpmn\\:lane');
        lanes.forEach(lane => {
          const laneName = lane.getAttribute('name') || lane.getAttribute('id') || '';
          const refs = lane.querySelectorAll('flowNodeRef, bpmn\\:flowNodeRef');
          refs.forEach(ref => {
            const refId = ref.textContent.trim();
            if (refId) nodeToLane.set(refId, laneName);
          });
        });

        // 4. Gateways & Sequence flows mapping
        const gatewayNames = new Map();
        const gatewayDefaultFlow = new Map(); // gwId -> default sequenceFlow id
        const gateways = procEl.querySelectorAll('exclusiveGateway, bpmn\\:exclusiveGateway, inclusiveGateway, bpmn\\:inclusiveGateway, complexGateway, bpmn\\:complexGateway, eventBasedGateway, bpmn\\:eventBasedGateway');
        gateways.forEach(gw => {
          const gwId = gw.getAttribute('id');
          const gwName = gw.getAttribute('name') || '';
          if (gwId) {
            gatewayNames.set(gwId, gwName);
            const defFlow = gw.getAttribute('default') || '';
            if (defFlow) gatewayDefaultFlow.set(gwId, defFlow);
          }
        });

        const seqFlows = procEl.querySelectorAll('sequenceFlow, bpmn\\:sequenceFlow');
        const flowAdj = new Map();
        const reverseAdj = new Map(); // target -> [{ sourceRef, composedCond, fromGateway, gwLabel, isBypass }]
        const incomingCount = new Map();

        // Index des activités + gateways parallèles + end events du process
        const activityNodeNames = new Map();
        const parallelGatewayIds = new Set();
        const endEventIds = new Set();
        Array.from(procEl.getElementsByTagName('*')).forEach(el => {
          if (el.prefix === 'zeebe' || el.prefix === 'camunda' || el.prefix === 'modeler') return;
          const ln = (el.localName || '').toLowerCase();
          const id = el.getAttribute('id');
          if (!id) return;
          if (ln === 'parallelgateway') {
            parallelGatewayIds.add(id);
            return;
          }
          if (ln === 'endevent') {
            endEventIds.add(id);
            return;
          }
          if (!EXTRACTABLE.includes(ln)) return;
          activityNodeNames.set(id, el.getAttribute('name') || id);
        });

        seqFlows.forEach(sf => {
          const targetRef = sf.getAttribute('targetRef');
          const sourceRef = sf.getAttribute('sourceRef');
          const sfId = sf.getAttribute('id') || '';
          const sfName = (sf.getAttribute('name') || '').trim();
          const condEl = sf.querySelector('conditionExpression, bpmn\\:conditionExpression');
          let condText = condEl ? condEl.textContent.trim() : '';
          const fromGateway = !!(sourceRef && gatewayNames.has(sourceRef));
          const gwLabel = fromGateway ? (gatewayNames.get(sourceRef) || '') : '';
          const isDefault = fromGateway && gatewayDefaultFlow.get(sourceRef) === sfId;
          const branchLabel = sfName || (isDefault ? 'défaut' : '') || (condText ? condText : '');
          const isBypass = fromGateway && window.isPmgBypassMigrationLabel(gwLabel);

          // Libellé lisible (oui/non) sans coller le FEEL brut — réservé au fallback
          let composedCond = '';
          if (fromGateway && gwLabel && sfName) {
            composedCond = `Si [${gwLabel}] = "${sfName}"`;
          } else if (fromGateway && gwLabel && isDefault) {
            composedCond = `Si [${gwLabel}] = "défaut"`;
          } else if (fromGateway && gwLabel && condText) {
            composedCond = `Si [${gwLabel}] = "${condText}"`;
          } else if (fromGateway && gwLabel) {
            composedCond = `Si [${gwLabel}]`;
          } else if (sfName) {
            composedCond = `Si "${sfName}"`;
          } else if (condText) {
            composedCond = `Si ${condText}`;
          }

          if (sourceRef && targetRef) {
            if (!flowAdj.has(sourceRef)) flowAdj.set(sourceRef, []);
            flowAdj.get(sourceRef).push(targetRef);
            incomingCount.set(targetRef, (incomingCount.get(targetRef) || 0) + 1);

            if (!reverseAdj.has(targetRef)) reverseAdj.set(targetRef, []);
            reverseAdj.get(targetRef).push({
              sourceRef,
              composedCond,
              fromGateway,
              gwLabel,
              isBypass,
              branchLabel
            });
          }
        });

        // Remonte la chaîne amont pour « Applicable dans quel cas ? » :
        // - ignore TOUJOURS les gateways Bypass migration (mais traverse quand même)
        // - garde les autres conditions (ex. LP 47? / TDJ byTel = oui)
        // - join parallèle (éventuellement imbriqué) → toutes les activités frontières
        //   des branches (activités directes OU via d'autres gateways parallèles)
        const collectActivitiesFromParallelJoin = function(joinId, blocked) {
          const names = [];
          const seenNames = new Set();
          const addName = (n) => {
            const name = String(n || '').trim();
            if (!name || seenNames.has(name)) return;
            seenNames.add(name);
            names.push(name);
          };

          // Gateway de décision nommée (LP 47?, TDJ…) — ne pas remonter derrière
          const isNamedDecisionGateway = function(nodeId) {
            if (!gatewayNames.has(nodeId) || parallelGatewayIds.has(nodeId)) return false;
            const label = String(gatewayNames.get(nodeId) || '').trim();
            if (!label || /^Gateway_/i.test(label)) return false;
            return !window.isPmgBypassMigrationLabel(label);
          };

          const isParallelJoin = function(nodeId) {
            return parallelGatewayIds.has(nodeId) && (reverseAdj.get(nodeId) || []).length > 1;
          };

          const exploreFrontier = function(nodeId, localBlocked) {
            if (!nodeId || localBlocked.has(nodeId)) return;
            const blockedNow = new Set(localBlocked);
            blockedNow.add(nodeId);

            if (activityNodeNames.has(nodeId)) {
              addName(activityNodeNames.get(nodeId));
              return;
            }

            if (parallelGatewayIds.has(nodeId)) {
              const incs = reverseAdj.get(nodeId) || [];
              if (!incs.length) return;
              if (incs.length > 1) {
                // JOIN imbriqué : toutes les branches sont requises
                incs.forEach(e => exploreFrontier(e.sourceRef, blockedNow));
              } else {
                // SPLIT : uniquement l'amont (ne pas élargir les sorties)
                exploreFrontier(incs[0].sourceRef, blockedNow);
              }
              return;
            }

            let cur = nodeId;
            let guard = 0;
            while (cur && guard < 100) {
              guard++;
              if (activityNodeNames.has(cur)) {
                addName(activityNodeNames.get(cur));
                return;
              }
              if (parallelGatewayIds.has(cur)) {
                exploreFrontier(cur, blockedNow);
                return;
              }
              if (blockedNow.has(cur) && cur !== nodeId) return;
              blockedNow.add(cur);

              const incs = reverseAdj.get(cur) || [];
              if (!incs.length) return;

              const nonBypass = incs.filter(e => !e.isBypass);
              const pool = nonBypass.length ? nonBypass : incs;

              const poolActs = pool.filter(e => activityNodeNames.has(e.sourceRef));
              const poolPar = pool.filter(e => parallelGatewayIds.has(e.sourceRef));

              if (poolActs.length || poolPar.length) {
                poolActs.forEach(e => addName(activityNodeNames.get(e.sourceRef)));
                poolPar.forEach(e => exploreFrontier(e.sourceRef, blockedNow));
                // Frères XOR (merges anonymes) : explorer, mais pas les décisions nommées (LP47…)
                pool.filter(e => !activityNodeNames.has(e.sourceRef) && !parallelGatewayIds.has(e.sourceRef))
                  .forEach(e => {
                    if (isNamedDecisionGateway(e.sourceRef)) return;
                    exploreFrontier(e.sourceRef, blockedNow);
                  });
                return;
              }

              if (pool.length === 1) {
                const only = pool[0].sourceRef;
                if (isNamedDecisionGateway(only) && !isParallelJoin(only)) {
                  // Remonter quand même via la branche déjà suivie (arc unique)
                  cur = only;
                  continue;
                }
                cur = only;
                continue;
              }

              // Plusieurs chemins gateway-only : explorer chaque frontière
              pool.forEach(e => {
                if (isNamedDecisionGateway(e.sourceRef)) return;
                exploreFrontier(e.sourceRef, blockedNow);
              });
              // Si tout était décision nommée, suivre le premier non-bypass
              if (![...pool].some(e => !isNamedDecisionGateway(e.sourceRef))) {
                cur = pool[0].sourceRef;
                continue;
              }
              return;
            }
          };

          (reverseAdj.get(joinId) || []).forEach(edge => {
            exploreFrontier(edge.sourceRef, blocked || new Set());
          });
          return names;
        };

        const collectUpstreamApplicableContext = function(nodeId) {
          const conditions = [];
          let precedingActivityNames = [];
          const visited = new Set();
          let current = nodeId;
          let guard = 0;

          while (current && guard < 120) {
            guard++;
            if (visited.has(current)) break;
            visited.add(current);
            const incomings = reverseAdj.get(current) || [];
            if (!incomings.length) break;

            // Gateway parallèle (join) : remonter TOUTES les activités des branches amont
            if (parallelGatewayIds.has(current) && incomings.length > 1) {
              precedingActivityNames = collectActivitiesFromParallelJoin(current, visited);
              break;
            }

            const actEdges = incomings.filter(e => activityNodeNames.has(e.sourceRef));

            // Plusieurs activités directes (join parallèle sans id détecté, ou merge multi-activités)
            if (actEdges.length > 1) {
              precedingActivityNames = actEdges
                .map(e => activityNodeNames.get(e.sourceRef) || '')
                .filter(Boolean);
              break;
            }

            // Une seule activité directe
            if (actEdges.length === 1 && (incomings.length === 1 || incomings.every(e => activityNodeNames.has(e.sourceRef) || e.isBypass || (e.fromGateway && e.composedCond)))) {
              // Si join exclusif activité + bypass → prendre l'activité
              if (actEdges.length === 1) {
                precedingActivityNames = [activityNodeNames.get(actEdges[0].sourceRef) || ''].filter(Boolean);
                break;
              }
            }
            if (actEdges.length === 1 && incomings.length === 1) {
              precedingActivityNames = [activityNodeNames.get(actEdges[0].sourceRef) || ''].filter(Boolean);
              break;
            }
            if (actEdges.length === 1) {
              // Join exclusif avec activité + autres arcs → activité précédente unique
              precedingActivityNames = [activityNodeNames.get(actEdges[0].sourceRef) || ''].filter(Boolean);
              break;
            }

            // Une seule entrée : suivre (gateway / parallèle split / autre)
            let edge = null;
            if (incomings.length === 1) {
              edge = incomings[0];
            } else {
              // Join exclusif sans activité directe : une décision non-bypass, sinon bypass, sinon stop
              const decisionEdges = incomings.filter(e => e.fromGateway && e.composedCond && !e.isBypass);
              if (decisionEdges.length === 1) {
                edge = decisionEdges[0];
              } else {
                const bypassEdges = incomings.filter(e => e.fromGateway && e.isBypass);
                if (bypassEdges.length === 1 && decisionEdges.length === 0) {
                  edge = bypassEdges[0];
                } else {
                  // Si toutes les sources mènent à des activités via branches → parallèle déguisé
                  const branchActs = collectActivitiesFromParallelJoin(current, visited);
                  if (branchActs.length > 1) {
                    precedingActivityNames = branchActs;
                    break;
                  }
                  if (branchActs.length === 1) {
                    precedingActivityNames = branchActs;
                    break;
                  }
                  break;
                }
              }
            }

            if (!edge) break;

            if (activityNodeNames.has(edge.sourceRef)) {
              precedingActivityNames = [activityNodeNames.get(edge.sourceRef) || ''].filter(Boolean);
              break;
            }

            // Prochaine étape = gateway parallèle join → collecter toutes les branches
            if (parallelGatewayIds.has(edge.sourceRef)) {
              if (window.isPmgMeaningfulGatewayCondition(edge.composedCond, edge.branchLabel)) {
                conditions.unshift(edge.composedCond);
              }
              const joinIncs = reverseAdj.get(edge.sourceRef) || [];
              if (joinIncs.length > 1) {
                precedingActivityNames = collectActivitiesFromParallelJoin(edge.sourceRef, visited);
                break;
              }
              // Split parallèle (1 entrée) : continuer derrière
              current = edge.sourceRef;
              continue;
            }

            if (window.isPmgMeaningfulGatewayCondition(edge.composedCond, edge.branchLabel)) {
              conditions.unshift(edge.composedCond);
            }

            current = edge.sourceRef;
          }

          return { conditions, precedingActivityNames };
        };

        const targetToCondition = new Map();
        const targetToGatewayConditions = new Map();
        const targetToPrecedingActivities = new Map();
        // Pré-calcule pour tous les nœuds cibles des flows
        reverseAdj.forEach((_, nodeId) => {
          const ctx = collectUpstreamApplicableContext(nodeId);
          if (ctx.conditions.length) targetToGatewayConditions.set(nodeId, ctx.conditions);
          if (ctx.precedingActivityNames && ctx.precedingActivityNames.length) {
            targetToPrecedingActivities.set(nodeId, ctx.precedingActivityNames);
          }
          const label = window.buildPmgApplicableCaseLabel(ctx.conditions, ctx.precedingActivityNames);
          if (label) targetToCondition.set(nodeId, label);
        });

        // Ordre Flux BPMN — compte des flèches // (lanes/pools ignorés) :
        // 1) Split = flèches SORTANTES : N = outDeg → N chemins à parcourir
        //    (activités + XOR). Fin d'un chemin = flèche ENTRANTE vers un //
        //    (Merge) OU End Event. (Captures 1–5)
        // 2) Phase Split terminée quand les N chemins sont clos (ex. Merge à
        //    N entrées, ou Merge + End). (Capture 2)
        // 3) Sur un Merge : ne continuer APRÈS (ex. → SP OPS) que si TOUTES
        //    ses flèches entrantes ont un prédécesseur déjà parcouru
        //    (jaune OK + vert pas encore → on ne fait PAS SP OPS). (Capture 6)
        // 4) Puis re-tester le même gateway : des sorties ? → nouveau Split
        //    (compter N, etc.). (Capture 3)
        const startEvents = [];
        const startNodes = procEl.querySelectorAll('startEvent, bpmn\\:startEvent');
        startNodes.forEach(sn => {
          const sId = sn.getAttribute('id');
          if (!sId) return;
          let p = sn.parentElement;
          while (p && p !== procEl) {
            const ln = (p.localName || '').toLowerCase();
            if (ln === 'subprocess' || ln === 'sub-process') return;
            p = p.parentElement;
          }
          startEvents.push(sId);
        });

        const decisionGatewayIds = new Set(gatewayNames.keys());
        const flowRank = new Map();
        const visitedFlow = new Set();
        const resumedPoints = new Set();
        let currentRank = 1;

        const outDeg = (id) => (flowAdj.get(id) || []).length;
        const inDeg = (id) => (reverseAdj.get(id) || []).length;
        const isParallelGateway = (id) => parallelGatewayIds.has(id);
        const isParallelSplit = (id) => parallelGatewayIds.has(id) && outDeg(id) > 1;
        const isParallelMerge = (id) => parallelGatewayIds.has(id) && inDeg(id) > 1;
        const isDecisionSplit = (id) => decisionGatewayIds.has(id) && outDeg(id) > 1;
        const isDecisionJoin = (id) => decisionGatewayIds.has(id) && inDeg(id) > 1;
        const isEndEvent = (id) => endEventIds.has(id);

        const parallelPredIds = (gwId) =>
          (reverseAdj.get(gwId) || []).map((e) => (e && e.sourceRef) || e).filter(Boolean);

        /** Merge prêt ? toutes les flèches entrantes ont un prédécesseur visité. */
        const mergeInputsSatisfied = (mergeId) => {
          const preds = parallelPredIds(mergeId);
          if (!preds.length) return true;
          return preds.every((p) => visitedFlow.has(p));
        };

        const sortFlowTargets = (targets) => {
          return [...targets].sort((a, b) => {
            const sa = shapeMap.get(a) || {};
            const sb = shapeMap.get(b) || {};
            const ya = sa.y != null ? sa.y : 99999;
            const yb = sb.y != null ? sb.y : 99999;
            if (Math.abs(ya - yb) > 15) return ya - yb;
            const xa = sa.x != null ? sa.x : 99999;
            const xb = sb.x != null ? sb.x : 99999;
            if (Math.abs(xa - xb) > 15) return xa - xb;
            return String(a).localeCompare(String(b));
          });
        };

        const findMatchingDecisionMerge = (splitId, hardStops) => {
          const outs = flowAdj.get(splitId) || [];
          if (outs.length < 2) return null;
          const mergeCounts = new Map();
          const mergeDist = new Map();
          outs.forEach((start) => {
            const q = [{ id: start, d: 0 }];
            const seen = new Set([splitId]);
            while (q.length) {
              const { id: n, d } = q.shift();
              if (seen.has(n)) continue;
              seen.add(n);
              if (hardStops && hardStops.has(n)) continue;
              if (isParallelGateway(n)) continue;
              if (isDecisionJoin(n)) {
                mergeCounts.set(n, (mergeCounts.get(n) || 0) + 1);
                mergeDist.set(n, Math.min(mergeDist.get(n) ?? 99999, d));
                continue;
              }
              (flowAdj.get(n) || []).forEach((t) => {
                if (!seen.has(t)) q.push({ id: t, d: d + 1 });
              });
            }
          });
          let best = null;
          let bestCount = 1;
          let bestD = 99999;
          mergeCounts.forEach((cnt, mid) => {
            if (cnt < 2) return;
            const d = mergeDist.get(mid) ?? 99999;
            if (cnt > bestCount || (cnt === bestCount && d < bestD)) {
              best = mid;
              bestCount = cnt;
              bestD = d;
            }
          });
          return best;
        };

        const assignFlowNode = (id) => {
          if (!id || visitedFlow.has(id)) return;
          visitedFlow.add(id);
          flowRank.set(id, currentRank++);
        };

        const pushUnique = (arr, id) => {
          if (!id || arr.includes(id)) return;
          arr.push(id);
        };

        /**
         * Reprise après un parallel GW :
         * - flèches sortantes (out>1) → nouveau Split (compter N)
         * - sinon → successeur(s) unique(s)
         */
        const resumeParallelPoint = (gwId) => {
          if (!gwId || resumedPoints.has(gwId)) return;
          resumedPoints.add(gwId);

          if (isParallelSplit(gwId)) {
            handleParallelSplit(gwId, null);
            return;
          }

          if (!visitedFlow.has(gwId)) assignFlowNode(gwId);
          sortFlowTargets(flowAdj.get(gwId) || []).forEach((t) => {
            walkFlow(t, null, null);
          });
        };

        /**
         * Capture 6 — ne passer un Merge (→ SP OPS) que si toutes les entrées
         * sont satisfaites (chaque prédécesseur déjà parcouru).
         */
        const tryResumeMerge = (mergeId) => {
          if (!mergeId || resumedPoints.has(mergeId)) return;
          if (!mergeInputsSatisfied(mergeId)) return;
          resumeParallelPoint(mergeId);
        };

        /** Split // : compter N sorties, parcourir N chemins jusqu'à Merge ou End. */
        const handleParallelSplit = (splitId, stopAt) => {
          if (!visitedFlow.has(splitId)) assignFlowNode(splitId);
          const outs = sortFlowTargets(flowAdj.get(splitId) || []);
          // N = nombre de flèches sortantes
          const resumePts = [];
          outs.forEach((t) => {
            walkFlow(t, stopAt, { untilMerge: true, resumePts, splitOutCount: outs.length });
          });
          // N chemins clos → tenter reprise de chaque parallel GW atteint
          sortFlowTargets(resumePts).forEach((id) => {
            if (isParallelMerge(id)) {
              // Merge : seulement si toutes les flèches entrantes sont OK
              tryResumeMerge(id);
            } else {
              // Split imbriqué (out>1, in=1) ou pass-through → reprendre
              resumeParallelPoint(id);
            }
          });
        };

        /**
         * @param {string} nodeId
         * @param {Set<string>|null} stopAt
         * @param {{ untilMerge: boolean, resumePts: string[], splitOutCount?: number }|null} ctx
         */
        const walkFlow = (nodeId, stopAt, ctx) => {
          if (!nodeId || visitedFlow.has(nodeId)) return;
          if (stopAt && stopAt.has(nodeId)) return;

          // Sur une branche de Split : End Event = fin de ce chemin (compte pour N)
          if (ctx && ctx.untilMerge && isEndEvent(nodeId)) {
            assignFlowNode(nodeId);
            return;
          }

          // Sur une branche de Split : parallel GW = flèche rentrante (ou split imbriqué)
          // → fin de ce chemin, retour aux autres sorties (Captures 4–5)
          if (ctx && ctx.untilMerge && isParallelGateway(nodeId)) {
            pushUnique(ctx.resumePts, nodeId);
            return;
          }

          // Split // hors branche
          if (isParallelSplit(nodeId)) {
            handleParallelSplit(nodeId, stopAt);
            return;
          }

          if (isParallelGateway(nodeId)) {
            if (isParallelMerge(nodeId)) {
              tryResumeMerge(nodeId);
              return;
            }
            assignFlowNode(nodeId);
            sortFlowTargets(flowAdj.get(nodeId) || []).forEach((t) => {
              walkFlow(t, stopAt, ctx);
            });
            return;
          }

          // XOR / OR (autorisés entre Split et Merge)
          if (isDecisionSplit(nodeId)) {
            assignFlowNode(nodeId);
            const hardStops = new Set(stopAt || []);
            if (ctx && ctx.resumePts) ctx.resumePts.forEach((j) => hardStops.add(j));
            const mergeId = findMatchingDecisionMerge(nodeId, hardStops);
            const branchStop = new Set(hardStops);
            if (mergeId) branchStop.add(mergeId);
            sortFlowTargets(flowAdj.get(nodeId) || []).forEach((t) => {
              walkFlow(t, branchStop, ctx);
            });
            if (mergeId) walkFlow(mergeId, stopAt, ctx);
            return;
          }

          // Activité : assigner puis continuer le parcours sur la même branche
          assignFlowNode(nodeId);
          sortFlowTargets(flowAdj.get(nodeId) || []).forEach((t) => {
            walkFlow(t, stopAt, ctx);
          });
        };

        const seeds = startEvents.length > 0
          ? startEvents
          : [...flowAdj.keys()].filter((id) => inDeg(id) === 0);
        seeds.forEach((s) => walkFlow(s, null, null));

        // Balayage restant + re-tentative des merges // en attente (2ᵉ flèche entrante)
        let guard = 0;
        while (guard++ < 50) {
          let progressed = false;
          parallelGatewayIds.forEach((id) => {
            if (resumedPoints.has(id)) return;
            if (!isParallelMerge(id)) return;
            if (!mergeInputsSatisfied(id)) return;
            // Au moins un prédécesseur déjà vu (sinon merge hors graphe atteint)
            if (!parallelPredIds(id).some((p) => visitedFlow.has(p))) return;
            tryResumeMerge(id);
            progressed = true;
          });
          flowAdj.forEach((_, id) => {
            if (!visitedFlow.has(id) && !isParallelGateway(id)) {
              walkFlow(id, null, null);
              if (visitedFlow.has(id)) progressed = true;
            }
          });
          if (!progressed) break;
        }
        flowAdj.forEach((_, id) => {
          if (!visitedFlow.has(id)) walkFlow(id, null, null);
        });
        reverseAdj.forEach((_, id) => {
          if (!visitedFlow.has(id)) walkFlow(id, null, null);
        });

        // 5. Extract Tasks & Activities with deep metadata
        const activities = [];
        const callActivities = [];
        const poolName = processIdToPool.get(procId) || '';

        const allNodes = procEl.getElementsByTagName('*');
        let xmlOrderCounter = 1;

        for (let i = 0; i < allNodes.length; i++) {
          const el = allNodes[i];
          
          if (el.prefix === 'zeebe' || el.prefix === 'camunda' || el.prefix === 'modeler') continue;
          let isExt = false;
          let pNode = el.parentElement;
          while (pNode && pNode !== procEl && pNode.nodeType === 1) {
            const pLn = (pNode.localName || '').toLowerCase();
            if (pLn === 'extensionelements' || pLn === 'extension_elements') {
              isExt = true;
              break;
            }
            pNode = pNode.parentElement;
          }
          if (isExt) continue;

          const rawLocalName = (el.localName || '').toLowerCase();

          if (EXTRACTABLE.includes(rawLocalName)) {
            const isEvent = rawLocalName === 'intermediatecatchevent' || rawLocalName === 'intermediatethrowevent';
            const localName = isEvent
              ? window.detectBpmnElementType(el, rawLocalName)
              : window.detectBpmnElementType(el, rawLocalName);
            const actId = el.getAttribute('id') || `act_${activities.length + 1}`;
            const actName = el.getAttribute('name') || actId;

            // Acteur : priorité aux codes couleur BPMNDI (Bleu→DCI, Vert→CDD, Violet→OPS),
            // puis Lane / Pool classiques en fallback.
            const shapeInfo = shapeMap.get(actId);
            const colorActor = (shapeInfo && shapeInfo.actorFromColor) || '';
            const rawLaneName = nodeToLane.get(actId) || '';
            let entity = '';
            if (colorActor) {
              entity = colorActor;
            } else if (rawLaneName) {
              entity = rawLaneName.replace(/^Lane\s*:\s*/i, '').trim();
            } else if (poolName) {
              entity = poolName.replace(/^Pool\s*:\s*/i, '').trim();
            } else {
              entity = '';
            }

            let userGroup = '';
            let candidateGroupsRaw = '';
            let candidateGroupsList = [];
            let userGroupWarning = false;

            if (localName === 'usertask') {
              userGroup = el.getAttribute('camunda:candidateGroups') || el.getAttribute('candidateGroups') || '';
              if (!userGroup) {
                const assignDef = el.querySelector('assignmentDefinition, zeebe\\:assignmentDefinition');
                if (assignDef) {
                  userGroup = assignDef.getAttribute('candidateGroups') || assignDef.getAttribute('candidateUsers') || '';
                }
              }
              if (!userGroup) {
                userGroup = el.getAttribute('camunda:candidateUsers') || el.getAttribute('candidateUsers') || '';
              }
              if (!userGroup) {
                const assignee = el.getAttribute('camunda:assignee') || el.getAttribute('assignee') || '';
                if (assignee) userGroup = `Assigné: ${assignee}`;
              }
              candidateGroupsRaw = userGroup || '';
              candidateGroupsList = (typeof window.parsePmgCandidateGroups === 'function')
                ? window.parsePmgCandidateGroups(candidateGroupsRaw)
                : [];
              if (userGroup && typeof window.cleanPmgUserGroupName === 'function') {
                userGroup = window.cleanPmgUserGroupName(userGroup);
              }
              if (!userGroup) {
                userGroupWarning = true;
              }
            }

            let realizationMode = 'Manuelle';
            if (localName === 'callactivity' || localName === 'subprocess') {
              realizationMode = 'Call Activity';
            } else if (['messagecatchevent', 'messagethrowevent', 'intermediatecatchevent', 'intermediatethrowevent'].includes(localName) || isEvent) {
              realizationMode = localName.includes('throw') ? 'Throw Event' : 'Catch Event';
            } else if (['servicetask', 'scripttask', 'businessruletask', 'sendtask'].includes(localName)) {
              realizationMode = 'Automatique';
            } else if (localName === 'usertask' || localName === 'manualtask') {
              realizationMode = 'Manuelle';
            }

            const gatewayConditions = targetToGatewayConditions.get(actId) || [];
            const precedingActivityNames = targetToPrecedingActivities.get(actId) || [];
            const applicableCase = targetToCondition.get(actId)
              || window.buildPmgApplicableCaseLabel(gatewayConditions, precedingActivityNames)
              || '';
            const taskDocEl = el.querySelector(':scope > documentation, :scope > bpmn\\:documentation');
            const comment = taskDocEl ? taskDocEl.textContent.trim() : '';
            const { inputs, outputs, inputMappings, outputMappings } = extractIoForNode(el);

            let calledElement = '';
            if (localName === 'callactivity') {
              calledElement = el.getAttribute('calledElement') || '';
              const zeebeCalled = el.querySelector('calledElement, zeebe\\:calledElement');
              if (zeebeCalled && !calledElement) {
                calledElement = zeebeCalled.getAttribute('processId') || '';
              }
              if (calledElement) {
                allCalledElements.add(calledElement);
                if (!callersMap.has(calledElement)) {
                  callersMap.set(calledElement, []);
                }
                callersMap.get(calledElement).push({
                  callerProcId: procId,
                  callerProcName: procName,
                  callActId: actId,
                  callActName: actName,
                  fileName: entry.fileName
                });
                callActivities.push({ actId, actName, calledElement });
              }
            }

            let embeddedParentId = '';
            let parentEl = el.parentElement;
            while (parentEl && parentEl !== procEl) {
              const pName = (parentEl.localName || '').toLowerCase();
              if (pName === 'subprocess' || pName === 'sub-process') {
                embeddedParentId = parentEl.getAttribute('id') || '';
                break;
              }
              parentEl = parentEl.parentElement;
            }

            const bounds = shapeMap.get(actId) || { x: 0, y: 0, width: 0, height: 0 };
            const nodeFlowRank = flowRank.get(actId) != null ? flowRank.get(actId) : (currentRank + xmlOrderCounter);

            activities.push({
              id: actId,
              name: actName,
              type: localName,
              typeLabel: TYPE_LABELS[localName] || localName,
              entity,
              entityFromColor: !!colorActor,
              userGroup,
              candidateGroupsRaw,
              candidateGroupsList,
              userGroupWarning,
              inputs,
              outputs,
              inputMappings,
              outputMappings,
              realizationMode,
              applicableCase,
              gatewayConditions,
              precedingActivityNames,
              precedingActivityName: precedingActivityNames[0] || '',
              comment,
              calledElement,
              embeddedParentId,
              processId: procId,
              fileName: entry.fileName,
              xmlOrder: xmlOrderCounter++,
              flowOrder: nodeFlowRank,
              diagramX: bounds.x,
              diagramY: bounds.y,
              diagramWidth: bounds.width,
              diagramHeight: bounds.height
            });
          }
        }

        processCatalog.set(procId, {
          id: procId,
          name: procName,
          fileName: entry.fileName,
          isExecutable,
          exporter,
          exporterVersion,
          executionPlatform,
          executionPlatformVersion,
          platformVersion: platformVersionLabel,
          versionTag,
          description: procDoc,
          activities,
          callActivities,
          poolName
        });
      });
    } catch (e) {
      console.error(`Erreur d'analyse BPMN pour ${entry.fileName}:`, e);
    }
  });

  if (processCatalog.size === 0) {
    throw new Error("Aucun processus BPMN valide trouvé dans les fichiers importés.");
  }

  // 6. Identify Root (Parent) Processes (P1, P2, P3...)
  let uncalledProcesses = [];
  for (const [procId, procData] of processCatalog.entries()) {
    if (!allCalledElements.has(procId)) {
      uncalledProcesses.push(procData);
    }
  }
  if (uncalledProcesses.length === 0) {
    uncalledProcesses = Array.from(processCatalog.values());
  }

  // Distinguer les vrais projets/processus pères (orchestrateurs ayant au moins 1 sous-processus résolu dans le lot)
  // des fichiers orphelins/isolés (0 sous-processus lié dans le lot, ex. ID appelé différent ou fichier hors arbre)
  const orchestratorRoots = uncalledProcesses.filter(procData =>
    (procData.callActivities || []).some(ca => ca.calledElement && processCatalog.has(ca.calledElement))
  );
  let detectedRoots = orchestratorRoots.length > 0 ? orchestratorRoots : uncalledProcesses;
  const orphanProcesses = orchestratorRoots.length > 0
    ? uncalledProcesses.filter(p => !orchestratorRoots.includes(p))
    : [];

  // Support explicit user selection of parents
  let effectiveRoots = detectedRoots;
  if (window.pmgExplicitParents && window.pmgExplicitParents.size > 0) {
    const chosen = [];
    window.pmgExplicitParents.forEach(pId => {
      if (processCatalog.has(pId)) chosen.push(processCatalog.get(pId));
    });
    if (chosen.length > 0) effectiveRoots = chosen;
  }

  // 7. Detect Shared Subprocesses (called by >=2 callers or multiple parents)
  const sharedSubprocessesList = [];
  for (const [procId, procData] of processCatalog.entries()) {
    const callers = callersMap.get(procId) || [];
    const distinctCallerProcIds = new Set(callers.map(c => c.callerProcId));
    if (callers.length >= 2 || distinctCallerProcIds.size >= 2) {
      procData.isShared = true;
      procData.callers = callers;
      procData.sharedParentNames = Array.from(new Set(callers.map(c => c.callerProcName || c.callerProcId)));
      sharedSubprocessesList.push({
        processId: procId,
        processName: procData.name,
        callerCount: callers.length,
        distinctParentCount: distinctCallerProcIds.size,
        callers: callers,
        sharedParentNames: procData.sharedParentNames
      });
    } else {
      procData.isShared = false;
      procData.callers = callers;
      procData.sharedParentNames = callers.map(c => c.callerProcName || c.callerProcId);
    }
  }

  // 8. Recursive Tree Construction across ALL Effective Root Parents
  const structuredActivities = [];
  const resolvedSubprocesses = new Set();
  const missingSubprocesses = [];
  const projectSummaries = [];
  const seenUniqueIds = new Set();

  effectiveRoots.forEach(rootProc => {
    const projectLinkedSubs = new Set();
    const projectSharedSubs = new Set();
    const projectMissing = [];
    let projectActCount = 0;
    let projectMissingCount = 0;

    function traverseProcess(procId, currentLevel, parentNodeId, branchPath, rootParent, inheritedEntity, inheritedFromColor) {
      const proc = processCatalog.get(procId);
      if (!proc) {
        const missItem = { calledElement: procId, calledBy: parentNodeId, rootParentId: rootParent.id, rootParentName: rootParent.name };
        missingSubprocesses.push(missItem);
        projectMissing.push(missItem);
        projectMissingCount++;
        return;
      }

      resolvedSubprocesses.add(procId);
      if (procId !== rootParent.id) {
        projectLinkedSubs.add(procId);
        if (proc.isShared) projectSharedSubs.add(procId);
      }

      const localUidByActId = new Map();
      proc.activities.forEach(act => {
        const baseUid = `${rootParent.id}_${procId}_${act.id}`;
        let uniqueHierarchicalId = baseUid;
        if (seenUniqueIds.has(uniqueHierarchicalId)) {
          let suffix = 2;
          while (seenUniqueIds.has(`${baseUid}__${suffix}`)) suffix++;
          uniqueHierarchicalId = `${baseUid}__${suffix}`;
        }
        seenUniqueIds.add(uniqueHierarchicalId);
        localUidByActId.set(act.id, uniqueHierarchicalId);

        const effectiveParentId = act.embeddedParentId
          ? (localUidByActId.get(act.embeddedParentId) || `${rootParent.id}_${procId}_${act.embeddedParentId}`)
          : (parentNodeId || (currentLevel > 1 ? parentNodeId : ''));
        const effectiveLevel = act.embeddedParentId ? currentLevel + 1 : currentLevel;

        let isMissingTarget = false;
        if (act.type === 'callactivity' && act.calledElement) {
          if (!processCatalog.has(act.calledElement)) {
            isMissingTarget = true;
            const missItem = {
              calledElement: act.calledElement,
              calledBy: act.name,
              processName: proc.name || procId,
              rootParentId: rootParent.id,
              rootParentName: rootParent.name
            };
            missingSubprocesses.push(missItem);
            projectMissing.push(missItem);
            projectMissingCount++;
          }
        }

        const isProcShared = !!proc.isShared;
        const sharedParentNames = proc.sharedParentNames || (rootParent.name ? [rootParent.name] : []);

        let finalEntity = act.entity || '';
        let isInheritedEntity = false;
        let entityFromColor = !!act.entityFromColor;
        let inheritedColorFromParent = false;
        // Héritage depuis le Call Activity parent (acteur DCI/CDD/OPS via code couleur)
        if (!finalEntity && inheritedEntity) {
          finalEntity = inheritedEntity;
          isInheritedEntity = true;
          entityFromColor = false; // pas peint localement : transmis par le parent
          inheritedColorFromParent = !!inheritedFromColor;
        }

        const activityRecord = {
          ...act,
          id: act.id,
          entity: finalEntity,
          entityFromColor: entityFromColor,
          isInheritedEntity: isInheritedEntity,
          inheritedColorFromParent: inheritedColorFromParent,
          uniqueId: uniqueHierarchicalId,
          parentId: effectiveParentId,
          level: effectiveLevel,
          rootParentId: rootParent.id,
          rootParentName: rootParent.name,
          parentProcessId: procId,
          parentProcessName: proc.name,
          targetMissing: isMissingTarget,
          isSharedSubprocess: isProcShared,
          sharedParentNames: sharedParentNames,
          callers: proc.callers || [],
          xmlOrder: act.xmlOrder,
          flowOrder: act.flowOrder,
          diagramX: act.diagramX,
          diagramY: act.diagramY
        };

        structuredActivities.push(activityRecord);
        projectActCount++;

        if (act.type === 'callactivity' && act.calledElement) {
          const childProcId = act.calledElement;
          const nextBranch = branchPath + '->' + childProcId;
          if (!branchPath.includes(childProcId) && processCatalog.has(childProcId)) {
            const nextInheritedEntity = act.entity || inheritedEntity || '';
            const nextInheritedFromColor = act.entity
              ? !!act.entityFromColor
              : !!inheritedFromColor;
            traverseProcess(childProcId, currentLevel + 1, uniqueHierarchicalId, nextBranch, rootParent, nextInheritedEntity, nextInheritedFromColor);
          }
        }
      });
    }

    traverseProcess(rootProc.id, 1, '', rootProc.id, rootProc, '', false);

    projectSummaries.push({
      id: rootProc.id,
      name: rootProc.name || rootProc.id,
      fileName: rootProc.fileName || '',
      versionTag: rootProc.versionTag || '',
      platformVersion: rootProc.platformVersion || '',
      linkedSubprocesses: Array.from(projectLinkedSubs),
      sharedSubprocessesCount: projectSharedSubs.size,
      activityCount: projectActCount,
      missingCount: projectMissingCount,
      missingSubprocesses: projectMissing
    });
  });

  // Append any unresolved unlinked process at level 1
  for (const [procId, procData] of processCatalog.entries()) {
    if (!resolvedSubprocesses.has(procId) && !effectiveRoots.some(r => r.id === procId)) {
      procData.activities.forEach(act => {
        structuredActivities.push({
          ...act,
          id: act.id,
          uniqueId: `orphan_${procId}_${act.id}`,
          parentId: '',
          level: 1,
          rootParentId: procId,
          rootParentName: procData.name,
          parentProcessId: procId,
          parentProcessName: procData.name,
          targetMissing: false,
          isSharedSubprocess: false,
          sharedParentNames: [procData.name],
          callers: [],
          xmlOrder: act.xmlOrder,
          flowOrder: act.flowOrder,
          diagramX: act.diagramX,
          diagramY: act.diagramY
        });
      });
    }
  }

  // Remap flowOrder en DFS arbre : parent → descendants → frère suivant.
  // Les FO des process appelés (souvent 1,2,3…) ne doivent pas s'intercaler
  // avant/entre les frères du process père (ex. SP OPS entre CSG et Qualité).
  if (typeof window.buildPmgActivityForest === 'function' && structuredActivities.length) {
    const { roots } = window.buildPmgActivityForest(structuredActivities);
    const byUid = new Map(structuredActivities.map((a) => [a.uniqueId || a.id, a]));
    let hierRank = 1;
    const remapDfs = (nodes) => {
      const sorted = [...(nodes || [])].sort((a, b) => {
        if (a.rootParentId && b.rootParentId && a.rootParentId !== b.rootParentId) {
          return String(a.rootParentId).localeCompare(String(b.rootParentId));
        }
        const foA = a.flowOrder != null ? a.flowOrder : 9999;
        const foB = b.flowOrder != null ? b.flowOrder : 9999;
        if (foA !== foB) return foA - foB;
        return (a.xmlOrder || 0) - (b.xmlOrder || 0);
      });
      sorted.forEach((node) => {
        const key = node.uniqueId || node.id;
        const src = byUid.get(key);
        if (src) src.flowOrder = hierRank;
        node.flowOrder = hierRank;
        hierRank++;
        if (node.children && node.children.length) remapDfs(node.children);
      });
    };
    remapDfs(roots);
  }

  return {
    rootProcess: effectiveRoots[0] || null,
    rootProcesses: effectiveRoots,
    allDetectedRoots: detectedRoots,
    orphanProcesses,
    projectSummaries,
    processCatalog,
    structuredActivities,
    sharedSubprocesses: sharedSubprocessesList,
    resolvedSubprocesses: Array.from(resolvedSubprocesses),
    missingSubprocesses,
    parsedFilesCount: parsedFiles.length,
    parsedFileNames: parsedFiles
  };
};

window.populatePmgAllStepsFromBpmnBatch = function(batchResult) {
  window.pmgBatchResult = batchResult;
  window.pmgRootProcesses = batchResult.rootProcesses || [batchResult.rootProcess];
  window.pmgSharedSubprocesses = batchResult.sharedSubprocesses || [];

  // Par défaut lors d'un import (1 ou N projets), afficher la vue globale englobant tous les projets
  window.pmgSelectedProjectId = 'all';
  window.pmgParentFilter = 'all';
  if (window.pmgProjectMetadataById && typeof window.pmgProjectMetadataById === 'object') {
    delete window.pmgProjectMetadataById['all'];
  }
  [
    { inputId: 'pmgFilterStep3Parent', key: 'step3' },
    { inputId: 'pmgFilterStep4Parent', key: 'step4' },
    { inputId: 'pmgFilterStep5Parent', key: 'step5' }
  ].forEach(({ inputId, key }) => {
    const inp = document.getElementById(inputId);
    if (inp) {
      inp.value = '';
      inp.classList.remove('has-filter');
    }
    if (window.pmgColFilters && window.pmgColFilters[key]) {
      window.pmgColFilters[key].parent = '';
    }
  });

  const root = batchResult.rootProcess || (batchResult.rootProcesses && batchResult.rootProcesses[0]) || {};
  let activities = batchResult.structuredActivities || [];

  // Sort activities by active ordering mode
  activities = window.sortPmgActivities(activities, window.pmgActivityOrderMode);

  window.pmgTempSubprocesses = activities;
  window.pmgActivities = activities.map(a => ({
    id: a.id,
    uniqueId: a.uniqueId,
    name: a.name,
    type: a.type,
    typeLabel: a.typeLabel,
    entity: a.entity,
    userGroup: a.userGroup,
    userGroupWarning: a.userGroupWarning,
    inputs: a.inputs,
    outputs: a.outputs,
    inputMappings: a.inputMappings || [],
    outputMappings: a.outputMappings || [],
    realizationMode: a.realizationMode,
    applicableCase: a.applicableCase,
    gatewayConditions: Array.isArray(a.gatewayConditions) ? a.gatewayConditions.slice() : [],
    precedingActivityNames: Array.isArray(a.precedingActivityNames) ? a.precedingActivityNames.slice() : (a.precedingActivityName ? [a.precedingActivityName] : []),
    precedingActivityName: a.precedingActivityName || (Array.isArray(a.precedingActivityNames) ? (a.precedingActivityNames[0] || '') : ''),
    comment: a.comment,
    calledElement: a.calledElement,
    targetMissing: a.targetMissing,
    parentId: a.parentId,
    level: a.level,
    rootParentId: a.rootParentId,
    rootParentName: a.rootParentName,
    parentProcessId: a.parentProcessId,
    parentProcessName: a.parentProcessName,
    fileName: a.fileName || '',
    isSharedSubprocess: a.isSharedSubprocess,
    sharedParentNames: a.sharedParentNames,
    callers: a.callers,
    flowOrder: a.flowOrder,
    diagramX: a.diagramX,
    diagramY: a.diagramY,
    xmlOrder: a.xmlOrder,
    orderIndex: a.orderIndex
  }));

  window.pmgProcessDetails = window.buildPmgMetadataForScope(batchResult, 'all', activities);

  if (document.getElementById('pmgProcessNameStep')) document.getElementById('pmgProcessNameStep').value = window.pmgProcessDetails.name;
  if (document.getElementById('pmgProcessIdStep')) document.getElementById('pmgProcessIdStep').value = window.pmgProcessDetails.id;
  if (document.getElementById('pmgProcessOwnerStep')) document.getElementById('pmgProcessOwnerStep').value = window.pmgProcessDetails.owner;
  if (document.getElementById('pmgExporterStep')) document.getElementById('pmgExporterStep').value = window.pmgProcessDetails.exporter;
  if (document.getElementById('pmgProcessVersionStep')) document.getElementById('pmgProcessVersionStep').value = window.pmgProcessDetails.version;
  if (document.getElementById('pmgPlatformVersionStep')) document.getElementById('pmgPlatformVersionStep').value = window.pmgProcessDetails.platformVersion || '';
  if (document.getElementById('pmgProjectBadgesStep')) document.getElementById('pmgProjectBadgesStep').value = window.pmgProcessDetails.badges;
  if (document.getElementById('pmgDefaultProcessFilleStep')) document.getElementById('pmgDefaultProcessFilleStep').value = window.pmgProcessDetails.defaultFille;
  if (document.getElementById('pmgProcessDescStep')) document.getElementById('pmgProcessDescStep').value = window.pmgProcessDetails.desc;
  window.syncPmgStep1Metadata();

  if (window.renderPmgParentFilterBar) window.renderPmgParentFilterBar();
  if (window.pmgUiViewMode === 'camunda') {
    window.pmgCamundaSelectedProject = null;
    window.pmgCamundaSelectedFile = null;
    window.pmgCamundaPopulateFileSelect(true);
    window.pmgCamundaLoadSelectedFile();
  } else {
    if (window.renderPmgVisualTree) window.renderPmgVisualTree(activities);
    if (window.isPmgCamundaCompanionMode && window.isPmgCamundaCompanionMode() && window.showPmgCamundaCompanion) {
      window.showPmgCamundaCompanion();
    }
  }
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgDataLineageAudit) window.renderPmgDataLineageAudit();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();

  for (let s = 1; s <= 5; s++) {
    const node = document.getElementById('step-node-' + s);
    if (node) {
      node.classList.remove('disabled');
      if (s === 1) node.className = 'step-node active';
      else node.className = 'step-node completed';
    }
  }

  const btnNext1 = document.getElementById('btnPmgStep1Next');
  if (btnNext1) btnNext1.disabled = false;

  window.renderAllPmgStepKpis();
  window.renderPmgBatchSummary(batchResult);
  window.savePmgStateToLocalStorage();
};

window.renderAllPmgStepKpis = function() {
  window.renderPmgStep1Kpis();
  window.renderPmgStep2Kpis();
  window.renderPmgStep3Kpis();
  window.renderPmgStep4Kpis();
  window.renderPmgStep5Kpis();
};

window.renderPmgStep1Kpis = function() {
  const container = document.getElementById('pmgStep1Kpis');
  if (!container) return;

  const details = window.pmgProcessDetails || {};
  const fields = [
    details.name,
    details.id,
    details.owner,
    details.exporter,
    details.version,
    details.platformVersion,
    details.badges,
    details.defaultFille,
    details.desc
  ];
  const filledCount = fields.filter(f => f && String(f).trim().length > 0).length;
  const pct = Math.round((filledCount / fields.length) * 100);

  const acts = typeof window.getPmgProjectScopedActivities === 'function'
    ? window.getPmgProjectScopedActivities()
    : (window.pmgTempSubprocesses || window.pmgActivities || []);
  const isScoped = window.pmgSelectedProjectId && window.pmgSelectedProjectId !== 'all';
  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);
  const isGlobalMulti = !isScoped && roots.length > 1;

  const rootCardLabel = isGlobalMulti ? 'Projets Importés (Global)' : 'Processus Racine';
  const rootCardVal = isGlobalMulti
    ? `${roots.length} projets (${roots.map((_, i) => `P${i + 1}`).join(', ')})`
    : (details.name ? (details.name.length > 20 ? details.name.substring(0, 18) + '...' : details.name) : 'Non défini');
  const rootCardTitle = isGlobalMulti
    ? roots.map((r, i) => `P${i + 1}: ${r.name} (${r.id})`).join(' | ')
    : (details.name || '');
  const rootNamesSub = roots.map(r => r.name).join(' · ');
  const rootCardSub = isGlobalMulti
    ? `${batch.parsedFilesCount || 0} fichiers BPMN · ${escHtml(rootNamesSub.length > 34 ? rootNamesSub.substring(0, 32) + '...' : rootNamesSub)}`
    : `ID: <code>${escHtml(details.id || 'N/A')}</code>`;
  const actsSub = isScoped
    ? 'Activités du projet sélectionné'
    : (isGlobalMulti ? `Total combiné sur ${roots.length} projets` : 'Prêtes pour arborescence');
  const exporterRaw = String(details.exporter || '').trim();
  const exporterParts = exporterRaw ? exporterRaw.split(' | ').map(s => s.trim()).filter(Boolean) : [];
  const exporterHtml = exporterParts.length > 1
    ? exporterParts.map(p => `<div style="line-height:1.3;">${escHtml(p)}</div>`).join('')
    : escHtml(exporterRaw || '—');
  const versionRaw = String(details.version || '').trim();
  const platformRaw = String(details.platformVersion || '').trim();
  const isMultiMetaLine = exporterParts.length > 1 || versionRaw.includes(' | ') || platformRaw.includes(' | ') || versionRaw.length > 18 || platformRaw.length > 26;
  const modelerSubHtml = isMultiMetaLine
    ? `<div style="line-height:1.35;"><strong>Process :</strong> ${escHtml(versionRaw || '—')}</div><div style="line-height:1.35;"><strong>Plateforme :</strong> ${escHtml(platformRaw || '—')}</div>`
    : `Process : ${escHtml(versionRaw || '—')} · Plateforme : ${escHtml(platformRaw || '—')}`;

  container.innerHTML = `
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Complétude Métadonnées</div>
      <div class="pmg-kpi-val" style="color:${pct >= 70 ? 'var(--ok)' : 'var(--warn)'}">${pct}%</div>
      <div class="pmg-kpi-sub">${filledCount} / ${fields.length} champs renseignés</div>
    </div>
    <div class="pmg-kpi-item" title="${escAttr(rootCardTitle)}">
      <div class="pmg-kpi-label">${rootCardLabel}</div>
      <div class="pmg-kpi-val" style="font-size:15px; color:var(--brand-primary);">${escHtml(rootCardVal)}</div>
      <div class="pmg-kpi-sub">${rootCardSub}</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Activités Détectées</div>
      <div class="pmg-kpi-val" style="color:var(--ok);">${acts.length}</div>
      <div class="pmg-kpi-sub">${actsSub}</div>
    </div>
    <div class="pmg-kpi-item" title="${escAttr([exporterRaw, versionRaw ? 'Process : ' + versionRaw : '', platformRaw ? 'Plateforme : ' + platformRaw : ''].filter(Boolean).join(' — '))}">
      <div class="pmg-kpi-label">Outil Modélisateur</div>
      <div class="pmg-kpi-val" style="font-size:${exporterParts.length > 1 ? '12px' : '13.5px'}; color:#64748b; line-height:1.3;">${exporterHtml}</div>
      <div class="pmg-kpi-sub" style="margin-top:4px;">${modelerSubHtml}</div>
    </div>
  `;
};

window.renderPmgStep2Kpis = function() {
  const container = document.getElementById('pmgStep2Kpis');
  if (!container) return;

  const acts = window.pmgTempSubprocesses || window.pmgActivities || [];
  if (acts.length === 0) {
    container.innerHTML = '<span style="color:var(--text-tertiary); font-size:12px;">Chargez des fichiers BPMN pour afficher les statistiques d\'arborescence.</span>';
    return;
  }

  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);
  const isGlobalMulti = (!window.pmgSelectedProjectId || window.pmgSelectedProjectId === 'all')
    && (!window.pmgParentFilter || window.pmgParentFilter === 'all')
    && roots.length > 1;

  const scopedActsForMax = typeof window.getPmgProjectScopedActivities === 'function'
    ? window.getPmgProjectScopedActivities()
    : acts;
  const treeMax = window.getPmgTreeMaxLevel(scopedActsForMax.length ? scopedActsForMax : acts);
  // Clamp si l'arbre a moins de niveaux que la limite mémorisée
  if (window.pmgMaxDisplayLevel != null && window.pmgMaxDisplayLevel > treeMax) {
    window.pmgMaxDisplayLevel = treeMax;
  }
  const filteredActs = typeof window.getPmgFilteredActivities === 'function' ? window.getPmgFilteredActivities() : acts;
  const displayMax = window.getPmgMaxDisplayLevel();
  const isLimited = window.pmgMaxDisplayLevel != null && window.pmgMaxDisplayLevel < treeMax;
  const userTasks = filteredActs.filter(a => (a.type || '').toLowerCase().includes('user')).length;
  const serviceTasks = filteredActs.filter(a => (a.type || '').toLowerCase().includes('service') || (a.type || '').toLowerCase().includes('script')).length;
  const callActs = filteredActs.filter(a => (a.type || '').toLowerCase().includes('call') || (a.type || '').toLowerCase().includes('sous-processus')).length;

  const volumeLabel = filteredActs.length === acts.length 
    ? `${acts.length}` 
    : `${filteredActs.length} / ${acts.length}`;
  const volumeSub = filteredActs.length === acts.length 
    ? 'Activités & flux extraits' 
    : `Activités filtrées (${acts.length} au total)`;

  let levelOpts = `<option value="all"${window.pmgMaxDisplayLevel == null ? ' selected' : ''}>Tous (${treeMax})</option>`;
  for (let n = 1; n <= treeMax; n++) {
    const sel = window.pmgMaxDisplayLevel === n ? ' selected' : '';
    levelOpts += `<option value="${n}"${sel}>Jusqu'au niveau ${n}</option>`;
  }

  let perProjectDepthHtml = '';
  if (isGlobalMulti) {
    const chips = roots.map((r, idx) => {
      const projActs = acts.filter(a => a && a.rootParentId === r.id);
      const projMax = projActs.length ? window.getPmgTreeMaxLevel(projActs) : 0;
      return `<span class="pmg-depth-proj-chip" title="${escAttr(`P${idx + 1} : ${r.name || r.id} — ${projMax} niveau(x)`)}"><strong>P${idx + 1}</strong> Niv. ${projMax}</span>`;
    }).join('');
    perProjectDepthHtml = `<div class="pmg-depth-per-project">${chips}</div>`;
  }

  container.innerHTML = `
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Volume Affiché &amp; Export</div>
      <div class="pmg-kpi-val" style="color:var(--brand-primary);">${volumeLabel}</div>
      <div class="pmg-kpi-sub">${volumeSub}</div>
    </div>
    <div class="pmg-kpi-item pmg-kpi-item--depth">
      <div class="pmg-kpi-label">Profondeur d'Arbre</div>
      <div class="pmg-kpi-val" style="color:${isLimited || displayMax > 3 ? '#8b5cf6' : '#009cd7'};">Niveau ${displayMax}${isLimited ? ' / ' + treeMax : ''}</div>
      <label class="pmg-kpi-sub pmg-depth-limit-label" for="pmgMaxDisplayLevelSelect">Afficher jusqu'à
        <select id="pmgMaxDisplayLevelSelect" class="pmg-depth-limit-select" title="Limiter l'affichage hiérarchique sur toutes les étapes" onchange="onPmgMaxDisplayLevelChange(this.value)">
          ${levelOpts}
        </select>
      </label>
      ${perProjectDepthHtml}
      <div class="pmg-kpi-sub">${isLimited ? 'Niveaux &gt; ' + displayMax + ' masqués (toutes étapes)' : 'Hiérarchie active'}</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Tâches Humaines (User)</div>
      <div class="pmg-kpi-val" style="color:#ea5b0c;">${userTasks}</div>
      <div class="pmg-kpi-sub">Interactives avec opérateurs</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Automatisations &amp; Calls</div>
      <div class="pmg-kpi-val" style="color:var(--ok);">${serviceTasks + callActs}</div>
      <div class="pmg-kpi-sub">${serviceTasks} services/scripts, ${callActs} sous-processus</div>
    </div>
  `;
};

window.renderPmgStep3Kpis = function() {
  const container = document.getElementById('pmgStep3Kpis');
  if (!container) return;

  const acts = typeof window.getPmgProjectScopedActivities === 'function'
    ? window.getPmgProjectScopedActivities()
    : (window.pmgTempSubprocesses || window.pmgActivities || []);
  if (acts.length === 0) return;

  const userTasks = acts.filter(a => (a.type || '').toLowerCase().includes('user'));
  const userTasksWithGroup = userTasks.filter(a => a.userGroup && a.userGroup.trim().length > 0);
  const userTasksWithoutGroup = userTasks.length - userTasksWithGroup.length;

  const actsWithEntity = acts.filter(a => a.entity && a.entity.trim().length > 0 && a.entity !== 'Non défini');
  const entityCoverage = acts.length > 0 ? Math.round((actsWithEntity.length / acts.length) * 100) : 0;

  const uniqueEntities = new Set(acts.map(a => a.entity).filter(Boolean));

  container.innerHTML = `
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Couverture Entités</div>
      <div class="pmg-kpi-val" style="color:${entityCoverage >= 80 ? 'var(--ok)' : 'var(--warn)'};">${entityCoverage}%</div>
      <div class="pmg-kpi-sub">${actsWithEntity.length} / ${acts.length} tâches assignées</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">User Tasks Qualifiées</div>
      <div class="pmg-kpi-val" style="color:var(--ok);">${userTasksWithGroup.length} / ${userTasks.length}</div>
      <div class="pmg-kpi-sub">Avec groupe candidat BPMN</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Warnings User Tasks</div>
      <div class="pmg-kpi-val" style="color:${userTasksWithoutGroup > 0 ? '#ef4444' : 'var(--ok)'};">
        ${userTasksWithoutGroup > 0 ? `⚠️ ${userTasksWithoutGroup}` : '✅ 0'}
      </div>
      <div class="pmg-kpi-sub">${userTasksWithoutGroup > 0 ? 'Sans groupe candidat' : 'Toutes les User Tasks sont assignées'}</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Rôles &amp; Entités Distincts</div>
      <div class="pmg-kpi-val" style="color:var(--brand-primary);">${uniqueEntities.size}</div>
    </div>
  `;
};

window.renderPmgStep4Kpis = function() {
  const container = document.getElementById('pmgStep4Kpis');
  if (!container) return;

  const acts = typeof window.getPmgProjectScopedActivities === 'function'
    ? window.getPmgProjectScopedActivities()
    : (window.pmgTempSubprocesses || window.pmgActivities || []);
  if (acts.length === 0) return;

  const uniqueInputs = new Set();
  const uniqueOutputs = new Set();
  const allVars = new Set();
  let actsWithIo = 0;

  acts.forEach(a => {
    const hasIn = a.inputs && a.inputs.length > 0;
    const hasOut = a.outputs && a.outputs.length > 0;
    if (hasIn || hasOut) actsWithIo++;

    (a.inputs || []).forEach(v => {
      const clean = getVarName(v);
      if (clean) { uniqueInputs.add(clean); allVars.add(clean); }
    });
    (a.outputs || []).forEach(v => {
      const clean = getVarName(v);
      if (clean) { uniqueOutputs.add(clean); allVars.add(clean); }
    });
  });

  const ioCoverage = acts.length > 0 ? Math.round((actsWithIo / acts.length) * 100) : 0;

  container.innerHTML = `
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Variables Uniques I/O</div>
      <div class="pmg-kpi-val" style="color:var(--brand-primary);">${allVars.size}</div>
      <div class="pmg-kpi-sub">Dictionnaire de données</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Couverture Flux I/O</div>
      <div class="pmg-kpi-val" style="color:${ioCoverage >= 70 ? 'var(--ok)' : 'var(--warn)'};">${ioCoverage}%</div>
      <div class="pmg-kpi-sub">${actsWithIo} / ${acts.length} activités avec I/O</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Variables d'Entrée (Inputs)</div>
      <div class="pmg-kpi-val" style="color:#009cd7;">${uniqueInputs.size}</div>
      <div class="pmg-kpi-sub">Consommées par les tâches</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Variables de Sortie (Outputs)</div>
      <div class="pmg-kpi-val" style="color:#10b981;">${uniqueOutputs.size}</div>
      <div class="pmg-kpi-sub">Générées par les tâches</div>
    </div>
  `;
};

window.renderPmgStep5Kpis = function() {
  const container = document.getElementById('pmgStep5Kpis');
  if (!container) return;

  const acts = typeof window.getPmgProjectScopedActivities === 'function'
    ? window.getPmgProjectScopedActivities()
    : (window.pmgTempSubprocesses || window.pmgActivities || []);
  if (acts.length === 0) return;

  const modeCounts = {};
  let actsWithCase = 0;
  let actsWithComment = 0;

  acts.forEach(a => {
    const m = a.realizationMode || 'Manuelle';
    modeCounts[m] = (modeCounts[m] || 0) + 1;
    if (a.applicableCase && a.applicableCase.trim().length > 0) actsWithCase++;
    if (a.comment && a.comment.trim().length > 0) actsWithComment++;
  });

  const caseCoverage = acts.length > 0 ? Math.round((actsWithCase / acts.length) * 100) : 0;
  const docPctRaw = acts.length > 0 ? (actsWithComment / acts.length) * 100 : 0;
  const docPctRounded1 = Math.round(docPctRaw * 10) / 10;
  const docCoverageLabel = Number.isInteger(docPctRounded1)
    ? `${docPctRounded1}%`
    : `${docPctRounded1.toFixed(1)}%`;

  container.innerHTML = `
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Modes de Réalisation</div>
      <div class="pmg-kpi-val" style="font-size:14px; color:var(--text-primary); gap:4px; flex-wrap:wrap;">
        <span class="pmg-badge-ok">${modeCounts['Automatique'] || 0} Auto</span>
        <span class="pmg-badge-info">${modeCounts['SP0'] || 0} SP0</span>
        <span class="pmg-badge-warn">${modeCounts['Call Activity'] || 0} Call</span>
      </div>
      <div class="pmg-kpi-sub">${modeCounts['Manuelle'] || 0} manuelles</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Conditions Détectées (Gateways)</div>
      <div class="pmg-kpi-val" style="color:#009cd7;">${actsWithCase} (${caseCoverage}%)</div>
      <div class="pmg-kpi-sub">Cas d'applicabilité BPMN</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Documentation &amp; Notes</div>
      <div class="pmg-kpi-val" style="color:${docPctRaw >= 50 ? 'var(--ok)' : '#64748b'};">${docCoverageLabel}</div>
      <div class="pmg-kpi-sub">${actsWithComment} / ${acts.length} commentaires renseignés</div>
    </div>
    <div class="pmg-kpi-item">
      <div class="pmg-kpi-label">Statut Global PMG</div>
      <div class="pmg-kpi-val" style="color:var(--ok);">Prêt à finaliser</div>
      <div class="pmg-kpi-sub">Exportation Excel / PDF active</div>
    </div>
  `;
};


window.renderPmgBatchSummary = function(batchResult) {
  const container = document.getElementById('pmgOneShotSummaryContainer');
  if (!container) return;

  container.style.display = 'block';

  const totalActs = batchResult.structuredActivities.length;
  const uniqueLanes = new Set(
    batchResult.structuredActivities
      .map(a => a.entity)
      .filter(e => e && e !== 'Non défini')
  );
  const totalIoVars = new Set();
  batchResult.structuredActivities.forEach(a => {
    (a.inputs || []).forEach(v => {
      const clean = getVarName(v);
      if (clean) totalIoVars.add(clean);
    });
    (a.outputs || []).forEach(v => {
      const clean = getVarName(v);
      if (clean) totalIoVars.add(clean);
    });
  });

  const subprocsCount = batchResult.resolvedSubprocesses.length;
  const missingCount = batchResult.missingSubprocesses.length;

  let missingHtml = '';
  if (missingCount > 0) {
    const missingItems = batchResult.missingSubprocesses.map(m =>
      `<li style="margin: 0 0 6px; line-height: 1.45;"><code>${escHtml(m.calledElement)}</code> <span style="opacity:0.85;">(appelé par <em>${escHtml(m.calledBy)}</em>)</span></li>`
    ).join('');
    missingHtml = `
      <details class="pmg-missing-ca-collapse" style="margin-top: 10px; padding: 8px 12px; background: rgba(245, 158, 11, 0.1); border-left: 3px solid var(--warn); border-radius: 4px; font-size: 11.5px; color: var(--warn);">
        <summary class="pmg-missing-ca-summary" style="cursor: pointer; user-select: none; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
          <span>⚠️ <strong>${missingCount} Call Activity cible(s) non trouvée(s) dans le lot</strong> — cliquez pour afficher</span>
          <span class="pmg-missing-ca-chevron" aria-hidden="true">▼</span>
        </summary>
        <ul style="margin: 10px 0 0; padding: 0 0 0 18px; max-height: 220px; overflow-y: auto; color: var(--text-secondary);">
          ${missingItems}
        </ul>
      </details>
    `;
  }

  const projects = Array.isArray(batchResult.projectSummaries) && batchResult.projectSummaries.length > 0
    ? batchResult.projectSummaries
    : (batchResult.rootProcesses || (batchResult.rootProcess ? [batchResult.rootProcess] : [])).map(r => ({
        id: r.id,
        name: r.name || r.id,
        fileName: r.fileName || '',
        versionTag: r.versionTag || '',
        platformVersion: r.platformVersion || '',
        linkedSubprocesses: [],
        sharedSubprocessesCount: 0,
        activityCount: batchResult.structuredActivities.filter(a => a.rootParentId === r.id).length,
        missingCount: 0
      }));
  const isMultiProject = projects.length > 1;
  const headerSubtitle = isMultiProject
    ? `<strong style="color: var(--brand-primary);">${projects.length} projets BPMN chargés</strong> dans le même volet (${projects.map((p, i) => `P${i + 1}: ${escHtml(p.name)}`).join(' • ')})`
    : `Processus Racine détecté : <strong style="color: var(--brand-primary);">${escHtml(batchResult.rootProcess?.name || '')}</strong> (<code>${escHtml(batchResult.rootProcess?.id || '')}</code>)`;

  const projectCardsHtml = projects.length > 0 ? `
    <div class="pmg-multiproject-grid">
      ${projects.map((proj, idx) => {
        const subCount = (proj.linkedSubprocesses || []).length;
        const metaParts = [];
        if (proj.versionTag) metaParts.push(`<span class="pmg-project-meta-tag">${escHtml(proj.versionTag)}</span>`);
        if (proj.platformVersion) metaParts.push(`<span class="pmg-project-meta-tag">${escHtml(proj.platformVersion)}</span>`);
        const removeBtn = projects.length > 1
          ? `<button type="button" class="pmg-project-remove-btn" onclick="removePmgProject('${escAttr(proj.id)}')" title="Retirer ce projet du lot" aria-label="Retirer ce projet">✕</button>`
          : '';
        const projMissing = Array.isArray(proj.missingSubprocesses)
          ? proj.missingSubprocesses
          : (batchResult.missingSubprocesses || []).filter(m => m.rootParentId === proj.id);
        const projMissingHtml = projMissing.length > 0
          ? `<details class="pmg-missing-ca-collapse" style="margin-top: 6px; padding: 7px 10px; background: rgba(245, 158, 11, 0.1); border-left: 3px solid var(--warn); border-radius: 6px; font-size: 11.5px; color: var(--warn);">
              <summary class="pmg-missing-ca-summary" style="cursor: pointer; user-select: none; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <span>⚠️ <strong>${projMissing.length} Call Activity cible(s) non trouvée(s)</strong> — cliquer pour afficher</span>
                <span class="pmg-missing-ca-chevron" aria-hidden="true">▼</span>
              </summary>
              <ul style="margin: 8px 0 0; padding: 0 0 0 18px; max-height: 180px; overflow-y: auto; color: var(--text-secondary);">
                ${projMissing.map(m => `<li style="margin: 0 0 5px; line-height: 1.4;"><code>${escHtml(m.calledElement)}</code> <span style="opacity:0.85;">(appelé par <em>${escHtml(m.calledBy)}</em>)</span></li>`).join('')}
              </ul>
            </details>`
          : '';
        const isSelected = window.pmgSelectedProjectId === proj.id;
        const selectedBadge = isSelected
          ? `<span class="pmg-project-active-tag">✓ Actif</span>`
          : '';
        return `
          <div class="pmg-project-card ${isSelected ? 'is-selected' : ''}" onclick="if(!event.target.closest('button, details, summary, ul')) selectPmgProject('${escAttr(proj.id)}', 1);" title="Cliquer pour sélectionner ce projet et afficher ses 5 étapes">
            <div class="pmg-project-card-top">
              <div class="pmg-project-card-identity">
                <span class="pmg-project-index-pill">P${idx + 1}</span>
                <div class="pmg-project-card-text">
                  <div class="pmg-project-card-title" title="${escAttr(proj.name)}">${escHtml(proj.name)} ${selectedBadge}</div>
                  <div class="pmg-project-card-id" title="${escAttr(proj.id)}"><code>${escHtml(proj.id)}</code></div>
                </div>
              </div>
              <div class="pmg-project-card-actions">
                <button type="button" class="btn-ghost pmg-project-focus-btn" onclick="focusPmgProject('${escAttr(proj.id)}')" title="Ouvrir la vue Camunda BPMN de ce projet">🗺️ Voir le process BPMN</button>
                ${removeBtn}
              </div>
            </div>
            <div class="pmg-project-card-stats">
              <span>🔗 <strong>${subCount}</strong> sous-processus lié${subCount > 1 ? 's' : ''}</span>
              <span>⚡ <strong>${proj.activityCount}</strong> activité${proj.activityCount > 1 ? 's' : ''}</span>
              ${projMissing.length === 0 ? '<span style="color:var(--ok); font-weight:600;">✅ 0 warning</span>' : `<span style="color:var(--warn); font-weight:600;">⚠️ ${projMissing.length} warning${projMissing.length > 1 ? 's' : ''}</span>`}
              ${metaParts.join('')}
            </div>
            ${projMissingHtml}
          </div>
        `;
      }).join('')}
    </div>
  ` : '';

  const orphanList = Array.isArray(batchResult.orphanProcesses) ? batchResult.orphanProcesses : [];
  const orphansHtml = orphanList.length > 0
    ? `<details class="pmg-missing-ca-collapse" style="margin-top: 10px; padding: 8px 12px; background: rgba(100, 116, 139, 0.08); border-left: 3px solid #64748b; border-radius: 6px; font-size: 11.5px; color: var(--text-secondary);">
        <summary class="pmg-missing-ca-summary" style="cursor: pointer; user-select: none; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
          <span>📎 <strong>${orphanList.length} processus non relié${orphanList.length > 1 ? 's' : ''} (orphelin${orphanList.length > 1 ? 's' : ''})</strong> — non appelé${orphanList.length > 1 ? 's' : ''} par un Call Activity du lot</span>
          <span class="pmg-missing-ca-chevron" aria-hidden="true">▼</span>
        </summary>
        <ul style="margin: 8px 0 0; padding: 0 0 0 18px; max-height: 180px; overflow-y: auto; color: var(--text-secondary);">
          ${orphanList.map(o => `<li style="margin: 0 0 5px; line-height: 1.4;"><strong>${escHtml(o.name || o.id)}</strong> (<code>${escHtml(o.id)}</code>)${o.fileName ? ` — <em>${escHtml(o.fileName)}</em>` : ''}</li>`).join('')}
        </ul>
      </details>`
    : '';

  const activeProj = (window.pmgSelectedProjectId && window.pmgSelectedProjectId !== 'all')
    ? projects.find(p => p.id === window.pmgSelectedProjectId) || null
    : null;
  const metricActs = activeProj
    ? batchResult.structuredActivities.filter(a => a && a.rootParentId === activeProj.id)
    : batchResult.structuredActivities;
  const metricTotalActs = metricActs.length;
  const metricUniqueLanes = new Set(
    metricActs.map(a => a.entity).filter(e => e && e !== 'Non défini')
  );
  const metricIoVars = new Set();
  metricActs.forEach(a => {
    (a.inputs || []).forEach(v => {
      const clean = getVarName(v);
      if (clean) metricIoVars.add(clean);
    });
    (a.outputs || []).forEach(v => {
      const clean = getVarName(v);
      if (clean) metricIoVars.add(clean);
    });
  });
  let metricFilesCount = batchResult.parsedFilesCount;
  let metricSubprocsCount = subprocsCount;
  if (activeProj) {
    const projFiles = new Set();
    if (activeProj.fileName) projFiles.add(activeProj.fileName);
    const catalog = batchResult.processCatalog || new Map();
    (activeProj.linkedSubprocesses || []).forEach(spId => {
      const sp = catalog.get(spId);
      if (sp && sp.fileName) projFiles.add(sp.fileName);
    });
    metricActs.forEach(a => {
      if (a && a.fileName) projFiles.add(a.fileName);
    });
    metricFilesCount = projFiles.size || 1;
    metricSubprocsCount = (activeProj.linkedSubprocesses || []).length;
  }

  const activeLabel = activeProj
    ? (() => {
        const idx = projects.findIndex(p => p.id === activeProj.id);
        const shortName = activeProj.name.length > 24 ? activeProj.name.substring(0, 22) + '…' : activeProj.name;
        return `P${idx + 1} : ${shortName}`;
      })()
    : `Tous (${projects.length})`;

  const projectMenuItems = [
    `<button type="button" class="pmg-summary-project-option ${!activeProj ? 'is-active' : ''}" onclick="event.stopPropagation(); closePmgSummaryProjectMenu(); selectPmgProject('all', 1, false);">
      <span class="pmg-summary-opt-left">
        <span class="pmg-summary-opt-pill pmg-summary-opt-pill--all">🌐</span>
        <span class="pmg-summary-opt-name">Tous les projets (${projects.length})</span>
      </span>
      <span class="pmg-summary-opt-right">${!activeProj ? '✓' : ''}</span>
    </button>`,
    ...projects.map((p, i) => {
      const isAct = activeProj && activeProj.id === p.id;
      return `<button type="button" class="pmg-summary-project-option ${isAct ? 'is-active' : ''}" onclick="event.stopPropagation(); closePmgSummaryProjectMenu(); selectPmgProject('${escAttr(p.id)}', 1, false);" title="${escAttr(p.name)}">
        <span class="pmg-summary-opt-left">
          <span class="pmg-summary-opt-pill">P${i + 1}</span>
          <span class="pmg-summary-opt-name">${escHtml(p.name)}</span>
        </span>
        <span class="pmg-summary-opt-right">${p.activityCount} act.${isAct ? ' ✓' : ''}</span>
      </button>`;
    })
  ].join('');

  container.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 12px;">
      <div style="display: flex; align-items: center; gap: 10px;">
        <span style="font-size: 18px;">${isMultiProject ? '🗂️' : '📊'}</span>
        <div>
          <strong style="font-size: 14px; color: var(--text-primary);">${isMultiProject ? 'Synthèse Multi-Projets BPMN' : "Synthèse de l'Analyse BPMN One-Shot"}</strong>
          <div style="font-size: 12px; color: var(--text-secondary);">
            ${headerSubtitle}
          </div>
        </div>
      </div>
      <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
        ${isMultiProject && window.pmgSelectedProjectId && window.pmgSelectedProjectId !== 'all'
          ? `<button type="button" class="btn-ghost" style="padding: 9px 14px; font-size: 12.5px;" onclick="selectPmgProject('all', 1, false)" title="Afficher tous les projets combinés dans les 5 étapes">🌐 Tous les projets</button>`
          : ''}
        <button type="button" class="btn-ghost pmg-io-copy-btn" style="padding: 9px 14px; font-size: 12.5px;" onclick="triggerPmgAddProjectFiles()" title="Importer des fichiers BPMN supplémentaires dans ce même volet PMG">
          ➕ Ajouter un projet BPMN
        </button>
        <button class="btn-primary" style="padding: 9px 18px; font-size: 12.5px; font-weight: 700; box-shadow: 0 2px 10px rgba(0, 156, 215, 0.25); display: flex; align-items: center; gap: 8px;" onclick="validatePmgStep5AndFinish()">
          ⚡ Générer la Matrice PMG Directement (1-Clic)
          <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.5" fill="none">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </button>
      </div>
    </div>

    <!-- Badges Métriques (dynamiques selon le projet choisi) -->
    <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; align-items: center;">
      <div class="pmg-summary-project-dropdown" id="pmgSummaryProjectDropdown">
        <button type="button" id="pmgSummaryProjectSelect" class="pmg-summary-project-pill ${activeProj ? 'is-filtered' : ''}" onclick="event.stopPropagation(); togglePmgSummaryProjectMenu();" aria-haspopup="listbox" aria-expanded="false" title="Choisir un projet pour filtrer les métriques et les 5 étapes">
          <span>🗂️ Projets (Pères) :</span>
          <strong class="pmg-summary-project-label">${escHtml(activeLabel)}</strong>
          <span class="pmg-summary-project-caret" aria-hidden="true">▾</span>
        </button>
        <div id="pmgSummaryProjectMenu" class="pmg-summary-project-menu" role="listbox" hidden>
          ${projectMenuItems}
        </div>
      </div>
      <div style="background: var(--bg-card); padding: 8px 14px; border-radius: var(--border-radius-sm); border: 1px solid var(--border-color); font-size: 12px; display: flex; align-items: center; gap: 6px;">
        📁 Fichiers BPMN : <strong>${metricFilesCount}</strong>
      </div>
      <div style="background: var(--bg-card); padding: 8px 14px; border-radius: var(--border-radius-sm); border: 1px solid var(--border-color); font-size: 12px; display: flex; align-items: center; gap: 6px;">
        🔗 Sous-processus reliés : <strong style="color: var(--brand-primary);">${metricSubprocsCount}</strong>
      </div>
      <div style="background: var(--bg-card); padding: 8px 14px; border-radius: var(--border-radius-sm); border: 1px solid var(--border-color); font-size: 12px; display: flex; align-items: center; gap: 6px;">
        ⚡ Total Activités : <strong style="color: var(--ok);">${metricTotalActs}</strong>
      </div>
      <div style="background: var(--bg-card); padding: 8px 14px; border-radius: var(--border-radius-sm); border: 1px solid var(--border-color); font-size: 12px; display: flex; align-items: center; gap: 6px;">
        🔄 Variables I/O : <strong>${metricIoVars.size}</strong>
      </div>
      <div style="background: var(--bg-card); padding: 8px 14px; border-radius: var(--border-radius-sm); border: 1px solid var(--border-color); font-size: 12px; display: flex; align-items: center; gap: 6px;">
        👥 Acteurs : <strong title="DCI / CDD / OPS détectés via codes couleur des activités">${metricUniqueLanes.size}</strong>
      </div>
    </div>
    ${projectCardsHtml}
    ${orphansHtml}
    ${projects.length === 0 ? missingHtml : ''}
  `;
};

window.loadPmgDemoBpmnSuite = function() {
  const parent1Bpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Def_Orchestration" targetNamespace="http://bpmn.io/schema/bpmn" exporter="Camunda Modeler" exporterVersion="5.44.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.8.0">
  <bpmn:collaboration id="Collaboration_Parent1">
    <bpmn:participant id="Participant_Commerce" name="Direction Commerciale &amp; Ventes" processRef="Process_Orchestration_Commande" />
  </bpmn:collaboration>
  <bpmn:process id="Process_Orchestration_Commande" name="P1 : Orchestration Traitement Commande Client" isExecutable="true">
    <bpmn:extensionElements>
      <zeebe:versionTag value="version 2.1.0" />
    </bpmn:extensionElements>
    <bpmn:documentation>Processus parent principal d'orchestration pour le traitement et la livraison des commandes clients.</bpmn:documentation>
    <bpmn:laneSet id="LaneSet_1">
      <bpmn:lane id="Lane_Adv" name="Administration des Ventes (ADV)">
        <bpmn:flowNodeRef>Start_Commande</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Qualifier_Commande</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Call_Validation_Risque</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_Supervision" name="Supervision &amp; Finance">
        <bpmn:flowNodeRef>Call_Paiement_Facturation</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Call_Expedition_Logistique</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_Commande</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_Commande" name="Commande reçue" />
    <bpmn:userTask id="Task_Qualifier_Commande" name="Qualifier et vérifier le panier client" camunda:candidateGroups="Gestionnaires_ADV">
      <bpmn:documentation>Vérification de l'éligibilité du client et des offres sélectionnées.</bpmn:documentation>
      <bpmn:extensionElements>
        <zeebe:ioMapping>
          <zeebe:input source="= raw_cart_payload" target="cartPayload" />
          <zeebe:output source="= verified_order_id" target="orderId" />
          <zeebe:output source="= client_category" target="clientCategory" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:callActivity id="Call_Validation_Risque" name="Évaluer Risque &amp; Solvabilité" calledElement="Process_Validation_Risque">
      <bpmn:extensionElements>
        <camunda:in source="orderId" target="subOrderId" />
        <camunda:out source="riskScore" target="globalRiskScore" />
      </bpmn:extensionElements>
    </bpmn:callActivity>
    <bpmn:callActivity id="Call_Paiement_Facturation" name="Encaisser Paiement &amp; Émettre Facture" calledElement="Process_Paiement_Facturation">
      <bpmn:extensionElements>
        <camunda:in source="orderId" target="paymentOrderId" />
        <camunda:out source="invoiceNumber" target="invoiceId" />
      </bpmn:extensionElements>
    </bpmn:callActivity>
    <bpmn:callActivity id="Call_Expedition_Logistique" name="Expédition &amp; Livraison Colis" calledElement="Process_Expedition_Logistique">
      <bpmn:extensionElements>
        <camunda:in source="orderId" target="shippingOrderId" />
        <camunda:out source="trackingNumber" target="trackingCode" />
      </bpmn:extensionElements>
    </bpmn:callActivity>
    <bpmn:endEvent id="End_Commande" name="Commande clôturée avec succès" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_P1">
    <bpmndi:BPMNPlane id="BPMNPlane_P1" bpmnElement="Process_Orchestration_Commande">
      <bpmndi:BPMNShape id="Start_Commande_di" bpmnElement="Start_Commande"><dc:Bounds x="160" y="100" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Qualifier_Commande_di" bpmnElement="Task_Qualifier_Commande"><dc:Bounds x="260" y="80" width="140" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_Validation_Risque_di" bpmnElement="Call_Validation_Risque"><dc:Bounds x="460" y="80" width="140" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_Paiement_Facturation_di" bpmnElement="Call_Paiement_Facturation"><dc:Bounds x="660" y="80" width="150" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_Expedition_Logistique_di" bpmnElement="Call_Expedition_Logistique"><dc:Bounds x="870" y="80" width="140" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_Commande_di" bpmnElement="End_Commande"><dc:Bounds x="1070" y="100" width="36" height="36" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  const parent2Bpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:modeler="http://camunda.org/schema/modeler/1.0" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Def_SAV" targetNamespace="http://bpmn.io/schema/bpmn" exporter="Camunda Modeler" exporterVersion="5.44.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.8.0">
  <bpmn:collaboration id="Collaboration_SAV">
    <bpmn:participant id="Participant_SAV" name="Service Après-Vente &amp; Relations Clients" processRef="Process_SAV_Gestion_Retours" />
  </bpmn:collaboration>
  <bpmn:process id="Process_SAV_Gestion_Retours" name="P2 : Service Après-Vente &amp; Retours Matériel" isExecutable="true">
    <bpmn:extensionElements>
      <zeebe:versionTag value="version 1.4.0" />
    </bpmn:extensionElements>
    <bpmn:documentation>Processus parent pour la gestion des demandes de réclamation, retours SAV, avoirs financiers et renvois logistiques.</bpmn:documentation>
    <bpmn:laneSet id="LaneSet_SAV">
      <bpmn:lane id="Lane_ConseillerSAV" name="Conseillers SAV N1/N2">
        <bpmn:flowNodeRef>Start_SAV</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Enregistrer_Reclamation</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Call_Remboursement_Paiement</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Call_Reexpedition_Colis</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_SAV</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start_SAV" name="Demande SAV reçue" />
    <bpmn:userTask id="Task_Enregistrer_Reclamation" name="Qualifier réclamation et diagnostiquer incident" camunda:candidateGroups="Equipe_SAV">
      <bpmn:documentation>Diagnostic de l'incident client et détermination du geste commercial ou échange matériel.</bpmn:documentation>
      <bpmn:extensionElements>
        <zeebe:ioMapping>
          <zeebe:input source="= claim_id" target="claimId" />
          <zeebe:output source="= refund_eligible" target="refundFlag" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:callActivity id="Call_Remboursement_Paiement" name="Émettre Remboursement / Avoir" calledElement="Process_Paiement_Facturation">
      <bpmn:documentation>Appelle le même sous-processus partagé de paiement pour recréditer le compte.</bpmn:documentation>
    </bpmn:callActivity>
    <bpmn:callActivity id="Call_Reexpedition_Colis" name="Réexpédier Équipement de Remplacement" calledElement="Process_Expedition_Logistique">
      <bpmn:documentation>Appelle le même sous-processus partagé de logistique pour expédier le matériel de remplacement.</bpmn:documentation>
    </bpmn:callActivity>
    <bpmn:endEvent id="End_SAV" name="Dossier SAV clôturé" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_P2">
    <bpmndi:BPMNPlane id="BPMNPlane_P2" bpmnElement="Process_SAV_Gestion_Retours">
      <bpmndi:BPMNShape id="Start_SAV_di" bpmnElement="Start_SAV"><dc:Bounds x="160" y="240" width="36" height="36" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Enregistrer_Reclamation_di" bpmnElement="Task_Enregistrer_Reclamation"><dc:Bounds x="260" y="220" width="150" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_Remboursement_Paiement_di" bpmnElement="Call_Remboursement_Paiement"><dc:Bounds x="470" y="220" width="150" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Call_Reexpedition_Colis_di" bpmnElement="Call_Reexpedition_Colis"><dc:Bounds x="680" y="220" width="150" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="End_SAV_di" bpmnElement="End_SAV"><dc:Bounds x="890" y="240" width="36" height="36" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  const subRisqueBpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/1.0/zeebe" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Def_Risque" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_Risque">
    <bpmn:participant id="Participant_Risque" name="Pôle Contrôle &amp; Conformité Risque" processRef="Process_Validation_Risque" />
  </bpmn:collaboration>
  <bpmn:process id="Process_Validation_Risque" name="SP1 : Contrôle &amp; Validation Risque Client" isExecutable="true">
    <bpmn:documentation>Sous-processus dédié à l'évaluation du score de risque et contrôle anti-fraude.</bpmn:documentation>
    <bpmn:laneSet id="LaneSet_Risque">
      <bpmn:lane id="Lane_ScoringAuto" name="Moteur Automatique IA">
        <bpmn:flowNodeRef>Task_Calcul_Score</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_AnalysteRisque" name="Analyste Risque N2">
        <bpmn:flowNodeRef>Task_Revue_Manuelle_Fraude</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:serviceTask id="Task_Calcul_Score" name="Calculer Score Scoring IA">
      <bpmn:documentation>Appel de l'API de scoring crédit et détection des fraudes.</bpmn:documentation>
      <bpmn:extensionElements>
        <zeebe:ioMapping>
          <zeebe:input source="= subOrderId" target="orderId" />
          <zeebe:output source="= calculated_score" target="riskScore" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:userTask id="Task_Revue_Manuelle_Fraude" name="Audit approfondi du dossier suspect" camunda:candidateGroups="Auditeurs_Fraude">
      <bpmn:documentation>Revue manuelle effectuée uniquement en cas d'alerte fraude.</bpmn:documentation>
      <bpmn:extensionElements>
        <camunda:inputOutput>
          <camunda:inputParameter name="dossierRisqueId">\${orderId}</camunda:inputParameter>
          <camunda:outputParameter name="decisionValidation">\${approvedByAuditor}</camunda:outputParameter>
        </camunda:inputOutput>
      </bpmn:extensionElements>
    </bpmn:userTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_SP1">
    <bpmndi:BPMNPlane id="BPMNPlane_SP1" bpmnElement="Process_Validation_Risque">
      <bpmndi:BPMNShape id="Task_Calcul_Score_di" bpmnElement="Task_Calcul_Score"><dc:Bounds x="200" y="80" width="140" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Revue_Manuelle_Fraude_di" bpmnElement="Task_Revue_Manuelle_Fraude"><dc:Bounds x="380" y="80" width="150" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  const subPaiementBpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/1.0/zeebe" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Def_Paiement" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_Paiement">
    <bpmn:participant id="Participant_Finance" name="Direction Financière &amp; Comptabilité" processRef="Process_Paiement_Facturation" />
  </bpmn:collaboration>
  <bpmn:process id="Process_Paiement_Facturation" name="SP2 (Partagé) : Paiement, Facturation &amp; Avoirs" isExecutable="true">
    <bpmn:documentation>Sous-processus partagé (appelé par Commande P1 et SAV P2).</bpmn:documentation>
    <bpmn:laneSet id="LaneSet_Compta">
      <bpmn:lane id="Lane_Passerelle" name="Passerelle Bancaire">
        <bpmn:flowNodeRef>Task_Debiter_Compte</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Task_Generer_Facture</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:serviceTask id="Task_Debiter_Compte" name="Débiter ou recréditer compte bancaire/CB">
      <bpmn:extensionElements>
        <zeebe:ioMapping>
          <zeebe:input source="= paymentOrderId" target="orderId" />
          <zeebe:output source="= transaction_ref" target="transactionId" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:serviceTask id="Task_Generer_Facture" name="Générer facture ou note d'avoir certifiée">
      <bpmn:extensionElements>
        <zeebe:ioMapping>
          <zeebe:input source="= transactionId" target="txId" />
          <zeebe:output source="= generated_invoice_id" target="invoiceNumber" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_SP2">
    <bpmndi:BPMNPlane id="BPMNPlane_SP2" bpmnElement="Process_Paiement_Facturation">
      <bpmndi:BPMNShape id="Task_Debiter_Compte_di" bpmnElement="Task_Debiter_Compte"><dc:Bounds x="200" y="80" width="150" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Generer_Facture_di" bpmnElement="Task_Generer_Facture"><dc:Bounds x="390" y="80" width="150" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  const subShippingBpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/1.0/zeebe" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Def_Shipping" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:collaboration id="Collaboration_Logistique">
    <bpmn:participant id="Participant_Logistique" name="Plateforme Logistique &amp; Entrepôt" processRef="Process_Expedition_Logistique" />
  </bpmn:collaboration>
  <bpmn:process id="Process_Expedition_Logistique" name="SP3 (Partagé) : Expédition &amp; Livraison Colis" isExecutable="true">
    <bpmn:documentation>Sous-processus partagé pour l'emballage et l'expédition EDI (appelé par P1 et P2).</bpmn:documentation>
    <bpmn:laneSet id="LaneSet_Entrepot">
      <bpmn:lane id="Lane_Preparateurs" name="Opérateurs Entrepôt">
        <bpmn:flowNodeRef>Task_Preparer_Colis</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_ExpeditionAuto" name="Système Transporteur EDI">
        <bpmn:flowNodeRef>Task_Transmettre_EDI</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:userTask id="Task_Preparer_Colis" name="Emballage physique et scan code-barres" camunda:candidateGroups="Equipe_Entrepot">
      <bpmn:extensionElements>
        <camunda:formData>
          <camunda:formField id="box_serial_number" type="string" />
        </camunda:formData>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:serviceTask id="Task_Transmettre_EDI" name="Notifier transporteur et éditer étiquette">
      <bpmn:extensionElements>
        <zeebe:ioMapping>
          <zeebe:input source="= shippingOrderId" target="orderId" />
          <zeebe:output source="= carrier_tracking_id" target="trackingNumber" />
        </zeebe:ioMapping>
      </bpmn:extensionElements>
    </bpmn:serviceTask>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_SP3">
    <bpmndi:BPMNPlane id="BPMNPlane_SP3" bpmnElement="Process_Expedition_Logistique">
      <bpmndi:BPMNShape id="Task_Preparer_Colis_di" bpmnElement="Task_Preparer_Colis"><dc:Bounds x="200" y="80" width="150" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Transmettre_EDI_di" bpmnElement="Task_Transmettre_EDI"><dc:Bounds x="390" y="80" width="150" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  const mockFiles = [
    { fileName: '1_Process_P1_Commande.bpmn', name: '1_Process_P1_Commande.bpmn', content: parent1Bpmn },
    { fileName: '2_Process_P2_SAV_Retours.bpmn', name: '2_Process_P2_SAV_Retours.bpmn', content: parent2Bpmn },
    { fileName: '3_Process_SP1_Validation_Risque.bpmn', name: '3_Process_SP1_Validation_Risque.bpmn', content: subRisqueBpmn },
    { fileName: '4_Process_SP2_Paiement_Facturation.bpmn', name: '4_Process_SP2_Paiement_Facturation.bpmn', content: subPaiementBpmn },
    { fileName: '5_Process_SP3_Expedition_Logistique.bpmn', name: '5_Process_SP3_Expedition_Logistique.bpmn', content: subShippingBpmn }
  ];

  window.pmgCurrentFileEntries = mockFiles;
  window.pmgIsDemoBatch = true;
  window.pmgExplicitParents = null; // Auto detect
  const batchResult = window.parseBpmnBatchForPmg(mockFiles);
  window.populatePmgAllStepsFromBpmnBatch(batchResult);

  const uploadTitle = document.getElementById('uploadTitlePmgOneShot');
  const uploadSub = document.getElementById('uploadSubPmgOneShot');
  if (uploadTitle) uploadTitle.textContent = `✨ Démo Multi-Projets BPMN chargée (2 projets • 5 fichiers)`;
  if (uploadSub) uploadSub.textContent = `2 Projets Pères détectés (P1 Commande, P2 SAV) • 3 Sous-processus liés dont 2 Partagés (Paiement, Expédition)`;
};

let pmgListenersRegistered = false;
let pmgSearchQuery = '';
let pmgTypeFilter = 'all';
let pmgEntityFilter = 'all';

// Initialize PMG Event Listeners
window.initPmgModule = function() {
  if (pmgListenersRegistered) return;

  const dzOneShot = document.getElementById('dropZonePmgOneShot');
  const fileInputOneShot = document.getElementById('fileInputPmgOneShot');

  if (fileInputOneShot) {
    fileInputOneShot.addEventListener('change', e => {
      if (e.target.files && e.target.files.length > 0) {
        window.handlePmgOneShotBpmnFiles(e.target.files);
      }
      e.target.value = '';
    });
  }

  if (dzOneShot) {
    dzOneShot.addEventListener('dragover', e => {
      e.preventDefault();
      dzOneShot.classList.add('drag');
      dzOneShot.style.borderColor = 'var(--brand-cyan)';
      dzOneShot.style.background = 'rgba(0, 156, 215, 0.08)';
    });

    dzOneShot.addEventListener('dragleave', () => {
      dzOneShot.classList.remove('drag');
      dzOneShot.style.borderColor = 'var(--brand-primary)';
      dzOneShot.style.background = 'rgba(0, 156, 215, 0.03)';
    });

    dzOneShot.addEventListener('drop', e => {
      e.preventDefault();
      dzOneShot.classList.remove('drag');
      dzOneShot.style.borderColor = 'var(--brand-primary)';
      dzOneShot.style.background = 'rgba(0, 156, 215, 0.03)';
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        window.handlePmgOneShotBpmnFiles(e.dataTransfer.files);
      }
    });
  }

  const dzPmg = document.getElementById('dropZonePmg');
  const fileInputPmg = document.getElementById('fileInputPmg');
  
  if (fileInputPmg) {
    fileInputPmg.addEventListener('change', e => handlePmgFile(e.target.files[0]));
  }
  
  if (dzPmg) {
    dzPmg.addEventListener('dragover', e => {
      e.preventDefault();
      dzPmg.classList.add('drag');
    });
    dzPmg.addEventListener('dragleave', () => dzPmg.classList.remove('drag'));
    dzPmg.addEventListener('drop', e => {
      e.preventDefault();
      dzPmg.classList.remove('drag');
      handlePmgFile(e.dataTransfer.files[0]);
    });
  }
  
  pmgListenersRegistered = true;
};

// Handle BPMN File Drop / Selection for PMG
window.handlePmgFile = function(file) {
  if (!file) return;
  const name = file.name.toLowerCase();
  if (!name.endsWith('.bpmn') && !name.endsWith('.xml')) {
    alert("Veuillez importer un fichier BPMN (.bpmn ou .xml)");
    return;
  }
  
  const reader = new FileReader();
  reader.onload = e => {
    const xmlText = e.target.result;
    window.pmgFileName = file.name;
    try {
      const parser = new DOMParser();
      window.pmgXmlDoc = parser.parseFromString(xmlText, "application/xml");
      
      const parserError = window.pmgXmlDoc.querySelector('parsererror');
      if (parserError) {
        throw new Error(parserError.textContent);
      }
      
      // Parse activities and subprocesses
      window.pmgActivities = extractPmgActivities(window.pmgXmlDoc);
      
      // Extract process metadata
      const processes = window.pmgXmlDoc.getElementsByTagNameNS ? window.pmgXmlDoc.getElementsByTagNameNS('*', 'process') : window.pmgXmlDoc.getElementsByTagName('process');
      if (processes.length > 0) {
        const proc = processes[0];
        const defs = window.pmgXmlDoc.documentElement;
        const exporter = defs.getAttribute('exporter') || '';
        const exporterVersion = defs.getAttribute('exporterVersion') || '';
        const executionPlatform =
          defs.getAttribute('modeler:executionPlatform') ||
          defs.getAttribute('executionPlatform') ||
          (typeof defs.getAttributeNS === 'function'
            ? (defs.getAttributeNS('http://camunda.org/schema/modeler/1.0', 'executionPlatform') || '')
            : '');
        const executionPlatformVersion =
          defs.getAttribute('modeler:executionPlatformVersion') ||
          defs.getAttribute('executionPlatformVersion') ||
          (typeof defs.getAttributeNS === 'function'
            ? (defs.getAttributeNS('http://camunda.org/schema/modeler/1.0', 'executionPlatformVersion') || '')
            : '');
        window.pmgProcessDetails = {
          id: proc.getAttribute('id') || '',
          name: proc.getAttribute('name') || proc.getAttribute('id') || '',
          isExecutable: proc.getAttribute('isExecutable') || 'false',
          exporter: exporterVersion ? `${exporter} ${exporterVersion}`.trim() : exporter,
          exporterVersion,
          version: window.extractPmgProcessVersionTag(proc),
          platformVersion: [executionPlatform, executionPlatformVersion].filter(Boolean).join(' ').trim(),
          owner: '',
          desc: ''
        };
      } else {
        window.pmgProcessDetails = {
          id: 'process-inconnu',
          name: 'Processus Inconnu',
          isExecutable: 'false',
          exporter: '',
          exporterVersion: '',
          version: '',
          platformVersion: '',
          owner: '',
          desc: ''
        };
      }
      
      // Update Import Screen UI
      document.getElementById('uploadTitlePmg').textContent = file.name;
      document.getElementById('uploadSubPmg').textContent = `Fichier BPMN chargé (${window.pmgActivities.length} activités trouvées)`;
      
      const pmgSummarySection = document.getElementById('pmgSummarySection');
      if (pmgSummarySection) {
        pmgSummarySection.style.display = 'block';
        
        // Count tasks by type
        const counts = {};
        window.pmgActivities.forEach(act => {
          counts[act.typeLabel] = (counts[act.typeLabel] || 0) + 1;
        });
        
        const summaryHtml = Object.entries(counts).map(([type, count]) => {
          return `<span class="badge-bpmn" style="background:var(--bg-hover-strong); border:1px solid var(--border-color); color:var(--text-secondary); margin-right:8px; display:inline-block; margin-bottom:8px;">${type}: <strong>${count}</strong></span>`;
        }).join('');
        
        document.getElementById('pmgElementSummary').innerHTML = summaryHtml || 'Aucun élément détecté.';
      }
      
      const pmgCountHint = document.getElementById('pmgCountHint');
      if (pmgCountHint) {
        pmgCountHint.textContent = `${window.pmgActivities.length} activités détectées.`;
      }
      
      const analyzePmgBtn = document.getElementById('analyzePmgBtn');
      if (analyzePmgBtn) {
        analyzePmgBtn.disabled = false;
      }
      
    } catch (err) {
      console.error("Erreur de parsing BPMN pour PMG", err);
      alert("Erreur de parsing XML : " + err.message);
    }
  };
  reader.readAsText(file);
};

// Parser to extract activities and CallActivities
function extractPmgActivities(xmlDoc) {
  const activities = [];
  
  // 1. Map Lane structures (FlowNodeRef -> Lane Name)
  const nodeIdToLaneName = new Map();
  const lanes = xmlDoc.getElementsByTagNameNS ? xmlDoc.getElementsByTagNameNS('*', 'lane') : xmlDoc.getElementsByTagName('lane');
  for (let i = 0; i < lanes.length; i++) {
    const lane = lanes[i];
    const laneName = lane.getAttribute('name') || lane.getAttribute('id') || '';
    const flowNodeRefs = lane.getElementsByTagNameNS ? lane.getElementsByTagNameNS('*', 'flowNodeRef') : lane.getElementsByTagName('flowNodeRef');
    for (let j = 0; j < flowNodeRefs.length; j++) {
      const refId = flowNodeRefs[j].textContent.trim();
      if (refId) {
        nodeIdToLaneName.set(refId, laneName);
      }
    }
  }
  
  // 2. Map Process structures to Participants (ProcessRef -> Participant/Pool Name)
  const processIdToPoolName = new Map();
  const participants = xmlDoc.getElementsByTagNameNS ? xmlDoc.getElementsByTagNameNS('*', 'participant') : xmlDoc.getElementsByTagName('participant');
  for (let i = 0; i < participants.length; i++) {
    const part = participants[i];
    const processRef = part.getAttribute('processRef');
    const partName = part.getAttribute('name') || part.getAttribute('id') || '';
    if (processRef && partName) {
      processIdToPoolName.set(processRef, partName);
    }
  }
  
  function getParentProcessIdLocal(node) {
    let parent = node.parentNode;
    while (parent) {
      const ln = parent.localName ? parent.localName.toLowerCase() : '';
      if (ln === 'process') {
        return parent.getAttribute('id') || '';
      }
      parent = parent.parentNode;
    }
    return '';
  }
  
  // Component type mapping
  const TYPE_LABELS = {
    'usertask': 'User Task',
    'servicetask': 'Service Task',
    'manualtask': 'Manual Task',
    'scripttask': 'Script Task',
    'sendtask': 'Send Task',
    'receivetask': 'Receive Task',
    'businessruletask': 'Business Rule Task',
    'task': 'Task (Générique)',
    'callactivity': 'Call Activity',
    'intermediatecatchevent': 'Intermediate Catch Event',
    'intermediatethrowevent': 'Intermediate Throw Event',
    'messagecatchevent': 'Message Catch Event',
    'messagethrowevent': 'Message Throw Event'
  };
  const EXTRACTABLE_SIMPLE = window.PMG_EXTRACTABLE_BPMN_LOCALNAMES || [
    'usertask', 'servicetask', 'manualtask', 'scripttask', 'sendtask', 'receivetask',
    'businessruletask', 'task', 'callactivity', 'subprocess',
    'intermediatecatchevent', 'intermediatethrowevent'
  ];
  
  const allElements = xmlDoc.getElementsByTagName('*');
  
  for (let i = 0; i < allElements.length; i++) {
    const el = allElements[i];
    
    // Ignorer les balises techniques d'extension
    if (el.prefix === 'zeebe' || el.prefix === 'camunda' || el.prefix === 'modeler') continue;
    let isExt = false;
    let pNode = el.parentElement;
    while (pNode && pNode.nodeType === 1) {
      const pLn = (pNode.localName || '').toLowerCase();
      if (pLn === 'extensionelements' || pLn === 'extension_elements') {
        isExt = true;
        break;
      }
      pNode = pNode.parentElement;
    }
    if (isExt) continue;

    const rawLocalName = el.localName ? el.localName.toLowerCase() : '';
    
    if (EXTRACTABLE_SIMPLE.includes(rawLocalName)) {
      const localName = window.detectBpmnElementType(el, rawLocalName);
      const id = el.getAttribute('id') || '';
      const name = el.getAttribute('name') || '';
      
      // Determine lane/pool realization entity
      const laneName = nodeIdToLaneName.get(id);
      const parentProcId = getParentProcessIdLocal(el);
      const poolName = processIdToPoolName.get(parentProcId);
      
      let entity = laneName || poolName || 'Non défini';
      
      // Extract inputs & outputs
      const { inputs, outputs, inputMappings, outputMappings } = extractIoForNode(el);
      
      activities.push({
        id,
        name: name || `(Sans nom - ${id})`,
        type: localName,
        typeLabel: TYPE_LABELS[localName] || localName,
        entity,
        inputs,
        outputs,
        inputMappings,
        outputMappings,
        applicableCase: '',
        comment: ''
      });
    }
  }
  
  return activities;
}

// Helpers to clean and format BPMN variables without duplicate noise
function cleanVarIdentifier(str) {
  if (!str) return '';
  let s = String(str).trim();
  s = s.replace(/^[=]/, '').trim();
  s = s.replace(/^\$\{\s*([a-zA-Z0-9_]+)\s*\}$/, '$1');
  s = s.replace(/^#\{\s*([a-zA-Z0-9_]+)\s*\}$/, '$1');
  return s.trim();
}

function formatPmgVariable(target, source, type) {
  const cleanTarget = cleanVarIdentifier(target);
  const cleanSource = cleanVarIdentifier(source);
  
  let baseName = cleanTarget || cleanSource;
  if (!baseName) return '';

  let typeLabel = '';
  if (type && typeof type === 'string' && type.trim() && !type.toLowerCase().includes('undefined')) {
    typeLabel = type.trim();
    typeLabel = typeLabel.charAt(0).toUpperCase() + typeLabel.slice(1);
  }

  // If source is a different valid variable name (alias) and not an expression
  if (cleanSource && cleanTarget && cleanSource.toLowerCase() !== cleanTarget.toLowerCase() && /^[a-zA-Z0-9_]+$/.test(cleanSource)) {
    return typeLabel ? `${cleanTarget} (alias: ${cleanSource}, ${typeLabel})` : `${cleanTarget} (alias: ${cleanSource})`;
  }

  if (typeLabel) {
    return `${baseName} (${typeLabel})`;
  }

  return baseName;
}

const PMG_IO_NS = {
  BPMN: 'http://www.omg.org/spec/BPMN/20100524/MODEL',
  ZEEBE: 'http://camunda.org/schema/zeebe/1.0',
  ZEEBE_ALT: 'http://camunda.org/schema/1.0/zeebe',
  CAMUNDA: 'http://camunda.org/schema/1.0/bpmn'
};

function getPmgXmlLocalName(el) {
  if (!el || el.nodeType !== 1) return '';
  if (el.localName) return String(el.localName).toLowerCase();
  const tag = String(el.tagName || el.nodeName || '');
  const idx = tag.indexOf(':');
  return (idx !== -1 ? tag.slice(idx + 1) : tag).toLowerCase();
}

function getPmgXmlPrefix(el) {
  if (!el || el.nodeType !== 1) return '';
  if (el.prefix) return String(el.prefix).toLowerCase();
  const tag = String(el.tagName || el.nodeName || '');
  const idx = tag.indexOf(':');
  return idx !== -1 ? tag.slice(0, idx).toLowerCase() : '';
}

function getPmgDirectChildElements(parent) {
  const out = [];
  if (!parent || !parent.childNodes) return out;
  for (let i = 0; i < parent.childNodes.length; i++) {
    const ch = parent.childNodes[i];
    if (ch && ch.nodeType === 1) out.push(ch);
  }
  return out;
}

function isPmgZeebeNode(el) {
  if (!el || el.nodeType !== 1) return false;
  const ns = (el.namespaceURI || '').trim();
  if (ns) {
    return ns === PMG_IO_NS.ZEEBE || ns === PMG_IO_NS.ZEEBE_ALT;
  }
  return getPmgXmlPrefix(el) === 'zeebe';
}

function isPmgCamundaNode(el) {
  if (!el || el.nodeType !== 1) return false;
  const ns = (el.namespaceURI || '').trim();
  if (ns) {
    return ns === PMG_IO_NS.CAMUNDA;
  }
  return getPmgXmlPrefix(el) === 'camunda';
}

function isPmgExtensionElementsNode(el) {
  if (!el || el.nodeType !== 1) return false;
  if (getPmgXmlLocalName(el) !== 'extensionelements') return false;
  const ns = (el.namespaceURI || '').trim();
  if (!ns) {
    const pfx = getPmgXmlPrefix(el);
    return !pfx || pfx === 'bpmn' || pfx === 'bpmn2';
  }
  return ns === PMG_IO_NS.BPMN;
}

// Extract direct inputs/outputs under an activity XML node's own <extensionElements>
function extractIoForNode(node) {
  const inputs = [];
  const outputs = [];
  const inputMappings = [];
  const outputMappings = [];
  const seenInputs = new Set();
  const seenOutputs = new Set();

  if (!node || node.nodeType !== 1) {
    return { inputs, outputs, inputMappings, outputMappings };
  }

  const pushInput = (formatted, source, target) => {
    if (!formatted || seenInputs.has(formatted)) return;
    seenInputs.add(formatted);
    inputs.push(formatted);
    inputMappings.push({ source: source || '', target: target || '', formatted });
  };

  const pushOutput = (formatted, source, target) => {
    if (!formatted || seenOutputs.has(formatted)) return;
    seenOutputs.add(formatted);
    outputs.push(formatted);
    outputMappings.push({ source: source || '', target: target || '', formatted });
  };

  // Only inspect direct <bpmn:extensionElements> of this activity (never nested subProcesses/tasks)
  const directChildren = getPmgDirectChildElements(node);
  for (let i = 0; i < directChildren.length; i++) {
    const extEl = directChildren[i];
    if (!isPmgExtensionElementsNode(extEl)) continue;

    const extChildren = getPmgDirectChildElements(extEl);
    for (let j = 0; j < extChildren.length; j++) {
      const child = extChildren[j];
      const childLocal = getPmgXmlLocalName(child);

      // 1. Zeebe <zeebe:ioMapping> -> direct <zeebe:input> / <zeebe:output>
      if (childLocal === 'iomapping' && isPmgZeebeNode(child)) {
        const ioItems = getPmgDirectChildElements(child);
        for (let k = 0; k < ioItems.length; k++) {
          const item = ioItems[k];
          if (!isPmgZeebeNode(item)) continue;
          const itemLocal = getPmgXmlLocalName(item);
          if (itemLocal === 'input' || itemLocal === 'output') {
            const source = item.getAttribute('source') || '';
            const target = item.getAttribute('target') || '';
            const typeAttr = item.getAttribute('type') || '';
            const formatted = formatPmgVariable(target, source, typeAttr);
            if (itemLocal === 'input') {
              pushInput(formatted, source, target);
            } else {
              pushOutput(formatted, source, target);
            }
          }
        }
        continue;
      }

      // 2. Camunda 7 <camunda:in> / <camunda:out> directly under <extensionElements>
      if ((childLocal === 'in' || childLocal === 'out') && isPmgCamundaNode(child)) {
        const source = child.getAttribute('source') || child.getAttribute('sourceExpression') || '';
        const target = child.getAttribute('target') || '';
        const typeAttr = child.getAttribute('type') || '';
        const formatted = formatPmgVariable(target, source, typeAttr);
        if (childLocal === 'in') {
          pushInput(formatted, source, target);
        } else {
          pushOutput(formatted, source, target);
        }
        continue;
      }

      // 3. Camunda 7 <camunda:inputOutput> -> direct <camunda:inputParameter> / <camunda:outputParameter>
      if (childLocal === 'inputoutput' && isPmgCamundaNode(child)) {
        const paramItems = getPmgDirectChildElements(child);
        for (let k = 0; k < paramItems.length; k++) {
          const item = paramItems[k];
          if (!isPmgCamundaNode(item)) continue;
          const itemLocal = getPmgXmlLocalName(item);
          if (itemLocal === 'inputparameter' || itemLocal === 'outputparameter') {
            const name = item.getAttribute('name') || '';
            const typeAttr = item.getAttribute('type') || '';
            const hasChildElements = getPmgDirectChildElements(item).length > 0;
            const val = hasChildElements ? '' : (item.textContent ? item.textContent.trim() : '');
            const formatted = formatPmgVariable(name, val, typeAttr);
            if (itemLocal === 'inputparameter') {
              pushInput(formatted, val, name);
            } else {
              pushOutput(formatted, val, name);
            }
          }
        }
        continue;
      }

      // 4. Camunda 7 <camunda:formData> -> direct <camunda:formField>
      if (childLocal === 'formdata' && isPmgCamundaNode(child)) {
        const formItems = getPmgDirectChildElements(child);
        for (let k = 0; k < formItems.length; k++) {
          const item = formItems[k];
          if (!isPmgCamundaNode(item)) continue;
          if (getPmgXmlLocalName(item) === 'formfield') {
            const fieldId = item.getAttribute('id') || item.getAttribute('name') || '';
            const fieldType = item.getAttribute('type') || '';
            if (fieldId) {
              const formatted = formatPmgVariable(fieldId, '', fieldType);
              pushInput(formatted, '', fieldId);
            }
          }
        }
        continue;
      }

      // 5. Zeebe <zeebe:script expression="..." resultVariable="..." />
      //    Ex. save migration: expression="=migration" resultVariable="old_migration"
      //    → Input = migration, Output = old_migration
      if (childLocal === 'script' && isPmgZeebeNode(child)) {
        const resultVar = child.getAttribute('resultVariable') || '';
        const expr = child.getAttribute('expression') || '';
        if (resultVar) {
          const formatted = formatPmgVariable(resultVar, expr, '');
          pushOutput(formatted, expr, resultVar);
        }
        // Variables lues dans l'expression FEEL → Inputs
        const feelIds = (typeof window.extractPmgFeelIdentifiers === 'function')
          ? window.extractPmgFeelIdentifiers(expr)
          : [];
        feelIds.forEach((id) => {
          if (!id || id === resultVar) return;
          const formatted = formatPmgVariable(id, '', '');
          pushInput(formatted, '', id);
        });
        continue;
      }

      // 6. Zeebe <zeebe:calledDecision decisionId="..." resultVariable="..." />
      if (childLocal === 'calleddecision' && isPmgZeebeNode(child)) {
        const resultVar = child.getAttribute('resultVariable') || '';
        const decisionId = child.getAttribute('decisionId') || '';
        if (resultVar) {
          const formatted = formatPmgVariable(resultVar, '', '');
          pushOutput(formatted, decisionId, resultVar);
        }
        continue;
      }
    }
  }

  // 7. Direct <bpmn:multiInstanceLoopCharacteristics> (Zeebe loopCharacteristics / Camunda 7 collection)
  for (let i = 0; i < directChildren.length; i++) {
    const miEl = directChildren[i];
    if (getPmgXmlLocalName(miEl) !== 'multiinstanceloopcharacteristics') continue;

    // Camunda 7 attributes on multiInstanceLoopCharacteristics
    const c7Col = miEl.getAttribute('camunda:collection') || '';
    const c7Elem = miEl.getAttribute('camunda:elementVariable') || '';
    if (c7Col || c7Elem) {
      const formatted = formatPmgVariable(c7Elem || c7Col, c7Col, '');
      pushInput(formatted, c7Col, c7Elem || c7Col);
    }

    const miChildren = getPmgDirectChildElements(miEl);
    for (let j = 0; j < miChildren.length; j++) {
      const miExt = miChildren[j];
      if (!isPmgExtensionElementsNode(miExt)) continue;
      const miExtChildren = getPmgDirectChildElements(miExt);
      for (let k = 0; k < miExtChildren.length; k++) {
        const loopEl = miExtChildren[k];
        if (getPmgXmlLocalName(loopEl) === 'loopcharacteristics' && isPmgZeebeNode(loopEl)) {
          const inCol = loopEl.getAttribute('inputCollection') || '';
          const inElem = loopEl.getAttribute('inputElement') || '';
          if (inCol || inElem) {
            const formatted = formatPmgVariable(inElem || inCol, inCol, '');
            pushInput(formatted, inCol, inElem || inCol);
          }
          const outCol = loopEl.getAttribute('outputCollection') || '';
          const outElem = loopEl.getAttribute('outputElement') || '';
          if (outCol || outElem) {
            const formatted = formatPmgVariable(outCol || outElem, outElem, '');
            pushOutput(formatted, outElem, outCol || outElem);
          }
        }
      }
    }
  }

  // 8. Camunda 7 resultVariable attribute directly on the activity node
  const c7ResultVar = node.getAttribute('camunda:resultVariable') || '';
  if (c7ResultVar) {
    const formatted = formatPmgVariable(c7ResultVar, '', '');
    pushOutput(formatted, '', c7ResultVar);
  }

  return { inputs, outputs, inputMappings, outputMappings };
}
window.extractIoForNode = extractIoForNode;
window.formatPmgVariable = formatPmgVariable;

// =========================================================================
// POPUP JSON VIEWER POUR INPUTS / OUTPUTS MAPPING (ETAPE 4)
// =========================================================================
window.buildPmgIoJsonSkeleton = function(act, kind) {
  const isOut = kind === 'outputs';
  const rawList = isOut ? (act.outputs || []) : (act.inputs || []);

  const payload = {};
  rawList.forEach(item => {
    const cleanName = typeof getVarName === 'function' ? getVarName(item) : String(item || '').trim();
    if (!cleanName) return;
    if (!Object.prototype.hasOwnProperty.call(payload, cleanName)) {
      payload[cleanName] = '';
    }
  });

  return JSON.stringify(payload, null, 2);
};

window.closePmgIoJsonModal = function() {
  const container = document.getElementById('pmgIoJsonModalContainer');
  if (container) container.innerHTML = '';
};

window.copyPmgIoJsonPayload = function(btn) {
  const pre = document.getElementById('pmgIoJsonModalCode');
  if (!pre) return;
  const text = pre.textContent || '';
  const done = () => {
    if (!btn) return;
    const prev = btn.innerHTML;
    btn.classList.add('is-copied');
    btn.innerHTML = '✅ Copié !';
    setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.innerHTML = prev;
    }, 1600);
  };
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(done).catch(() => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        done();
      } catch (_) { /* ignore */ }
    });
  }
};

window.openPmgIoJsonModal = function(actKey, kind) {
  const lists = [window.pmgTempSubprocesses, window.pmgActivities].filter(Array.isArray);
  let act = null;
  for (let i = 0; i < lists.length && !act; i++) {
    act = lists[i].find(a => a && (a.uniqueId === actKey || a.id === actKey));
  }
  if (!act) return;

  let container = document.getElementById('pmgIoJsonModalContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'pmgIoJsonModalContainer';
    document.body.appendChild(container);
  }

  const isOut = kind === 'outputs';
  const kindLabel = isOut ? 'outputs mapping' : 'inputs mapping';
  const badgeColor = isOut ? '#10b981' : '#009cd7';
  const badgeBg = isOut ? 'rgba(16, 185, 129, 0.12)' : 'rgba(0, 156, 215, 0.12)';
  const actName = act.name || act.id || 'Sans nom';
  const actType = act.typeLabel || act.type || 'Activité';
  const isCall = (act.type || '').toLowerCase() === 'callactivity' || String(actType).toLowerCase().includes('call');

  const introSentence = isCall
    ? `Ce sont les ${kindLabel} du Call Activity « ${actName} » (${actType}) :`
    : `Ce sont les ${kindLabel} de l'activité « ${actName} » (${actType}) :`;

  const calledLine = (isCall && act.calledElement)
    ? `<div style="font-family:var(--font-mono, monospace); font-size:11.5px; color:var(--text-tertiary); margin-top:4px;">Appelle : <strong>${escHtml(act.calledElement)}</strong></div>`
    : '';

  const list = isOut ? (act.outputs || []) : (act.inputs || []);
  const mappings = isOut ? (act.outputMappings || []) : (act.inputMappings || []);
  const jsonText = window.buildPmgIoJsonSkeleton(act, kind);
  const emptyHint = list.length === 0
    ? `<div style="margin-top:8px; font-size:12px; color:var(--text-tertiary); font-style:italic;">Aucune variable ${kindLabel} détectée pour cet élément.</div>`
    : '';

  const nonTrivialMappings = mappings.filter(m => {
    if (!m || !m.source) return false;
    const cleanSrc = cleanVarIdentifier(m.source);
    const cleanTgt = cleanVarIdentifier(m.target);
    return cleanSrc && cleanSrc !== cleanTgt;
  });

  const mappingsDetailsHtml = nonTrivialMappings.length > 0
    ? `<details style="margin-top:12px; border:1px solid var(--border-color, #e2e8f0); border-radius:8px; padding:8px 12px; background:var(--bg-hover, #f8fafc);">
        <summary style="cursor:pointer; font-size:12px; font-weight:600; color:var(--text-secondary, #475569); user-select:none;">
          🔎 Voir les expressions FEEL / sources (${nonTrivialMappings.length})
        </summary>
        <div style="margin-top:10px; display:flex; flex-direction:column; gap:8px;">
          ${nonTrivialMappings.map(m => `
            <div style="font-size:12px;">
              <div style="font-weight:700; color:var(--brand-primary, #003882); font-family:var(--font-mono, Consolas, monospace); margin-bottom:3px;">${escHtml(m.target || m.formatted)}</div>
              <pre style="margin:0; padding:8px 10px; border-radius:6px; background:#f1f5f9; color:#1e293b; font-family:var(--font-mono, Consolas, monospace); font-size:11.5px; line-height:1.45; white-space:pre-wrap; word-break:break-word;">${escHtml(m.source)}</pre>
            </div>
          `).join('')}
        </div>
      </details>`
    : '';

  container.innerHTML = `
    <div style="position:fixed; inset:0; background:rgba(15, 23, 42, 0.55); z-index:9999; display:flex; align-items:center; justify-content:center; padding:20px; backdrop-filter:blur(2px);" onclick="if(event.target===this) closePmgIoJsonModal();">
      <div style="background:var(--bg-card, #ffffff); border:1px solid var(--border-color, #e2e8f0); border-radius:12px; max-width:640px; width:100%; max-height:85vh; display:flex; flex-direction:column; box-shadow:0 20px 50px rgba(0,0,0,0.28); overflow:hidden;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding:16px 20px; border-bottom:1px solid var(--border-color, #e2e8f0);">
          <div>
            <div style="display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; color:${badgeColor}; background:${badgeBg}; margin-bottom:6px; text-transform:uppercase;">
              ${isOut ? '📤 Outputs Mapping (JSON)' : '📥 Inputs Mapping (JSON)'}
            </div>
            <div style="font-size:14px; font-weight:600; color:var(--text-primary, #0f172a); line-height:1.4;">
              ${escHtml(introSentence)}
            </div>
            ${calledLine}
          </div>
          <button type="button" class="btn-ghost" onclick="closePmgIoJsonModal()" style="font-size:15px; width:32px; height:32px; padding:0; justify-content:center; flex-shrink:0;" aria-label="Fermer">✕</button>
        </div>

        <div style="padding:16px 20px; overflow-y:auto; flex:1;">
          <pre id="pmgIoJsonModalCode" style="margin:0; padding:14px 16px; border-radius:8px; background:#0f172a; color:#e2e8f0; font-family:var(--font-mono, Consolas, monospace); font-size:12.5px; line-height:1.55; overflow-x:auto; white-space:pre-wrap; word-break:break-word;">${escHtml(jsonText)}</pre>
          ${emptyHint}
          ${mappingsDetailsHtml}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:12px 20px; border-top:1px solid var(--border-color, #e2e8f0); background:var(--bg-hover, #f8fafc);">
          <span style="font-size:11.5px; color:var(--text-tertiary);">${list.length} variable${list.length > 1 ? 's' : ''}</span>
          <div style="display:flex; gap:10px; align-items:center;">
            <button type="button" class="btn-ghost pmg-io-copy-btn" onclick="copyPmgIoJsonPayload(this)">📋 Copier le JSON</button>
            <button type="button" class="btn-primary" onclick="closePmgIoJsonModal()">Fermer</button>
          </div>
        </div>
      </div>
    </div>
  `;
};

window.closePmgApplicableCaseModal = function() {
  const container = document.getElementById('pmgApplicableCaseModalContainer');
  if (container) container.remove();
  if (window._pmgApplicableCaseEscHandler) {
    document.removeEventListener('keydown', window._pmgApplicableCaseEscHandler);
    window._pmgApplicableCaseEscHandler = null;
  }
};

window.copyPmgApplicableCaseText = function(btn) {
  const el = document.getElementById('pmgApplicableCaseModalText');
  if (!el) return;
  const text = el.textContent || '';
  const markCopied = () => {
    if (!btn) return;
    const prev = btn.textContent;
    btn.classList.add('is-copied');
    btn.textContent = '✅ Copié !';
    setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.textContent = prev;
    }, 1500);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(markCopied).catch(() => {});
  }
};

window.openPmgApplicableCaseModal = function(actKey) {
  window.closePmgApplicableCaseModal();
  const lists = [window.pmgTempSubprocesses, window.pmgActivities].filter(Array.isArray);
  let act = null;
  for (let i = 0; i < lists.length && !act; i++) {
    act = lists[i].find(a => a && (a.uniqueId === actKey || a.id === actKey));
  }
  if (!act) return;

  const actName = act.name || act.id || 'Sans nom';
  const actType = act.typeLabel || act.type || 'Activité';
  const parentName = act.rootParentName || '';
  const gwConds = Array.isArray(act.gatewayConditions) ? act.gatewayConditions : [];
  const caseText = (act.applicableCase || (typeof window.buildPmgApplicableCaseLabel === 'function' ? window.buildPmgApplicableCaseLabel(gwConds, act.precedingActivityNames || act.precedingActivityName) : '') || '').trim();

  const chainedHtml = gwConds.length > 0
    ? `<div style="margin-top:14px;">
        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin-bottom:8px;">
          🔀 Détail des conditions enchaînées (${gwConds.length})
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${gwConds.map((c, idx) => {
            const label = typeof c === 'string'
              ? c
              : [c.gatewayName ? `[${c.gatewayName}]` : '', c.branchLabel || c.condition || c.label || ''].filter(Boolean).join(' = ');
            return `<div style="display:flex; align-items:flex-start; gap:8px; padding:8px 10px; border-radius:8px; border:1px solid var(--border-color, #e2e8f0); background:var(--bg-hover, #f8fafc); font-size:12px; line-height:1.45;">
              <span style="flex-shrink:0; font-weight:700; font-size:11px; padding:1px 7px; border-radius:999px; background:rgba(99, 102, 241, 0.14); color:#4f46e5;">#${idx + 1}</span>
              <span style="color:var(--text-primary); word-break:break-word;">${escHtml(label || JSON.stringify(c))}</span>
            </div>`;
          }).join('')}
        </div>
      </div>`
    : '';

  const container = document.createElement('div');
  container.id = 'pmgApplicableCaseModalContainer';
  container.innerHTML = `
    <div style="position:fixed; inset:0; background:rgba(15, 23, 42, 0.55); z-index:9999; display:flex; align-items:center; justify-content:center; padding:20px; backdrop-filter:blur(2px);" onclick="if(event.target===this) closePmgApplicableCaseModal();">
      <div style="background:var(--bg-card, #ffffff); border:1px solid var(--border-color, #e2e8f0); border-radius:12px; max-width:640px; width:100%; max-height:85vh; display:flex; flex-direction:column; box-shadow:0 20px 50px rgba(0,0,0,0.28); overflow:hidden;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding:16px 20px; border-bottom:1px solid var(--border-color, #e2e8f0);">
          <div>
            <div style="display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; color:#6366f1; background:rgba(99, 102, 241, 0.12); margin-bottom:6px; text-transform:uppercase;">
              🔀 Applicable dans quel cas ? (Condition)
            </div>
            <div style="font-size:14px; font-weight:700; color:var(--text-primary, #0f172a); line-height:1.4;">
              ${escHtml(actName)} <span style="font-weight:500; font-size:12px; color:var(--text-secondary);">(${escHtml(actType)})</span>
            </div>
            ${parentName ? `<div style="font-size:11.5px; color:var(--text-tertiary); margin-top:3px;">🏛️ Projet : <strong>${escHtml(parentName)}</strong></div>` : ''}
          </div>
          <button type="button" class="btn-ghost" onclick="closePmgApplicableCaseModal()" style="padding:4px 9px; font-size:14px; line-height:1;" aria-label="Fermer">✕</button>
        </div>

        <div style="padding:16px 20px; overflow-y:auto; flex:1;">
          ${caseText
            ? `<div id="pmgApplicableCaseModalText" style="padding:14px 16px; border-radius:8px; background:var(--bg-hover, #f8fafc); border:1px solid var(--border-color, #e2e8f0); color:var(--text-primary, #0f172a); font-size:13px; line-height:1.6; white-space:pre-wrap; word-break:break-word;">${escHtml(caseText)}</div>`
            : `<div id="pmgApplicableCaseModalText" style="padding:14px 16px; border-radius:8px; background:var(--bg-hover, #f8fafc); border:1px dashed var(--border-color, #e2e8f0); color:var(--text-tertiary); font-size:12.5px; font-style:italic;">Aucune condition particulière (applicable dans tous les cas).</div>`}
          ${chainedHtml}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:12px 20px; border-top:1px solid var(--border-color, #e2e8f0); background:var(--bg-hover, #f8fafc);">
          <span style="font-size:11.5px; color:var(--text-tertiary);">${gwConds.length > 0 ? `${gwConds.length} condition${gwConds.length > 1 ? 's' : ''} enchaînée${gwConds.length > 1 ? 's' : ''}` : 'Condition libre / par défaut'}</span>
          <div style="display:flex; gap:10px; align-items:center;">
            ${caseText ? `<button type="button" class="btn-ghost pmg-io-copy-btn" onclick="copyPmgApplicableCaseText(this)">📋 Copier</button>` : ''}
            <button type="button" class="btn-primary" onclick="closePmgApplicableCaseModal()">Fermer</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(container);
  window._pmgApplicableCaseEscHandler = (e) => {
    if (e.key === 'Escape') window.closePmgApplicableCaseModal();
  };
  document.addEventListener('keydown', window._pmgApplicableCaseEscHandler);
};

// Perform PMG Analysis & Load inputs from storage
window.analyzePmg = function() {
  if (!window.pmgActivities || window.pmgActivities.length === 0) {
    alert("Aucune activité à analyser.");
    return;
  }
  
  // Show Matrix and Dashboard tabs links
  const pmgMatrixTab = document.getElementById('pmgMatrixTab');
  if (pmgMatrixTab) {
    pmgMatrixTab.style.display = '';
  }
  const pmgDashboardTab = document.getElementById('pmgDashboardTab');
  if (pmgDashboardTab) {
    pmgDashboardTab.style.display = '';
  }
  
  const processId = window.pmgProcessDetails.id;
  loadPmgData(processId);
  
  populateEntityFilterDropdown();
  
  renderPmgMatrix();
  renderPmgDashboard();
  switchTab('pmg-dashboard');
};

// LocalStorage Persistence
// LocalStorage Persistence
window.savePmgDetails = function() {
  if (!window.pmgProcessDetails || !window.pmgProcessDetails.id) return;
  
  const processId = window.pmgProcessDetails.id;
  
  const details = {
    id: processId,
    name: document.getElementById('pmgProcessName').value,
    version: document.getElementById('pmgProcessVersion').value,
    platformVersion: document.getElementById('pmgPlatformVersion')?.value || '',
    owner: document.getElementById('pmgProcessOwner').value,
    exporter: document.getElementById('pmgExporter').value,
    isExecutable: document.getElementById('pmgIsExecutable').value,
    desc: document.getElementById('pmgProcessDesc').value,
    inputs: {},
    variableDescriptions: {}
  };
  
  // Collect data-inputs from DOM inputs
  const caseElements = document.querySelectorAll('.pmg-case');
  caseElements.forEach(el => {
    const actId = el.getAttribute('data-id');
    if (!details.inputs[actId]) details.inputs[actId] = {};
    details.inputs[actId].applicableCase = el.value;
    
    const act = window.pmgActivities.find(a => a.id === actId);
    if (act) act.applicableCase = el.value;
  });
  
  const commentElements = document.querySelectorAll('.pmg-comment');
  commentElements.forEach(el => {
    const actId = el.getAttribute('data-id');
    if (!details.inputs[actId]) details.inputs[actId] = {};
    details.inputs[actId].comment = el.value;
    
    const act = window.pmgActivities.find(a => a.id === actId);
    if (act) act.comment = el.value;
  });

  // Collect variable glossary descriptions
  const varDescElements = document.querySelectorAll('.pmg-var-desc');
  varDescElements.forEach(el => {
    const varName = el.getAttribute('data-var');
    details.variableDescriptions[varName] = el.value;
  });
  
  // Update state details
  window.pmgProcessDetails = { ...window.pmgProcessDetails, ...details };
  
  window.inMemoryPmgDetailsMap = window.inMemoryPmgDetailsMap || {};
  window.inMemoryPmgDetailsMap[processId] = details;
  
  // Dynamically update PMG dashboard components (Preview and completeness KPI)
  // to avoid redrawing inputs and losing keyboard focus
  if (window.pmgActivities && window.pmgActivities.length > 0) {
    const total = window.pmgActivities.length;
    let documented = 0;
    window.pmgActivities.forEach(act => {
      const hasCase = (act.applicableCase || '').trim().length > 0;
      const hasComment = (act.comment || '').trim().length > 0;
      if (hasCase || hasComment) {
        documented++;
      }
    });
    const completeness = total > 0 ? Math.round((documented / total) * 100) : 0;
    
    const compValEl = document.getElementById('kpi-pmg-completeness');
    if (compValEl) compValEl.textContent = `${completeness}%`;
    
    const compStatusEl = document.getElementById('kpi-pmg-completeness-status');
    if (compStatusEl) {
      compStatusEl.textContent = `${documented} / ${total} avec cas applicable ou commentaire`;
      compStatusEl.title = 'Une activité est comptée si « Applicable dans quel cas ? » ou « Commentaires / Doc » est renseigné.';
    }
    
    // Update doc preview
    const docPreviewEl = document.getElementById('pmgDocPreview');
    if (docPreviewEl) {
      docPreviewEl.innerHTML = generatePmgHtml(false);
    }
  }
};

function loadPmgData(processId) {
  window.inMemoryPmgDetailsMap = window.inMemoryPmgDetailsMap || {};
  const details = window.inMemoryPmgDetailsMap[processId];
  if (details) {
    try {
      document.getElementById('pmgProcessName').value = details.name || '';
      document.getElementById('pmgProcessId').value = details.id || '';
      document.getElementById('pmgProcessVersion').value = details.version || '';
      if (document.getElementById('pmgPlatformVersion')) {
        document.getElementById('pmgPlatformVersion').value = details.platformVersion || '';
      }
      document.getElementById('pmgProcessOwner').value = details.owner || '';
      document.getElementById('pmgExporter').value = details.exporter || '';
      document.getElementById('pmgIsExecutable').value = details.isExecutable || 'false';
      document.getElementById('pmgProcessDesc').value = details.desc || '';
      
      window.pmgProcessDetails = { ...window.pmgProcessDetails, ...details };
      if (!window.pmgProcessDetails.variableDescriptions) {
        window.pmgProcessDetails.variableDescriptions = {};
      }
      
      if (details.inputs) {
        window.pmgActivities.forEach(act => {
          if (details.inputs[act.id]) {
            act.applicableCase = details.inputs[act.id].applicableCase || '';
            act.comment = details.inputs[act.id].comment || '';
          }
        });
      }
    } catch (err) {
      console.error("Erreur lors de la lecture des données PMG depuis localStorage", err);
    }
  } else {
    // Populate defaults from BPMN parsing
    document.getElementById('pmgProcessName').value = window.pmgProcessDetails.name || '';
    document.getElementById('pmgProcessId').value = window.pmgProcessDetails.id || '';
    document.getElementById('pmgProcessVersion').value = '';
    document.getElementById('pmgProcessOwner').value = '';
    document.getElementById('pmgExporter').value = window.pmgProcessDetails.exporter + (window.pmgProcessDetails.exporterVersion ? ` ${window.pmgProcessDetails.exporterVersion}` : '');
    document.getElementById('pmgIsExecutable').value = window.pmgProcessDetails.isExecutable || 'false';
    document.getElementById('pmgProcessDesc').value = '';
    window.pmgProcessDetails.variableDescriptions = {};
  }
}

// Dynamic Entity filter populater
function populateEntityFilterDropdown() {
  const filterEl = document.getElementById('pmgEntityFilter');
  if (!filterEl) return;
  
  const entities = new Set();
  window.pmgActivities.forEach(act => {
    if (act.entity && act.entity !== 'Non défini') {
      entities.add(act.entity);
    }
  });
  
  filterEl.innerHTML = '<option value="all">Toutes les entités (Pools)</option>';
  entities.forEach(ent => {
    const opt = document.createElement('option');
    opt.value = ent;
    opt.textContent = ent;
    filterEl.appendChild(opt);
  });
}

// Search and Filter Handlers
window.onPmgSearch = function() {
  pmgSearchQuery = document.getElementById('pmgMatrixSearchInput').value.toLowerCase().trim();
  renderPmgMatrix();
};

window.onPmgFilterChange = function() {
  pmgTypeFilter = document.getElementById('pmgTypeFilter').value;
  pmgEntityFilter = document.getElementById('pmgEntityFilter').value;
  renderPmgMatrix();
};

window.resetPmgMatrixFilters = function() {
  document.getElementById('pmgMatrixSearchInput').value = '';
  document.getElementById('pmgTypeFilter').value = 'all';
  document.getElementById('pmgEntityFilter').value = 'all';
  
  pmgSearchQuery = '';
  pmgTypeFilter = 'all';
  pmgEntityFilter = 'all';
  
  renderPmgMatrix();
};

// Hierarchical Sorter for activities
function sortActivitiesHierarchically(acts) {
  if (!acts || acts.length === 0) return [];

  // Build dual lookup map (by lowercase ID and by lowercase Name)
  const nodeMap = new Map();
  acts.forEach(a => {
    if (a.id) nodeMap.set(String(a.id).toLowerCase(), a);
    if (a.name) nodeMap.set(String(a.name).toLowerCase(), a);
  });

  const rootNodes = [];
  const parentToChildren = new Map();

  acts.forEach(a => {
    const pKey = a.parentId ? String(a.parentId).toLowerCase() : '';
    const parentObj = pKey ? nodeMap.get(pKey) : null;

    if (parentObj && parentObj !== a) {
      const pIdKey = parentObj.id ? String(parentObj.id).toLowerCase() : String(parentObj.name).toLowerCase();
      if (!parentToChildren.has(pIdKey)) {
        parentToChildren.set(pIdKey, []);
      }
      parentToChildren.get(pIdKey).push(a);
    } else {
      rootNodes.push(a);
    }
  });

  const result = [];
  function traverse(node, currentLevel) {
    if (!node.level) {
      node.level = currentLevel;
    }
    result.push(node);
    const nIdKey = node.id ? String(node.id).toLowerCase() : '';
    const nNameKey = node.name ? String(node.name).toLowerCase() : '';
    
    const children = (nIdKey && parentToChildren.get(nIdKey)) || (nNameKey && parentToChildren.get(nNameKey)) || [];
    children.forEach(child => traverse(child, currentLevel + 1));
  }

  rootNodes.forEach(root => traverse(root, 1));

  acts.forEach(a => {
    if (!result.includes(a)) {
      result.push(a);
    }
  });

  return result;
}

// Render PMG activities table rows

window.pmgMatrixColFilters = { act: '', type: 'all', entity: 'all', in: '', out: '', case: '', comment: '' };

window.onPmgMatrixColFilterChange = function() {
  const actInput = document.getElementById('pmgMatrixFilterColAct');
  const typeSelect = document.getElementById('pmgMatrixFilterColType');
  const entitySelect = document.getElementById('pmgMatrixFilterColEntity');
  const inInput = document.getElementById('pmgMatrixFilterColIn');
  const outInput = document.getElementById('pmgMatrixFilterColOut');
  const caseInput = document.getElementById('pmgMatrixFilterColCase');
  const commentInput = document.getElementById('pmgMatrixFilterColComment');

  window.pmgMatrixColFilters.act = (actInput?.value || '').trim().toLowerCase();
  window.pmgMatrixColFilters.type = typeSelect?.value || 'all';
  window.pmgMatrixColFilters.entity = entitySelect?.value || 'all';
  window.pmgMatrixColFilters.in = (inInput?.value || '').trim().toLowerCase();
  window.pmgMatrixColFilters.out = (outInput?.value || '').trim().toLowerCase();
  window.pmgMatrixColFilters.case = (caseInput?.value || '').trim().toLowerCase();
  window.pmgMatrixColFilters.comment = (commentInput?.value || '').trim().toLowerCase();

  if (actInput) actInput.classList.toggle('has-filter', Boolean(window.pmgMatrixColFilters.act));
  if (typeSelect) typeSelect.classList.toggle('has-filter', window.pmgMatrixColFilters.type !== 'all');
  if (entitySelect) entitySelect.classList.toggle('has-filter', window.pmgMatrixColFilters.entity !== 'all');
  if (inInput) inInput.classList.toggle('has-filter', Boolean(window.pmgMatrixColFilters.in));
  if (outInput) outInput.classList.toggle('has-filter', Boolean(window.pmgMatrixColFilters.out));
  if (caseInput) caseInput.classList.toggle('has-filter', Boolean(window.pmgMatrixColFilters.case));
  if (commentInput) commentInput.classList.toggle('has-filter', Boolean(window.pmgMatrixColFilters.comment));

  window.renderPmgMatrix();
};

window.clearPmgMatrixColFilter = function(field) {
  const map = {
    act: 'pmgMatrixFilterColAct',
    in: 'pmgMatrixFilterColIn',
    out: 'pmgMatrixFilterColOut',
    case: 'pmgMatrixFilterColCase',
    comment: 'pmgMatrixFilterColComment'
  };
  const id = map[field];
  if (id) {
    const el = document.getElementById(id);
    if (el) el.value = '';
  }
  window.onPmgMatrixColFilterChange();
};

window.resetPmgMatrixFilters = function() {
  pmgSearchQuery = '';
  pmgTypeFilter = 'all';
  pmgEntityFilter = 'all';
  window.pmgMatrixColFilters = { act: '', type: 'all', entity: 'all', in: '', out: '', case: '', comment: '' };

  const sInput = document.getElementById('pmgMatrixSearchInput');
  const tSel = document.getElementById('pmgTypeFilter');
  const eSel = document.getElementById('pmgEntityFilter');
  if (sInput) sInput.value = '';
  if (tSel) tSel.value = 'all';
  if (eSel) eSel.value = 'all';

  ['pmgMatrixFilterColAct', 'pmgMatrixFilterColIn', 'pmgMatrixFilterColOut', 'pmgMatrixFilterColCase', 'pmgMatrixFilterColComment'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.value = ''; el.classList.remove('has-filter'); }
  });
  ['pmgMatrixFilterColType', 'pmgMatrixFilterColEntity'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.value = 'all'; el.classList.remove('has-filter'); }
  });

  window.renderPmgMatrix();
};

window.renderPmgMatrix = function() {
  const tbody = document.getElementById('pmgMatrixTableBody');
  const empty = document.getElementById('pmgMatrixEmptyMsg');
  
  if (!tbody) return;

  const activities = window.pmgActivities || [];

  // Populate dynamic selects in matrix column filters
  const colTypeSelect = document.getElementById('pmgMatrixFilterColType');
  if (colTypeSelect && activities.length > 0) {
    const currentVal = window.pmgMatrixColFilters?.type || 'all';
    const typeMap = new Map();
    activities.forEach(a => {
      const k = window.getPmgTypeKey(a.type || a.typeLabel);
      const l = a.typeLabel || a.type || 'Tâche';
      typeMap.set(k, { label: l, count: (typeMap.get(k)?.count || 0) + 1 });
    });
    let typeOpts = '<option value="all">Tous types (' + activities.length + ')</option>';
    for (const [k, v] of typeMap.entries()) {
      typeOpts += '<option value="' + escAttr(k) + '" ' + (k === currentVal ? 'selected' : '') + '>' + escHtml(v.label) + ' (' + v.count + ')</option>';
    }
    colTypeSelect.innerHTML = typeOpts;
  }

  const colEntitySelect = document.getElementById('pmgMatrixFilterColEntity');
  if (colEntitySelect && activities.length > 0) {
    const currentVal = window.pmgMatrixColFilters?.entity || 'all';
    const entityMap = new Map();
    activities.forEach(a => {
      const e = (a.entity && a.entity !== 'Non défini') ? a.entity : 'Non défini';
      entityMap.set(e, (entityMap.get(e) || 0) + 1);
    });
    let entOpts = '<option value="all">Toutes entités (' + activities.length + ')</option>';
    for (const [e, count] of entityMap.entries()) {
      entOpts += '<option value="' + escAttr(e) + '" ' + (e === currentVal ? 'selected' : '') + '>' + escHtml(e) + ' (' + count + ')</option>';
    }
    colEntitySelect.innerHTML = entOpts;
  }
  
  const cf = window.pmgMatrixColFilters || {};
  const filtered = activities.filter(act => {
    // Top bar global search
    if (pmgSearchQuery) {
      const nameMatch = (act.name || '').toLowerCase().includes(pmgSearchQuery);
      const idMatch = (act.id || '').toLowerCase().includes(pmgSearchQuery);
      const caseMatch = (act.applicableCase || '').toLowerCase().includes(pmgSearchQuery);
      const commentMatch = (act.comment || '').toLowerCase().includes(pmgSearchQuery);
      const parentMatch = (act.parentProcessName || act.rootParentName || '').toLowerCase().includes(pmgSearchQuery);
      if (!nameMatch && !idMatch && !caseMatch && !commentMatch && !parentMatch) return false;
    }
    
    // Top bar Type & Entity filters
    if (pmgTypeFilter !== 'all') {
      if (pmgTypeFilter === 'other') {
        if (['usertask', 'servicetask', 'manualtask', 'scripttask', 'callactivity'].includes(act.type)) return false;
      } else {
        if (act.type !== pmgTypeFilter) return false;
      }
    }
    
    if (pmgEntityFilter !== 'all') {
      if (act.entity !== pmgEntityFilter) return false;
    }

    if (window.pmgParentFilter && window.pmgParentFilter !== 'all') {
      if (window.pmgParentFilter === 'shared_only') {
        if (!act.isSharedSubprocess) return false;
      } else {
        if (act.rootParentId !== window.pmgParentFilter && act.parentProcessId !== window.pmgParentFilter) return false;
      }
    }

    // Column-level filters
    if (cf.act) {
      const name = (act.name || '').toLowerCase();
      const id = (act.id || '').toLowerCase();
      const parent = (act.parentProcessName || act.rootParentName || '').toLowerCase();
      if (!name.includes(cf.act) && !id.includes(cf.act) && !parent.includes(cf.act)) return false;
    }

    if (cf.type && cf.type !== 'all') {
      const k = window.getPmgTypeKey(act.type || act.typeLabel);
      if (k !== cf.type) return false;
    }

    if (cf.entity && cf.entity !== 'all') {
      const ent = (act.entity && act.entity !== 'Non défini') ? act.entity : 'Non défini';
      if (ent !== cf.entity) return false;
    }

    if (cf.in) {
      const ins = (act.inputs || []).map(i => String(i).toLowerCase());
      if (!ins.some(v => v.includes(cf.in))) return false;
    }

    if (cf.out) {
      const outs = (act.outputs || []).map(o => String(o).toLowerCase());
      if (!outs.some(v => v.includes(cf.out))) return false;
    }

    if (cf.case) {
      const c = (act.applicableCase || '').toLowerCase();
      if (!c.includes(cf.case)) return false;
    }

    if (cf.comment) {
      const c = (act.comment || '').toLowerCase();
      if (!c.includes(cf.comment)) return false;
    }
    
    return true;
  });
  
  const countHint = document.getElementById('pmgMatrixRowCount');
  if (countHint) {
    const activeOrderObj = window.PMG_ORDER_MODES[window.pmgActivityOrderMode || 'flow'];
    const orderLabel = activeOrderObj ? activeOrderObj.label : 'Flux';
    countHint.innerHTML = '<strong>' + filtered.length + '</strong> / ' + activities.length + ' activités affichées • Ordre actif : <span style="color:var(--brand-primary); font-weight:700;">' + orderLabel + '</span>';
  }
  
  if (filtered.length === 0) {
    tbody.innerHTML = '';
    if (empty) empty.style.display = 'block';
    return;
  }
  
  if (empty) empty.style.display = 'none';
  
  const sorted = window.sortPmgActivities(filtered, window.pmgActivityOrderMode);
  
  tbody.innerHTML = sorted.map((act, idx) => {
    let badgeClass = 'type-task';
    if (act.type === 'callactivity' || (act.typeLabel && act.typeLabel.toLowerCase().includes('sous-processus'))) badgeClass = 'type-subprocess';

    const indent = (act.level && act.level > 1) ? (act.level - 1) * 18 : 0;
    const arrow = indent > 0 ? '<span style="color:var(--brand-primary);margin-right:4px;font-family:sans-serif;">↳</span>' : '';
    const parentName = act.parentProcessName || act.rootParentName || 'Parent';

    let sharedHtml = '';
    if (act.isSharedSubprocess) {
      const pList = (act.sharedParentNames || []).join(', ') || 'Multi-parents';
      sharedHtml = '<span class="pmg-shared-pill" style="margin-left:6px;" title="Sous-processus partagé appelé par : ' + esc(pList) + '">🔗 Partagé (' + esc(pList) + ')</span>';
    }

    const actKey = escAttr(act.uniqueId || act.id);
    const groupVal = (typeof window.cleanPmgUserGroupName === 'function') ? window.cleanPmgUserGroupName(act.userGroup) : (act.userGroup || '');
    const inStr = Array.isArray(act.inputs) ? act.inputs.join(', ') : (act.inputs || '');
    const outStr = Array.isArray(act.outputs) ? act.outputs.join(', ') : (act.outputs || '');

    // Matrice PMG : consultation seule (pas d'icône crayon / pas d'édition)
    return `
      <tr>
        <td style="padding-left: ${indent + 8}px;">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:4px;">
            <span class="pmg-order-pill" title="Index séquentiel ${window.pmgActivityOrderMode}">#${act.orderIndex || (idx + 1)}</span>
            ${arrow}
            <span class="pmg-parent-badge">🏛️ ${esc(parentName)}</span>
            ${sharedHtml}
          </div>
          <div class="pmg-matrix-field" style="width:100%; font-weight:600;">${escHtml(act.name || '—')}</div>
          <div class="mono" style="font-size:10px;color:var(--text-tertiary); margin-top:2px;">id: ${esc(act.id)}</div>
        </td>
        <td>
          <span class="badge-bpmn ${badgeClass}">${esc(act.typeLabel || act.type)}</span>
        </td>
        <td>
          <div class="pmg-matrix-field">${escHtml(act.entity || '—')}</div>
          <div class="pmg-matrix-field" style="margin-top:4px; font-family:var(--font-mono); font-size:11px;">${escHtml(groupVal || '—')}</div>
        </td>
        <td>
          <div class="pmg-matrix-field" style="color:#1e40af;">${escHtml(inStr || '—')}</div>
        </td>
        <td>
          <div class="pmg-matrix-field" style="color:#15803d;">${escHtml(outStr || '—')}</div>
        </td>
        <td>
          <div class="pmg-matrix-field pmg-matrix-textarea" style="white-space:pre-wrap;">${escHtml(act.applicableCase || '—')}</div>
        </td>
        <td>
          <div class="pmg-matrix-field pmg-matrix-textarea" style="white-space:pre-wrap;">${escHtml(act.comment || '—')}</div>
        </td>
      </tr>
    `;
  }).join('');
};

window.exportPmgCSV = function() {
  const activitiesToExport = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || []);

  if (!activitiesToExport || activitiesToExport.length === 0) {
    alert("Aucune activité ne correspond aux filtres de types sélectionnés.");
    return;
  }
  
  let csv = 'METADONNEES DU PROCESSUS\n';
  csv += `Nom du Processus,${qq(document.getElementById('pmgProcessName').value)}\n`;
  csv += `ID Technique,${qq(document.getElementById('pmgProcessId').value)}\n`;
  csv += `Version,${qq(document.getElementById('pmgProcessVersion').value)}\n`;
  csv += `Propriétaire,${qq(document.getElementById('pmgProcessOwner').value)}\n`;
  csv += `Modélisateur,${qq(document.getElementById('pmgExporter').value)}\n`;
  csv += `Exécutable,${qq(document.getElementById('pmgIsExecutable').value === 'true' ? 'Oui' : 'Non')}\n`;
  csv += `Description,${qq(document.getElementById('pmgProcessDesc').value)}\n\n`;
  
  csv += 'Activité (Technique ID),Type de composant,Entité réalisatrice,Inputs (Entrées),Outputs (Sorties),Applicable dans quel cas ?,Commentaire\n';
  
  activitiesToExport.forEach(act => {
    const caseVal = document.querySelector(`.pmg-case[data-id="${act.id}"]`)?.value || act.applicableCase || '';
    const commentVal = document.querySelector(`.pmg-comment[data-id="${act.id}"]`)?.value || act.comment || '';
    
    csv += [
      qq(`${act.name} (${act.id})`),
      qq(act.typeLabel || act.type),
      qq(act.entity),
      qq((act.inputs || []).join('; ')),
      qq((act.outputs || []).join('; ')),
      qq(caseVal),
      qq(commentVal)
    ].join(',') + '\n';
  });
  
  dl(csv, `pmg_matrice_${window.pmgProcessDetails?.id || 'process'}.csv`, 'text/csv');
};

/** Liste des projets racine disponibles pour l'export Excel. */
window.getPmgExcelExportRoots = function() {
  const batch = window.pmgBatchResult;
  if (batch && batch.rootProcesses && batch.rootProcesses.length) return batch.rootProcesses;
  if (batch && batch.rootProcess) return [batch.rootProcess];
  const name = document.getElementById('pmgProcessNameStep')?.value
    || document.getElementById('pmgProcessName')?.value
    || 'Processus Principal';
  const id = document.getElementById('pmgProcessIdStep')?.value
    || document.getElementById('pmgProcessId')?.value
    || 'P1';
  return [{ id, name }];
};

window.closePmgExcelExportModal = function() {
  const host = document.getElementById('pmgExcelExportModalHost');
  if (host) host.remove();
  if (window._pmgExcelExportEscHandler) {
    document.removeEventListener('keydown', window._pmgExcelExportEscHandler);
    window._pmgExcelExportEscHandler = null;
  }
};

/** Ouvre le choix d'export : tous les projets (1 fichier) ou sélection de projet(s). */
window.openPmgExcelExportModal = function() {
  const allActs = (window.pmgTempSubprocesses && window.pmgTempSubprocesses.length)
    ? window.pmgTempSubprocesses
    : (window.pmgActivities || []);
  if (!allActs || allActs.length === 0) {
    alert('La matrice PMG est vide. Veuillez charger des processus BPMN.');
    return;
  }

  const roots = window.getPmgExcelExportRoots();
  // Un seul projet → export direct (pas de choix utile)
  if (roots.length <= 1) {
    window.exportPmgExcel({ projectIds: 'all' });
    return;
  }

  window.closePmgExcelExportModal();

  const countFor = (rootId) => allActs.filter(a => a && a.rootParentId === rootId).length;
  const totalActs = allActs.length;

  const projectRows = roots.map((r, idx) => {
    const cnt = countFor(r.id);
    return `
      <label class="pmg-excel-export-project-row" style="display:flex; align-items:center; gap:10px; padding:10px 12px; border:1px solid var(--border-color, #e2e8f0); border-radius:10px; background:var(--bg-card, #fff); cursor:pointer; user-select:none;">
        <input type="checkbox" class="pmg-excel-export-proj-cb" value="${escAttr(r.id)}" checked
          onchange="window.refreshPmgExcelExportModalActions()"
          style="width:16px; height:16px; accent-color:var(--brand-primary, #2563eb); cursor:pointer; flex-shrink:0;">
        <span style="flex:1; min-width:0;">
          <span style="font-size:13px; font-weight:700; color:var(--text-primary, #0f172a);">🏛️ P${idx + 1} : ${escHtml(r.name || r.id)}</span>
          <span style="display:block; margin-top:2px; font-size:11px; color:var(--text-secondary, #64748b);">${cnt} activité${cnt > 1 ? 's' : ''}</span>
        </span>
      </label>
    `;
  }).join('');

  const host = document.createElement('div');
  host.id = 'pmgExcelExportModalHost';
  host.innerHTML = `
    <div style="position:fixed; inset:0; background:rgba(15, 23, 42, 0.55); z-index:10000; display:flex; align-items:center; justify-content:center; padding:20px; backdrop-filter:blur(3px);" onclick="if(event.target===this) closePmgExcelExportModal();">
      <div style="background:var(--bg-card, #ffffff); border:1px solid var(--border-color, #e2e8f0); border-radius:14px; max-width:560px; width:100%; box-shadow:0 24px 60px rgba(15, 23, 42, 0.28); overflow:hidden; animation:fadeIn 0.16s ease-out;">
        <div style="display:flex; align-items:flex-start; gap:14px; padding:20px 22px 14px;">
          <div style="width:42px; height:42px; border-radius:12px; background:rgba(16, 185, 129, 0.12); color:#059669; display:flex; align-items:center; justify-content:center; font-size:20px; flex-shrink:0;">📊</div>
          <div style="flex:1; min-width:0;">
            <div style="font-size:15.5px; font-weight:700; color:var(--text-primary, #0f172a); line-height:1.35;">Exporter le Rapport PMG (Excel)</div>
            <div style="margin-top:6px; font-size:13px; color:var(--text-secondary, #475569); line-height:1.5;">
              ${roots.length} projets importés · ${totalActs} activités. Choisissez le périmètre d’export.
            </div>
          </div>
          <button type="button" class="btn-ghost" onclick="closePmgExcelExportModal()" style="width:30px; height:30px; padding:0; justify-content:center; flex-shrink:0; font-size:14px;" aria-label="Fermer">✕</button>
        </div>

        <div style="padding:0 22px 8px; display:flex; flex-direction:column; gap:10px;">
          <label id="pmgExcelExportModeAll" style="display:flex; gap:12px; align-items:flex-start; padding:12px 14px; border:2px solid var(--brand-primary, #2563eb); border-radius:12px; background:rgba(37, 99, 235, 0.06); cursor:pointer;">
            <input type="radio" name="pmgExcelExportMode" value="all" checked
              onchange="window.setPmgExcelExportMode('all')"
              style="margin-top:3px; accent-color:var(--brand-primary, #2563eb); cursor:pointer;">
            <span>
              <span style="display:block; font-size:13.5px; font-weight:700; color:var(--text-primary, #0f172a);">🌐 Tous les projets — 1 fichier Excel</span>
              <span style="display:block; margin-top:3px; font-size:12px; color:var(--text-secondary, #64748b); line-height:1.45;">Regroupe les ${roots.length} projets (P1…P${roots.length}) dans une seule matrice.</span>
            </span>
          </label>

          <label id="pmgExcelExportModeSelect" style="display:flex; gap:12px; align-items:flex-start; padding:12px 14px; border:1px solid var(--border-color, #e2e8f0); border-radius:12px; background:var(--bg-card, #fff); cursor:pointer;">
            <input type="radio" name="pmgExcelExportMode" value="select"
              onchange="window.setPmgExcelExportMode('select')"
              style="margin-top:3px; accent-color:var(--brand-primary, #2563eb); cursor:pointer;">
            <span>
              <span style="display:block; font-size:13.5px; font-weight:700; color:var(--text-primary, #0f172a);">🎯 Choisir le(s) projet(s) à exporter</span>
              <span style="display:block; margin-top:3px; font-size:12px; color:var(--text-secondary, #64748b); line-height:1.45;">Cochez un ou plusieurs projets — exportés dans un même fichier.</span>
            </span>
          </label>

          <div id="pmgExcelExportProjectList" style="display:none; flex-direction:column; gap:8px; max-height:240px; overflow-y:auto; padding:4px 2px 2px;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:2px;">
              <span style="font-size:11.5px; font-weight:600; color:var(--text-secondary, #64748b);">Projets à inclure</span>
              <span style="display:flex; gap:6px;">
                <button type="button" class="btn-ghost" style="padding:2px 8px; font-size:11px; height:26px;" onclick="window.setPmgExcelExportAllChecked(true)">Tout cocher</button>
                <button type="button" class="btn-ghost" style="padding:2px 8px; font-size:11px; height:26px;" onclick="window.setPmgExcelExportAllChecked(false)">Tout décocher</button>
              </span>
            </div>
            ${projectRows}
          </div>

          <div style="margin-top:4px; padding:12px 14px; border:1px solid var(--border-color, #e2e8f0); border-radius:12px; background:var(--bg-hover, #f8fafc);">
            <div style="font-size:12.5px; font-weight:700; color:var(--text-primary, #0f172a); margin-bottom:8px;">Format des lignes Excel</div>
            <label style="display:flex; gap:10px; align-items:flex-start; margin-bottom:8px; cursor:pointer;">
              <input type="radio" name="pmgExcelExportIoFormat" value="compact" checked style="margin-top:3px; accent-color:var(--brand-primary, #2563eb);">
              <span>
                <span style="font-size:13px; font-weight:700;">Compact — 1 activité / ligne</span>
                <span style="display:block; font-size:11.5px; color:var(--text-secondary, #64748b);">I/O regroupés dans la cellule (beaucoup moins de lignes, plus lisible).</span>
              </span>
            </label>
            <label style="display:flex; gap:10px; align-items:flex-start; cursor:pointer;">
              <input type="radio" name="pmgExcelExportIoFormat" value="detailed" style="margin-top:3px; accent-color:var(--brand-primary, #2563eb);">
              <span>
                <span style="font-size:13px; font-weight:700;">Détaillé — 1 variable I/O / ligne</span>
                <span style="display:block; font-size:11.5px; color:var(--text-secondary, #64748b);">Utile pour filtres Excel fins sur chaque variable.</span>
              </span>
            </label>
          </div>
        </div>

        <div style="display:flex; justify-content:flex-end; align-items:center; gap:10px; padding:14px 22px; border-top:1px solid var(--border-color, #e2e8f0); background:var(--bg-hover, #f8fafc); margin-top:12px;">
          <button type="button" class="btn-ghost" onclick="closePmgExcelExportModal()">Annuler</button>
          <button type="button" id="btnConfirmPmgExcelExport" class="btn-primary" style="font-weight:700;" onclick="window.confirmPmgExcelExport()">
            📊 Exporter Excel
          </button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(host);

  window._pmgExcelExportEscHandler = (e) => {
    if (e.key === 'Escape') window.closePmgExcelExportModal();
  };
  document.addEventListener('keydown', window._pmgExcelExportEscHandler);
  window.setPmgExcelExportMode('all');
};

window.setPmgExcelExportMode = function(mode) {
  const list = document.getElementById('pmgExcelExportProjectList');
  const modeAll = document.getElementById('pmgExcelExportModeAll');
  const modeSelect = document.getElementById('pmgExcelExportModeSelect');
  const radios = document.querySelectorAll('input[name="pmgExcelExportMode"]');
  radios.forEach((r) => { r.checked = r.value === mode; });

  const activeBorder = '2px solid var(--brand-primary, #2563eb)';
  const idleBorder = '1px solid var(--border-color, #e2e8f0)';
  const activeBg = 'rgba(37, 99, 235, 0.06)';
  const idleBg = 'var(--bg-card, #fff)';

  if (modeAll) {
    modeAll.style.border = mode === 'all' ? activeBorder : idleBorder;
    modeAll.style.background = mode === 'all' ? activeBg : idleBg;
  }
  if (modeSelect) {
    modeSelect.style.border = mode === 'select' ? activeBorder : idleBorder;
    modeSelect.style.background = mode === 'select' ? activeBg : idleBg;
  }
  if (list) list.style.display = mode === 'select' ? 'flex' : 'none';
  window.refreshPmgExcelExportModalActions();
};

window.setPmgExcelExportAllChecked = function(checked) {
  document.querySelectorAll('.pmg-excel-export-proj-cb').forEach((cb) => { cb.checked = !!checked; });
  window.refreshPmgExcelExportModalActions();
};

window.refreshPmgExcelExportModalActions = function() {
  const btn = document.getElementById('btnConfirmPmgExcelExport');
  if (!btn) return;
  const mode = document.querySelector('input[name="pmgExcelExportMode"]:checked')?.value || 'all';
  if (mode === 'all') {
    btn.disabled = false;
    btn.style.opacity = '1';
    btn.textContent = '📊 Exporter tous les projets';
    return;
  }
  const n = document.querySelectorAll('.pmg-excel-export-proj-cb:checked').length;
  btn.disabled = n === 0;
  btn.style.opacity = n === 0 ? '0.55' : '1';
  btn.textContent = n === 0
    ? '📊 Sélectionnez un projet'
    : (n === 1 ? '📊 Exporter 1 projet' : `📊 Exporter ${n} projets`);
};

window.confirmPmgExcelExport = function() {
  const mode = document.querySelector('input[name="pmgExcelExportMode"]:checked')?.value || 'all';
  let projectIds = 'all';
  if (mode === 'select') {
    projectIds = Array.from(document.querySelectorAll('.pmg-excel-export-proj-cb:checked')).map(cb => cb.value);
    if (!projectIds.length) {
      alert('Sélectionnez au moins un projet à exporter.');
      return;
    }
  }
  const ioFormat = document.querySelector('input[name="pmgExcelExportIoFormat"]:checked')?.value || 'compact';
  window.closePmgExcelExportModal();
  window.exportPmgExcel({ projectIds, compactIo: ioFormat !== 'detailed' });
};

/**
 * Export Excel stylisé de la matrice PMG.
 * @param {object} [options]
 * @param {string|string[]} [options.projectIds] 'all' | id | liste d'ids rootParentId
 * @param {boolean} [options.compactIo=true] true = 1 activité/ligne (I/O regroupés) ; false = 1 variable/ligne
 */
window.exportPmgExcel = function(options) {
  const opts = (options && typeof options === 'object' && !Array.isArray(options)) ? options : {};
  // Compat : ancien appel exportPmgExcel('all') ou exportPmgExcel(['id'])
  let rawScope = opts.projectIds;
  if (rawScope == null && (typeof options === 'string' || Array.isArray(options))) {
    rawScope = options;
  }
  // Par défaut : format compact (répond à la remarque « trop de lignes »)
  const compactIo = opts.compactIo !== false;

  // Préférer les données wizard (éditions étape 3–5) puis fallback catalogue
  const allActs = (window.pmgTempSubprocesses && window.pmgTempSubprocesses.length)
    ? window.pmgTempSubprocesses
    : (window.pmgActivities || []);
  if (!allActs || allActs.length === 0) {
    alert("La matrice PMG est vide. Veuillez charger des processus BPMN.");
    return;
  }

  const allRoots = window.getPmgExcelExportRoots();
  let scopeSet = null; // null = tous les projets
  if (rawScope != null && rawScope !== 'all') {
    const ids = Array.from(new Set((Array.isArray(rawScope) ? rawScope : [rawScope]).filter(Boolean)));
    const validIds = ids.filter(id => allRoots.some(r => r && r.id === id));
    if (!validIds.length) {
      alert('Aucun projet valide sélectionné pour l’export.');
      return;
    }
    // Sous-ensemble strict → filtrer ; sélection = tous les projets → export global
    if (validIds.length < allRoots.length) {
      scopeSet = new Set(validIds);
    }
  }

  const scopedRoots = scopeSet
    ? allRoots.filter(r => r && scopeSet.has(r.id))
    : allRoots.slice();

  // Matrice Excel = arbre complet (tous types / tous niveaux), pas les filtres UI d'affichage.
  // Les filtres type/profondeur restent pour l'UI ; l'export doit refléter tout le projet.
  let activitiesToExport = allActs.slice();
  if ((!activitiesToExport || !activitiesToExport.length) && typeof window.getPmgFilteredActivities === 'function') {
    activitiesToExport = window.getPmgFilteredActivities() || [];
  }

  // Filtrer au périmètre projet choisi (sans dépendre du filtre parent UI)
  if (scopeSet) {
    activitiesToExport = (activitiesToExport || []).filter(a => a && a.rootParentId && scopeSet.has(a.rootParentId));
  }

  if (!activitiesToExport || activitiesToExport.length === 0) {
    alert(scopeSet
      ? "Aucune activité pour le(s) projet(s) sélectionné(s) avec les filtres actifs (types / profondeur)."
      : "Aucune activité ne correspond aux filtres sélectionnés (types / profondeur).");
    return;
  }

  function cleanVarName(v) {
    if (!v) return '';
    let s = String(v).trim();
    if (s.startsWith('=')) s = s.substring(1).trim();
    const idx = s.indexOf('(');
    if (idx !== -1) s = s.substring(0, idx).trim();
    if (s.includes('=')) s = s.split('=')[0].trim();
    if (s.includes(':')) s = s.split(':')[0].trim();
    s = s.replace(/^[="'\[]+|[="'\]]+$/g, '').trim();
    if (!s || /^na$/i.test(s)) return '';
    return s;
  }

  /** Jamais afficher "NA" / placeholders vides */
  function excelText(v) {
    if (v == null) return '';
    const s = String(v).trim();
    if (!s || /^na$/i.test(s) || /^non\s*défini$/i.test(s) || s === '—') return '';
    return s;
  }

  const roots = scopedRoots.length
    ? scopedRoots
    : [{ id: 'P1', name: document.getElementById('pmgProcessNameStep')?.value || document.getElementById('pmgProcessName')?.value || 'Processus Principal' }];

  // Titres : conserver la numérotation P1/P2… d'origine (index dans allRoots)
  let rootTitles = roots.map((r) => {
    const globalIdx = allRoots.findIndex(x => x && x.id === r.id);
    const num = globalIdx >= 0 ? globalIdx + 1 : 1;
    return `P${num}: ${r.name || r.id}`;
  }).join(' & ');
  if (!rootTitles) rootTitles = document.getElementById('pmgProcessNameStep')?.value || 'Matrice PMG';

  // Métadonnées : scope mono-projet → meta sauvegardée du projet ; sinon champs wizard / agrégat
  let processId = document.getElementById('pmgProcessIdStep')?.value || document.getElementById('pmgProcessId')?.value || 'matrice_pmg';
  let owner = document.getElementById('pmgProcessOwnerStep')?.value || document.getElementById('pmgProcessOwner')?.value || 'Direction Métier';
  let exporter = document.getElementById('pmgExporterStep')?.value || document.getElementById('pmgExporter')?.value || 'Équipe PMG';
  let platformVersion = document.getElementById('pmgPlatformVersionStep')?.value
    || document.getElementById('pmgPlatformVersion')?.value
    || '';
  let badges = document.getElementById('pmgProjectBadgesStep')?.value || '';

  if (scopeSet && roots.length === 1) {
    const rid = roots[0].id;
    const saved = (window.pmgProjectMetadataById && window.pmgProjectMetadataById[rid]) || null;
    const built = (typeof window.buildPmgMetadataForScope === 'function')
      ? window.buildPmgMetadataForScope(window.pmgBatchResult, rid, activitiesToExport)
      : null;
    const meta = saved ? { ...(built || {}), ...saved } : (built || {});
    if (meta.id) processId = meta.id;
    if (meta.owner) owner = meta.owner;
    if (meta.exporter) exporter = meta.exporter;
    if (meta.platformVersion) platformVersion = meta.platformVersion;
    if (meta.badges) badges = meta.badges;
  } else if (!scopeSet && typeof window.buildPmgMetadataForScope === 'function' && allRoots.length > 1) {
    const meta = window.buildPmgMetadataForScope(window.pmgBatchResult, 'all', activitiesToExport);
    if (meta) {
      if (meta.id) processId = meta.id;
      if (meta.owner) owner = meta.owner;
      if (meta.exporter) exporter = meta.exporter;
      if (meta.platformVersion) platformVersion = meta.platformVersion;
      if (meta.badges) badges = meta.badges;
    }
  }

  // Colonnes = Briques + N0..N(d-1) selon profondeur d'arbre étape 2 (ex. Tous(6) → N0..N5)
  const treeMax = typeof window.getPmgTreeMaxLevel === 'function'
    ? window.getPmgTreeMaxLevel(activitiesToExport.length ? activitiesToExport : allActs)
    : Math.max(1, ...(activitiesToExport.length ? activitiesToExport : allActs).map(a => a.level || 1));
  const depthLevels = typeof window.getPmgMaxDisplayLevel === 'function'
    ? window.getPmgMaxDisplayLevel()
    : treeMax;
  const levelCount = Math.max(1, Math.min(depthLevels || treeMax, Math.max(treeMax, 1)));
  // Briques Primaires + N0 + N1 + … + N(levelCount-1) — pas de colonne « Tâche Métier »
  let hierCount = 1 + levelCount;
  const metaCols = 7; // Entité, Groupe, In, Out, Cas, Parent, Commentaire
  const totalCols = hierCount + metaCols;

  // DFS Call Activity → contenu complet → frère (lisibilité arborescente)
  const sortedAll = (typeof window.orderPmgActivitiesForExcel === 'function')
    ? window.orderPmgActivitiesForExcel(activitiesToExport, window.pmgActivityOrderMode || 'flow')
    : window.sortPmgActivities(activitiesToExport, window.pmgActivityOrderMode || 'flow');

  // Index pour remonter les ancêtres (sur le lot filtré + lot complet pour ne pas casser la chaîne)
  const nodeMapByUniqueId = new Map();
  const nodeMapById = new Map();
  const nodeMapByName = new Map();
  allActs.forEach(act => {
    if (act.uniqueId) nodeMapByUniqueId.set(act.uniqueId, act);
    if (act.id) nodeMapById.set(act.id, act);
    if (act.name) nodeMapByName.set(String(act.name).toLowerCase(), act);
  });

  const getAncestors = (act) => {
    const chain = [];
    let currParentId = act.parentId;
    const visited = new Set([act.uniqueId || act.id].filter(Boolean));
    while (currParentId) {
      let parentNode = nodeMapByUniqueId.get(currParentId);
      if (!parentNode) {
        // id BPMN brut : restreindre au même projet pour éviter les collisions inter-process
        const sameProj = allActs.find((a) => a && a.id === currParentId
          && (!act.rootParentId || a.rootParentId === act.rootParentId));
        parentNode = sameProj || nodeMapById.get(currParentId);
      }
      const pKey = parentNode && (parentNode.uniqueId || parentNode.id);
      if (parentNode && pKey && !visited.has(pKey)) {
        visited.add(pKey);
        chain.unshift(parentNode);
        currParentId = parentNode.parentId;
      } else break;
    }
    return chain;
  };

  // Feuilles uniquement : un Call Activity / sous-processus qui a des enfants dans l'export
  // ne doit PAS avoir sa propre ligne (sinon redondance). Matching strict sur uniqueId
  // (jamais sur name/id BPMN — homonymes / ids répétés entre process casseraient l'export).
  const parentRefKeys = new Set();
  sortedAll.forEach((a) => {
    if (!a || !a.parentId) return;
    parentRefKeys.add(String(a.parentId));
  });
  const isParentInExport = (act) => {
    if (!act) return false;
    const uid = act.uniqueId ? String(act.uniqueId) : '';
    return Boolean(uid && parentRefKeys.has(uid));
  };
  const leafOnly = sortedAll.filter((a) => !isParentInExport(a));
  // Toujours privilégier les feuilles ; si tout a été filtré par erreur, garder le lot complet
  const sortedActivities = leafOnly.length ? leafOnly : sortedAll;

  const levelKey = (i) => 'colN' + i;

  const modeSuffixFor = (node) => {
    if (!node) return '';
    const mode = String(node.realizationMode || '').trim();
    const t = String(node.type || node.typeLabel || '').toLowerCase();
    if (/call/i.test(mode) || t.includes('call')) return 'call activity';
    if (t.includes('message') && t.includes('catch')) return 'catch event';
    if (t.includes('message') && t.includes('throw')) return 'throw event';
    if (t.includes('catch') && t.includes('event')) return 'catch event';
    if (t.includes('throw') && t.includes('event')) return 'throw event';
    if (/catch\s*event/i.test(mode)) return 'catch event';
    if (/throw\s*event/i.test(mode)) return 'throw event';
    if (t.includes('user') || t === 'usertask') return 'user task';
    if (/manuelle/i.test(mode)) return 'user task';
    if (/auto/i.test(mode) || t.includes('service') || t.includes('script')) return 'automatique';
    if (/sp0/i.test(mode)) return 'SP0';
    if (t.includes('sous-processus') || t.includes('subprocess')) return 'call activity';
    if (mode) return mode.toLowerCase();
    return 'user task';
  };

  // Couleurs distinctives par type d'activité (texte + fond léger)
  const MODE_STYLE = {
    'call activity': { color: '#6D28D9', bg: '#F5F3FF' },
    'user task': { color: '#DC2626', bg: '#FEF2F2' },
    'automatique': { color: '#047857', bg: '#ECFDF5' },
    'sp0': { color: '#C2410C', bg: '#FFF7ED' },
    'catch event': { color: '#0284C7', bg: '#F0F9FF' },
    'throw event': { color: '#0369A1', bg: '#E0F2FE' }
  };
  const modeStyleOf = (mode) => {
    const k = String(mode || '').toLowerCase();
    if (MODE_STYLE[k]) return MODE_STYLE[k];
    if (k.includes('call')) return MODE_STYLE['call activity'];
    if (k.includes('user') || k.includes('manuell')) return MODE_STYLE['user task'];
    if (k.includes('catch')) return MODE_STYLE['catch event'];
    if (k.includes('throw') || k.includes('event')) return MODE_STYLE['throw event'];
    if (k.includes('auto') || k.includes('service') || k.includes('script')) return MODE_STYLE.automatique;
    if (k.includes('sp0')) return MODE_STYLE.sp0;
    return { color: '#1E293B', bg: '' };
  };
  const modeKeyFromText = (text) => {
    const m = String(text || '').match(/\(([^)]+)\)\s*$/);
    return m ? String(m[1]).trim().toLowerCase() : '';
  };

  const withMode = (name, node) => {
    const n = excelText(name);
    if (!n) return '';
    const m = modeSuffixFor(node);
    return m ? `${n} (${m})` : n;
  };

  // Chaîne parents + feuille placée au bon niveau (N0, N1, N2…) — pas de colonne Tâche Métier.
  // Ex. niveau arbre 3 → colonne N2 ; Call N0 une seule fois (merge), enfants en N1/N2.
  const buildLevelCols = (act, parents) => {
    const cols = Array(hierCount).fill('');
    const modes = Array(hierCount).fill('');
    cols[0] = excelText(act.rootParentName || roots[0].name || 'Processus Principal');
    const chainNodes = parents.concat([act]);
    const slots = Math.max(0, hierCount - 1); // N0 .. N(levelCount-1)
    if (slots <= 0) return { cols, modes };
    if (chainNodes.length <= slots) {
      for (let i = 0; i < chainNodes.length; i++) {
        cols[i + 1] = withMode(chainNodes[i].name, chainNodes[i]);
        modes[i + 1] = modeSuffixFor(chainNodes[i]);
      }
    } else {
      for (let i = 0; i < slots - 1; i++) {
        cols[i + 1] = withMode(chainNodes[i].name, chainNodes[i]);
        modes[i + 1] = modeSuffixFor(chainNodes[i]);
      }
      const rest = chainNodes.slice(slots - 1);
      cols[hierCount - 1] = rest.map((n) => withMode(n.name, n)).join(' / ');
      modes[hierCount - 1] = modeSuffixFor(rest[rest.length - 1]);
    }
    return { cols, modes };
  };

  const hierTitle = (idx) => {
    if (idx === 0) return 'Briques Primaires';
    if (idx === 1) return 'Processus Métier N0 (Parent)';
    return `Sous-Processus Métier N${idx - 1}`;
  };

  const actBlocks = sortedActivities.map(act => {
    const parents = getAncestors(act);
    const { cols: levelCols, modes: levelModes } = buildLevelCols(act, parents);

    const cleanGroup = (typeof window.cleanPmgUserGroupName === 'function')
      ? window.cleanPmgUserGroupName(act.userGroup)
      : String(act.userGroup || '').trim();

    let entityVal = excelText(act.entity);
    if (entityVal && window.isPmgStandardActor && window.isPmgStandardActor(entityVal)) {
      entityVal = entityVal.toUpperCase();
    }

    // I/O de l'activité feuille (pas le Call N0) → lignes lisibles, sans liste géante répétée
    const inList = Array.from(new Set((act.inputs || []).map(cleanVarName).filter(Boolean)));
    const outList = Array.from(new Set((act.outputs || []).map(cleanVarName).filter(Boolean)));
    const rowCount = compactIo ? 1 : Math.max(inList.length, outList.length, 1);

    const labelApplicable = (node) => {
      if (!node) return '';
      const direct = excelText(node.applicableCase);
      if (direct) return direct;
      const gw = Array.isArray(node.gatewayConditions) ? node.gatewayConditions : [];
      if (typeof window.buildPmgApplicableCaseLabel !== 'function') return '';
      return excelText(window.buildPmgApplicableCaseLabel(
        gw,
        node.precedingActivityNames || node.precedingActivityName
      ));
    };
    // Applicable = conditions d'accès des Call Activity parents + feuille (sans doublon)
    const applicableParts = [];
    parents.forEach((p) => {
      const lbl = labelApplicable(p);
      if (lbl && !applicableParts.includes(lbl)) applicableParts.push(lbl);
    });
    {
      const selfLbl = labelApplicable(act);
      if (selfLbl && !applicableParts.includes(selfLbl)) applicableParts.push(selfLbl);
    }
    const applicableCase = applicableParts.join(' ; ');

    const block = {
      entity: entityVal,
      userGroup: excelText(cleanGroup),
      inList,
      outList,
      rowCount,
      applicableCase,
      parentProcess: excelText(act.rootParentName || roots[0].name || act.parentProcessName),
      comment: excelText(act.comment),
      act
    };
    for (let i = 0; i < hierCount; i++) {
      block[levelKey(i)] = levelCols[i] || '';
      block[levelKey(i) + 'Mode'] = levelModes[i] || modeKeyFromText(levelCols[i]) || '';
    }
    return block;
  });

  // Fusion verticale arbre : N0 une fois, N1 une fois (englobant ses N2), etc.
  // AutoFilter désactivé sur cette feuille (sinon Excel masque les lignes du merge).
  const numActs = actBlocks.length;
  const spans = Array.from({ length: numActs }, () => ({}));
  const mergeKeys = [];
  for (let i = 0; i < hierCount; i++) mergeKeys.push(levelKey(i));

  mergeKeys.forEach((key, keyIdx) => {
    const parentKeys = mergeKeys.slice(0, keyIdx);
    for (let i = 0; i < numActs; i++) {
      if (spans[i]['show_' + key] === false) continue;
      let mergedRowCount = actBlocks[i].rowCount;
      const val = actBlocks[i][key];
      if (val) {
        for (let j = i + 1; j < numActs; j++) {
          let sameParent = true;
          for (const pKey of parentKeys) {
            if (actBlocks[j][pKey] !== actBlocks[i][pKey]) { sameParent = false; break; }
          }
          if (sameParent && actBlocks[j][key] === val) {
            spans[j]['show_' + key] = false;
            mergedRowCount += actBlocks[j].rowCount;
          } else break;
        }
      }
      spans[i]['span_' + key] = mergedRowCount;
      spans[i]['show_' + key] = true;
    }
  });

  const totalExcelDataRows = actBlocks.reduce((sum, a) => sum + a.rowCount, 0);

  const n0Palette = ['#FFC000', '#92D050', '#00B0F0', '#FCE4D6', '#E2EFDA', '#D9E1F2', '#FFF2CC'];
  const n0ColorMap = new Map();
  let colorIdx = 0;
  actBlocks.forEach(r => {
    const v = r.colN0 || '';
    if (v && !n0ColorMap.has(v)) {
      n0ColorMap.set(v, n0Palette[colorIdx % n0Palette.length]);
      colorIdx++;
    }
  });

  const uniqueGroups = Array.from(new Set(actBlocks.map(r => r.userGroup).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b), 'fr'));
  const uniqueEntities = Array.from(new Set(actBlocks.map(r => r.entity).filter(Boolean))).sort((a, b) => String(a).localeCompare(String(b), 'fr'));

  // Structure simple (pas de table imbriquée / <p> / <div>) — Excel conserve 1 seule ligne
  const brSame = '<br style="mso-data-placement:same-cell;">';
  const chipLine = (text) => `<font color="#000000" style="font-size:8pt; font-weight:700;"><b>${escHtml(text)}</b></font>`;
  // Empile selon la largeur dispo (G–I fusionnées ≈ 90–100 car.) pour éviter le tassement vertical
  const packChipsByWidth = (items, maxChars = 90) => {
    if (!items.length) return [];
    const lines = [];
    let current = [];
    let len = 0;
    const sep = 3; // " • "
    items.forEach((item) => {
      const s = String(item || '').trim();
      if (!s) return;
      const add = (current.length ? sep : 0) + s.length;
      if (current.length && len + add > maxChars) {
        lines.push(current.slice());
        current = [s];
        len = s.length;
      } else {
        current.push(s);
        len += add;
      }
    });
    if (current.length) lines.push(current);
    return lines;
  };
  const packChipsHtml = (items, maxChars = 90) => {
    const lines = packChipsByWidth(items, maxChars);
    if (!lines.length) return '<font color="#000000"><b>—</b></font>';
    return lines.map((line) => line.map(chipLine).join(' &nbsp;•&nbsp; ')).join(brSame);
  };
  const packChipsText = (items, maxChars = 90) => {
    const lines = packChipsByWidth(items, maxChars);
    if (!lines.length) return '—';
    return lines.map((line) => line.join('  •  ')).join('\n');
  };
  const groupChipLines = packChipsByWidth(uniqueGroups, 96);
  const entChipLines = packChipsByWidth(uniqueEntities, 48);
  const slicerGroupHtml = packChipsHtml(uniqueGroups, 96);
  const slicerEntHtml = packChipsHtml(uniqueEntities, 48);
  const yellowLineCount = Math.max(2, groupChipLines.length, entChipLines.length) + 1;
  // Hauteur adaptée au contenu (ne plus couper les dernières lignes)
  const yellowRowHeightPt = Math.max(56, Math.min(180, yellowLineCount * 16 + 28));

  const thBase = 'background-color:#002060; color:#FFFFFF; font-weight:bold; text-align:center; border:1px solid #001233; padding:8px 6px; vertical-align:middle;';
  const thTitle = (label) => `<font color="#FFFFFF"><span style="color:#FFFFFF;"><b>${escHtml(label)}</b></span></font>`;
  const thSub = (label, color) => `<font color="${color}"><span style="color:${color}; font-size:7.5pt;">${escHtml(label)}</span></font>`;

  const metaHeaders = [
    { w: 110, title: 'Entité', sub: '' },
    { w: 240, title: 'Groupe Utilisateur', sub: 'Candidate Group' },
    { w: 340, title: 'Input (Quoi)', sub: compactIo ? 'Variables regroupées' : '1 variable / ligne' },
    { w: 300, title: 'Output (Quoi)', sub: compactIo ? 'Variables regroupées' : '1 variable / ligne' },
    { w: 260, title: 'Applicable dans quel cas ?', sub: 'Condition / Règle BPMN' },
    { w: 180, title: 'Processus Parent', sub: 'Origine BPMN' },
    { w: 260, title: 'Commentaires / Doc', sub: 'Spécifications' }
  ];

  let hierThHtml = '';
  for (let i = 0; i < hierCount; i++) {
    const isFinale = i === hierCount - 1 && i > 0;
    const subColor = isFinale ? '#FDE047' : '#BFDBFE';
    const subLabel = isFinale ? `Niveau N${i} (Finale)` : `Niveau N${i}`;
    const w = i === 0 ? 180 : (isFinale ? 280 : 240);
    hierThHtml += `<th x:autofilter="all" bgcolor="#002060" style="width:${w}px; ${thBase}">${thTitle(hierTitle(i))}${brSame}${thSub(subLabel, subColor)}</th>`;
  }
  let metaThHtml = '';
  metaHeaders.forEach((h) => {
    metaThHtml += `<th x:autofilter="all" bgcolor="#002060" style="width:${h.w}px; ${thBase}">${thTitle(h.title)}${h.sub ? brSame + thSub(h.sub, '#BFDBFE') : ''}</th>`;
  });

  // Ligne 1 = bandeau jaune (défile au scroll).
  // Ligne 2 = en-têtes bleus (restent visibles via Tableau Excel / sticky header).
  // Excel ne peut PAS figer la L2 sans la L1 avec FreezePanes classique :
  // on n'utilise PAS FreezePanes sur L1+L2 ; on s'appuie sur un Tableau Excel
  // (headerRow = L2) pour garder la ligne bleue collante pendant que le jaune disparaît.
  const bannerRows = 1;
  const headerRows = 1;
  const lastDataRow = bannerRows + headerRows + totalExcelDataRows;
  const filterStartRow = 2; // en-têtes bleus
  const yellowScrollHeightPt = Math.max(56, Math.min(180, yellowLineCount * 16 + 28));
  const yCellScroll = `background-color:#FFC000; color:#000000; border:1px solid #000000; vertical-align:middle; padding:8px 10px; height:${yellowScrollHeightPt}pt; mso-height-source:userset;`;

  let html = `
  <html xmlns:o="urn:schemas-microsoft-com:office:office"
        xmlns:x="urn:schemas-microsoft-com:office:excel"
        xmlns="http://www.w3.org/TR/REC-html40">
  <head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
  <!--[if gte mso 9]>
  <xml>
   <x:ExcelWorkbook>
    <x:ExcelWorksheets>
     <x:ExcelWorksheet>
      <x:Name>PMG Matrice</x:Name>
      <x:WorksheetOptions>
       <x:DisplayGridlines/>
       <!-- Pas de FreezePanes : provoque duplication L1/L2 et/ou col A dans Excel -->
       <x:AutoFilter x:Range="R${filterStartRow}C1:R${lastDataRow}C${totalCols}" xmlns="urn:schemas-microsoft-com:office:excel"/>
      </x:WorksheetOptions>
      <x:AutoFilter x:Range="R${filterStartRow}C1:R${lastDataRow}C${totalCols}" xmlns="urn:schemas-microsoft-com:office:excel"/>
     </x:ExcelWorksheet>
    </x:ExcelWorksheets>
   </x:ExcelWorkbook>
  </xml>
  <![endif]-->
  <style>
    body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 9.5pt; color: #1E293B; }
    table { border-collapse: collapse; width: 100%; table-layout: auto; }
    th { background-color: #002060; color: #FFFFFF; font-size: 9.5pt; font-weight: bold; text-align: center; border: 1px solid #001233; padding: 8px 6px; vertical-align: middle; white-space: normal; line-height: 1.3; }
    td { font-size: 9pt; color: #000000; border: 1px solid #000000; padding: 6px 8px; vertical-align: middle; mso-number-format:'\\@'; }
  </style>
  </head>
  <body>
    <table id="pmgMatriceTable">
      <tr style="height:${yellowScrollHeightPt}pt; mso-height-source:userset;">
        <td colspan="${hierCount}" bgcolor="#FFC000" align="center" valign="middle" style="${yCellScroll} text-align:center; font-size:13pt; font-weight:900;">
          <font color="#000000" style="font-size:13pt;"><b>${escHtml(sanitizeFormula(rootTitles))}</b></font>
        </td>
        <td colspan="3" bgcolor="#FFC000" align="left" valign="middle" style="${yCellScroll} text-align:left;">
          <font color="#000000" style="font-size:10pt;"><b>Groupe Utilisateur</b></font>${brSame}${slicerGroupHtml}
        </td>
        <td colspan="1" bgcolor="#FFC000" align="center" valign="middle" style="${yCellScroll} text-align:center;">
          <font color="#000000" style="font-size:10pt;"><b>Entités</b></font>${brSame}${slicerEntHtml}
        </td>
        <td colspan="2" bgcolor="#FFC000" align="center" valign="middle" style="${yCellScroll} text-align:center;">
          <font color="#000000" style="font-size:10pt;"><b>PILOTAGE / AVANCEMENT</b></font>${brSame}<font color="#000000" style="font-size:8.5pt; font-weight:700;">${escHtml(sanitizeFormula(owner))} &bull; ${escHtml(sanitizeFormula(exporter))}</font>
        </td>
        <td colspan="1" bgcolor="#FFC000" align="center" valign="middle" style="${yCellScroll} text-align:center;">
          <font color="#000000" style="font-size:10pt;"><b>Version plateforme Camunda</b></font>${brSame}<font color="#000000" style="font-size:8.5pt; font-weight:900;">${escHtml(sanitizeFormula(platformVersion || '—'))}</font>
        </td>
      </tr>
      <tr style="height:36pt;">
        ${hierThHtml}
        ${metaThHtml}
      </tr>
  `;

  // Largeurs colonnes xlsx (wch) — référence unique pour packing + !cols
  const COL_WCH = {
    briques: 22,
    n0: 40,
    nx: 44,
    entity: 12,
    group: 24,
    input: 60,
    output: 52,
    applicable: 48,
    parent: 28,
    comment: 36
  };
  // Empile I/O selon la largeur réelle de la colonne (évite wrap Excel en double)
  const packIoByWidth = (vars, maxChars = 54) => {
    if (!vars || !vars.length) return [];
    const lines = [];
    let cur = '';
    vars.forEach((v) => {
      const s = String(v || '').trim();
      if (!s) return;
      // Variable trop longue seule : coupe proprement
      if (s.length > maxChars) {
        if (cur) { lines.push(cur); cur = ''; }
        for (let i = 0; i < s.length; i += maxChars) lines.push(s.slice(i, i + maxChars));
        return;
      }
      const next = cur ? `${cur}, ${s}` : s;
      if (cur && next.length > maxChars) {
        lines.push(cur);
        cur = s;
      } else {
        cur = next;
      }
    });
    if (cur) lines.push(cur);
    return lines;
  };
  const IO_PACK_IN = Math.max(36, COL_WCH.input - 6);
  const IO_PACK_OUT = Math.max(32, COL_WCH.output - 6);
  const packIoHtml = (vars, packW = IO_PACK_IN) => {
    const lines = packIoByWidth(vars, packW);
    if (!lines.length) return '';
    return lines.map((l) => escHtml(sanitizeFormula(l))).join(brSame);
  };

  const isBlank = (v) => !String(v == null ? '' : v).trim();
  // Affiche « Nom (type) » avec le type coloré selon le mode
  const hierLabelHtml = (val) => {
    if (isBlank(val)) return '';
    const raw = String(val);
    const m = raw.match(/^(.*)\s*\(([^)]+)\)\s*$/);
    if (!m) return escHtml(sanitizeFormula(raw));
    const st = modeStyleOf(m[2]);
    return `${escHtml(sanitizeFormula(m[1].trim()))} <font color="${st.color}"><b>(${escHtml(sanitizeFormula(m[2]))})</b></font>`;
  };
  // Cases vides = blanc ; rowspan sur hiérarchie N0..N(n-1) pour englober les enfants
  const tdCell = (val, rowspan, baseStyle, opts = {}) => {
    const empty = isBlank(val);
    const mode = opts.mode || modeKeyFromText(val);
    const st = (!empty && mode) ? modeStyleOf(mode) : { color: '', bg: '' };
    const bg = (!empty && (st.bg || opts.bg)) ? `background-color:${st.bg || opts.bg};` : '';
    // Si hierLabel : seul le suffixe (type) est coloré ; sinon toute la cellule
    const color = (!empty && st.color && !opts.hierLabel) ? `color:${st.color};` : '';
    const content = empty ? '' : (opts.hierLabel ? hierLabelHtml(val) : escHtml(sanitizeFormula(val)));
    const rs = rowspan > 1 ? ` rowspan="${rowspan}"` : '';
    return `<td${rs} style="${bg}${color}${baseStyle}">${content}</td>`;
  };

  for (let i = 0; i < numActs; i++) {
    const act = actBlocks[i];
    const span = spans[i];
    const count = act.rowCount;

    for (let r = 0; r < count; r++) {
      html += '<tr>';
      const inVal = compactIo ? '' : (act.inList[r] || '');
      const outVal = compactIo ? '' : (act.outList[r] || '');
      const inHtml = compactIo ? packIoHtml(act.inList, IO_PACK_IN) : escHtml(sanitizeFormula(inVal));
      const outHtml = compactIo ? packIoHtml(act.outList, IO_PACK_OUT) : escHtml(sanitizeFormula(outVal));

      if (r === 0) {
        // Briques + N0..Nx avec rowspan (N0 engobe N1, N1 engobe N2…)
        for (let c = 0; c < hierCount; c++) {
          const key = levelKey(c);
          if (span['show_' + key] === false) continue;
          const val = act[key] || '';
          const mode = act[key + 'Mode'] || modeKeyFromText(val);
          const rs = span['span_' + key] || count;
          if (c === 0) {
            const n0Bg = val ? (n0ColorMap.get(val) || '#FFC000') : '#FFFFFF';
            html += `<td rowspan="${Math.max(1, rs)}" style="background-color:${n0Bg}; color:#000000; font-weight:900; font-size:10pt; text-align:center; vertical-align:middle; border:1px solid #000000; padding:8px 6px;">${escHtml(sanitizeFormula(val))}</td>`;
          } else {
            const base = c === 1
              ? 'font-weight:bold; font-size:9pt; vertical-align:middle; padding:8px 6px; border:1px solid #000000;'
              : 'font-weight:600; font-size:9pt; padding:7px 8px; vertical-align:middle; border:1px solid #000000;';
            html += tdCell(val, rs, base, { mode, hierLabel: true });
          }
        }
        html += tdCell(act.entity, count, 'text-align:center; font-weight:700; color:#0F172A; vertical-align:middle; border:1px solid #000000;', { bg: '#F8FAFC' });
        html += tdCell(act.userGroup, count, "text-align:left; font-family:'Cascadia Code', Consolas, Calibri, monospace; font-size:8.5pt; color:#0F172A; vertical-align:middle; border:1px solid #000000; padding-left:8px;");
        html += `<td style="color:#1E3A8A; font-family:'Cascadia Code', Consolas, Calibri, sans-serif; font-size:8.5pt; padding:5px 8px; font-weight:600; border:1px solid #000000; vertical-align:top;">${inHtml}</td>`;
        html += `<td style="color:#1E3A8A; font-family:'Cascadia Code', Consolas, Calibri, sans-serif; font-size:8.5pt; padding:5px 8px; font-weight:600; border:1px solid #000000; vertical-align:top;">${outHtml}</td>`;
        html += tdCell(act.applicableCase, count, 'font-size:8.5pt; vertical-align:middle; border:1px solid #000000;');
        html += tdCell(act.parentProcess, count, 'text-align:center; font-weight:700; color:#002060; font-size:8.5pt; vertical-align:middle; border:1px solid #000000;', { bg: '#F1F5F9' });
        html += tdCell(act.comment, count, 'color:#475569; font-size:8.5pt; vertical-align:middle; border:1px solid #000000;');
      } else {
        html += `<td style="color:#1E3A8A; font-family:'Cascadia Code', Consolas, Calibri, sans-serif; font-size:8.5pt; padding:5px 8px; font-weight:600; border:1px solid #000000; vertical-align:top;">${escHtml(sanitizeFormula(inVal))}</td>`;
        html += `<td style="color:#1E3A8A; font-family:'Cascadia Code', Consolas, Calibri, sans-serif; font-size:8.5pt; padding:5px 8px; font-weight:600; border:1px solid #000000; vertical-align:top;">${escHtml(sanitizeFormula(outVal))}</td>`;
      }
      html += '</tr>';
    }
  }

  html += `
    </table>
  </body>
  </html>
  `;

  const safeSlug = (s) => String(s || 'process')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'process';

  let downloadBase;
  if (scopeSet && roots.length === 1) {
    downloadBase = `pmg_matrice_${safeSlug(roots[0].name || roots[0].id || processId)}`;
  } else if (scopeSet && roots.length > 1) {
    downloadBase = `pmg_matrice_selection_${roots.length}projets`;
  } else if (allRoots.length > 1) {
    downloadBase = `pmg_matrice_tous_${allRoots.length}projets`;
  } else {
    downloadBase = `pmg_matrice_${safeSlug(processId)}`;
  }

  // Noms uniques obligatoires pour un Tableau Excel valide
  const headerLabelsRaw = [];
  for (let i = 0; i < hierCount; i++) headerLabelsRaw.push(hierTitle(i));
  metaHeaders.forEach((h) => headerLabelsRaw.push(h.title));
  const headerSeen = new Map();
  const headerLabels = headerLabelsRaw.map((label) => {
    let name = String(label || 'Col').replace(/[\\/*?\[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'Col';
    const key = name.toLowerCase();
    const n = (headerSeen.get(key) || 0) + 1;
    headerSeen.set(key, n);
    return n > 1 ? `${name} (${n})` : name;
  });

  const downloadBlob = (blob, fileName) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => { try { URL.revokeObjectURL(link.href); } catch (_) {} }, 2000);
  };

  const htmlBlob = new Blob(["\uFEFF" + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });

  /**
   * .xlsx natif (AOA) — PAS de conversion HTML→xlsx (corrompait le fichier).
   * L1 jaune hors tableau ; L2+ = Tableau Excel → au scroll le jaune disparaît, le bleu reste.
   */
  if (typeof XLSX !== 'undefined' && XLSX.utils && XLSX.write) {
    try {
      // I/O : 1 ligne = capacité colonne Input / Output (lecture claire)
      const joinIn = (arr) => packIoByWidth(arr, IO_PACK_IN).join('\n');
      const joinOut = (arr) => packIoByWidth(arr, IO_PACK_OUT).join('\n');
      const countIoLines = (arr, packW) => Math.max(1, packIoByWidth(arr, packW).length);
      const yellowRow = new Array(totalCols).fill('');
      yellowRow[0] = String(rootTitles || 'Matrice PMG')
        + '\n(Arbre fusionné N0→Nx · faire défiler sous chaque Call · pas de filtre auto · Légende → onglet « Légende »)';
      yellowRow[hierCount] = 'Groupe Utilisateur\n' + packChipsText(uniqueGroups, 96);
      yellowRow[hierCount + 3] = 'Entités\n' + packChipsText(uniqueEntities, 48);
      yellowRow[hierCount + 4] = 'PILOTAGE / AVANCEMENT\n' + `${owner} • ${exporter}`;
      yellowRow[hierCount + 6] = 'Version plateforme Camunda\n' + String(platformVersion || '—');

      const aoa = [yellowRow, headerLabels.slice()];
      const actStartRow = [];
      let nextExcelRow = 2;
      for (let i = 0; i < numActs; i++) {
        actStartRow.push(nextExcelRow);
        const act = actBlocks[i];
        const span = spans[i];
        const count = act.rowCount;
        for (let r = 0; r < count; r++) {
          const row = new Array(totalCols).fill('');
          // Hiérarchie : valeur sur 1ʳᵉ ligne du merge uniquement (N0/N1 englobent N2…)
          if (r === 0) {
            for (let c = 0; c < hierCount; c++) {
              const key = levelKey(c);
              if (span['show_' + key] === false) continue;
              row[c] = act[key] || '';
            }
            row[hierCount] = act.entity || '';
            row[hierCount + 1] = act.userGroup || '';
            row[hierCount + 2] = compactIo ? joinIn(act.inList) : (act.inList[r] || '');
            row[hierCount + 3] = compactIo ? joinOut(act.outList) : (act.outList[r] || '');
            row[hierCount + 4] = act.applicableCase || '';
            row[hierCount + 5] = act.parentProcess || '';
            row[hierCount + 6] = act.comment || '';
          } else if (!compactIo) {
            row[hierCount + 2] = act.inList[r] || '';
            row[hierCount + 3] = act.outList[r] || '';
          }
          aoa.push(row);
        }
        nextExcelRow += count;
      }

      const lastDataRowX = aoa.length;
      const lastColLetter = XLSX.utils.encode_col(totalCols - 1);
      const tableRef = `A2:${lastColLetter}${lastDataRowX}`;

      const n0ColorsByDataRow = [];
      const hierModesByDataRow = [];
      for (let i = 0; i < numActs; i++) {
        const act = actBlocks[i];
        const hex = (n0ColorMap.get(act.colN0 || '') || '#FFC000').replace(/^#/, '').toUpperCase();
        const modesRow = [];
        for (let c = 0; c < hierCount; c++) {
          modesRow.push(c === 0 ? '' : (act[levelKey(c) + 'Mode'] || modeKeyFromText(act[levelKey(c)]) || ''));
        }
        for (let r = 0; r < act.rowCount; r++) {
          n0ColorsByDataRow.push(hex);
          hierModesByDataRow.push(modesRow.slice());
        }
      }

      const ws = XLSX.utils.aoa_to_sheet(window.sanitizeAoA ? window.sanitizeAoA(aoa) : aoa);
      for (let R = 2; R < aoa.length; R++) {
        for (let C = 0; C < totalCols; C++) {
          if (aoa[R][C] !== '') continue;
          const addr = XLSX.utils.encode_cell({ r: R, c: C });
          if (!ws[addr]) ws[addr] = { t: 's', v: '' };
        }
      }
      // Largeurs alignées COL_WCH — espace suffisant pour lire chaque colonne
      ws['!cols'] = Array.from({ length: totalCols }, (_, i) => {
        if (i === 0) return { wch: COL_WCH.briques };
        if (i === 1) return { wch: COL_WCH.n0 };
        if (i > 1 && i < hierCount) return { wch: COL_WCH.nx };
        if (i === hierCount) return { wch: COL_WCH.entity };
        if (i === hierCount + 1) return { wch: COL_WCH.group };
        if (i === hierCount + 2) return { wch: COL_WCH.input };
        if (i === hierCount + 3) return { wch: COL_WCH.output };
        if (i === hierCount + 4) return { wch: COL_WCH.applicable };
        if (i === hierCount + 5) return { wch: COL_WCH.parent };
        return { wch: COL_WCH.comment };
      });
      // Hauteurs : assez hautes pour afficher tout le texte (wrap), plafond raisonnable
      const rowHeights = [
        { hpt: Math.max(56, yellowScrollHeightPt) },
        { hpt: 32 }
      ];
      for (let i = 0; i < numActs; i++) {
        const act = actBlocks[i];
        const ioLines = Math.max(
          countIoLines(act.inList, IO_PACK_IN),
          countIoLines(act.outList, IO_PACK_OUT)
        );
        const appLines = Math.ceil(String(act.applicableCase || '').length / Math.max(24, COL_WCH.applicable - 4)) || 1;
        const hierLines = Math.max(1, ...Array.from({ length: hierCount }, (_, c) => {
          const w = c === 0 ? COL_WCH.briques : (c === 1 ? COL_WCH.n0 : COL_WCH.nx);
          return Math.ceil(String(act[levelKey(c)] || '').length / Math.max(20, w - 4)) || 1;
        }));
        const lines = Math.max(ioLines, appLines, hierLines, 1);
        // ~14pt/ligne + marge ; max 200pt pour listes I/O denses sans couper le contenu
        const hpt = Math.min(200, Math.max(28, 16 + lines * 14));
        for (let r = 0; r < act.rowCount; r++) rowHeights.push({ hpt });
      }
      ws['!rows'] = rowHeights;

      const yellowMerges = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, hierCount - 1) } },
        { s: { r: 0, c: hierCount }, e: { r: 0, c: hierCount + 2 } },
        { s: { r: 0, c: hierCount + 3 }, e: { r: 0, c: hierCount + 3 } },
        { s: { r: 0, c: hierCount + 4 }, e: { r: 0, c: hierCount + 5 } },
        { s: { r: 0, c: hierCount + 6 }, e: { r: 0, c: hierCount + 6 } }
      ];
      // Merges arbre N0/N1/N2… + meta si I/O multi-lignes
      const dataMerges = [];
      for (let i = 0; i < numActs; i++) {
        const startR = actStartRow[i];
        const count = actBlocks[i].rowCount;
        const sp = spans[i];
        for (let c = 0; c < hierCount; c++) {
          const key = levelKey(c);
          if (sp['show_' + key] === false) continue;
          const spanRows = sp['span_' + key] || count;
          if (spanRows > 1) {
            dataMerges.push({ s: { r: startR, c }, e: { r: startR + spanRows - 1, c } });
          }
        }
        if (count > 1) {
          [0, 1, 4, 5, 6].forEach((off) => {
            dataMerges.push({
              s: { r: startR, c: hierCount + off },
              e: { r: startR + count - 1, c: hierCount + off }
            });
          });
        }
      }
      ws['!merges'] = yellowMerges.concat(dataMerges).filter((m) => m.e.c > m.s.c || m.e.r > m.s.r);
      delete ws['!views'];

      // Feuille Légende : Excel n'affiche pas de libellé dans « Filtrer par couleur »
      const LEGEND_TYPES = [
        { key: 'call activity', label: 'Call Activity', desc: 'Sous-processus métier (Call Activity)' },
        { key: 'user task', label: 'User Task', desc: 'Tâche manuelle / utilisateur' },
        { key: 'automatique', label: 'Automatique', desc: 'Service Task / Script / automatique' },
        { key: 'sp0', label: 'SP0', desc: 'Activité SP0' },
        { key: 'catch event', label: 'Catch Event', desc: 'Événement catch (réception message)' },
        { key: 'throw event', label: 'Throw Event', desc: 'Événement throw (envoi message)' }
      ];
      const legendAoa = [
        ['Légende — Filtrer par couleur', '', ''],
        ['Pastille (fond + police)', 'Type d\'activité', 'Description'],
        ...LEGEND_TYPES.map((t) => [t.label, t.label, t.desc]),
        [],
        ['Astuce', 'Excel n\'affiche que des pastilles dans « Filtrer par couleur ».', 'Utilisez cette légende pour associer chaque couleur au type d\'activité.']
      ];
      const wsLegend = XLSX.utils.aoa_to_sheet(window.sanitizeAoA ? window.sanitizeAoA(legendAoa) : legendAoa);
      wsLegend['!cols'] = [{ wch: 26 }, { wch: 18 }, { wch: 52 }];
      wsLegend['!rows'] = [{ hpt: 28 }, { hpt: 22 }];
      wsLegend['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
        { s: { r: legendAoa.length - 1, c: 1 }, e: { r: legendAoa.length - 1, c: 2 } }
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'PMG Matrice');
      XLSX.utils.book_append_sheet(wb, wsLegend, 'Légende');
      const xlsxOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });

      const finishDownload = (buf) => {
        downloadBlob(
          new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          `${downloadBase}.xlsx`
        );
      };

      if (typeof JSZip !== 'undefined' && typeof window.pmgInjectExcelTableStickyHeader === 'function') {
        window.pmgInjectExcelTableStickyHeader(xlsxOut, {
          tableRef,
          columnNames: headerLabels,
          totalCols,
          lastDataRow: lastDataRowX,
          n0ColorsByDataRow,
          hierModesByDataRow,
          hierCount,
          // Aucun FreezePanes : Excel duplique L1/L2 (et col A) avec ce layout
          freezeHeaderRows: 0,
          freezeColA: false,
          useExcelTable: false,
          // AutoFilter + merges N0/N1 masque les lignes enfants → désactivé
          useAutoFilter: false
        }).then(finishDownload).catch((err) => {
          console.warn('Post-traitement xlsx impossible:', err);
          finishDownload(xlsxOut);
        });
      } else {
        finishDownload(xlsxOut);
      }
      return;
    } catch (err) {
      console.warn('Export .xlsx impossible, fallback .xls:', err);
    }
  }

  downloadBlob(htmlBlob, `${downloadBase}.xls`);
};

/**
 * Post-traitement xlsx PMG :
 * - styles jaune #FFC000 / bleu #002060
 * - FreezePanes off (merges jaune)
 * - AutoFilter off par défaut (incompatible fusions hiérarchie N0/N1/N2)
 */
window.pmgInjectExcelTableStickyHeader = async function(xlsxArrayBuffer, opts) {
  const options = opts || {};
  const tableRef = options.tableRef || 'A2:Z100';
  const columnNames = Array.isArray(options.columnNames) ? options.columnNames.slice() : null;
  const n0ColorsByDataRow = Array.isArray(options.n0ColorsByDataRow) ? options.n0ColorsByDataRow : [];
  const hierModesByDataRow = Array.isArray(options.hierModesByDataRow) ? options.hierModesByDataRow : [];
  const useExcelTable = options.useExcelTable === true; // désactivé par défaut
  if (typeof JSZip === 'undefined') throw new Error('JSZip indisponible');

  const xmlEscape = (s) => String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const zip = await JSZip.loadAsync(xlsxArrayBuffer);
  const sheetFiles = Object.keys(zip.files).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p));
  if (!sheetFiles.length) throw new Error('Aucune feuille xlsx trouvée');
  const sheetPath = sheetFiles.sort()[0];
  let sheetXml = await zip.file(sheetPath).async('string');

  // Nettoyer filtres / tableaux résiduels
  sheetXml = sheetXml.replace(/<autoFilter\b[^/]*\/>/gi, '');
  sheetXml = sheetXml.replace(/<autoFilter\b[^>]*>[\s\S]*?<\/autoFilter>/gi, '');
  sheetXml = sheetXml.replace(/<tableParts\b[^>]*>[\s\S]*?<\/tableParts>/gi, '');

  // --- Styles PMG ---
  const uniqueN0 = [];
  const n0Index = new Map();
  n0ColorsByDataRow.forEach((hex) => {
    const h = String(hex || 'FFC000').replace(/^#/, '').toUpperCase();
    if (!n0Index.has(h)) {
      n0Index.set(h, uniqueN0.length);
      uniqueN0.push(h);
    }
  });
  if (!uniqueN0.length) {
    uniqueN0.push('FFC000');
    n0Index.set('FFC000', 0);
  }

  // Types d'activité : call / user / auto / sp0
  const MODE_TYPES = [
    { key: 'call activity', font: 'FF6D28D9', fill: 'FFF5F3FF' },
    { key: 'user task', font: 'FFDC2626', fill: 'FFFEF2F2' },
    { key: 'automatique', font: 'FF047857', fill: 'FFECFDF5' },
    { key: 'sp0', font: 'FFC2410C', fill: 'FFFFF7ED' },
    { key: 'catch event', font: 'FF0284C7', fill: 'FFF0F9FF' },
    { key: 'throw event', font: 'FF0369A1', fill: 'FFE0F2FE' }
  ];
  const modeTypeIndex = (mode) => {
    const k = String(mode || '').toLowerCase();
    if (!k) return -1;
    if (k.includes('call')) return 0;
    if (k.includes('user') || k.includes('manuell')) return 1;
    if (k.includes('auto') || k.includes('service') || k.includes('script')) return 2;
    if (k.includes('sp0')) return 3;
    if (k.includes('catch')) return 4;
    if (k.includes('throw') || k.includes('event')) return 5;
    return -1;
  };

  // fills: 0 none, 1 gray125, 2 yellow, 3 blue, 4.. n0, then mode fills
  const n0FillStart = 4;
  const modeFillStart = n0FillStart + uniqueN0.length;
  let fillsXml = `<fills count="${4 + uniqueN0.length + MODE_TYPES.length}">`
    + `<fill><patternFill patternType="none"/></fill>`
    + `<fill><patternFill patternType="gray125"/></fill>`
    + `<fill><patternFill patternType="solid"><fgColor rgb="FFFFC000"/><bgColor indexed="64"/></patternFill></fill>`
    + `<fill><patternFill patternType="solid"><fgColor rgb="FF002060"/><bgColor indexed="64"/></patternFill></fill>`;
  uniqueN0.forEach((h) => {
    fillsXml += `<fill><patternFill patternType="solid"><fgColor rgb="FF${h}"/><bgColor indexed="64"/></patternFill></fill>`;
  });
  MODE_TYPES.forEach((m) => {
    fillsXml += `<fill><patternFill patternType="solid"><fgColor rgb="${m.fill}"/><bgColor indexed="64"/></patternFill></fill>`;
  });
  fillsXml += `</fills>`;

  // fonts: 0 default, 1 black bold, 2 white bold, 3.. mode colored bold
  const modeFontStart = 3;
  let fontsXml = `<fonts count="${3 + MODE_TYPES.length}">`
    + `<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>`
    + `<font><b/><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>`
    + `<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>`;
  MODE_TYPES.forEach((m) => {
    fontsXml += `<font><b/><sz val="10"/><color rgb="${m.font}"/><name val="Calibri"/><family val="2"/></font>`;
  });
  fontsXml += `</fonts>`;

  const bordersXmlFixed = `<borders count="2">`
    + `<border><left/><right/><top/><bottom/><diagonal/></border>`
    + `<border>`
    + `<left style="thin"><color rgb="FF000000"/></left>`
    + `<right style="thin"><color rgb="FF000000"/></right>`
    + `<top style="thin"><color rgb="FF000000"/></top>`
    + `<bottom style="thin"><color rgb="FF000000"/></bottom>`
    + `<diagonal/>`
    + `</border>`
    + `</borders>`;

  // styles: 0 default, 1 yellow, 2 blue, 3 data, 4 yellow left, 5 data top (I/O), 6.. n0, then mode
  const styleN0Start = 6;
  const styleModeStart = styleN0Start + uniqueN0.length;
  let cellXfs = `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`
    + `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`
    + `<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`
    + `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`
    + `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>`
    + `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>`;
  uniqueN0.forEach((_, idx) => {
    cellXfs += `<xf numFmtId="0" fontId="1" fillId="${n0FillStart + idx}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>`;
  });
  MODE_TYPES.forEach((_, idx) => {
    cellXfs += `<xf numFmtId="0" fontId="${modeFontStart + idx}" fillId="${modeFillStart + idx}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`;
  });
  const xfCount = styleModeStart + MODE_TYPES.length;

  zip.file('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${fontsXml}
  ${fillsXml}
  ${bordersXmlFixed}
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${xfCount}">${cellXfs}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`);

  const styleYellow = 1;
  const styleBlue = 2;
  const styleData = 3;
  const styleYellowLeft = 4;
  const styleDataTop = 5; // Input / Output / Applicable — wrap haut pour lecture claire
  const styleN0For = (hex) => {
    const h = String(hex || 'FFC000').replace(/^#/, '').toUpperCase();
    return styleN0Start + (n0Index.has(h) ? n0Index.get(h) : 0);
  };
  const styleModeFor = (mode) => {
    const idx = modeTypeIndex(mode);
    return idx >= 0 ? styleModeStart + idx : styleData;
  };
  const colLetterToIndex = (letters) => {
    let n = 0;
    const s = String(letters || '').toUpperCase();
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  };
  const hierCountOpt = parseInt(options.hierCount, 10);
  const groupCol = Number.isFinite(hierCountOpt) ? hierCountOpt : -1;
  const inputCol = Number.isFinite(hierCountOpt) ? hierCountOpt + 2 : -1;
  const outputCol = Number.isFinite(hierCountOpt) ? hierCountOpt + 3 : -1;
  const applicableCol = Number.isFinite(hierCountOpt) ? hierCountOpt + 4 : -1;
  const commentCol = Number.isFinite(hierCountOpt) ? hierCountOpt + 6 : -1;

  // Pass 1: styles de base + couleurs par type d'activité (cols hiérarchie)
  sheetXml = sheetXml.replace(/<c\b([^>]*)>/g, (full, attrs) => {
    const rm = attrs.match(/\br="([A-Z]+)(\d+)"/i);
    if (!rm) return full;
    const col = colLetterToIndex(rm[1]);
    const row = parseInt(rm[2], 10);
    let styleId = styleData;
    if (row === 1) styleId = (col === groupCol) ? styleYellowLeft : styleYellow;
    else if (row === 2) styleId = styleBlue;
    else if (row >= 3) {
      if (col === 0) {
        styleId = styleN0For(n0ColorsByDataRow[row - 3] || 'FFC000');
      } else if (Number.isFinite(hierCountOpt) && col >= 1 && col < hierCountOpt) {
        const modes = hierModesByDataRow[row - 3] || [];
        const mode = modes[col] || '';
        styleId = mode ? styleModeFor(mode) : styleData;
      } else if (col === inputCol || col === outputCol || col === applicableCol || col === commentCol) {
        styleId = styleDataTop;
      }
    }
    const next = attrs.replace(/\s*s="[^"]*"/i, '') + ` s="${styleId}"`;
    return `<c${next}>`;
  });

  const encodeCol = (c) => {
    let colLetters = '';
    let n = c + 1;
    while (n > 0) {
      colLetters = String.fromCharCode(65 + ((n - 1) % 26)) + colLetters;
      n = Math.floor((n - 1) / 26);
    }
    return colLetters;
  };

  const upsertCell = (addr, styleId, text) => {
    const newCell = text != null
      ? `<c r="${addr}" s="${styleId}" t="inlineStr"><is><t>${xmlEscape(text)}</t></is></c>`
      : `<c r="${addr}" s="${styleId}"/>`;
    const cellRe = new RegExp(`<c r="${addr}"[^>]*>[\\s\\S]*?</c>`, 'i');
    const selfRe = new RegExp(`<c r="${addr}"[^/]*/>`, 'i');
    if (cellRe.test(sheetXml)) sheetXml = sheetXml.replace(cellRe, newCell);
    else if (selfRe.test(sheetXml)) sheetXml = sheetXml.replace(selfRe, newCell);
    else if (/<row r="1"[^>]*>/i.test(sheetXml) && addr.endsWith('1')) {
      sheetXml = sheetXml.replace(/(<row r="1"[^>]*>)/i, `$1${newCell}`);
    } else if (/<row r="2"[^>]*>/i.test(sheetXml) && addr.endsWith('2')) {
      sheetXml = sheetXml.replace(/(<row r="2"[^>]*>)/i, `$1${newCell}`);
    }
  };

  // En-têtes L2 = noms colonnes (filtres)
  if (columnNames && columnNames.length) {
    for (let c = 0; c < columnNames.length; c++) {
      upsertCell(`${encodeCol(c)}2`, styleBlue, columnNames[c]);
    }
  }

  // Aucun FreezePanes (ni lignes ni colonnes) : seule façon d'éviter la duplication au scroll
  // tout en gardant L1 jaune fusionnée + L2 bleue correctement affichées.
  const sheetViewXml = `<sheetViews><sheetView tabSelected="1" workbookViewId="0"><selection activeCell="A1" sqref="A1"/></sheetView></sheetViews>`;

  sheetXml = sheetXml.replace(/<sheetViews\b[^>]*>[\s\S]*?<\/sheetViews>/gi, '');
  sheetXml = sheetXml.replace(/<sheetViews\b[^/]*\/>/gi, '');
  // Retirer tout pane/freeze résiduel
  sheetXml = sheetXml.replace(/<pane\b[^/]*\/>/gi, '');
  sheetXml = sheetXml.replace(/<pane\b[^>]*>[\s\S]*?<\/pane>/gi, '');
  if (/<dimension\b[^/]*\/>/i.test(sheetXml)) {
    sheetXml = sheetXml.replace(/(<dimension\b[^/]*\/>)/i, `$1${sheetViewXml}`);
  } else if (/<sheetPr\b[^>]*\/>/i.test(sheetXml)) {
    sheetXml = sheetXml.replace(/(<sheetPr\b[^>]*\/>)/i, `$1${sheetViewXml}`);
  } else {
    sheetXml = sheetXml.replace(/<worksheet\b[^>]*>/i, (m) => m + sheetViewXml);
  }

  // AutoFilter incompatible avec fusions N0/N1 (masque les lignes enfants) — off par défaut
  const enableAutoFilter = options.useAutoFilter === true;
  if (enableAutoFilter) {
    const filterXml = `<autoFilter ref="${xmlEscape(tableRef)}"/>`;
    if (/<\/sheetData>/i.test(sheetXml)) {
      sheetXml = sheetXml.replace(/<\/sheetData>/i, `</sheetData>${filterXml}`);
    } else {
      sheetXml = sheetXml.replace(/<\/worksheet>/i, `${filterXml}</worksheet>`);
    }
  }

  if (!/<sheetFormatPr\b/i.test(sheetXml)) {
    sheetXml = sheetXml.replace(
      /(<sheetViews\b[\s\S]*?<\/sheetViews>)/i,
      `$1<sheetFormatPr defaultRowHeight="15"/>`
    );
  }

  if (useExcelTable) {
    console.warn('useExcelTable ignoré : désactivé pour éviter la duplication FreezePanes');
  }

  zip.file(sheetPath, sheetXml);

  // Styliser la feuille « Légende » (couleur ↔ type d'activité)
  const legendPath = sheetFiles.sort().find((p) => /sheet2\.xml$/i.test(p))
    || Object.keys(zip.files).find((p) => /^xl\/worksheets\/sheet2\.xml$/i.test(p));
  if (legendPath && zip.file(legendPath)) {
    let legendXml = await zip.file(legendPath).async('string');
    const legendModeRows = MODE_TYPES.map((m, idx) => ({
      row: 3 + idx,
      styleId: styleModeStart + idx
    }));
    legendXml = legendXml.replace(/<c\b([^>]*)>/g, (full, attrs) => {
      const rm = attrs.match(/\br="([A-Z]+)(\d+)"/i);
      if (!rm) return full;
      const col = rm[1].toUpperCase();
      const row = parseInt(rm[2], 10);
      let styleId = styleData;
      if (row === 1) styleId = styleYellowLeft;
      else if (row === 2) styleId = styleBlue;
      else {
        const hit = legendModeRows.find((x) => x.row === row);
        if (hit && (col === 'A' || col === 'B')) styleId = hit.styleId;
        else if (row === 3 + MODE_TYPES.length + 1) styleId = styleYellowLeft;
      }
      const next = attrs.replace(/\s*s="[^"]*"/i, '') + ` s="${styleId}"`;
      return `<c${next}>`;
    });
    if (!/<sheetFormatPr\b/i.test(legendXml)) {
      legendXml = legendXml.replace(
        /(<sheetViews\b[\s\S]*?<\/sheetViews>)/i,
        `$1<sheetFormatPr defaultRowHeight="18"/>`
      );
    }
    zip.file(legendPath, legendXml);
  }

  return zip.generateAsync({ type: 'uint8array' });
};

window.exportPmgPDF = function() {
  const activitiesToExport = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || []);

  if (!activitiesToExport || activitiesToExport.length === 0) {
    alert("Aucune activité ne correspond aux filtres de types sélectionnés.");
    return;
  }

  const processName = document.getElementById('pmgProcessName').value || 'Non défini';
  const processId = document.getElementById('pmgProcessId').value || 'Non défini';
  const version = document.getElementById('pmgProcessVersion').value || '';
  const owner = document.getElementById('pmgProcessOwner').value || '';
  const exporter = document.getElementById('pmgExporter').value || '';
  const isExec = document.getElementById('pmgIsExecutable').value === 'true' ? 'Oui' : 'Non';
  const desc = document.getElementById('pmgProcessDesc').value || '';

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert("Veuillez autoriser les fenêtres pop-up pour pouvoir imprimer la matrice.");
    return;
  }
  
  let rowsHTML = '';
  activitiesToExport.forEach(act => {
    const rowInputs = (act.inputs || []).length ? act.inputs.map(i => `<li>${esc(i)}</li>`).join('') : '<li>Aucun</li>';
    const rowOutputs = (act.outputs || []).length ? act.outputs.map(o => `<li>${esc(o)}</li>`).join('') : '<li>Aucun</li>';
    
    const caseVal = document.querySelector(`.pmg-case[data-id="${act.id}"]`)?.value || act.applicableCase || '';
    const commentVal = document.querySelector(`.pmg-comment[data-id="${act.id}"]`)?.value || act.comment || '';

    rowsHTML += `
      <tr>
        <td><strong>${esc(act.name)}</strong><br><small style="color:#64748b; font-family:monospace;">${act.id}</small></td>
        <td><span class="badge">${act.typeLabel}</span></td>
        <td>${esc(act.entity)}</td>
        <td><ul style="margin:0; padding-left:12px;">${rowInputs}</ul></td>
        <td><ul style="margin:0; padding-left:12px;">${rowOutputs}</ul></td>
        <td>${esc(caseVal).replace(/\n/g, '<br>')}</td>
        <td>${esc(commentVal).replace(/\n/g, '<br>')}</td>
      </tr>
    `;
  });

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Matrice PMG - ${esc(processName)}</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; margin: 30px; line-height: 1.4; background:#fff; }
        h1 { margin-bottom: 5px; color: #ff7520; font-size: 22px; font-weight:700; }
        .meta-container { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; background: #f8fafc; border: 1px solid #e2e8f0; padding: 15px; border-radius: 6px; margin-bottom: 25px; font-size: 13px; }
        .meta-item strong { color: #475569; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 11px; }
        th, td { border: 1px solid #cbd5e1; padding: 10px 8px; text-align: left; vertical-align: top; }
        th { background: #f1f5f9; color: #334155; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing:0.3px; }
        tr:nth-child(even) td { background: #f8fafc; }
        .badge { background: #e2e8f0; color: #334155; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 600; text-transform: uppercase; border: 1px solid #cbd5e1; display:inline-block; }
        @media print {
          body { margin: 15px; }
          .no-print { display: none; }
          table { page-break-inside: auto; }
          tr { page-break-inside: avoid; page-break-after: auto; }
        }
      </style>
    </head>
    <body>
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom: 2px solid #e2e8f0; padding-bottom: 10px; margin-bottom:15px;">
        <div>
          <h1>Matrice des Activités PMG</h1>
          <p style="margin:5px 0 0 0; color:#64748b; font-size:12px;">Camunda FlowAudit Pro | Outil de Gouvernance des Processus</p>
        </div>
        <button class="no-print" onclick="window.print()" style="padding:8px 16px; background:#ff7520; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer; font-size:13px; transition: background 0.2s;">Imprimer / Enregistrer PDF</button>
      </div>
      
      <div class="meta-container">
        <div class="meta-item"><strong>Nom du Processus:</strong> ${esc(processName)}</div>
        <div class="meta-item"><strong>ID Technique:</strong> ${esc(processId)}</div>
        <div class="meta-item"><strong>Version:</strong> ${esc(version || 'N/A')}</div>
        <div class="meta-item"><strong>Propriétaire Métier:</strong> ${esc(owner || 'Non spécifié')}</div>
        <div class="meta-item"><strong>Outil Modélisateur:</strong> ${esc(exporter || 'N/A')}</div>
        <div class="meta-item"><strong>Exécutable:</strong> ${esc(isExec)}</div>
        <div class="meta-item" style="grid-column: span 2"><strong>Description:</strong> ${esc(desc || 'Aucune description fournie.')}</div>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:20%">Activité / Call Activity</th>
            <th style="width:12%">Type</th>
            <th style="width:15%">Entité réalisatrice</th>
            <th style="width:15%">Inputs (Entrées)</th>
            <th style="width:15%">Outputs (Sorties)</th>
            <th style="width:13%">Cas d'applicabilité</th>
            <th style="width:10%">Commentaire</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHTML}
        </tbody>
      </table>
    </body>
    </html>
  `);
  printWindow.document.close();
};

// Helper to extract clean variable name from formatted input/output strings (e.g. "myVar (myVal)" -> "myVar")
function getVarName(str) {
  if (!str) return '';
  const idx = str.indexOf('(');
  if (idx !== -1) {
    return str.substring(0, idx).trim();
  }
  return str.trim();
}

window.closePmgComplexityChart = function() {
  const modal = document.getElementById('modalPmgComplexityChart');
  if (modal) modal.style.display = 'none';
  if (window._pmgComplexityChartInstance) {
    try { window._pmgComplexityChartInstance.destroy(); } catch (_) {}
    window._pmgComplexityChartInstance = null;
  }
};

window.openPmgComplexityChart = function() {
  const modal = document.getElementById('modalPmgComplexityChart');
  const canvas = document.getElementById('pmgComplexityChartCanvas');
  if (!modal || !canvas) return;

  const b = window._pmgComplexityBreakdown || {
    tasksCount: 0, callActsCount: 0, callPoints: 0, totalVars: 0,
    raw: 0, score: 0, label: 'Faible', phrase: 'Processus simple à maintenir'
  };

  const formulaEl = document.getElementById('pmgComplexityFormulaText');
  if (formulaEl) {
    formulaEl.innerHTML =
      'Formule : <code style="font-size:11.5px;">min(100, round((tâches + Call×2 + variables) / 50 × 100))</code>';
  }

  const breakdownEl = document.getElementById('pmgComplexityBreakdownText');
  if (breakdownEl) {
    breakdownEl.textContent =
      `${b.tasksCount} tâche(s) (+${b.tasksCount}) + ${b.callActsCount} Call Activity(s) (+${b.callPoints}) + ${b.totalVars} variable(s) (+${b.totalVars}) = ${b.raw} pts bruts → ${b.score}/100 (${b.label})`;
  }

  const thresholdsEl = document.getElementById('pmgComplexityThresholdsText');
  if (thresholdsEl) {
    thresholdsEl.textContent =
      'Seuils : 0–24 Faible · 25–49 Moyenne · 50–74 Élevée · 75–100 Critique. ' +
      '50 points bruts correspondent à 100/100. ' + b.phrase;
  }

  modal.style.display = 'flex';

  if (typeof Chart === 'undefined') return;

  if (window._pmgComplexityChartInstance) {
    try { window._pmgComplexityChartInstance.destroy(); } catch (_) {}
    window._pmgComplexityChartInstance = null;
  }

  const labels = [
    `Tâches (${b.tasksCount})`,
    `Call Activities ×2 (${b.callActsCount})`,
    `Variables I/O (${b.totalVars})`
  ];
  const data = [b.tasksCount, b.callPoints, b.totalVars];
  const hasData = data.some((v) => v > 0);

  window._pmgComplexityChartInstance = new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: hasData ? labels : ['Aucune donnée'],
      datasets: [{
        data: hasData ? data : [1],
        backgroundColor: hasData
          ? ['#2563eb', '#7c3aed', '#059669']
          : ['#e2e8f0'],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 12, font: { size: 11 } }
        },
        title: {
          display: true,
          text: `Contribution aux ${b.raw} pts bruts → score ${b.score}/100`,
          font: { size: 13, weight: '600' }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              if (!hasData) return 'Chargez des processus BPMN';
              const val = ctx.raw || 0;
              const pct = b.raw > 0 ? Math.round((val / b.raw) * 100) : 0;
              return ` ${ctx.label}: ${val} pts (${pct}%)`;
            }
          }
        }
      }
    }
  });
};

// Render PMG Dashboard view (KPIs, Decision support, Breakdown stats, Documentation preview)
window.renderPmgDashboard = function() {
  const activities = window.pmgActivities || [];
  const details = window.pmgProcessDetails || {};
  
  // 1. Completeness Score
  const total = activities.length;
  let documented = 0;
  activities.forEach(act => {
    const hasCase = (act.applicableCase || '').trim().length > 0;
    const hasComment = (act.comment || '').trim().length > 0;
    if (hasCase || hasComment) {
      documented++;
    }
  });
  const completeness = total > 0 ? Math.round((documented / total) * 100) : 0;
  
  const compValEl = document.getElementById('kpi-pmg-completeness');
  if (compValEl) compValEl.textContent = `${completeness}%`;
  
  const compStatusEl = document.getElementById('kpi-pmg-completeness-status');
  if (compStatusEl) {
    compStatusEl.textContent = `${documented} / ${total} avec cas applicable ou commentaire`;
    compStatusEl.title = 'Une activité est comptée si « Applicable dans quel cas ? » ou « Commentaires / Doc » est renseigné.';
  }
  
  // 2. Volume of unique variables
  const uniqueVars = new Set();
  activities.forEach(act => {
    (act.inputs || []).forEach(i => {
      const v = getVarName(i);
      if (v) uniqueVars.add(v);
    });
    (act.outputs || []).forEach(o => {
      const v = getVarName(o);
      if (v) uniqueVars.add(v);
    });
  });
  const totalVars = uniqueVars.size;
  
  const ioValEl = document.getElementById('kpi-pmg-io');
  if (ioValEl) ioValEl.textContent = `${totalVars} variable${totalVars > 1 ? 's' : ''}`;
  
  // 3. Total activities
  const tasksValEl = document.getElementById('kpi-pmg-tasks');
  if (tasksValEl) tasksValEl.textContent = total;
  
  // 4. Complexity score (/100) — raw = tâches + Call×2 + variables I/O uniques
  let callActsCount = 0;
  let tasksCount = 0;
  activities.forEach(act => {
    if (act.type === 'callactivity') {
      callActsCount++;
    } else {
      tasksCount++;
    }
  });
  const callPoints = callActsCount * 2;
  const complexityRaw = tasksCount + callPoints + totalVars;
  // 50 pts bruts (ancien seuil Critique) = 100/100
  const complexityScore = Math.min(100, Math.round((complexityRaw / 50) * 100));
  let complexityLabel = 'Faible';
  let complexityPhrase = 'Processus simple à maintenir';
  let complexityColor = 'var(--ok)';
  if (complexityScore >= 25 && complexityScore < 50) {
    complexityLabel = 'Moyenne';
    complexityPhrase = 'Complexité modérée, documentation recommandée';
    complexityColor = 'var(--info)';
  } else if (complexityScore >= 50 && complexityScore < 75) {
    complexityLabel = 'Élevée';
    complexityPhrase = 'Processus dense : surveiller Call Activities et variables';
    complexityColor = 'var(--warn)';
  } else if (complexityScore >= 75) {
    complexityLabel = 'Critique';
    complexityPhrase = 'Complexité élevée, revue d’architecture conseillée';
    complexityColor = 'var(--err)';
  }

  window._pmgComplexityBreakdown = {
    tasksCount,
    callActsCount,
    callPoints,
    totalVars,
    raw: complexityRaw,
    score: complexityScore,
    label: complexityLabel,
    phrase: complexityPhrase
  };

  const compLabelEl = document.getElementById('kpi-pmg-complexity');
  if (compLabelEl) {
    compLabelEl.textContent = `${complexityScore}/100`;
    compLabelEl.style.color = complexityColor;
  }

  const compScoreEl = document.getElementById('kpi-pmg-complexity-score');
  if (compScoreEl) compScoreEl.textContent = `${complexityLabel} — ${complexityPhrase}`;
  
  // 5. Diagnostics & Alerts (Aide à la décision)
  const alertContainer = document.getElementById('pmgDecisionAlerts');
  if (alertContainer) {
    const alerts = [];
    
    // Check documentation gap
    const undocumentedCount = total - documented;
    if (undocumentedCount > 0) {
      alerts.push({
        type: 'error',
        title: 'Documentation incomplète',
        desc: `${undocumentedCount} tâche${undocumentedCount > 1 ? 's' : ''} sur ${total} n'ont aucune documentation. Renseignez les cas d'applicabilité et commentaires.`
      });
    } else if (total > 0) {
      alerts.push({
        type: 'success',
        title: 'Documentation finalisée !',
        desc: 'Toutes les activités de ce processus sont documentées. La conformité est à 100%.'
      });
    }
    
    // Check orphan tasks
    let orphanCount = 0;
    activities.forEach(act => {
      if (!act.entity || act.entity === 'Non défini') {
        orphanCount++;
      }
    });
    if (orphanCount > 0) {
      alerts.push({
        type: 'warning',
        title: 'Absence d\'entité réalisatrice',
        desc: `${orphanCount} tâche${orphanCount > 1 ? 's' : ''} ne sont assignées à aucune entité / Pool dans le BPMN. Vérifiez l'attribution des rôles opérationnels.`
      });
    }
    
    // Check service tasks without I/O
    let serviceNoIo = 0;
    activities.forEach(act => {
      if (['servicetask', 'scripttask', 'businessruletask'].includes(act.type)) {
        if ((!act.inputs || act.inputs.length === 0) && (!act.outputs || act.outputs.length === 0)) {
          serviceNoIo++;
        }
      }
    });
    if (serviceNoIo > 0) {
      alerts.push({
        type: 'info',
        title: 'Tâches de service sans variables',
        desc: `${serviceNoIo} tâche${serviceNoIo > 1 ? 's' : ''} de type Service ou Script n'ont aucun paramètre d'entrée/sortie.`
      });
    }
    
    // Check subprocesses without I/O
    let subNoIo = 0;
    activities.forEach(act => {
      if (act.type === 'callactivity') {
        if ((!act.inputs || act.inputs.length === 0) && (!act.outputs || act.outputs.length === 0)) {
          subNoIo++;
        }
      }
    });
    if (subNoIo > 0) {
      alerts.push({
        type: 'warning',
        title: 'Sous-processus sans paramètres d\'appel',
        desc: `${subNoIo} sous-processus appelé${subNoIo > 1 ? 's' : ''} (Call Activities) ne transmettent ni ne reçoivent de variables.`
      });
    }
    
    // Automation opportunity recommendation
    let manualTasks = 0;
    activities.forEach(act => {
      if (act.type === 'manualtask') manualTasks++;
    });
    if (manualTasks > 0) {
      alerts.push({
        type: 'info',
        title: 'Opportunité d\'automatisation',
        desc: `Le processus comporte ${manualTasks} tâche${manualTasks > 1 ? 's' : ''} manuelle${manualTasks > 1 ? 's' : ''}. Envisagez de les automatiser via des Tâches de Service.`
      });
    }
    
    // Silo alert (too many actors)
    const uniqueLanes = new Set();
    activities.forEach(act => {
      if (act.entity && act.entity !== 'Non défini') {
        uniqueLanes.add(act.entity);
      }
    });
    if (uniqueLanes.size > 3) {
      alerts.push({
        type: 'warning',
        title: 'Processus multi-acteurs complexe',
        desc: `Ce processus implique ${uniqueLanes.size} entités/acteurs différents. Risque accru de frictions inter-services.`
      });
    }
    
    if (alerts.length === 0) {
      alertContainer.innerHTML = '<div style="color:var(--text-tertiary); text-align:center; padding: 20px;">Aucune alerte pour ce processus.</div>';
    } else {
      alertContainer.innerHTML = alerts.map(a => {
        let iconSvg = '';
        if (a.type === 'error') {
          iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
        } else if (a.type === 'warning') {
          iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`;
        } else if (a.type === 'info') {
          iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
        } else {
          iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
        }
        return `
          <div class="pmg-alert-card ${a.type}">
            <div class="pmg-alert-icon">
              ${iconSvg}
            </div>
            <div class="pmg-alert-content">
              <div class="pmg-alert-title">${esc(a.title)}</div>
              <div class="pmg-alert-desc">${esc(a.desc)}</div>
            </div>
          </div>
        `;
      }).join('');
    }
  }
  
  // 6. Breakdown & Lanes structure representation
  const compBreakdownEl = document.getElementById('pmgComponentBreakdown');
  if (compBreakdownEl) {
    const counts = {};
    activities.forEach(act => {
      counts[act.typeLabel] = (counts[act.typeLabel] || 0) + 1;
    });
    compBreakdownEl.innerHTML = Object.entries(counts).map(([type, count]) => `
      <span class="badge-bpmn" style="background:var(--bg-hover-strong); border:1px solid var(--border-color); color:var(--text-secondary); margin:0;">
        ${esc(type)} : <strong>${count}</strong>
      </span>
    `).join('') || '<span style="color:var(--text-tertiary);">Aucun composant.</span>';
  }
  
  const lanesBreakdownEl = document.getElementById('pmgLanesBreakdown');
  if (lanesBreakdownEl) {
    const laneGroups = {};
    activities.forEach(act => {
      const lane = act.entity || 'Non défini';
      if (!laneGroups[lane]) laneGroups[lane] = { total: 0, documented: 0 };
      laneGroups[lane].total++;
      if ((act.applicableCase || '').trim().length > 0 || (act.comment || '').trim().length > 0) {
        laneGroups[lane].documented++;
      }
    });
    
    lanesBreakdownEl.innerHTML = Object.entries(laneGroups).map(([lane, stat]) => {
      const pct = Math.round((stat.documented / stat.total) * 100);
      let colorClass = 'var(--err)';
      if (pct >= 90) colorClass = 'var(--ok)';
      else if (pct >= 50) colorClass = 'var(--warn)';
      
      return `
        <div class="pmg-lane-stat-card">
          <div class="pmg-lane-stat-header">
            <span class="pmg-lane-name" title="${esc(lane)}">${esc(lane)}</span>
            <span class="pmg-lane-count" style="color:${colorClass}">${stat.documented}/${stat.total} (${pct}%)</span>
          </div>
          <div class="pmg-progress-track">
            <div class="pmg-progress-fill" style="width:${pct}%; background:${colorClass}"></div>
          </div>
        </div>
      `;
    }).join('') || '<span style="color:var(--text-tertiary);">Aucune lane.</span>';
  }
  
  // 7. Render dynamic documentation inside preview
  const docPreviewEl = document.getElementById('pmgDocPreview');
  if (docPreviewEl) {
    docPreviewEl.innerHTML = generatePmgHtml(false);
  }

  // Render Variable Glossary
  renderPmgVariableGlossary();
};

// Variable Lifecycle extraction helper
function getPmgVarLifecycle(activities) {
  const varLifecycle = {};
  activities.forEach(act => {
    (act.inputs || []).forEach(i => {
      const v = getVarName(i);
      if (v) {
        if (!varLifecycle[v]) varLifecycle[v] = { inputs: [], outputs: [] };
        if (!varLifecycle[v].inputs.includes(act.name)) varLifecycle[v].inputs.push(act.name);
      }
    });
    (act.outputs || []).forEach(o => {
      const v = getVarName(o);
      if (v) {
        if (!varLifecycle[v]) varLifecycle[v] = { inputs: [], outputs: [] };
        if (!varLifecycle[v].outputs.includes(act.name)) varLifecycle[v].outputs.push(act.name);
      }
    });
  });
  return varLifecycle;
}

// Render Variables Glossary in Dashboard
window.renderPmgVariableGlossary = function() {
  const container = document.getElementById('pmgVariableGlossaryBody');
  if (!container) return;
  
  const activities = window.pmgActivities || [];
  const varLifecycle = getPmgVarLifecycle(activities);
  
  const uniqueVars = Object.keys(varLifecycle).sort();
  const searchInput = document.getElementById('pmgVarGlossarySearchInput');
  const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
  
  const filteredVars = uniqueVars.filter(v => {
    if (query) {
      const desc = (window.pmgProcessDetails.variableDescriptions && window.pmgProcessDetails.variableDescriptions[v]) || '';
      return v.toLowerCase().includes(query) || desc.toLowerCase().includes(query);
    }
    return true;
  });
  
  const glossaryRowCount = document.getElementById('pmgVarGlossaryRowCount');
  if (glossaryRowCount) {
    glossaryRowCount.textContent = `${filteredVars.length} variables affichées / ${uniqueVars.length} totales`;
  }
  
  const emptyMsg = document.getElementById('pmgVarGlossaryEmptyMsg');
  
  if (filteredVars.length === 0) {
    container.innerHTML = '';
    if (emptyMsg) emptyMsg.style.display = 'block';
    return;
  }
  if (emptyMsg) emptyMsg.style.display = 'none';
  
  container.innerHTML = filteredVars.map(v => {
    const cycle = varLifecycle[v];
    const producers = cycle.outputs.length > 0 
      ? cycle.outputs.map(p => `<span class="badge badge-process" style="margin:2px; display:inline-block;">${esc(p)}</span>`).join('') 
      : '<span style="color:var(--text-tertiary); font-style:italic; font-size:11px;">Aucun (Initialisation externe)</span>';
      
    const consumers = cycle.inputs.length > 0 
      ? cycle.inputs.map(c => `<span class="badge badge-process" style="margin:2px; display:inline-block;">${esc(c)}</span>`).join('') 
      : '<span style="color:var(--text-tertiary); font-style:italic; font-size:11px;">Aucun (Non consommée)</span>';
      
    // Determine type/role
    let role = 'Variable interne';
    let roleColor = 'var(--info-dark)';
    if (cycle.outputs.length === 0 && cycle.inputs.length > 0) {
      role = 'Variable d\'entrée (Payload)';
      roleColor = 'var(--brand-primary)';
    } else if (cycle.outputs.length > 0 && cycle.inputs.length === 0) {
      role = 'Variable de sortie (Résultat)';
      roleColor = 'var(--ok)';
    }
    
    const savedDesc = (window.pmgProcessDetails.variableDescriptions && window.pmgProcessDetails.variableDescriptions[v]) || '';
    
    return `
      <tr>
        <td style="vertical-align: top;">
          <strong class="mono" style="color:var(--text-primary); font-size:12.5px;">${esc(v)}</strong><br>
          <span class="badge" style="background:rgba(255,255,255,0.02); border:1px solid var(--border-color); color:${roleColor}; font-size:10px; text-transform:none; padding:2px 6px; margin-top:6px; font-weight:600;">${role}</span>
        </td>
        <td style="vertical-align: top;">${producers}</td>
        <td style="vertical-align: top;">${consumers}</td>
        <td style="vertical-align: top; padding: 6px 8px;">
          <textarea class="pmg-input pmg-var-desc" data-var="${v}" onchange="savePmgDetails()" placeholder="Décrire le rôle et le format de la variable (ex: Identifiant client unique)...">${esc(savedDesc)}</textarea>
        </td>
      </tr>
    `;
  }).join('');
};

// Technical Documentation Markdown generator
window.generatePmgMarkdown = function() {
  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);
  const details = window.pmgProcessDetails || {};
  
  const name = document.getElementById('pmgProcessName')?.value || details.name || 'Processus sans nom';
  const id = document.getElementById('pmgProcessId')?.value || details.id || 'N/A';
  const version = document.getElementById('pmgProcessVersion')?.value || details.version || 'Non spécifiée';
  const owner = document.getElementById('pmgProcessOwner')?.value || details.owner || 'Non spécifié';
  const exporter = document.getElementById('pmgExporter')?.value || details.exporter || 'N/A';
  const isExecutable = document.getElementById('pmgIsExecutable')?.value === 'true' ? 'Oui' : 'Non';
  const desc = document.getElementById('pmgProcessDesc')?.value || details.desc || 'Aucune description.';
  
  const total = activities.length;
  let documented = 0;
  activities.forEach(act => {
    if ((act.applicableCase || '').trim() || (act.comment || '').trim()) documented++;
  });
  const completeness = total > 0 ? Math.round((documented / total) * 100) : 0;
  
  const varLifecycle = getPmgVarLifecycle(activities);
  const varDescriptions = details.variableDescriptions || {};
  const totalVars = Object.keys(varLifecycle).length;
  
  let md = `# Guide de Cartographie & Gouvernance (Process Mapping Guide - PMG)\n\n`;
  md += `## 1. Métadonnées du Processus\n`;
  md += `- **Nom du Processus** : ${name}\n`;
  md += `- **ID Technique (Process ID)** : \`${id}\`\n`;
  md += `- **Version** : ${version}\n`;
  md += `- **Propriétaire Métier** : ${owner}\n`;
  md += `- **Outil Modélisateur** : ${exporter}\n`;
  md += `- **Exécutable dans le Moteur** : ${isExecutable}\n`;
  md += `- **Description / Objectif** : ${desc}\n\n`;
  
  md += `## 2. Indicateurs Globaux & KPIs\n`;
  md += `- **Taux de Complétude Documentaire** : **${completeness}%** (${documented} / ${total} avec cas applicable ou commentaire)\n`;
  md += `- **Nombre Total d'Activités** : ${total}\n`;
  md += `- **Volume de Données (I/O)** : ${totalVars} variable(s) unique(s) échangée(s)\n\n`;
  
  md += `## 3. Matrice de Gouvernance des Activités & Variables\n\n`;
  md += `| Activité / Call Activity | Type | Entité Réalisatrice | Entrées (Inputs) | Sorties (Outputs) | Cas d'applicabilité | Commentaire |\n`;
  md += `| --- | --- | --- | --- | --- | --- | --- |\n`;
  
  activities.forEach(act => {
    const inputsText = act.inputs.length > 0 ? act.inputs.join('; ') : 'Aucun';
    const outputsText = act.outputs.length > 0 ? act.outputs.join('; ') : 'Aucun';
    const caseVal = (act.applicableCase || '').trim().replace(/\n/g, ' ') || 'N/A';
    const commentVal = (act.comment || '').trim().replace(/\n/g, ' ') || 'N/A';
    
    md += `| **${act.name}** <br> \`id: ${act.id}\` | ${act.typeLabel} | ${act.entity || 'Non définie'} | \`${inputsText}\` | \`${outputsText}\` | ${caseVal} | ${commentVal} |\n`;
  });
  md += `\n`;

  md += `## 4. Glossaire & Lignage des Variables de Données\n\n`;
  md += `Ce glossaire recense les variables échangées, identifie les producteurs (tâches qui écrivent) et consommateurs (tâches qui lisent), et décrit leur rôle.\n\n`;
  md += `| Variable | Type de flux | Producteurs (Écriture) | Consommateurs (Lecture) | Description / Rôle |\n`;
  md += `| --- | --- | --- | --- | --- |\n`;
  
  Object.keys(varLifecycle).sort().forEach(v => {
    const cycle = varLifecycle[v];
    let type = "Interne";
    if (cycle.outputs.length === 0 && cycle.inputs.length > 0) type = "Entrée (Payload)";
    else if (cycle.outputs.length > 0 && cycle.inputs.length === 0) type = "Sortie (Résultat)";
    
    const prod = cycle.outputs.length > 0 ? cycle.outputs.join(', ') : 'Exogène (Externe)';
    const cons = cycle.inputs.length > 0 ? cycle.inputs.join(', ') : 'Orpheline (Non lue)';
    const vDesc = varDescriptions[v] || 'Non documentée.';
    md += `| \`${v}\` | ${type} | ${prod} | ${cons} | ${vDesc} |\n`;
  });
  md += `\n`;
  
  md += `## 5. Guide de Prise en Main pour les Nouveaux Arrivants (Onboarding Guide)\n\n`;
  md += `Ce guide rapide permet à un nouveau développeur ou analyste métier de s'approprier le processus et de commencer à travailler immédiatement.\n\n`;
  md += `### 🚀 1. Déploiement & Configuration\n`;
  md += `- **Déploiement du processus** : Déployez le fichier \`${id}.bpmn\` (Version \`${version}\`) sur votre cluster Camunda (SaaS ou Self-Managed).\n`;
  md += `- **Exécutabilité** : Le processus est configuré comme **${isExecutable === 'Oui' ? 'Exécutable (isExecutable=true)' : 'Non exécutable pour le moment'}**. Si vous devez le tester en situation réelle, vérifiez que cette option est activée.\n`;
  md += `- **Propriétaire métier** : Pour toute question fonctionnelle, contactez l'équipe **${owner}**.\n\n`;
  md += `### 📥 2. Payload de Démarrage (Variables d'entrée)\n`;
  md += `Pour lancer une instance de test, vous devez fournir un payload JSON contenant au minimum les variables d'entrée suivantes :\n`;
  
  let entryCount = 0;
  Object.keys(varLifecycle).forEach(v => {
    const cycle = varLifecycle[v];
    if (cycle.outputs.length === 0 && cycle.inputs.length > 0) {
      entryCount++;
      const vDesc = varDescriptions[v] || 'Aucune description fournie';
      md += `- \`${v}\` : ${vDesc} (Lue par : *${cycle.inputs.join(', ')}*)\n`;
    }
  });
  if (entryCount === 0) {
    md += `- *Aucune variable d'entrée stricte détectée. Le processus démarre sans payload obligatoire.*\n`;
  }
  md += `\n`;
  md += `### 🛠️ 3. Cycle de validation et tests locaux\n`;
  md += `1. **Conformité** : Assurez-vous d'utiliser FlowAudit Pro pour valider que toute nouvelle variable respecte la convention camelCase.\n`;
  md += `2. **Variables de sortie** : À la fin de l'exécution, le processus produit les variables finales suivantes : \`${Object.keys(varLifecycle).filter(v => varLifecycle[v].inputs.length === 0 && varLifecycle[v].outputs.length > 0).join('`, `') || 'Aucune'}\`.\n`;
  md += `3. **Suivi des activités** : Reportez-vous à la section 3 (Matrice de gouvernance) pour connaître les cas d'applicabilité spécifiques de chaque tâche utilisateur ou de service.\n\n`;
  
  md += `\n\n*Document auto-généré par Camunda FlowAudit Pro.*`;
  return md;
};

// HTML rendering for documentation preview and printer
window.generatePmgHtml = function(isForPrint) {
  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);
  const details = window.pmgProcessDetails || {};
  
  const name = document.getElementById('pmgProcessName')?.value || details.name || 'Processus sans nom';
  const id = document.getElementById('pmgProcessId')?.value || details.id || 'N/A';
  const version = document.getElementById('pmgProcessVersion')?.value || details.version || 'Non spécifiée';
  const owner = document.getElementById('pmgProcessOwner')?.value || details.owner || 'Non spécifié';
  const exporter = document.getElementById('pmgExporter')?.value || details.exporter || 'N/A';
  const isExecutable = document.getElementById('pmgIsExecutable')?.value === 'true' ? 'Oui' : 'Non';
  const desc = document.getElementById('pmgProcessDesc')?.value || details.desc || 'Aucune description.';
  
  const total = activities.length;
  let documented = 0;
  activities.forEach(act => {
    if ((act.applicableCase || '').trim() || (act.comment || '').trim()) documented++;
  });
  const completeness = total > 0 ? Math.round((documented / total) * 100) : 0;
  
  const varLifecycle = getPmgVarLifecycle(activities);
  const varDescriptions = details.variableDescriptions || {};
  const totalVars = Object.keys(varLifecycle).length;

  let html = ``;
  if (!isForPrint) {
    html += `<h1>Guide de Cartographie &amp; Gouvernance (Process Mapping Guide - PMG)</h1>`;
  }
  
  html += `
    <div style="margin-bottom: 20px; background: ${isForPrint ? '#f8fafc' : 'rgba(255,255,255,0.02)'}; border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 15px; border-radius: 6px;">
      <h2 style="margin-top:0; border:none; padding-bottom:0; font-size: 15px; color:${isForPrint ? '#1e293b' : 'var(--text-primary)'}; font-weight:600; margin-bottom: 10px;">1. Métadonnées du Processus</h2>
      <table style="width:100%; border:none; margin:0;">
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; width:30%; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">Nom du Processus :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};">${esc(name)}</td></tr>
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">ID Technique (Process ID) :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};"><code>${esc(id)}</code></td></tr>
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">Version :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};">${esc(version)}</td></tr>
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">Propriétaire Métier :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};">${esc(owner)}</td></tr>
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">Outil Modélisateur :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};">${esc(exporter)}</td></tr>
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">Exécutable :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};">${esc(isExecutable)}</td></tr>
        <tr style="background:transparent;"><td style="border:none; padding:4px 0; font-weight:600; color:${isForPrint ? '#475569' : 'var(--text-secondary)'};">Description / Objectif :</td><td style="border:none; padding:4px 0; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'};">${esc(desc)}</td></tr>
      </table>
    </div>
    
    <div style="margin-bottom: 20px; background: ${isForPrint ? '#f8fafc' : 'rgba(255,255,255,0.02)'}; border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 15px; border-radius: 6px;">
      <h2 style="margin-top:0; border:none; padding-bottom:0; font-size: 15px; color:${isForPrint ? '#1e293b' : 'var(--text-primary)'}; font-weight:600; margin-bottom: 10px;">2. Indicateurs Globaux &amp; KPIs</h2>
      <ul style="margin: 0; padding-left: 20px; color:${isForPrint ? '#0f172a' : 'inherit'}; font-size:12.5px;">
        <li>Taux de Complétude de la Documentation : <strong>${completeness}%</strong> (${documented} / ${total} avec cas applicable ou commentaire)</li>
        <li>Nombre total d'activités modélisées : <strong>${total}</strong></li>
        <li>Volume de variables de données : <strong>${totalVars}</strong> variables uniques échangées</li>
      </ul>
    </div>
    
    <h2 style="font-size: 15px; color:${isForPrint ? '#1e293b' : 'var(--text-primary)'}; font-weight:600; margin-bottom: 10px;">3. Matrice de Gouvernance des Activités</h2>
    <table style="width: 100%; border-collapse: collapse; margin-top: 10px;">
      <thead>
        <tr style="background: ${isForPrint ? '#f1f5f9' : 'var(--bg-hover-strong)'};">
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Activité</th>
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Type</th>
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Entité réalisatrice</th>
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Inputs (Entrées)</th>
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Outputs (Sorties)</th>
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Cas d'applicabilité</th>
          <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; color:${isForPrint ? '#334155' : 'var(--text-primary)'}; font-size:11px; text-transform:uppercase;">Commentaire</th>
        </tr>
      </thead>
      <tbody>
        ${activities.map((act, idx) => {
          const rowInputs = act.inputs.length ? act.inputs.map(i => `<li style="font-family:var(--font-mono); font-size:10px;">${esc(i)}</li>`).join('') : '<li>Aucun</li>';
          const rowOutputs = act.outputs.length ? act.outputs.map(o => `<li style="font-family:var(--font-mono); font-size:10px;">${esc(o)}</li>`).join('') : '<li>Aucun</li>';
          const rowBg = idx % 2 === 0 ? (isForPrint ? '#ffffff' : 'transparent') : (isForPrint ? '#f8fafc' : 'rgba(255,255,255,0.01)');
          
          return `
            <tr style="background: ${rowBg};">
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top;">
                <strong>${esc(act.name)}</strong><br>
                <small style="color:${isForPrint ? '#64748b' : 'var(--text-tertiary)'}; font-family:var(--font-mono); font-size: 10px;">${esc(act.id)}</small>
              </td>
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top; font-size:11px;">
                ${esc(act.typeLabel)}
              </td>
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top; font-size:11px;">
                ${esc(act.entity || 'Non définie')}
              </td>
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top;">
                <ul style="margin:0; padding-left:12px;">${rowInputs}</ul>
              </td>
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top;">
                <ul style="margin:0; padding-left:12px;">${rowOutputs}</ul>
              </td>
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top; font-size:11px;">
                ${esc(act.applicableCase || 'N/A').replace(/\n/g, '<br>')}
              </td>
              <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; color:${isForPrint ? '#0f172a' : 'var(--text-primary)'}; vertical-align:top; font-size:11px;">
                ${esc(act.comment || 'N/A').replace(/\n/g, '<br>')}
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>

    <div style="margin-top: 25px; margin-bottom: 20px; background: ${isForPrint ? '#f8fafc' : 'rgba(255,255,255,0.02)'}; border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 15px; border-radius: 6px;">
      <h2 style="margin-top:0; border:none; padding-bottom:0; font-size: 15px; color:${isForPrint ? '#1e293b' : 'var(--text-primary)'}; font-weight:600; margin-bottom: 10px;">4. Glossaire &amp; Lignage des Variables de Données</h2>
      <p style="font-size: 12.5px; color:${isForPrint ? '#334155' : 'var(--text-secondary)'}; margin-bottom: 12px;">Ce glossaire recense les variables échangées, identifie les producteurs (tâches qui écrivent) et consommateurs (tâches qui lisent), et décrit leur rôle.</p>
      <table style="width: 100%; border-collapse: collapse;">
        <thead>
          <tr style="background: ${isForPrint ? '#f1f5f9' : 'var(--bg-hover-strong)'};">
            <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; font-size:11px; text-transform:uppercase;">Variable</th>
            <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; font-size:11px; text-transform:uppercase;">Flux</th>
            <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; font-size:11px; text-transform:uppercase;">Producteurs</th>
            <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; font-size:11px; text-transform:uppercase;">Consommateurs</th>
            <th style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-weight:600; font-size:11px; text-transform:uppercase;">Description / Rôle</th>
          </tr>
        </thead>
        <tbody>
          ${Object.keys(varLifecycle).sort().map(v => {
            const cycle = varLifecycle[v];
            let type = "Interne";
            if (cycle.outputs.length === 0 && cycle.inputs.length > 0) type = "Entrée (Payload)";
            else if (cycle.outputs.length > 0 && cycle.inputs.length === 0) type = "Sortie (Résultat)";
            const vDesc = varDescriptions[v] || '<em style="color:var(--text-tertiary);">Non documentée</em>';
            return `
              <tr>
                <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-family:var(--font-mono); font-size: 11px;"><code>${esc(v)}</code></td>
                <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-size: 11px;">${type}</td>
                <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-size: 11px;">${esc(cycle.outputs.join(', ') || 'Externe / API')}</td>
                <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-size: 11px;">${esc(cycle.inputs.join(', ') || 'Aucun (Fin de flux)')}</td>
                <td style="border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 8px; font-size: 11px;">${vDesc}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>

    <div style="margin-bottom: 20px; background: ${isForPrint ? '#f8fafc' : 'rgba(255,255,255,0.02)'}; border: 1px solid ${isForPrint ? '#cbd5e1' : 'var(--border-color)'}; padding: 15px; border-radius: 6px;">
      <h2 style="margin-top:0; border:none; padding-bottom:0; font-size: 15px; color:${isForPrint ? '#1e293b' : 'var(--text-primary)'}; font-weight:600; margin-bottom: 10px;">5. Guide de Prise en Main (Onboarding Checklist)</h2>
      <ul style="margin: 0; padding-left: 20px; color:${isForPrint ? '#0f172a' : 'inherit'}; font-size:12.5px; line-height: 1.6;">
        <li><strong>Déploiement du processus</strong> : Déployer le fichier <code>${esc(id)}.bpmn</code> (Version <code>${esc(version || '1.0.0')}</code>) sur Camunda. Modélisateur : <em>${esc(exporter)}</em>.</li>
        <li style="margin-top:5px;"><strong>Variables d'entrée requises (Payload initial)</strong> :
          <ul style="margin:5px 0 0 0; padding-left:15px; font-size:12px;">
            ${Object.keys(varLifecycle).map(v => {
              const cycle = varLifecycle[v];
              if (cycle.outputs.length === 0 && cycle.inputs.length > 0) {
                return `<li><code>${esc(v)}</code> : ${esc(varDescriptions[v] || 'Aucune description fournie (Lue par : ' + cycle.inputs.join(', ') + ')') }</li>`;
              }
              return '';
            }).join('') || '<li>Aucune variable d\'entrée obligatoire requise.</li>'}
          </ul>
        </li>
        <li style="margin-top:5px;"><strong>Propriétaire Métier</strong> : Équipe <strong>${esc(owner || 'Non spécifié')}</strong></li>
        <li style="margin-top:5px;"><strong>Conformité de nommage</strong> : Valider que toute modification ultérieure respecte les conventions camelCase à l'aide de FlowAudit Pro.</li>
        <li style="margin-top:5px;"><strong>Tests locaux</strong> : Se référer à la section 3 (Matrice de gouvernance) pour tester les cas d'applicabilité de chaque tâche.</li>
      </ul>
    </div>
  `;
  return html;
};

// Copy Markdown Documentation to clipboard
window.copyPmgDocMarkdown = function() {
  const md = generatePmgMarkdown();
  navigator.clipboard.writeText(md).then(() => {
    alert("Le guide technique PMG au format Markdown a été copié dans le presse-papiers.");
  }).catch(err => {
    console.error("Erreur de copie", err);
    alert("Erreur lors de la copie de la documentation.");
  });
};

// Download Markdown Documentation as .md file
window.exportPmgDocMarkdown = function() {
  const md = generatePmgMarkdown();
  const processId = document.getElementById('pmgProcessId')?.value || window.pmgProcessDetails.id || 'processus';
  dl(md, `guide_technique_pmg_${processId}.md`, 'text/markdown');
};

// Open printable window for beautiful documentation PDF generation
window.printPmgDoc = function() {
  const processName = document.getElementById('pmgProcessName')?.value || 'Non défini';
  const docHtml = generatePmgHtml(true);

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert("Veuillez autoriser les fenêtres pop-up pour imprimer la documentation.");
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Guide PMG - ${esc(processName)}</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1e293b; margin: 30px; line-height: 1.5; background:#fff; }
        h1 { margin-bottom: 5px; color: #ff7520; font-size: 24px; font-weight:700; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; }
        h2 { font-size: 16px; font-weight: 600; color: #334155; margin-top: 25px; margin-bottom: 12px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 11px; }
        th, td { border: 1px solid #cbd5e1; padding: 10px 8px; text-align: left; vertical-align: top; }
        th { background: #f1f5f9; color: #334155; font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing:0.3px; }
        tr:nth-child(even) td { background: #f8fafc; }
        code { font-family: monospace; background: #f1f5f9; padding: 2px 4px; border-radius: 4px; font-size: 10px; }
        @media print {
          body { margin: 15px; }
          .no-print { display: none; }
          table { page-break-inside: auto; }
          tr { page-break-inside: avoid; page-break-after: auto; }
        }
      </style>
    </head>
    <body>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;" class="no-print">
        <span style="color:#64748b; font-size:12px;">Camunda FlowAudit Pro | Outil de Gouvernance</span>
        <button onclick="window.print()" style="padding:8px 16px; background:#ff7520; color:white; border:none; border-radius:4px; font-weight:bold; cursor:pointer; font-size:13px;">Imprimer / Enregistrer en PDF</button>
      </div>
      <h1>Guide de Cartographie &amp; Documentation Technique (PMG)</h1>
      ${docHtml}
    </body>
    </html>
  `);
  printWindow.document.close();
};

// ---------- PMG Feature 1: Tree Node Editor & Dynamic Re-parenting ----------
window.openPmgEditTreeNodeModal = function(actId) {
  const modal = document.getElementById('modalPmgEditTreeNode');
  if (!modal) return;

  const activities = window.pmgTempSubprocesses || [];
  const target = activities.find(a => (a.uniqueId && a.uniqueId === actId) || a.id === actId || a.name === actId);
  if (!target) return;

  const targetKey = target.uniqueId || target.id || target.name;
  document.getElementById('pmgEditActOriginalId').value = targetKey;
  document.getElementById('pmgEditActName').value = target.name || '';
  document.getElementById('pmgEditActType').value = target.type || 'User Task';
  document.getElementById('pmgEditActEntity').value = target.entity && target.entity !== 'Non défini' ? target.entity : '';

  const parentSelect = document.getElementById('pmgEditActParent');
  if (parentSelect) {
    parentSelect.innerHTML = '<option value="">-- Aucun (Processus Parent / Brique Primaire N0) --</option>';
    activities.forEach(act => {
      const actKey = act.uniqueId || act.id || act.name;
      if (actKey !== targetKey) {
        const opt = document.createElement('option');
        opt.value = actKey;
        opt.textContent = `${act.name} [ID: ${act.id || act.name}] (Niveau ${act.level || 1})`;
        if (target.parentId && (target.parentId === actKey || target.parentId === act.id || target.parentId === act.name || (act.name && target.parentId.toLowerCase() === act.name.toLowerCase()))) {
          opt.selected = true;
        }
        parentSelect.appendChild(opt);
      }
    });
  }

  modal.style.display = 'flex';
};

window.closePmgEditTreeNodeModal = function() {
  const modal = document.getElementById('modalPmgEditTreeNode');
  if (modal) modal.style.display = 'none';
};

window.savePmgTreeNodeEdits = function() {
  const origId = document.getElementById('pmgEditActOriginalId')?.value;
  if (!origId) return;

  const activities = window.pmgTempSubprocesses || [];
  const target = activities.find(a => (a.uniqueId && a.uniqueId === origId) || a.id === origId || a.name === origId);
  if (!target) return;

  const newName = (document.getElementById('pmgEditActName')?.value || '').trim();
  if (!newName) {
    alert("Le nom de l'activité ne peut pas être vide.");
    return;
  }

  target.name = newName;
  target.parentId = document.getElementById('pmgEditActParent')?.value || '';
  target.type = document.getElementById('pmgEditActType')?.value || 'User Task';
  target.entity = (document.getElementById('pmgEditActEntity')?.value || '').trim() || 'Non défini';

  const mapByUniqueId = new Map();
  const mapById = new Map();
  const mapByName = new Map();
  activities.forEach(act => {
    if (act.uniqueId) mapByUniqueId.set(act.uniqueId, act);
    if (act.id) mapById.set(act.id, act);
    if (act.name) mapByName.set(act.name.toLowerCase(), act);
  });

  const getLevel = (act, visited = new Set()) => {
    if (!act || !act.parentId) return 1;
    const actKey = act.uniqueId || act.id || act.name;
    if (visited.has(actKey)) return 1;
    visited.add(actKey);

    const parent = mapByUniqueId.get(act.parentId) || mapById.get(act.parentId) || mapByName.get(act.parentId.toLowerCase());
    return parent ? 1 + getLevel(parent, visited) : 2;
  };

  activities.forEach(act => {
    act.level = getLevel(act);
    const pObj = mapByUniqueId.get(act.parentId) || mapById.get(act.parentId) || mapByName.get((act.parentId || '').toLowerCase());
    act.parentName = pObj ? pObj.name : (act.parentId ? act.parentId : 'Processus Parent (Racine)');
  });

  window.closePmgEditTreeNodeModal();
  window.renderPmgVisualTree(activities);
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  window.savePmgStateToLocalStorage();
};

window.deletePmgTreeNodeFromModal = function() {
  const origId = document.getElementById('pmgEditActOriginalId')?.value;
  if (!origId) return;

  if (confirm("Voulez-vous vraiment supprimer cette activité et ses références ?")) {
    window.pmgTempSubprocesses = (window.pmgTempSubprocesses || []).filter(a => (a.uniqueId && a.uniqueId !== origId) && a.id !== origId && a.name !== origId);
    window.closePmgEditTreeNodeModal();
    window.renderPmgVisualTree(window.pmgTempSubprocesses);
    if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
    if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
    if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
    window.savePmgStateToLocalStorage();
  }
};

window.addNewPmgSubactivity = function(parentId = '') {
  const name = prompt("Saisissez le nom de la nouvelle activité à ajouter :");
  if (!name || !name.trim()) return;

  const activities = window.pmgTempSubprocesses || [];
  const newId = `act_${activities.length + 1}_${name.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

  const parentObj = parentId ? activities.find(a => (a.uniqueId && a.uniqueId === parentId) || a.id === parentId || a.name === parentId) : null;
  const parentKey = parentObj ? (parentObj.uniqueId || parentObj.id || parentObj.name) : '';
  const parentName = parentObj ? parentObj.name : '';
  const newLevel = parentObj ? (parentObj.level || 1) + 1 : 1;

  const newAct = {
    id: newId,
    uniqueId: newId,
    name: name.trim(),
    parentId: parentKey,
    parentName: parentName || 'Processus Parent (Racine)',
    type: 'User Task',
    typeLabel: 'User Task',
    level: newLevel,
    entity: 'Non défini',
    userGroup: '',
    inputs: [],
    outputs: [],
    applicableCase: '',
    comment: '',
    realizationMode: 'Manuelle'
  };

  activities.push(newAct);
  window.pmgTempSubprocesses = activities;

  window.renderPmgVisualTree(activities);
  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  window.savePmgStateToLocalStorage();
};

// ---------- PMG Feature 4: JSON Project Import & Export ----------
window.exportPmgProjectJson = function() {
  const state = {
    meta: {
      name: document.getElementById('pmgProcessNameStep')?.value || document.getElementById('pmgProcessName')?.value || 'Lancement projet',
      id: document.getElementById('pmgProcessIdStep')?.value || document.getElementById('pmgProcessId')?.value || 'lancement-projet',
      owner: document.getElementById('pmgProcessOwnerStep')?.value || document.getElementById('pmgProcessOwner')?.value || 'Direction Métier',
      exporter: document.getElementById('pmgExporterStep')?.value || document.getElementById('pmgExporter')?.value || 'Équipe PMG',
      version: document.getElementById('pmgProcessVersionStep')?.value || document.getElementById('pmgProcessVersion')?.value || 'v1.0.0',
      badges: document.getElementById('pmgProjectBadgesStep')?.value || 'CDD / CPE / SGP / SP0 / DMN',
      defaultFille: document.getElementById('pmgDefaultProcessFilleStep')?.value || 'NA',
      desc: document.getElementById('pmgProcessDescStep')?.value || document.getElementById('pmgProcessDesc')?.value || ''
    },
    activities: window.pmgTempSubprocesses || [],
    realizationModes: window.pmgRealizationModes || ['SP0', 'Call Activity', 'Manuelle', 'Automatique'],
    exportedAt: new Date().toISOString()
  };

  const jsonStr = JSON.stringify(state, null, 2);
  const processId = state.meta.id || 'projet_pmg';
  
  const blob = new Blob(["\uFEFF" + jsonStr], { type: "application/json;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.setAttribute("download", `pmg_projet_${processId}.json`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

window.importPmgProjectJson = function(file) {
  if (!file) return;
  if (validateFileSize && !validateFileSize(file)) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed || typeof parsed !== 'object' || (!parsed.activities && !parsed.meta)) {
        throw new Error("Format JSON PMG invalide.");
      }

      // Nettoyage prototype
      const data = JSON.parse(JSON.stringify(parsed));

      if (data.meta && typeof data.meta === 'object') {
        if (document.getElementById('pmgProcessNameStep')) document.getElementById('pmgProcessNameStep').value = String(data.meta.name || '');
        if (document.getElementById('pmgProcessIdStep')) document.getElementById('pmgProcessIdStep').value = String(data.meta.id || '');
        if (document.getElementById('pmgProcessOwnerStep')) document.getElementById('pmgProcessOwnerStep').value = String(data.meta.owner || '');
        if (document.getElementById('pmgExporterStep')) document.getElementById('pmgExporterStep').value = String(data.meta.exporter || '');
        if (document.getElementById('pmgProcessVersionStep')) document.getElementById('pmgProcessVersionStep').value = String(data.meta.version || '');
        if (document.getElementById('pmgProjectBadgesStep')) document.getElementById('pmgProjectBadgesStep').value = String(data.meta.badges || '');
        if (document.getElementById('pmgDefaultProcessFilleStep')) document.getElementById('pmgDefaultProcessFilleStep').value = String(data.meta.defaultFille || '');
        if (document.getElementById('pmgProcessDescStep')) document.getElementById('pmgProcessDescStep').value = String(data.meta.desc || '');
        window.syncPmgStep1Metadata();
      }

      if (data.realizationModes && Array.isArray(data.realizationModes)) {
        window.pmgRealizationModes = data.realizationModes.map(m => String(m || '').trim()).filter(Boolean);
      }

      if (data.activities && Array.isArray(data.activities) && data.activities.length > 0) {
        window.pmgTempSubprocesses = data.activities;
        window.renderPmgVisualTree(data.activities);

        for (let s = 1; s <= 5; s++) {
          const node = document.getElementById('step-node-' + s);
          if (node) node.classList.remove('disabled');
        }

        if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
        if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
        if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
      }

      window.savePmgStateToLocalStorage();
      alert(`✅ Projet PMG importé avec succès (${data.activities?.length || 0} activités chargées) !`);
    } catch (err) {
      alert("Erreur lors de l'importation du projet JSON : " + err.message);
    }
  };
  reader.readAsText(file);
};

// ---------- PMG Feature 5: Pre-packaged Business Templates ----------
window.loadPmgTemplate = function(templateKey) {
  if (!templateKey) return;

  const templates = {
    telecom: {
      meta: {
        name: "Lancement & Qualification des Sites (VDR)",
        id: "lancement-vdr-site",
        owner: "Direction Réseau & Opérations",
        exporter: "Consultant PMG Télécom",
        version: "v2.4.0",
        badges: "CDD / CPE / SGP / SP0 / DMN",
        defaultFille: "NA",
        desc: "Processus d'instruction des demandes d'allumage et remédiation 4G/5G."
      },
      activities: [
        { id: 'act_101', name: 'Lancement projet', parentId: '', level: 1, type: 'Sous-processus', entity: 'Direction Métier', userGroup: 'Chefs de projet', inputs: ['idProjet', 'codeSite'], outputs: ['projetInitie'], realizationMode: 'Call Activity', applicableCase: 'Tous les projets', comment: 'Brique primaire' },
        { id: 'act_102', name: 'Vérifier le dépôt COMSIS', parentId: 'Lancement projet', level: 2, type: 'Sous-processus', entity: 'Service Administration', userGroup: 'Gestionnaires COMSIS', inputs: ['numDossier', 'docIdentite'], outputs: ['statutDepot'], realizationMode: 'Call Activity', applicableCase: 'Dossiers COMSIS', comment: 'Vérification documentaire' },
        { id: 'act_103', name: 'Contrôler la conformité du dossier', parentId: 'Vérifier le dépôt COMSIS', level: 3, type: 'User Task', entity: 'Service Client', userGroup: 'Analystes COMSIS', inputs: ['numDossier', 'attestationBDD'], outputs: ['dossierValide'], realizationMode: 'Manuelle', applicableCase: 'Dossier déposé', comment: 'Examen pièces' },
        { id: 'act_104', name: 'Vérifier le réglementaire', parentId: 'Lancement projet', level: 2, type: 'Sous-processus', entity: 'Direction Juridique', userGroup: 'Juristes ANFR', inputs: ['idSite', 'freqBand'], outputs: ['accordReglementaire'], realizationMode: 'Call Activity', applicableCase: 'Sites radio 4G/5G', comment: 'Instruction ANFR' },
        { id: 'act_105', name: 'Notifier ANFR Date allumage 4G 700', parentId: 'Vérifier le réglementaire', level: 3, type: 'Service Task', entity: 'Équipe Réglementaire', userGroup: 'Administrateurs ANFR', inputs: ['idSite', 'dateAllumage700'], outputs: ['ackANFR700'], realizationMode: 'Automatique', applicableCase: 'Bande 700 MHz', comment: 'Flux API' },
        { id: 'act_106', name: 'Notifier ANFR Date allumage 4G 800', parentId: 'Vérifier le réglementaire', level: 3, type: 'Service Task', entity: 'Équipe Réglementaire', userGroup: 'Administrateurs ANFR', inputs: ['idSite', 'dateAllumage800'], outputs: ['ackANFR800'], realizationMode: 'Automatique', applicableCase: 'Bande 800 MHz', comment: 'Flux API' },
        { id: 'act_107', name: 'Réaliser Remédiation 4G', parentId: 'Vérifier le réglementaire', level: 3, type: 'Sous-processus', entity: 'Support Technique', userGroup: 'Techniciens Réseau', inputs: ['ticketRemediation'], outputs: ['rapportRemediation'], realizationMode: 'SP0', applicableCase: 'Anomalie détectée', comment: 'Remédiation site' }
      ]
    },
    ecommerce: {
      meta: {
        name: "Traitement et Expédition des Commandes E-Commerce",
        id: "ecommerce-order-fulfillment",
        owner: "Direction E-Commerce & Logistique",
        exporter: "Modélisateur Logistique",
        version: "v1.5.0",
        badges: "STRIPE / ERP / WMS / DHL",
        defaultFille: "NA",
        desc: "Processus d'enregistrement, contrôle paiement, préparation et livraison."
      },
      activities: [
        { id: 'act_201', name: 'Réception Commande Client', parentId: '', level: 1, type: 'Sous-processus', entity: 'Front-Office E-Commerce', userGroup: 'Chefs de Produit', inputs: ['cartItems', 'customerId'], outputs: ['orderId'], realizationMode: 'Automatique', applicableCase: 'Achat en ligne', comment: 'Capture panier' },
        { id: 'act_202', name: 'Validation du Paiement', parentId: 'Réception Commande Client', level: 2, type: 'Service Task', entity: 'Plateforme Paiement Stripe', userGroup: 'Comptabilité', inputs: ['orderId', 'paymentToken'], outputs: ['paymentStatus'], realizationMode: 'Automatique', applicableCase: 'Paiement carte', comment: 'API Stripe' },
        { id: 'act_203', name: 'Contrôle Anti-Fraude', parentId: 'Validation du Paiement', level: 3, type: 'User Task', entity: 'Service Risques', userGroup: 'Analystes Anti-Fraude', inputs: ['orderId', 'scoreFraud'], outputs: ['fraudValidationFlag'], realizationMode: 'Manuelle', applicableCase: 'Montant > 1000€', comment: 'Examen manuel' },
        { id: 'act_204', name: 'Préparation en Entrepôt', parentId: '', level: 1, type: 'Sous-processus', entity: 'Direction Logistique', userGroup: 'Opérateurs WMS', inputs: ['orderId', 'itemSkus'], outputs: ['colisScanne'], realizationMode: 'Call Activity', applicableCase: 'Stock disponible', comment: 'Packing entrepôt' },
        { id: 'act_205', name: 'Remise au Transporteur Express', parentId: 'Préparation en Entrepôt', level: 2, type: 'Service Task', entity: 'Service Expédition', userGroup: 'Chauffeurs DHL', inputs: ['colisScanne', 'deliveryAddress'], outputs: ['trackingNumber'], realizationMode: 'Automatique', applicableCase: 'Envoi Express', comment: 'Génération bordereau' }
      ]
    },
    rh: {
      meta: {
        name: "Processus de Recrutement & Onboarding Collaborateur",
        id: "rh-onboarding-process",
        owner: "Direction des Ressources Humaines",
        exporter: "Consultant RH",
        version: "v3.0.0",
        badges: "ATS / SIRH / IT / WELCOME",
        defaultFille: "NA",
        desc: "Parcours complet de la sélection du candidat jusqu'à son intégration opérationnelle."
      },
      activities: [
        { id: 'act_301', name: 'Sélection & Entretiens Candidat', parentId: '', level: 1, type: 'Sous-processus', entity: 'Équipe Recrutement', userGroup: 'Chargés de Recrutement', inputs: ['cvDocument', 'jobOfferId'], outputs: ['candidatRetenu'], realizationMode: 'Call Activity', applicableCase: 'Poste ouvert', comment: 'Qualification RH' },
        { id: 'act_302', name: 'Émission Promesse d\'Embauche', parentId: 'Sélection & Entretiens Candidat', level: 2, type: 'User Task', entity: 'Service Juridique RH', userGroup: 'Gestionnaires RH', inputs: ['candidatRetenu', 'proposedSalary'], outputs: ['promesseSignee'], realizationMode: 'Manuelle', applicableCase: 'Accord manager', comment: 'Signature Docusign' },
        { id: 'act_303', name: 'Dotation Matériel & Accès IT', parentId: '', level: 1, type: 'Sous-processus', entity: 'Direction des Systèmes d\'Information', userGroup: 'Support IT', inputs: ['candidatRetenu', 'profileRole'], outputs: ['laptopAssigned', 'emailCreated'], realizationMode: 'Automatique', applicableCase: 'J-7 avant arrivée', comment: 'Provisioning Active Directory' },
        { id: 'act_304', name: 'Parcours d\'Intégration & Formation', parentId: 'Dotation Matériel & Accès IT', level: 2, type: 'User Task', entity: 'Équipe Formation', userGroup: 'Buddies Onboarding', inputs: ['emailCreated'], outputs: ['onboardingCompleted'], realizationMode: 'Manuelle', applicableCase: 'Semaine 1', comment: 'Session d\'accueil' }
      ]
    },
    bank: {
      meta: {
        name: "Instruction & Octroi de Prêt Immobilier",
        id: "bank-mortgage-origination",
        owner: "Direction des Risques & Crédits",
        exporter: "Analyste Crédit",
        version: "v2.1.0",
        badges: "DECISION / EXPERTISE / NOTAIRE / CDC",
        defaultFille: "NA",
        desc: "Instruction du dossier de prêt, évaluation du bien et édition de l'offre."
      },
      activities: [
        { id: 'act_401', name: 'Instruction du Dossier Emprunteur', parentId: '', level: 1, type: 'Sous-processus', entity: 'Réseau d\'Agences', userGroup: 'Conseillers Financiers', inputs: ['borrowerIncome', 'taxNotice'], outputs: ['dossierCompletFlag'], realizationMode: 'Call Activity', applicableCase: 'Demande de prêt', comment: 'Recueil pièces' },
        { id: 'act_402', name: 'Analyse de Solvabilité & Scoring', parentId: 'Instruction du Dossier Emprunteur', level: 2, type: 'Service Task', entity: 'Moteur de Décision Crédit', userGroup: 'Analystes Risques', inputs: ['dossierCompletFlag', 'borrowerIncome'], outputs: ['creditScore', 'maxLoanAmount'], realizationMode: 'Automatique', applicableCase: 'Dossier transmis', comment: 'Algorithme Scoring' },
        { id: 'act_403', name: 'Émission et Envoi de l\'Offre de Prêt', parentId: '', level: 1, type: 'Sous-processus', entity: 'Service Édition Contrats', userGroup: 'Gestionnaires Crédit', inputs: ['maxLoanAmount', 'creditScore'], outputs: ['offrePretEditee'], realizationMode: 'Automatique', applicableCase: 'Accord Comité', comment: 'Édition légale 11 jours' }
      ]
    }
  };

  const tpl = templates[templateKey];
  if (!tpl) return;

  if (document.getElementById('pmgProcessNameStep')) document.getElementById('pmgProcessNameStep').value = tpl.meta.name;
  if (document.getElementById('pmgProcessIdStep')) document.getElementById('pmgProcessIdStep').value = tpl.meta.id;
  if (document.getElementById('pmgProcessOwnerStep')) document.getElementById('pmgProcessOwnerStep').value = tpl.meta.owner;
  if (document.getElementById('pmgExporterStep')) document.getElementById('pmgExporterStep').value = tpl.meta.exporter;
  if (document.getElementById('pmgProcessVersionStep')) document.getElementById('pmgProcessVersionStep').value = tpl.meta.version;
  if (document.getElementById('pmgProjectBadgesStep')) document.getElementById('pmgProjectBadgesStep').value = tpl.meta.badges;
  if (document.getElementById('pmgDefaultProcessFilleStep')) document.getElementById('pmgDefaultProcessFilleStep').value = tpl.meta.defaultFille;
  if (document.getElementById('pmgProcessDescStep')) document.getElementById('pmgProcessDescStep').value = tpl.meta.desc;

  window.syncPmgStep1Metadata();
  window.pmgTempSubprocesses = tpl.activities;

  const treeContainer = document.getElementById('pmgVisualTreeContainer');
  if (treeContainer) treeContainer.style.display = 'block';
  if (window.renderPmgVisualTree) window.renderPmgVisualTree(tpl.activities);

  for (let s = 1; s <= 5; s++) {
    const node = document.getElementById('step-node-' + s);
    if (node) node.classList.remove('disabled');
  }

  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();

  window.savePmgStateToLocalStorage();
  alert(`🎨 Modèle Métier "${tpl.meta.name}" chargé avec succès !`);
};

// ---------- PMG Feature 3: Data Lineage Auditor & Consistency Check ----------

window.renderPmgDataLineageAudit = function() {
  const container = document.getElementById('pmgDataLineageAuditContainer');
  if (!container) return;

  const activities = (window.pmgTempSubprocesses && window.pmgTempSubprocesses.length > 0)
    ? window.pmgTempSubprocesses
    : (window.pmgActivities || []);

  if (activities.length === 0) {
    container.innerHTML = '<span style="color:var(--text-tertiary);">Aucune activité chargée pour analyser le lignage.</span>';
    return;
  }

  function getCleanVarName(str) {
    if (!str) return '';
    let s = String(str).trim();
    if (s.startsWith('=')) s = s.substring(1).trim();
    const idx = s.indexOf('(');
    if (idx !== -1) s = s.substring(0, idx).trim();
    if (s.includes('=')) s = s.split('=')[0].trim();
    if (s.includes(':')) s = s.split(':')[0].trim();
    s = s.replace(/^[="'\[]+|[="'\]]+$/g, '').trim();
    return s;
  }

  function suggestCamelCase(v) {
    if (!v) return '';
    let s = v.replace(/^[._\-]+/, ''); // remove leading underscores/dots
    s = s.replace(/[\s_\-]+(.)/g, (_, c) => c.toUpperCase());
    s = s.replace(/^[A-Z]/, c => c.toLowerCase());
    return s || v;
  }

  const allInputs = new Map(); // varName -> Array of { actName, parentProc }
  const allOutputs = new Map(); // varName -> Array of { actName, parentProc }
  const camelCaseRegex = /^[a-z][a-zA-Z0-9]*$/;

  activities.forEach(act => {
    const parentProc = act.parentProcessName || act.rootParentName || 'Processus';
    (act.inputs || []).forEach(i => {
      const v = getCleanVarName(i);
      if (v && v.length > 0) {
        if (!allInputs.has(v)) allInputs.set(v, []);
        allInputs.get(v).push({ actName: act.name, parentProc });
      }
    });
    (act.outputs || []).forEach(o => {
      const v = getCleanVarName(o);
      if (v && v.length > 0) {
        if (!allOutputs.has(v)) allOutputs.set(v, []);
        allOutputs.get(v).push({ actName: act.name, parentProc });
      }
    });
  });

  const orphanInputs = [];
  const unusedOutputs = [];
  const namingIssues = [];

  // Detect Orphan Inputs & Categorize Reason
  allInputs.forEach((consumersList, v) => {
    if (!allOutputs.has(v)) {
      // Deduplicate consumer names
      const uniqueConsumers = Array.from(new Set(consumersList.map(c => c.actName)));
      const uniqueParents = Array.from(new Set(consumersList.map(c => c.parentProc)));

      // Intelligent Reason Classification
      let category = 'risk';
      let reasonLabel = '⚠️ Non initialisée en amont (Risque d\'exécution)';
      let badgeStyle = 'background:rgba(239, 68, 68, 0.1); color:var(--err); border:1px solid rgba(239, 68, 68, 0.25);';

      const vLower = v.toLowerCase();
      if (vLower.includes('id') || vLower.includes('dossier') || vLower.includes('site') || vLower.includes('demande') || vLower.includes('projet') || vLower.includes('client') || vLower.includes('token') || vLower.includes('auth')) {
        category = 'payload_start';
        reasonLabel = '🌟 Payload d\'Initialisation (Start Event / API)';
        badgeStyle = 'background:rgba(59, 130, 246, 0.1); color:var(--brand-primary); border:1px solid rgba(59, 130, 246, 0.25);';
      } else if (vLower.includes('loop') || vLower.includes('count') || vLower.includes('index') || vLower.includes('iteration') || vLower.includes('missing') || vLower.includes('flag')) {
        category = 'context_loop';
        reasonLabel = '🔄 Variable de Contexte / Boucle Zeebe';
        badgeStyle = 'background:rgba(99, 102, 241, 0.1); color:#6366f1; border:1px solid rgba(99, 102, 241, 0.25);';
      }

      orphanInputs.push({
        varName: v,
        consumers: uniqueConsumers,
        parents: uniqueParents,
        category,
        reasonLabel,
        badgeStyle
      });
    }

    if (!camelCaseRegex.test(v)) {
      let problem = 'Format non-camelCase';
      if (v.includes(' ')) problem = 'Espaces interdits';
      else if (v.startsWith('_') || v.startsWith('.')) problem = 'Préfixe spécial non recommandé';
      else if (v.includes('_')) problem = 'snake_case détecté';
      else if (/^[A-Z]/.test(v)) problem = 'PascalCase / Majuscule initiale';

      namingIssues.push({
        varName: v,
        problem,
        suggestion: suggestCamelCase(v)
      });
    }
  });

  // Detect Unused Outputs & Categorize Reason
  allOutputs.forEach((producersList, v) => {
    if (!allInputs.has(v)) {
      const uniqueProducers = Array.from(new Set(producersList.map(p => p.actName)));
      const uniqueParents = Array.from(new Set(producersList.map(p => p.parentProc)));

      let category = 'unused';
      let reasonLabel = '📊 Donnée d\'Audit / Stockage d\'instance';
      let badgeStyle = 'background:rgba(245, 158, 11, 0.1); color:var(--warn); border:1px solid rgba(245, 158, 11, 0.25);';

      const vLower = v.toLowerCase();
      if (vLower.includes('statut') || vLower.includes('result') || vLower.includes('accord') || vLower.includes('rapport') || vLower.includes('pv') || vLower.includes('output') || vLower.includes('ack') || vLower.includes('code') || vLower.includes('valide')) {
        category = 'payload_end';
        reasonLabel = '📤 Livrable Final / Payload Exporté';
        badgeStyle = 'background:rgba(16, 185, 129, 0.1); color:var(--ok); border:1px solid rgba(16, 185, 129, 0.25);';
      }

      unusedOutputs.push({
        varName: v,
        producers: uniqueProducers,
        parents: uniqueParents,
        category,
        reasonLabel,
        badgeStyle
      });
    }

    if (!camelCaseRegex.test(v) && !namingIssues.some(n => n.varName === v)) {
      let problem = 'Format non-camelCase';
      if (v.includes(' ')) problem = 'Espaces interdits';
      else if (v.startsWith('_') || v.startsWith('.')) problem = 'Préfixe spécial non recommandé';
      else if (v.includes('_')) problem = 'snake_case détecté';
      else if (/^[A-Z]/.test(v)) problem = 'PascalCase / Majuscule initiale';

      namingIssues.push({
        varName: v,
        problem,
        suggestion: suggestCamelCase(v)
      });
    }
  });

  const totalFlows = allInputs.size + allOutputs.size;
  const criticalOrphans = orphanInputs.filter(o => o.category === 'risk').length;

  let html = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:10px; flex-wrap:wrap; gap:8px;">
      <div style="display:flex; align-items:center; gap:8px;">
        <span style="font-size:18px;">🔍</span>
        <div>
          <h5 style="margin:0; font-size:13.5px; font-weight:700; color:var(--text-primary);">
            Audit de Lignage &amp; Cohérence des Variables (${totalFlows} variables déclarées)
          </h5>
          <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">
            Analyse sémantique du cycle de vie des données : entrées requises, sorties livrées et conformité BPMN.
          </div>
        </div>
      </div>
      <span style="font-size:11px; padding:3px 10px; border-radius:12px; ${criticalOrphans === 0 ? 'background:rgba(16, 185, 129, 0.12); color:var(--ok); border:1px solid rgba(16, 185, 129, 0.3);' : 'background:rgba(239, 68, 68, 0.12); color:var(--err); border:1px solid rgba(239, 68, 68, 0.3);'} font-weight:700;">
        ${criticalOrphans === 0 ? '✅ Flux de Données Équilibré' : '⚠️ ' + criticalOrphans + ' Entrée(s) Non Initialisée(s)'}
      </span>
    </div>

    <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:14px;">
  `;

  // 1. ORPHAN INPUTS CARD
  html += `
    <div style="background:var(--bg-card); padding:14px; border-radius:var(--border-radius-md); border:1px solid var(--border-color); display:flex; flex-direction:column;">
      <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
        <span>🔴 Variables d'Entrée Consommées (${orphanInputs.length})</span>
        <span style="font-size:10.5px; color:var(--text-tertiary);">Non produites localement</span>
      </div>
      <div style="font-size:11.5px; color:var(--text-secondary); flex:1; max-height:220px; overflow-y:auto; padding-right:4px;">
  `;

  if (orphanInputs.length === 0) {
    html += '<div style="color:var(--ok); padding:15px 0; text-align:center;">✨ Toutes les variables consommées sont produites en amont par d\'autres tâches !</div>';
  } else {
    orphanInputs.forEach(item => {
      const consumersPreview = item.consumers.slice(0, 2).join(', ');
      const extraCount = item.consumers.length - 2;
      const extraText = extraCount > 0 ? ` <span style="color:var(--brand-primary); cursor:pointer;" title="${escAttr(item.consumers.join(', '))}">+ ${extraCount} autre(s)</span>` : '';
      const parentName = item.parents.slice(0, 2).join(', ');

      html += `
        <div style="background:var(--bg-primary); border:1px solid var(--border-color); border-radius:6px; padding:8px 10px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; flex-wrap:wrap; gap:4px;">
            <code style="color:var(--text-primary); font-weight:700; font-size:12px; background:rgba(0,156,215,0.08); padding:1px 5px; border-radius:4px;">${escHtml(item.varName)}</code>
            <span style="font-size:10px; padding:1px 6px; border-radius:10px; font-weight:600; ${item.badgeStyle}">${item.reasonLabel}</span>
          </div>
          <div style="font-size:11px; color:var(--text-secondary); line-height:1.4;">
            <strong>Consommée par :</strong> ${escHtml(consumersPreview)}${extraText}
          </div>
          <div style="font-size:10.5px; color:var(--text-tertiary); margin-top:2px;">
            🏛️ <em>${escHtml(parentName)}</em>
          </div>
        </div>
      `;
    });
  }
  html += '</div></div>';

  // 2. UNUSED OUTPUTS CARD
  html += `
    <div style="background:var(--bg-card); padding:14px; border-radius:var(--border-radius-md); border:1px solid var(--border-color); display:flex; flex-direction:column;">
      <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
        <span>🟡 Variables de Sortie Générées (${unusedOutputs.length})</span>
        <span style="font-size:10.5px; color:var(--text-tertiary);">Non consommées en interne</span>
      </div>
      <div style="font-size:11.5px; color:var(--text-secondary); flex:1; max-height:220px; overflow-y:auto; padding-right:4px;">
  `;

  if (unusedOutputs.length === 0) {
    html += '<div style="color:var(--ok); padding:15px 0; text-align:center;">✨ Toutes les variables générées sont consommées par des tâches en aval !</div>';
  } else {
    unusedOutputs.forEach(item => {
      const producersPreview = item.producers.slice(0, 2).join(', ');
      const extraCount = item.producers.length - 2;
      const extraText = extraCount > 0 ? ` <span style="color:var(--brand-primary); cursor:pointer;" title="${escAttr(item.producers.join(', '))}">+ ${extraCount} autre(s)</span>` : '';
      const parentName = item.parents.slice(0, 2).join(', ');

      html += `
        <div style="background:var(--bg-primary); border:1px solid var(--border-color); border-radius:6px; padding:8px 10px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; flex-wrap:wrap; gap:4px;">
            <code style="color:var(--text-primary); font-weight:700; font-size:12px; background:rgba(245,158,11,0.08); padding:1px 5px; border-radius:4px;">${escHtml(item.varName)}</code>
            <span style="font-size:10px; padding:1px 6px; border-radius:10px; font-weight:600; ${item.badgeStyle}">${item.reasonLabel}</span>
          </div>
          <div style="font-size:11px; color:var(--text-secondary); line-height:1.4;">
            <strong>Produite par :</strong> ${escHtml(producersPreview)}${extraText}
          </div>
          <div style="font-size:10.5px; color:var(--text-tertiary); margin-top:2px;">
            🏛️ <em>${escHtml(parentName)}</em>
          </div>
        </div>
      `;
    });
  }
  html += '</div></div>';

  // 3. NAMING CONVENTIONS CARD
  html += `
    <div style="background:var(--bg-card); padding:14px; border-radius:var(--border-radius-md); border:1px solid var(--border-color); display:flex; flex-direction:column;">
      <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
        <span>💡 Conventions &amp; Qualité du Nommage (${namingIssues.length})</span>
        <span style="font-size:10.5px; color:var(--text-tertiary);">Recommandations camelCase</span>
      </div>
      <div style="font-size:11.5px; color:var(--text-secondary); flex:1; max-height:220px; overflow-y:auto; padding-right:4px;">
  `;

  if (namingIssues.length === 0) {
    html += '<div style="color:var(--ok); padding:15px 0; text-align:center;">✨ 100% des variables respectent la norme <code>camelCase</code> !</div>';
  } else {
    namingIssues.forEach(item => {
      html += `
        <div style="background:var(--bg-primary); border:1px solid var(--border-color); border-radius:6px; padding:8px 10px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <code style="color:var(--err); font-weight:700;">${escHtml(item.varName)}</code>
            <span style="font-size:10px; color:var(--text-tertiary); font-style:italic;">${escHtml(item.problem)}</span>
          </div>
          <div style="font-size:11px; color:var(--text-secondary);">
            Correction suggérée : <strong style="color:var(--ok); font-family:var(--font-mono);">${escHtml(item.suggestion)}</strong>
          </div>
        </div>
      `;
    });
  }
  html += '</div></div></div>';

  container.innerHTML = html;
};


window.renderPmgGlobalGridTable = function(containerId = 'pmgMatrixGlobalGridContainer') {
  let container = document.getElementById(containerId);
  if (!container) container = document.getElementById('pmgMatrixGlobalGridContainer') || document.getElementById('pmgGlobalGridContainer');
  if (!container) return;

  const activities = (window.pmgActivities && window.pmgActivities.length > 0)
    ? window.pmgActivities
    : (window.pmgTempSubprocesses || []);

  if (activities.length === 0) {
    container.innerHTML = '<div style="padding:30px; text-align:center; color:var(--text-tertiary);"><span style="font-size:24px;">🩻</span><br><br>Aucune activité à afficher dans la grille. Veuillez importer des fichiers BPMN.</div>';
    return;
  }

  const modes = window.pmgRealizationModes || ['SP0', 'Call Activity', 'Manuelle', 'Automatique'];

  let rowsHtml = '';
  activities.forEach((act, idx) => {
    const isSub = (act.type || '').toLowerCase().includes('sous-processus') || (act.type || '').toLowerCase().includes('call');
    const curMode = act.realizationMode || (isSub ? 'Call Activity' : 'Manuelle');

    let modeOptsHtml = '';
    modes.forEach(m => {
      const sel = m.toLowerCase() === curMode.toLowerCase() ? 'selected' : '';
      modeOptsHtml += `<option value="${escAttr(m)}" ${sel}>${escHtml(m)}</option>`;
    });

    const parentProc = act.parentProcessName || act.rootParentName || 'Parent';
    const cleanGroup = (typeof window.cleanPmgUserGroupName === 'function')
      ? window.cleanPmgUserGroupName(act.userGroup)
      : (act.userGroup || '');

    const inStr = Array.isArray(act.inputs) ? act.inputs.join(', ') : (act.inputs || '');
    const outStr = Array.isArray(act.outputs) ? act.outputs.join(', ') : (act.outputs || '');

    const gridStyle = 'width:100%; height:28px; font-size:11.5px; border-radius:4px; border:1px solid var(--border-color); background:var(--bg-primary); color:var(--text-primary); padding:2px 6px;';
    rowsHtml += `
      <tr style="border-bottom:1px solid var(--border-color);">
        <td style="padding:6px; text-align:center; color:var(--text-tertiary); font-weight:700; width:45px;">#${idx + 1}</td>
        <td style="padding:4px; min-width:180px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(act.name)}" readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'name', this.value)" style="${gridStyle} font-weight:600;">`)}
          <div style="font-size:10px; color:var(--text-tertiary); margin-top:2px;">id: <code>${escHtml(act.id)}</code> &bull; 🏛️ ${escHtml(parentProc)}</div>
        </td>
        <td style="padding:4px; width:110px;">
          <span style="font-size:10.5px; padding:2px 6px; border-radius:4px; background:rgba(0,156,215,0.1); color:var(--brand-primary); font-weight:600; display:inline-block;">${escHtml(act.typeLabel || act.type)}</span>
        </td>
        <td style="padding:4px; min-width:130px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(act.entity || '')}" placeholder="Entité..." readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'entity', this.value)" style="${gridStyle}">`)}
        </td>
        <td style="padding:4px; min-width:140px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(cleanGroup)}" placeholder="Groupe..." readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'userGroup', this.value)" style="${gridStyle} font-family:var(--font-mono);">`)}
        </td>
        <td style="padding:4px; min-width:140px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(inStr)}" placeholder="Inputs (séparés par virgule)..." readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'inputs', this.value)" style="${gridStyle} font-size:11px; color:#1e40af;">`)}
        </td>
        <td style="padding:4px; min-width:140px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(outStr)}" placeholder="Outputs..." readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'outputs', this.value)" style="${gridStyle} font-size:11px; color:#15803d;">`)}
        </td>
        <td style="padding:4px; width:120px;">
          ${window.pmgEditableField(`<select disabled onblur="lockPmgEditableField(this)" onchange="updatePmgGridCell(${idx}, 'realizationMode', this.value)" style="${gridStyle} font-size:11px; padding:2px 4px;">${modeOptsHtml}</select>`)}
        </td>
        <td style="padding:4px; min-width:150px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(act.applicableCase || '')}" placeholder="Condition..." readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'applicableCase', this.value)" style="${gridStyle} font-size:11px;">`)}
        </td>
        <td style="padding:4px; min-width:160px;">
          ${window.pmgEditableField(`<input type="text" value="${escAttr(act.comment || '')}" placeholder="Documentation..." readonly onblur="lockPmgEditableField(this)" oninput="updatePmgGridCell(${idx}, 'comment', this.value)" style="${gridStyle} font-size:11px; color:var(--text-secondary);">`)}
        </td>
      </tr>
    `;
  });

  const html = `
    <div class="chart-card" style="padding:16px; margin-bottom:14px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
        <div>
          <h4 style="margin:0 0 4px; font-size:15px; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
            🩻 Grille Rapide d'Édition Tableur (${activities.length} activités)
          </h4>
          <div style="font-size:12px; color:var(--text-secondary);">
            Édition ultra-rapide type Excel : toutes vos modifications de texte, groupes, inputs et modes sont synchronisées en direct.
          </div>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <button class="btn-ghost" style="padding:4px 10px; font-size:11px;" onclick="openPmgExcelExportModal()" title="Exporter tous les projets ou choisir le(s) projet(s)">
            📊 Exporter Excel (.xls)
          </button>
          <button class="btn-primary" style="padding:4px 12px; font-size:11px;" onclick="savePmgStateToLocalStorage(); alert('💾 Sauvegarde locale effectuée avec succès !');">
            💾 Enregistrer
          </button>
        </div>
      </div>
    </div>

    <div class="tbl-wrap" style="max-height:560px; overflow:auto; border:1px solid var(--border-color); border-radius:var(--border-radius-md); background:var(--bg-card);">
      <table style="width:100%; border-collapse:separate; border-spacing:0; font-size:11.5px;">
        <thead style="position:sticky; top:0; z-index:5; background:#002060; color:#ffffff;">
          <tr>
            <th style="padding:8px 6px; width:45px; text-align:center;">#</th>
            <th style="padding:8px 6px; min-width:180px; text-align:left;">Nom de l'Activité &amp; ID</th>
            <th style="padding:8px 6px; width:110px;">Type BPMN</th>
            <th style="padding:8px 6px; min-width:130px;">Entité</th>
            <th style="padding:8px 6px; min-width:140px;">Groupe Utilisateur</th>
            <th style="padding:8px 6px; min-width:140px;">Variables In</th>
            <th style="padding:8px 6px; min-width:140px;">Variables Out</th>
            <th style="padding:8px 6px; width:120px;">Mode</th>
            <th style="padding:8px 6px; min-width:150px;">Applicable dans quel cas ?</th>
            <th style="padding:8px 6px; min-width:160px;">Commentaire / Documentation</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;

  container.innerHTML = html;
};

window.updatePmgGridCell = function(index, field, value) {
  const activities = (window.pmgActivities && window.pmgActivities.length > 0)
    ? window.pmgActivities
    : (window.pmgTempSubprocesses || []);

  if (!activities || !activities[index]) return;

  const target = activities[index];

  const normalized = window.normalizePmgEditableValue
    ? window.normalizePmgEditableValue(field, value)
    : (typeof value === 'string' ? value.trim() : value);
  target[field] = normalized;
  if (field === 'entity') target.isInheritedEntity = false;

  // Also sync in tempSubprocesses if activities is different
  if (window.pmgTempSubprocesses && window.pmgTempSubprocesses[index]) {
    window.pmgTempSubprocesses[index][field] = target[field];
    if (field === 'entity') window.pmgTempSubprocesses[index].isInheritedEntity = false;
  }

  window.savePmgStateToLocalStorage();
};

window.switchPmgSubView = function(viewKey) {
  const map = {
    matrix: { btn: 'btnPmgSubViewMatrix', sec: 'pmgSubViewMatrix' },
    flow: { btn: 'btnPmgSubViewFlow', sec: 'pmgSubViewFlow' },
    sop: { btn: 'btnPmgSubViewSop', sec: 'pmgSubViewSop' },
    devops: { btn: 'btnPmgSubViewDevops', sec: 'pmgSubViewDevops' },
    audit: { btn: 'btnPmgSubViewAudit', sec: 'pmgSubViewAudit' },
    raci: { btn: 'btnPmgSubViewRaci', sec: 'pmgSubViewRaci' },
    iocross: { btn: 'btnPmgSubViewIoCross', sec: 'pmgSubViewIoCross' },
    grid: { btn: 'btnPmgSubViewGrid', sec: 'pmgSubViewGrid' }
  };
  
  Object.keys(map).forEach(k => {
    const info = map[k];
    const btn = document.getElementById(info.btn);
    const sec = document.getElementById(info.sec);
    
    if (btn) {
      if (k === viewKey) btn.classList.add('active');
      else btn.classList.remove('active');
    }
    
    if (sec) {
      sec.style.display = (k === viewKey) ? 'block' : 'none';
    }
  });

  if (viewKey === 'matrix') {
    if (window.renderPmgMatrix) window.renderPmgMatrix();
  } else if (viewKey === 'flow') {
    if (window.renderPmgInteractiveFlow) window.renderPmgInteractiveFlow('pmgInteractiveFlowContainer');
  } else if (viewKey === 'sop') {
    if (window.renderPmgSop) window.renderPmgSop('pmgSopContainer');
  } else if (viewKey === 'devops') {
    if (window.renderPmgDevopsJira) window.renderPmgDevopsJira('pmgDevopsJiraContainer');
  } else if (viewKey === 'audit') {
    if (window.renderPmgGovernanceAudit) window.renderPmgGovernanceAudit('pmgGovernanceAuditContainer');
  } else if (viewKey === 'raci') {
    if (window.renderPmgRaciMatrix) window.renderPmgRaciMatrix('pmgRaciContainer');
  } else if (viewKey === 'iocross') {
    if (window.renderPmgIoCrossMatrix) window.renderPmgIoCrossMatrix('pmgIoCrossContainer');
  } else if (viewKey === 'grid') {
    if (window.renderPmgGlobalGridTable) window.renderPmgGlobalGridTable('pmgMatrixGlobalGridContainer');
  }
};

window.pmgSmartDocSelectedProjects = null; // null = tous les projets, sinon Set<rootProcId>

window._isPmgActivityInSmartDocScope = function(act) {
  if (!window.pmgSmartDocSelectedProjects || window.pmgSmartDocSelectedProjects.size === 0) return true;
  return Boolean(act && act.rootParentId && window.pmgSmartDocSelectedProjects.has(act.rootParentId));
};

window.pmgSmartDocPreviewFilter = 'all';

window.analyzePmgActivityDiagnostics = function(act) {
  const result = {
    isCall: false,
    isUser: false,
    isAuto: false,
    isOrphan: false,
    isShared: false,
    entity: '',
    group: '',
    inputsCount: 0,
    outputsCount: 0,
    gwCount: 0,
    hasEntity: false,
    hasGroup: false,
    hasInputs: false,
    hasOutputs: false,
    hasNoIo: false,
    hasPartialIo: false,
    hasNoName: false,
    hasUnresolvedCall: false,
    issues: [],
    tags: []
  };
  if (!act) return result;

  const typeRaw = String(act.type || act.typeLabel || '').toLowerCase();
  result.isCall = typeRaw.includes('call') || typeRaw.includes('sous-processus') || typeRaw.includes('subprocess');
  result.isUser = typeRaw.includes('user') || typeRaw.includes('manual');
  result.isAuto = !result.isCall && !result.isUser;
  result.isShared = Boolean(act.isSharedSubprocess);

  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);
  const rootIds = new Set(roots.map(r => r && r.id).filter(Boolean));
  result.isOrphan = Boolean(act.isOrphanProcess) || (rootIds.size > 0 && (!act.rootParentId || !rootIds.has(act.rootParentId)));

  const rawEntity = String(act.entity || '').trim();
  result.entity = (rawEntity && rawEntity.toLowerCase() !== 'non défini' && rawEntity !== '-' && rawEntity !== '—') ? rawEntity : '';
  result.hasEntity = Boolean(result.entity);

  const rawGroup = (typeof window.cleanPmgUserGroupName === 'function')
    ? window.cleanPmgUserGroupName(act.userGroup)
    : String(act.userGroup || '').trim();
  result.group = (rawGroup && rawGroup.toLowerCase() !== 'non défini' && rawGroup !== '-' && rawGroup !== '—') ? rawGroup : '';
  result.hasGroup = Boolean(result.group);

  const cleanList = (arr) => (Array.isArray(arr) ? arr : [])
    .map(v => String(v || '').replace(/\s*\([^)]*\)\s*/g, '').trim())
    .filter(Boolean);
  const inList = cleanList(act.inputs);
  const outList = cleanList(act.outputs);
  result.inputsCount = inList.length;
  result.outputsCount = outList.length;
  result.hasInputs = inList.length > 0;
  result.hasOutputs = outList.length > 0;
  result.hasNoIo = !result.hasInputs && !result.hasOutputs;
  result.hasPartialIo = (result.hasInputs && !result.hasOutputs) || (!result.hasInputs && result.hasOutputs);

  result.gwCount = Array.isArray(act.gatewayConditions) ? act.gatewayConditions.length : 0;

  const actName = String(act.name || '').trim();
  result.hasNoName = !actName || actName === String(act.id || '').trim() || /^Activity_[a-z0-9]+$/i.test(actName);
  result.hasUnresolvedCall = result.isCall && !String(act.calledElement || '').trim();

  if (result.isOrphan) {
    result.issues.push('processus orphelin (non relié à un parent)');
    result.tags.push({ key: 'orphan', label: '📎 Orphelin', tone: 'warn' });
  }
  if (!result.hasEntity) {
    result.issues.push('entité responsable non définie');
    result.tags.push({ key: 'no_entity', label: '🏢 Sans entité', tone: 'danger' });
  }
  if (result.isUser && !result.hasGroup) {
    result.issues.push('groupe utilisateur (candidateGroups) manquant');
    result.tags.push({ key: 'no_group', label: '👥 Sans groupe', tone: 'warn' });
  }
  if (result.hasUnresolvedCall) {
    result.issues.push('sous-processus appelé (calledElement) non renseigné');
    result.tags.push({ key: 'anomaly', label: '⚠️ Cible Call manquante', tone: 'danger' });
  }
  if (result.hasNoName) {
    result.issues.push('libellé métier manquant (ID technique)');
    result.tags.push({ key: 'anomaly', label: '⚠️ Sans nom métier', tone: 'warn' });
  }
  if (result.hasNoIo) {
    result.issues.push(result.isUser ? 'aucune variable I/O déclarée' : 'aucune variable d\'entrée/sortie déclarée');
    result.tags.push({ key: 'no_io', label: '📥 Sans I/O', tone: 'info' });
  }
  if (result.gwCount >= 2) {
    result.tags.push({ key: 'chained', label: `🔀 ${result.gwCount} cond. enchaînées`, tone: 'purple' });
  }
  if (result.isShared) {
    result.tags.push({ key: 'shared', label: '🔗 Partagé', tone: 'blue' });
  }

  return result;
};

window.buildPmgSmartCommentForActivity = function(act) {
  if (!act) return '';
  const diag = window.analyzePmgActivityDiagnostics(act);
  const typeLabel = act.typeLabel || act.type || 'Activité';

  const fmtVars = (arr) => {
    const list = (Array.isArray(arr) ? arr : [])
      .map(v => String(v || '').replace(/\s*\([^)]*\)\s*/g, '').trim())
      .filter(Boolean);
    if (!list.length) return '';
    if (list.length <= 4) return list.join(', ');
    return `${list.slice(0, 4).join(', ')} (+${list.length - 4})`;
  };
  const inStr = fmtVars(act.inputs);
  const outStr = fmtVars(act.outputs);
  const parts = [];

  if (diag.isCall) {
    const target = act.calledElement ? ` « ${act.calledElement} »` : '';
    const sharedTag = diag.isShared ? ' (sous-processus partagé)' : '';
    const ownerTag = diag.hasEntity ? ` piloté par ${diag.entity}` : '';
    parts.push(`Appel du sous-processus${target}${sharedTag}${ownerTag}`);
  } else if (diag.isUser) {
    const who = diag.hasEntity ? ` par ${diag.entity}` : '';
    const grpTag = diag.hasGroup ? ` (groupe : ${diag.group})` : '';
    parts.push(`Tâche manuelle réalisée${who}${grpTag}`);
  } else {
    const who = diag.hasEntity ? ` — rattaché à ${diag.entity}` : '';
    parts.push(`Traitement automatique (${typeLabel})${who}`);
  }

  if (inStr && outStr) {
    parts.push(`Données : Entrées [${inStr}] → Sorties [${outStr}]`);
  } else if (inStr) {
    parts.push(`Entrées : ${inStr} (aucune sortie déclarée)`);
  } else if (outStr) {
    parts.push(`Sorties : ${outStr} (aucune entrée déclarée)`);
  }

  if (diag.gwCount >= 2) {
    parts.push(`Soumis à ${diag.gwCount} conditions enchaînées`);
  } else if (act.applicableCase && String(act.applicableCase).trim()) {
    const cond = String(act.applicableCase).trim().replace(/\s+/g, ' ');
    parts.push(`Condition : ${cond.length > 95 ? cond.slice(0, 92) + '…' : cond}`);
  }

  if (diag.issues.length > 0) {
    parts.push(`À vérifier : ${diag.issues.join(' ; ')}`);
  }

  return parts.join('. ') + '.';
};

window.resolvePmgCustomDocTemplate = function(template, act) {
  const raw = String(template || '').trim();
  if (!raw) return '';
  if (!raw.includes('{')) return raw;
  const diag = window.analyzePmgActivityDiagnostics(act);
  const diagText = diag.issues.length > 0 ? `À vérifier : ${diag.issues.join(' ; ')}` : 'Aucune anomalie détectée';
  return raw
    .replace(/\{nom\}/gi, act.name || act.id || '')
    .replace(/\{projet\}/gi, act.rootParentName || (diag.isOrphan ? 'Orphelin' : 'Processus'))
    .replace(/\{acteur\}/gi, diag.entity || 'Non défini')
    .replace(/\{groupe\}/gi, diag.group || 'Aucun groupe')
    .replace(/\{diagnostic\}/gi, diagText);
};

window.insertPmgSmartDocToken = function(token) {
  const input = document.getElementById('pmgSmartDocCustomInput');
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  const before = input.value.slice(0, start);
  const after = input.value.slice(end);
  const sep = (before && !/\s$/.test(before)) ? ' ' : '';
  input.value = before + sep + token + after;
  input.focus();
  const nextPos = (before + sep + token).length;
  input.setSelectionRange(nextPos, nextPos);
  window.updatePmgSmartDocPreview();
};

window.setPmgSmartDocPreviewFilter = function(filterKey) {
  window.pmgSmartDocPreviewFilter = filterKey || 'all';
  window.updatePmgSmartDocPreview();
};

window.closePmgSmartDocModal = function() {
  const existing = document.getElementById('pmgSmartDocModalContainer');
  if (existing) existing.remove();
  if (window._pmgSmartDocEscHandler) {
    document.removeEventListener('keydown', window._pmgSmartDocEscHandler);
    window._pmgSmartDocEscHandler = null;
  }
};

window.togglePmgSmartDocProject = function(projId) {
  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);

  if (!projId || projId === 'all') {
    window.pmgSmartDocSelectedProjects = null;
  } else {
    if (!window.pmgSmartDocSelectedProjects) {
      window.pmgSmartDocSelectedProjects = new Set([projId]);
    } else {
      if (window.pmgSmartDocSelectedProjects.has(projId)) {
        window.pmgSmartDocSelectedProjects.delete(projId);
      } else {
        window.pmgSmartDocSelectedProjects.add(projId);
      }
      if (window.pmgSmartDocSelectedProjects.size === 0 || (roots.length > 0 && window.pmgSmartDocSelectedProjects.size >= roots.length)) {
        window.pmgSmartDocSelectedProjects = null;
      }
    }
  }
  const prevMode = document.querySelector('input[name="pmgSmartDocMode"]:checked')?.value || 'empty_only';
  const prevCustom = document.getElementById('pmgSmartDocCustomInput')?.value || '';
  window.renderPmgSmartDocModal({ preserveMode: prevMode, preserveCustom: prevCustom });
};

window.getPmgSmartDocTargets = function() {
  const allActivities = window.pmgTempSubprocesses || window.pmgActivities || [];
  const scoped = allActivities.filter(a => window._isPmgActivityInSmartDocScope(a));
  const mode = document.querySelector('input[name="pmgSmartDocMode"]:checked')?.value || 'empty_only';
  const customText = (document.getElementById('pmgSmartDocCustomInput')?.value || '').trim();

  let targets = scoped;
  if (mode === 'empty_only') {
    targets = scoped.filter(a => !a.comment || !String(a.comment).trim());
  }
  return { scoped, targets, mode, customText };
};

window.updatePmgSmartDocPreview = function(resetFilter = false) {
  if (resetFilter) window.pmgSmartDocPreviewFilter = 'all';
  const { scoped, targets, mode, customText } = window.getPmgSmartDocTargets();
  const customWrap = document.getElementById('pmgSmartDocCustomWrap');
  if (customWrap) customWrap.style.display = mode === 'custom' ? 'block' : 'none';

  const impactEl = document.getElementById('pmgSmartDocImpactCount');
  if (impactEl) {
    impactEl.innerHTML = `📊 Impact : <strong>${targets.length}</strong> activité(s) seront documentée(s)`;
  }

  const headerEl = document.getElementById('pmgSmartDocPreviewHeader');
  const toolbarEl = document.getElementById('pmgSmartDocDiagToolbar');
  const previewEl = document.getElementById('pmgSmartDocPreviewList');
  if (!previewEl) return;

  // Analyse diagnostique sur les activités ciblées
  const analyzed = targets.map(act => ({
    act,
    diag: window.analyzePmgActivityDiagnostics(act),
    existing: String(act.comment || '').trim()
  }));

  const stats = {
    total: analyzed.length,
    withIssues: analyzed.filter(x => x.diag.issues.length > 0).length,
    noEntity: analyzed.filter(x => !x.diag.hasEntity).length,
    noGroup: analyzed.filter(x => x.diag.isUser && !x.diag.hasGroup).length,
    noIo: analyzed.filter(x => x.diag.hasNoIo).length,
    orphan: analyzed.filter(x => x.diag.isOrphan).length,
    chained: analyzed.filter(x => x.diag.gwCount >= 2).length,
    existing: analyzed.filter(x => x.existing.length > 0).length
  };

  if (headerEl) {
    if (mode === 'empty_only') {
      const preserved = scoped.length - targets.length;
      headerEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span>✨ <strong>Aperçu — Complétion des commentaires vides</strong></span>
          <span style="font-size:11px; font-weight:600; color:#0369a1; background:#e0f2fe; padding:2px 8px; border-radius:999px;">
            ${targets.length} vide(s) à compléter${preserved > 0 ? ` • ${preserved} existant(s) préservé(s)` : ''}
          </span>
        </div>`;
    } else if (mode === 'all') {
      headerEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span>🔄 <strong>Aperçu — Régénération complète (Avant / Après)</strong></span>
          <span style="font-size:11px; font-weight:600; color:${stats.existing > 0 ? '#b45309' : '#0369a1'}; background:${stats.existing > 0 ? '#fef3c7' : '#e0f2fe'}; padding:2px 8px; border-radius:999px;">
            ${stats.existing > 0 ? `⚠️ ${stats.existing} commentaire(s) existant(s) remplacé(s)` : `${targets.length} activité(s) analysée(s)`}
          </span>
        </div>`;
    } else {
      headerEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span>✍️ <strong>Aperçu — Commentaire personnalisé appliqué</strong></span>
          <span style="font-size:11px; font-weight:600; color:#6d28d9; background:#ede9fe; padding:2px 8px; border-radius:999px;">
            Variables dynamiques supportées : {nom}, {projet}, {acteur}, {groupe}, {diagnostic}
          </span>
        </div>`;
    }
  }

  if (toolbarEl) {
    if (mode === 'custom') {
      toolbarEl.innerHTML = `
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="font-size:11px; font-weight:600; color:var(--text-secondary);">Insérer une variable :</span>
          ${['{nom}', '{projet}', '{acteur}', '{groupe}', '{diagnostic}'].map(tok => `
            <button type="button" class="pmg-filter-chip" style="padding:2px 8px; font-size:11px;" onclick="insertPmgSmartDocToken('${tok}')">+ ${tok}</button>
          `).join('')}
        </div>`;
    } else {
      const activeF = window.pmgSmartDocPreviewFilter || 'all';
      const mkChip = (key, label, count) => {
        if (key !== 'all' && count === 0) return '';
        const isAct = activeF === key;
        return `<button type="button" class="pmg-filter-chip ${isAct ? 'active' : ''}" style="padding:2px 8px; font-size:11px;" onclick="setPmgSmartDocPreviewFilter('${key}')">${label} (${count})</button>`;
      };
      const chips = [
        mkChip('all', 'Tous', stats.total),
        mode === 'all' ? mkChip('existing', '📝 Déjà commentées', stats.existing) : '',
        mkChip('issues', '⚠️ Avec anomalies', stats.withIssues),
        mkChip('no_entity', '🏢 Sans entité', stats.noEntity),
        mkChip('no_group', '👥 Sans groupe', stats.noGroup),
        mkChip('no_io', '📥 Sans I/O', stats.noIo),
        mkChip('orphan', '📎 Orphelins', stats.orphan),
        mkChip('chained', '🔀 Cond. enchaînées', stats.chained)
      ].filter(Boolean).join('');
      toolbarEl.innerHTML = `<div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">${chips}</div>`;
    }
  }

  if (targets.length === 0) {
    previewEl.innerHTML = '<span style="color:var(--text-tertiary); font-style:italic;">Aucune activité à modifier selon ce critère.</span>';
    return;
  }

  const activeF = mode === 'custom' ? 'all' : (window.pmgSmartDocPreviewFilter || 'all');
  const filtered = analyzed.filter(x => {
    if (activeF === 'issues') return x.diag.issues.length > 0;
    if (activeF === 'no_entity') return !x.diag.hasEntity;
    if (activeF === 'no_group') return x.diag.isUser && !x.diag.hasGroup;
    if (activeF === 'no_io') return x.diag.hasNoIo;
    if (activeF === 'orphan') return x.diag.isOrphan;
    if (activeF === 'chained') return x.diag.gwCount >= 2;
    if (activeF === 'existing') return x.existing.length > 0;
    return true;
  });

  if (filtered.length === 0) {
    previewEl.innerHTML = '<span style="color:var(--text-tertiary); font-style:italic;">Aucune activité ne correspond à ce filtre diagnostique.</span>';
    return;
  }

  const toneStyle = (tone) => {
    if (tone === 'danger') return 'background:#fee2e2; color:#b91c1c; border:1px solid #fecaca;';
    if (tone === 'warn') return 'background:#fef3c7; color:#b45309; border:1px solid #fde68a;';
    if (tone === 'purple') return 'background:#ede9fe; color:#6d28d9; border:1px solid #ddd6fe;';
    if (tone === 'blue') return 'background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd;';
    return 'background:#f1f5f9; color:#475569; border:1px solid #e2e8f0;';
  };

  const sample = filtered.slice(0, 10).map(({ act, diag, existing }) => {
    const gen = mode === 'custom'
      ? (customText ? window.resolvePmgCustomDocTemplate(customText, act) : '(saisissez un commentaire personnalisé ci-dessus)')
      : window.buildPmgSmartCommentForActivity(act);

    const badgesHtml = diag.tags.map(t =>
      `<span style="display:inline-block; font-size:10px; font-weight:600; padding:1px 6px; border-radius:999px; ${toneStyle(t.tone)}">${escHtml(t.label)}</span>`
    ).join(' ');

    const diffHtml = (mode === 'all' && existing)
      ? `<div style="font-size:11px; color:#64748b; background:#f8fafc; border-left:2px solid #cbd5e1; padding:3px 7px; margin-top:4px; border-radius:4px;">
           <span style="font-weight:700; color:#94a3b8;">Avant :</span> <span style="text-decoration:line-through;">${escHtml(existing)}</span>
         </div>
         <div style="font-size:11.5px; color:#0369a1; background:#f0f9ff; border-left:2px solid #0284c7; padding:3px 7px; margin-top:3px; border-radius:4px;">
           <span style="font-weight:700; color:#0284c7;">Après :</span> ${escHtml(gen)}
         </div>`
      : `<div style="font-size:11.5px; color:${mode === 'custom' && !customText ? 'var(--text-tertiary)' : '#0369a1'}; margin-top:3px; line-height:1.4;">${escHtml(gen)}</div>`;

    return `<div style="margin-bottom:8px; padding-bottom:8px; border-bottom:1px dashed var(--border-color);">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <div style="font-weight:700; color:var(--text-primary); font-size:11.5px;">
          • ${escHtml(act.name || act.id)}
          <span style="font-weight:500; color:var(--text-tertiary);">(${escHtml(act.rootParentName || (diag.isOrphan ? 'Orphelin' : 'Processus'))})</span>
        </div>
        ${badgesHtml ? `<div style="display:flex; gap:4px; flex-wrap:wrap;">${badgesHtml}</div>` : ''}
      </div>
      ${diffHtml}
    </div>`;
  }).join('');

  const more = filtered.length > 10
    ? `<div style="font-size:11.5px; font-weight:600; color:var(--brand-primary); margin-top:4px;">… et ${filtered.length - 10} autre(s) activité(s) dans cette sélection</div>`
    : '';
  previewEl.innerHTML = sample + more;
};

window.applyPmgSmartDoc = function() {
  const { targets, mode, customText } = window.getPmgSmartDocTargets();
  if (targets.length === 0) {
    alert("Aucune activité à documenter sur le périmètre sélectionné.");
    return;
  }
  if (mode === 'custom' && !customText) {
    alert("Veuillez saisir un commentaire personnalisé à appliquer.");
    return;
  }

  const targetKeys = new Set(targets.map(a => a.uniqueId || a.id));
  const lists = [window.pmgTempSubprocesses, window.pmgActivities].filter(Array.isArray);
  const generatedByKey = new Map();
  targets.forEach(a => {
    const key = a.uniqueId || a.id;
    generatedByKey.set(
      key,
      mode === 'custom'
        ? window.resolvePmgCustomDocTemplate(customText, a)
        : window.buildPmgSmartCommentForActivity(a)
    );
  });

  lists.forEach(list => {
    list.forEach(act => {
      if (!act) return;
      const key = act.uniqueId || act.id;
      if (!targetKeys.has(key)) return;
      act.comment = generatedByKey.get(key) || '';
    });
  });

  window.closePmgSmartDocModal();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.renderPmgStep5Kpis) window.renderPmgStep5Kpis();
  if (window.renderPmgMatrix) window.renderPmgMatrix();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();
};

window.clearPmgSmartDocInScope = function() {
  const { scoped } = window.getPmgSmartDocTargets();
  const keys = new Set(scoped.map(a => a.uniqueId || a.id));
  const lists = [window.pmgTempSubprocesses, window.pmgActivities].filter(Array.isArray);
  lists.forEach(list => {
    list.forEach(act => {
      if (!act) return;
      if (keys.has(act.uniqueId || act.id)) act.comment = '';
    });
  });
  window.closePmgSmartDocModal();
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.renderPmgStep5Kpis) window.renderPmgStep5Kpis();
  if (window.renderPmgMatrix) window.renderPmgMatrix();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();
};

window.renderPmgSmartDocModal = function(options = {}) {
  window.closePmgSmartDocModal();
  const allActivities = window.pmgTempSubprocesses || window.pmgActivities || [];
  if (allActivities.length === 0) {
    alert("Aucune activité chargée. Veuillez importer un ou plusieurs fichiers BPMN.");
    return;
  }

  const batch = window.pmgBatchResult || {};
  const roots = (batch.rootProcesses && batch.rootProcesses.length)
    ? batch.rootProcesses
    : (batch.rootProcess ? [batch.rootProcess] : []);

  if (window.pmgSmartDocSelectedProjects && roots.length > 0) {
    const validIds = new Set(roots.map(r => r && r.id).filter(Boolean));
    Array.from(window.pmgSmartDocSelectedProjects).forEach(id => {
      if (!validIds.has(id)) window.pmgSmartDocSelectedProjects.delete(id);
    });
    if (window.pmgSmartDocSelectedProjects.size === 0) window.pmgSmartDocSelectedProjects = null;
  }

  const scoped = allActivities.filter(a => window._isPmgActivityInSmartDocScope(a));
  const emptyCount = scoped.filter(a => !a.comment || !String(a.comment).trim()).length;
  const filledCount = scoped.length - emptyCount;
  const isAllSelected = !window.pmgSmartDocSelectedProjects;
  const activeMode = options.preserveMode || 'empty_only';
  const activeCustom = options.preserveCustom || '';

  const projChipsHtml = roots.map((r, idx) => {
    const cnt = allActivities.filter(a => a && a.rootParentId === r.id).length;
    const isAct = !isAllSelected && window.pmgSmartDocSelectedProjects.has(r.id);
    return `<button type="button" class="pmg-filter-chip ${isAct ? 'active' : ''}" onclick="togglePmgSmartDocProject('${escAttr(r.id)}')">
      ${isAct ? '✓ ' : ''}🏛️ P${idx + 1} : ${escHtml(r.name || r.id)} (${cnt})
    </button>`;
  }).join('');

  const host = document.createElement('div');
  host.id = 'pmgSmartDocModalContainer';
  host.className = 'pmg-shared-guide-backdrop';
  host.onclick = (e) => {
    if (e.target === host) window.closePmgSmartDocModal();
  };

  host.innerHTML = `
    <div class="pmg-shared-guide-dialog" role="dialog" aria-modal="true" aria-labelledby="pmgSmartDocTitle">
      <div class="pmg-shared-guide-header">
        <div>
          <div id="pmgSmartDocTitle" style="font-size:15px; font-weight:800; color:var(--text-primary);">
            📝 Documentation intelligente (basée sur l'analyse BPMN)
          </div>
          <div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">
            Générez automatiquement des commentaires métier à partir des types BPMN, acteurs, groupes, variables I/O et conditions extraites.
          </div>
        </div>
        <button type="button" class="btn-ghost" style="padding:4px 9px; font-size:14px; line-height:1;" onclick="closePmgSmartDocModal()" aria-label="Fermer">✕</button>
      </div>

      <div class="pmg-shared-guide-body">
        ${roots.length > 0 ? `
          <div class="pmg-ugmap-scope-bar" style="margin-bottom:0;">
            <div class="pmg-ugmap-scope-title">
              <span>1. Choisissez le périmètre (Projets) :</span>
              <span style="font-size:11px; font-weight:600; color:var(--brand-primary);">${isAllSelected ? `Tous les projets (${roots.length})` : `${window.pmgSmartDocSelectedProjects.size} projet(s) sélectionné(s)`}</span>
            </div>
            <div class="pmg-ugmap-scope-chips">
              <button type="button" class="pmg-filter-chip ${isAllSelected ? 'active' : ''}" onclick="togglePmgSmartDocProject('all')">
                🌐 Tous les projets (${allActivities.length})
              </button>
              ${projChipsHtml}
            </div>
          </div>
        ` : ''}

        <div style="background:var(--bg-hover); border:1px solid var(--border-color); border-radius:10px; padding:14px;">
          <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:10px;">
            2. Stratégie de génération des commentaires :
          </div>
          <div style="display:flex; flex-direction:column; gap:10px; font-size:12.5px;">
            <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
              <input type="radio" name="pmgSmartDocMode" value="empty_only" ${activeMode === 'empty_only' ? 'checked' : ''} onchange="updatePmgSmartDocPreview(true)" style="margin-top:3px;">
              <div>
                <strong>✨ Compléter uniquement les commentaires vides (${emptyCount} vide(s))</strong>
                <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">Préserve vos ${filledCount} commentaire(s) déjà saisi(s) et génère une analyse métier structurée (acteurs, variables, conditions et anomalies détectées).</div>
              </div>
            </label>

            <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
              <input type="radio" name="pmgSmartDocMode" value="all" ${activeMode === 'all' ? 'checked' : ''} onchange="updatePmgSmartDocPreview(true)" style="margin-top:3px;">
              <div>
                <strong>🔄 Régénérer tous les commentaires du périmètre (${scoped.length} activités)</strong>
                <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">Remplace les commentaires existants par une synthèse à jour avec détection des manques (entités, groupes, I/O, orphelins, anomalies) et aperçu Avant / Après.</div>
              </div>
            </label>

            <label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer;">
              <input type="radio" name="pmgSmartDocMode" value="custom" ${activeMode === 'custom' ? 'checked' : ''} onchange="updatePmgSmartDocPreview(true)" style="margin-top:3px;">
              <div style="flex:1;">
                <strong>✍️ Appliquer un commentaire personnalisé en masse</strong>
                <div style="font-size:11.5px; color:var(--text-secondary); margin-top:2px;">Saisissez une note commune (avec variables dynamiques optionnelles) à appliquer aux ${scoped.length} activité(s) du périmètre choisi.</div>
                <div id="pmgSmartDocCustomWrap" style="margin-top:8px; display:${activeMode === 'custom' ? 'block' : 'none'};">
                  <input type="text" id="pmgSmartDocCustomInput" value="${escAttr(activeCustom)}" oninput="updatePmgSmartDocPreview()" style="width:100%; height:36px; font-size:12.5px; border-radius:8px; border:1px solid var(--border-color); background:var(--bg-card); color:var(--text-primary); padding:6px 10px; box-sizing:border-box;">
                </div>
              </div>
            </label>
          </div>
        </div>

        <div id="pmgSmartDocDynamicPanel" style="border:1px solid var(--border-color); border-radius:10px; padding:12px 14px; background:var(--bg-card); display:flex; flex-direction:column; gap:8px;">
          <div id="pmgSmartDocPreviewHeader" style="font-size:12px; color:var(--text-primary);"></div>
          <div id="pmgSmartDocDiagToolbar" style="padding-bottom:6px; border-bottom:1px solid var(--border-color);"></div>
          <div id="pmgSmartDocPreviewList" style="max-height:210px; overflow-y:auto; padding-right:4px;"></div>
        </div>
      </div>

      <div class="pmg-shared-guide-footer">
        <div id="pmgSmartDocImpactCount" style="font-size:12px; color:var(--text-secondary);"></div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${filledCount > 0 ? `<button type="button" class="btn-ghost" style="padding:7px 12px; font-size:11.5px; color:#dc2626;" onclick="clearPmgSmartDocInScope()" title="Vider tous les commentaires du périmètre sélectionné">🧹 Vider (${filledCount})</button>` : ''}
          <button type="button" class="btn-ghost" style="padding:7px 14px; font-size:12px;" onclick="closePmgSmartDocModal()">Annuler</button>
          <button type="button" class="btn-primary" style="padding:7px 16px; font-size:12px; font-weight:700;" onclick="applyPmgSmartDoc()">📝 Appliquer la documentation</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);
  window.updatePmgSmartDocPreview();
  window._pmgSmartDocEscHandler = (e) => {
    if (e.key === 'Escape') window.closePmgSmartDocModal();
  };
  document.addEventListener('keydown', window._pmgSmartDocEscHandler);
};

window.openPmgSmartDocModal = function() {
  // Pré-sélectionner le projet actif si un projet unique est filtré
  if (window.pmgSelectedProjectId && window.pmgSelectedProjectId !== 'all') {
    window.pmgSmartDocSelectedProjects = new Set([window.pmgSelectedProjectId]);
  } else {
    window.pmgSmartDocSelectedProjects = null;
  }
  window.renderPmgSmartDocModal();
};

window.autoFillPmgMissingDoc = function() {
  window.openPmgSmartDocModal();
};

// =========================================================================
// FEATURE 2: AUDIT SANTÉ & RÈGLES DE GOUVERNANCE PMG (HEALTH CHECK)
// =========================================================================

window.renderPmgGovernanceAudit = function(containerId = 'pmgGovernanceAuditContainer') {
  const container = document.getElementById(containerId);
  if (!container) return;

  const activities = window.pmgActivities.length > 0 ? window.pmgActivities : (window.pmgTempSubprocesses || []);
  if (activities.length === 0) {
    container.innerHTML = '<div style="padding:20px; text-align:center; color:var(--text-tertiary);">Chargez des processus BPMN pour exécuter l\'audit de gouvernance PMG.</div>';
    return;
  }

  // Evaluate Rules:
  // Rule 1: User Tasks Candidate Groups
  const userTasks = activities.filter(a => (a.type || '').toLowerCase().includes('user'));
  const userTasksMissingGroup = userTasks.filter(a => !a.userGroup || a.userGroup.trim() === '');
  const r1Score = userTasks.length === 0 ? 100 : Math.round(((userTasks.length - userTasksMissingGroup.length) / userTasks.length) * 100);

  // Rule 2: Data Lineage Continuity (At least 1 Input or 1 Output)
  const tasksMissingIo = activities.filter(a => (!a.inputs || a.inputs.length === 0) && (!a.outputs || a.outputs.length === 0));
  const r2Score = Math.round(((activities.length - tasksMissingIo.length) / activities.length) * 100);

  // Rule 3: Applicability Conditions & Gateways Coverage
  const tasksMissingCase = activities.filter(a => !a.applicableCase || a.applicableCase.trim() === '');
  const r3Score = Math.round(((activities.length - tasksMissingCase.length) / activities.length) * 100);

  // Rule 4: Realization Modes Consistency
  const modesValid = ['SP0', 'Call Activity', 'Manuelle', 'Automatique'];
  const tasksInvalidMode = activities.filter(a => !a.realizationMode || !modesValid.some(m => m.toLowerCase() === a.realizationMode.toLowerCase()));
  const r4Score = Math.round(((activities.length - tasksInvalidMode.length) / activities.length) * 100);

  // Rule 5: Roles & Entities Assignment
  const tasksMissingEntity = activities.filter(a => !a.entity || a.entity === 'Non défini');
  const r5Score = Math.round(((activities.length - tasksMissingEntity.length) / activities.length) * 100);

  // Overall Weighted Governance Score
  const globalScore = Math.round((r1Score * 0.25) + (r2Score * 0.25) + (r3Score * 0.2) + (r4Score * 0.15) + (r5Score * 0.15));

  let scoreColor = '#10b981';
  let scoreBadge = 'Excellent (Conforme Bouygues Telecom)';
  if (globalScore < 60) {
    scoreColor = '#ef4444';
    scoreBadge = 'Critique : Non conforme aux exigences PMG';
  } else if (globalScore < 85) {
    scoreColor = '#f59e0b';
    scoreBadge = 'Moyen : Améliorations recommandées';
  }

  let html = `
    <!-- Carte Score Global -->
    <div class="chart-card" style="padding:22px; margin-bottom:18px; border-left: 5px solid ${scoreColor};">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px;">
        <div style="display:flex; align-items:center; gap:18px;">
          <div style="width:72px; height:72px; border-radius:50%; background:radial-gradient(circle, ${scoreColor}22 0%, ${scoreColor}05 70%); border: 3px solid ${scoreColor}; display:flex; flex-direction:column; align-items:center; justify-content:center; box-shadow:0 0 14px ${scoreColor}44;">
            <span style="font-size:22px; font-weight:800; color:${scoreColor}; line-height:1;">${globalScore}%</span>
            <span style="font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Score</span>
          </div>
          <div>
            <h3 style="margin:0 0 4px; font-size:17px; font-weight:800; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
              🛡️ Audit de Santé &amp; Conformité Gouvernance PMG
              <span class="badge" style="background:${scoreColor}15; color:${scoreColor}; border:1px solid ${scoreColor}44; font-size:11px; padding:3px 8px;">${scoreBadge}</span>
            </h3>
            <p style="margin:0; font-size:12.5px; color:var(--text-secondary);">
              Évaluation automatique de 5 règles qualité indispensables pour la certification et le passage en production des matrices PMG.
            </p>
          </div>
        </div>
        <div style="display:flex; gap:10px;">
          <button class="btn-primary" style="padding:8px 16px; font-size:12px; font-weight:700; display:flex; align-items:center; gap:6px;" onclick="autoFillPmgMissingDoc(); renderPmgGovernanceAudit('${containerId}');">
            ⚡ Tout Corriger / Auto-Compléter (1-Clic)
          </button>
        </div>
      </div>
    </div>

    <!-- Grille des 5 Règles de Gouvernance -->
    <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:14px; margin-bottom:18px;">
      
      <!-- Règle 1: Candidate Groups -->
      <div class="pmg-gov-card">
        <div class="pmg-gov-header">
          <div class="pmg-gov-rule-title">
            <span>👤</span> Règle 1 : Rôles &amp; Candidate Groups
          </div>
          <span class="pmg-badge-${r1Score >= 80 ? 'ok' : (r1Score >= 50 ? 'warn' : 'warn')}">${r1Score}%</span>
        </div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">
          Toutes les <em>User Tasks</em> doivent déclarer un groupe d'utilisateurs éligible (<code>camunda:candidateGroups</code>).
        </div>
        <div style="font-size:11.5px;">
          ${userTasksMissingGroup.length === 0 
            ? `<div style="color:var(--ok); margin-bottom:8px;">✅ Toutes les User Tasks ont un groupe candidat.</div>
               ${userTasks.length > 0 ? `<button class="btn-ghost" style="font-size:11px; padding:4px 8px; border:1px solid var(--brand-primary); color:var(--brand-primary);" onclick="editPmgUserGroups('${containerId}')">✏️ Modifier les groupes candidats</button>` : ''}`
            : `<div style="color:var(--warn); margin-bottom:6px;">⚠️ <strong>${userTasksMissingGroup.length} User Task(s) sans groupe :</strong> ${userTasksMissingGroup.map(u => `<code>${escHtml(u.name)}</code>`).slice(0, 3).join(', ')}${userTasksMissingGroup.length > 3 ? '...' : ''}</div>
               <div style="display:flex; flex-wrap:wrap; gap:6px;">
                 <button class="btn-ghost" style="font-size:11px; padding:4px 8px; border:1px solid var(--brand-primary); color:var(--brand-primary);" onclick="autoFixPmgUserGroups('${containerId}')">✨ Proposer l’affectation (revue)</button>
                 <button class="btn-ghost" style="font-size:11px; padding:4px 8px; border:1px solid var(--border-color); color:var(--text-primary);" onclick="editPmgUserGroups('${containerId}')">✏️ Modifier</button>
               </div>`
          }
        </div>
      </div>

      <!-- Règle 2: Data Lineage Continuity -->
      <div class="pmg-gov-card">
        <div class="pmg-gov-header">
          <div class="pmg-gov-rule-title">
            <span>🔄</span> Règle 2 : Continuité Flux &amp; Lineage I/O
          </div>
          <span class="pmg-badge-${r2Score >= 70 ? 'ok' : 'warn'}">${r2Score}%</span>
        </div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">
          Chaque activité doit consommer (Input) ou générer (Output) au moins une variable métier.
        </div>
        <div style="font-size:11.5px;">
          ${tasksMissingIo.length === 0 
            ? '<span style="color:var(--ok);">✅ Lignage de données complet sur 100% des tâches.</span>' 
            : `<span style="color:var(--warn);">⚠️ <strong>${tasksMissingIo.length} activité(s)</strong> sans variable I/O associée.</span>`
          }
        </div>
      </div>

      <!-- Règle 3: Applicability Conditions -->
      <div class="pmg-gov-card">
        <div class="pmg-gov-header">
          <div class="pmg-gov-rule-title">
            <span>🔀</span> Règle 3 : Conditions &amp; Cas Déclencheurs
          </div>
          <span class="pmg-badge-${r3Score >= 80 ? 'ok' : 'warn'}">${r3Score}%</span>
        </div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">
          La colonne <em>Applicable dans quel cas ?</em> doit être explicitée (nominal, exceptions, branches FEEL).
        </div>
        <div style="font-size:11.5px;">
          ${tasksMissingCase.length === 0 
            ? '<span style="color:var(--ok);">✅ 100% des tâches ont leur condition renseignée.</span>' 
            : `<span style="color:var(--warn);">⚠️ <strong>${tasksMissingCase.length} tâche(s)</strong> sans condition.</span>`
          }
        </div>
      </div>

      <!-- Règle 4: Realization Modes -->
      <div class="pmg-gov-card">
        <div class="pmg-gov-header">
          <div class="pmg-gov-rule-title">
            <span>⚙️</span> Règle 4 : Modes de Réalisation Standard
          </div>
          <span class="pmg-badge-${r4Score >= 90 ? 'ok' : 'warn'}">${r4Score}%</span>
        </div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">
          Les modes doivent appartenir au référentiel Bouygues Telecom (<em>SP0, Call Activity, Manuelle, Automatique</em>).
        </div>
        <div style="font-size:11.5px;">
          ${tasksInvalidMode.length === 0 
            ? '<span style="color:var(--ok);">✅ Tous les modes de réalisation sont conformes.</span>' 
            : `<div style="color:var(--warn); margin-bottom:6px;">⚠️ <strong>${tasksInvalidMode.length} tâche(s)</strong> avec mode non standard.</div>
               <button class="btn-ghost" style="font-size:11px; padding:4px 8px; border:1px solid var(--ok); color:var(--ok);" onclick="autoHarmonizePmgModes(); renderPmgGovernanceAudit('${containerId}');">🪄 Harmoniser vers le standard</button>`
          }
        </div>
      </div>

      <!-- Règle 5: Lanes & Entities Assignment -->
      <div class="pmg-gov-card">
        <div class="pmg-gov-header">
          <div class="pmg-gov-rule-title">
            <span>🏢</span> Règle 5 : Affectation des entités
          </div>
          <span class="pmg-badge-${r5Score >= 85 ? 'ok' : 'warn'}">${r5Score}%</span>
        </div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">
          Aucune tâche ne doit rester sans entité ou rôle responsable (<em>Non défini</em>).
        </div>
        <div style="font-size:11.5px;">
          ${tasksMissingEntity.length === 0 
            ? '<span style="color:var(--ok);">✅ 100% des activités sont affectées à une entité métier.</span>' 
            : `<span style="color:var(--warn);">⚠️ <strong>${tasksMissingEntity.length} tâche(s)</strong> orphelines sans entité définie.</span>`
          }
        </div>
      </div>

    </div>
  `;

  container.innerHTML = html;
};

window._pmgUserGroupAutoFixDraft = null;

window._pmgSuggestUserGroupFromEntity = function(act) {
  const entClean = (act.entity && act.entity !== 'Non défini' ? act.entity : 'Operateurs')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return `Gestionnaires_${entClean || 'Metier'}`;
};

window._openPmgUserGroupReviewModal = function(opts) {
  const options = opts || {};
  const mode = options.mode === 'edit' ? 'edit' : 'propose';
  const containerId = options.containerId || 'pmgGovernanceAuditContainer';
  const activities = (window.pmgActivities && window.pmgActivities.length > 0)
    ? window.pmgActivities
    : (window.pmgTempSubprocesses || []);

  const proposals = [];
  activities.forEach((act, idx) => {
    if (!(act.type || '').toLowerCase().includes('user')) return;
    const current = (act.userGroup || '').trim();
    if (mode === 'propose' && current) return;
    const key = act.uniqueId || act.id || `idx_${idx}`;
    proposals.push({
      key,
      name: act.name || act.id || key,
      entity: act.entity || 'Non défini',
      suggested: current || window._pmgSuggestUserGroupFromEntity(act),
      process: act.rootParentName || act.parentProcessName || ''
    });
  });

  if (!proposals.length) {
    const msg = mode === 'edit'
      ? 'Aucune User Task à modifier.'
      : 'Aucune User Task sans groupe candidat à proposer.';
    if (typeof window.appAlert === 'function') window.appAlert(msg, { type: 'info' });
    else alert(msg);
    return;
  }

  window._pmgUserGroupAutoFixDraft = { containerId, proposals, mode };

  const body = document.getElementById('pmgUserGroupAutoFixBody');
  const modal = document.getElementById('modalPmgUserGroupAutoFix');
  if (!body || !modal) return;

  const titleEl = modal.querySelector('h3');
  if (titleEl) {
    titleEl.textContent = mode === 'edit'
      ? 'Modifier — Groupes candidats des User Tasks'
      : 'Revue — Affectation des Candidate Groups';
  }
  const hintEl = modal.querySelector('.modal-content > div > p');
  if (hintEl) {
    hintEl.textContent = mode === 'edit'
      ? 'Corrigez les groupes déjà assignés, puis validez. Ou retournez en arrière sans appliquer.'
      : 'Modifiez les groupes proposés, puis validez. Ou retournez en arrière sans appliquer.';
  }

  const colLabel = mode === 'edit' ? 'Groupe candidat' : 'Groupe candidat proposé';
  const intro = mode === 'edit'
    ? `<strong style="color:var(--text-primary);">${proposals.length}</strong> User Task(s) — corrigez les groupes puis validez.`
    : `<strong style="color:var(--text-primary);">${proposals.length}</strong> User Task(s) sans groupe — propositions générées depuis l’entité. Modifiez si besoin avant validation.`;

  body.innerHTML = `
    <div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">${intro}</div>
    <div style="border:1px solid var(--border-color); border-radius:8px; overflow:hidden;">
      <table style="width:100%; border-collapse:collapse; font-size:12px;">
        <thead>
          <tr style="background:var(--bg-hover);">
            <th style="text-align:left; padding:8px 10px; border-bottom:1px solid var(--border-color);">Activité</th>
            <th style="text-align:left; padding:8px 10px; border-bottom:1px solid var(--border-color);">Entité</th>
            <th style="text-align:left; padding:8px 10px; border-bottom:1px solid var(--border-color);">${colLabel}</th>
          </tr>
        </thead>
        <tbody>
          ${proposals.map((p, i) => `
            <tr>
              <td style="padding:8px 10px; border-bottom:1px solid var(--border-color); vertical-align:middle;">
                <div style="font-weight:700; color:var(--text-primary);">${escHtml(p.name)}</div>
                ${p.process ? `<div style="font-size:10.5px; color:var(--text-tertiary); margin-top:2px;">${escHtml(p.process)}</div>` : ''}
              </td>
              <td style="padding:8px 10px; border-bottom:1px solid var(--border-color); vertical-align:middle; color:var(--text-secondary);">${escHtml(p.entity)}</td>
              <td style="padding:8px 10px; border-bottom:1px solid var(--border-color); vertical-align:middle;">
                <input type="text" class="pmg-ug-autofix-input" data-idx="${i}" value="${escAttr(p.suggested)}"
                  style="width:100%; height:32px; font-size:12px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-primary); color:var(--text-primary); padding:4px 8px; box-sizing:border-box;">
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  modal.style.display = 'flex';
};

/** Ouvre une revue éditable des groupes proposés — rien n’est appliqué tant que l’utilisateur ne valide pas. */
window.autoFixPmgUserGroups = function(containerId) {
  window._openPmgUserGroupReviewModal({ mode: 'propose', containerId });
};

/** Modifie les groupes déjà assignés (après validation / erreur). */
window.editPmgUserGroups = function(containerId) {
  window._openPmgUserGroupReviewModal({ mode: 'edit', containerId });
};

window.cancelPmgUserGroupAutoFix = function() {
  window._pmgUserGroupAutoFixDraft = null;
  const modal = document.getElementById('modalPmgUserGroupAutoFix');
  if (modal) modal.style.display = 'none';
};

window.confirmPmgUserGroupAutoFix = function() {
  const draft = window._pmgUserGroupAutoFixDraft;
  if (!draft || !Array.isArray(draft.proposals)) {
    window.cancelPmgUserGroupAutoFix();
    return;
  }

  const inputs = document.querySelectorAll('#pmgUserGroupAutoFixBody .pmg-ug-autofix-input');
  const byKey = new Map();
  const isEditMode = draft.mode === 'edit';
  inputs.forEach((inp) => {
    const idx = parseInt(inp.getAttribute('data-idx'), 10);
    const prop = draft.proposals[idx];
    if (!prop) return;
    const val = String(inp.value || '').trim();
    if (val || isEditMode) byKey.set(prop.key, val);
  });

  const activities = (window.pmgActivities && window.pmgActivities.length > 0)
    ? window.pmgActivities
    : (window.pmgTempSubprocesses || []);

  const isEdit = draft.mode === 'edit';
  let fixed = 0;
  activities.forEach((act, idx) => {
    const key = act.uniqueId || act.id || `idx_${idx}`;
    if (!byKey.has(key)) return;
    if (!(act.type || '').toLowerCase().includes('user')) return;
    if (!isEdit && (act.userGroup || '').trim()) return;
    const next = byKey.get(key);
    if ((act.userGroup || '').trim() === next) return;
    act.userGroup = next;
    act.userGroupWarning = !next;
    fixed++;
  });

  if (window.renderPmgStep2ManualTable) window.renderPmgStep2ManualTable();
  if (window.renderPmgStep3ManualTable) window.renderPmgStep3ManualTable();
  if (window.renderPmgMatrix) window.renderPmgMatrix();
  if (window.renderAllPmgStepKpis) window.renderAllPmgStepKpis();
  if (window.savePmgStateToLocalStorage) window.savePmgStateToLocalStorage();

  const containerId = draft.containerId || 'pmgGovernanceAuditContainer';
  window.cancelPmgUserGroupAutoFix();
  if (window.renderPmgGovernanceAudit) window.renderPmgGovernanceAudit(containerId);

  const msg = isEdit
    ? `✅ ${fixed} groupe(s) candidat(s) mis à jour.`
    : `✅ ${fixed} groupe(s) candidat(s) validé(s) et assigné(s) aux User Tasks.`;
  if (typeof window.appAlert === 'function') window.appAlert(msg, { type: 'success' });
  else alert(msg);
};

window.autoHarmonizePmgModes = function() {
  const activities = window.pmgActivities.length > 0 ? window.pmgActivities : (window.pmgTempSubprocesses || []);
  let fixed = 0;
  activities.forEach(act => {
    const isSub = (act.type || '').toLowerCase().includes('sous-processus') || (act.type || '').toLowerCase().includes('call');
    const isUser = (act.type || '').toLowerCase().includes('user');
    if (isSub) act.realizationMode = 'Call Activity';
    else if (isUser) act.realizationMode = 'Manuelle';
    else act.realizationMode = 'Automatique';
    fixed++;
  });
  if (window.renderPmgStep4ManualTable) window.renderPmgStep4ManualTable();
  if (window.renderPmgMatrix) window.renderPmgMatrix();
  if (window.renderAllPmgStepKpis) window.renderAllPmgStepKpis();
  window.savePmgStateToLocalStorage();
  alert(`🪄 ${fixed} mode(s) de réalisation harmonisé(s) selon le type BPMN.`);
};

// =========================================================================
// FEATURE 3: MATRICE RACI DYNAMIQUE & ANALYSE DES HAND-OFFS
// =========================================================================

window.renderPmgRaciMatrix = function(containerId = 'pmgRaciContainer') {
  const container = document.getElementById(containerId);
  if (!container) return;

  const activities = window.pmgActivities.length > 0 ? window.pmgActivities : (window.pmgTempSubprocesses || []);
  if (activities.length === 0) {
    container.innerHTML = '<div style="padding:20px; text-align:center; color:var(--text-tertiary);">Chargez des processus BPMN pour générer la Matrice RACI.</div>';
    return;
  }

  // 1. Identify all unique roles / entities (Columns)
  const entitySet = new Set();
  activities.forEach(a => {
    if (a.entity && a.entity.trim().length > 0 && a.entity !== 'Non défini') entitySet.add(a.entity);
  });
  const entities = Array.from(entitySet);
  if (entities.length === 0) entities.push('Direction Métier');

  // Process Owner (Accountable default)
  const owner = window.pmgProcessDetails?.owner || 'Direction Métier (Process Owner)';
  if (!entities.includes(owner) && owner !== 'Non défini') {
    entities.unshift(owner);
  }

  // 2. Compute Hand-offs (Transitions between different entities)
  let handOffCount = 0;
  const handOffPairs = [];
  for (let i = 0; i < activities.length - 1; i++) {
    const curEnt = activities[i].entity || 'Non défini';
    const nextEnt = activities[i + 1].entity || 'Non défini';
    if (curEnt !== nextEnt && curEnt !== 'Non défini' && nextEnt !== 'Non défini') {
      handOffCount++;
      handOffPairs.push(`${curEnt} ➔ ${nextEnt}`);
    }
  }

  // 3. Build RACI Mapping
  // Producer map: varName -> entity that produces it
  const varProducerMap = new Map();
  activities.forEach(a => {
    (a.outputs || []).forEach(outVar => {
      const v = getVarName(outVar);
      if (v && a.entity) varProducerMap.set(v, a.entity);
    });
  });

  // Table headers
  let headersHtml = `<th style="padding:8px; min-width:180px; text-align:left;">Activité / Tâche BPMN</th>`;
  entities.forEach(ent => {
    headersHtml += `<th style="padding:8px; min-width:120px; text-align:center;">${escHtml(ent)}</th>`;
  });

  // Table rows
  let rowsHtml = '';
  activities.forEach((act, idx) => {
    const isSub = (act.type || '').toLowerCase().includes('sous-processus') || (act.type || '').toLowerCase().includes('call');
    const actEntity = act.entity || 'Non défini';

    let cellsHtml = '';
    entities.forEach(ent => {
      const raciRoles = [];

      // R (Responsible): The entity executing this activity
      if (ent === actEntity) {
        raciRoles.push('<span class="pmg-raci-tag pmg-raci-tag-r" title="Responsible (Réalise la tâche)">R</span>');
      }

      // A (Accountable): Process Owner or Lane Owner
      if (ent === owner || (entities.length === 1 && ent === actEntity)) {
        raciRoles.push('<span class="pmg-raci-tag pmg-raci-tag-a" title="Accountable (Rend des comptes)">A</span>');
      }

      // C (Consulted): Entity that provided input variables
      const inputs = act.inputs || [];
      const isConsulted = inputs.some(inVar => {
        const prodEnt = varProducerMap.get(getVarName(inVar));
        return prodEnt === ent && ent !== actEntity;
      });
      if (isConsulted) {
        raciRoles.push('<span class="pmg-raci-tag pmg-raci-tag-c" title="Consulted (Fournit les données en entrée)">C</span>');
      }

      // I (Informed): Entity that consumes outputs of this activity in downstream tasks
      const outputs = act.outputs || [];
      const isInformed = activities.slice(idx + 1).some(downAct => {
        if (downAct.entity === ent && ent !== actEntity) {
          return (downAct.inputs || []).some(inVar => outputs.some(outVar => getVarName(outVar) === getVarName(inVar)));
        }
        return false;
      });
      if (isInformed) {
        raciRoles.push('<span class="pmg-raci-tag pmg-raci-tag-i" title="Informed (Consomme les résultats produits)">I</span>');
      }

      cellsHtml += `<td style="padding:6px; text-align:center;">${raciRoles.length > 0 ? raciRoles.join('') : '<span style="color:#cbd5e1;">—</span>'}</td>`;
    });

    const indent = (act.level && act.level > 1) ? (act.level - 1) * 12 : 0;

    rowsHtml += `
      <tr style="border-bottom: 1px solid var(--border-color);">
        <td style="padding:8px 8px 8px ${indent + 8}px;">
          <div style="font-weight:600; color:var(--text-primary);">${escHtml(act.name)}</div>
          <span style="font-size:10.5px; color:var(--text-tertiary);">${escHtml(act.typeLabel || act.type)} (${escHtml(act.id)})</span>
        </td>
        ${cellsHtml}
      </tr>
    `;
  });

  html = `
    <!-- Carte KPI RACI & Hand-offs -->
    <div class="chart-card" style="padding:18px; margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <div>
          <h4 style="margin:0 0 4px; font-size:15px; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
            👥 Matrice des Responsabilités RACI &amp; Analyse des Passations (Hand-Offs)
          </h4>
          <div style="font-size:12px; color:var(--text-secondary);">
            Générée automatiquement par croisement des Entités BPMN et du lignage des flux de données I/O.
          </div>
        </div>
        <div style="display:flex; gap:12px; align-items:center;">
          <div style="background:var(--bg-hover); padding:6px 12px; border-radius:6px; border:1px solid var(--border-color); font-size:12px; display:flex; align-items:center; gap:6px;">
            🔀 Passations Inter-Équipes : <strong style="color:${handOffCount > 5 ? 'var(--warn)' : 'var(--ok)'};">${handOffCount} Hand-offs</strong>
          </div>
        </div>
      </div>

      <!-- Légende RACI -->
      <div style="display:flex; gap:14px; margin-top:12px; flex-wrap:wrap; font-size:11.5px; padding-top:10px; border-top:1px solid var(--border-color);">
        <div style="display:flex; align-items:center; gap:6px;"><span class="pmg-raci-tag pmg-raci-tag-r">R</span> <strong>Responsible</strong> (Réalisateur direct)</div>
        <div style="display:flex; align-items:center; gap:6px;"><span class="pmg-raci-tag pmg-raci-tag-a">A</span> <strong>Accountable</strong> (Responsable / Décideur)</div>
        <div style="display:flex; align-items:center; gap:6px;"><span class="pmg-raci-tag pmg-raci-tag-c">C</span> <strong>Consulted</strong> (Fournisseur de données en amont)</div>
        <div style="display:flex; align-items:center; gap:6px;"><span class="pmg-raci-tag pmg-raci-tag-i">I</span> <strong>Informed</strong> (Destinataire / Consommateur aval)</div>
      </div>
    </div>

    <!-- Tableau RACI -->
    <div class="tbl-wrap" style="max-height:480px; overflow-y:auto; border:1px solid var(--border-color); border-radius:var(--border-radius-md);">
      <table style="width:100%; font-size:12px;">
        <thead>
          <tr style="background:#002060; color:#ffffff;">
            ${headersHtml}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;

  container.innerHTML = html;
};

// =========================================================================
// FEATURE 4: MATRICE CROISÉE FLUX DE DONNÉES (I/O CROSS-TABLE)
// =========================================================================

window.pmgIoCrossState = window.pmgIoCrossState || {
  search: '',
  statusFilter: 'all',
  processFilter: 'all', // id du processus parent (projet racine)
  fileFilter: 'all',    // nom de fichier BPMN du projet sélectionné
  viewMode: 'lineage', // 'lineage' or 'matrix'
  page: 1,
  pageSize: 25
};
if (typeof window.pmgIoCrossState.fileFilter === 'undefined') {
  window.pmgIoCrossState.fileFilter = 'all';
}

window.renderPmgIoCrossMatrix = function(containerId = 'pmgIoCrossContainer') {
  let container = document.getElementById(containerId);
  if (!container) container = document.getElementById('pmgIoCrossContainer');
  if (!container) return;

  const activities = (window.pmgActivities && window.pmgActivities.length > 0)
    ? window.pmgActivities
    : (window.pmgTempSubprocesses || []);

  if (activities.length === 0) {
    container.innerHTML = '<div style="padding:40px; text-align:center; color:var(--text-tertiary);"><span style="font-size:32px;">🔄</span><br><br><strong>Aucune activité BPMN chargée</strong><br>Importez un ou plusieurs diagrammes BPMN pour explorer les flux I/O et la traçabilité des données.</div>';
    return;
  }

  function getCleanVar(str) {
    if (!str) return '';
    let s = String(str).trim();
    if (s.startsWith('=')) s = s.substring(1).trim();
    const idx = s.indexOf('(');
    if (idx !== -1) s = s.substring(0, idx).trim();
    if (s.includes('=')) s = s.split('=')[0].trim();
    if (s.includes(':')) s = s.split(':')[0].trim();
    s = s.replace(/^[="'\[]+|[="'\]]+$/g, '').trim();
    return s;
  }

  // 1. Processus parents = racines des projets téléchargés uniquement
  const batch = window.pmgBatchResult || {};
  const parentProjects = (Array.isArray(batch.projectSummaries) && batch.projectSummaries.length)
    ? batch.projectSummaries.slice()
    : ((batch.rootProcesses || []).map((r) => ({
        id: r.id,
        name: r.name || r.id,
        fileName: r.fileName || ''
      })));
  parentProjects.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'fr'));

  const stateEarly = window.pmgIoCrossState;
  // Fichiers BPMN du projet sélectionné (ou tous si « all »)
  const bpmnFileEntries = (() => {
    const selectedId = stateEarly.processFilter;
    if (selectedId && selectedId !== 'all' && typeof window.pmgCamundaGetProjectFileEntries === 'function') {
      return window.pmgCamundaGetProjectFileEntries(selectedId)
        .map((x) => (x && x.entry ? (x.entry.fileName || x.entry.name || '') : ''))
        .filter(Boolean);
    }
    const names = new Set();
    parentProjects.forEach((p) => {
      if (typeof window.pmgCamundaGetProjectFileEntries === 'function') {
        window.pmgCamundaGetProjectFileEntries(p.id).forEach((x) => {
          const fn = x && x.entry ? (x.entry.fileName || x.entry.name || '') : '';
          if (fn) names.add(fn);
        });
      } else if (p.fileName) {
        names.add(p.fileName);
      }
    });
    if (!names.size) {
      activities.forEach((a) => { if (a.fileName) names.add(a.fileName); });
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'fr'));
  })();
  if (stateEarly.fileFilter !== 'all' && !bpmnFileEntries.includes(stateEarly.fileFilter)) {
    stateEarly.fileFilter = 'all';
  }

  // 2. Map all variables with their producers, consumers, and metadata
  const varMap = new Map();

  activities.forEach(act => {
    const parentProc = act.parentProcessName || act.rootParentName || 'Processus Principal';
    const rootParent = act.rootParentName || parentProc;
    const rootParentId = act.rootParentId || '';
    const fileName = act.fileName || '';
    const entity = act.entity || 'Non défini';

    (act.inputs || []).forEach(inVar => {
      const v = getCleanVar(inVar);
      if (!v) return;
      if (!varMap.has(v)) {
        varMap.set(v, {
          name: v,
          producers: [],
          consumers: [],
          producerProcs: new Set(),
          consumerProcs: new Set(),
          producerRootIds: new Set(),
          consumerRootIds: new Set(),
          producerFiles: new Set(),
          consumerFiles: new Set(),
          producerEntities: new Set(),
          consumerEntities: new Set()
        });
      }
      const item = varMap.get(v);
      item.consumers.push({
        actName: act.name, actId: act.id, process: parentProc,
        rootParent, rootParentId, fileName, entity, type: act.type
      });
      item.consumerProcs.add(parentProc);
      if (rootParentId) item.consumerRootIds.add(rootParentId);
      if (fileName) item.consumerFiles.add(fileName);
      item.consumerEntities.add(entity);
    });

    (act.outputs || []).forEach(outVar => {
      const v = getCleanVar(outVar);
      if (!v) return;
      if (!varMap.has(v)) {
        varMap.set(v, {
          name: v,
          producers: [],
          consumers: [],
          producerProcs: new Set(),
          consumerProcs: new Set(),
          producerRootIds: new Set(),
          consumerRootIds: new Set(),
          producerFiles: new Set(),
          consumerFiles: new Set(),
          producerEntities: new Set(),
          consumerEntities: new Set()
        });
      }
      const item = varMap.get(v);
      item.producers.push({
        actName: act.name, actId: act.id, process: parentProc,
        rootParent, rootParentId, fileName, entity, type: act.type
      });
      item.producerProcs.add(parentProc);
      if (rootParentId) item.producerRootIds.add(rootParentId);
      if (fileName) item.producerFiles.add(fileName);
      item.producerEntities.add(entity);
    });
  });

  const allVarsList = Array.from(varMap.values()).map(item => {
    let status = 'complete';
    let statusLabel = 'Complet (Produit & Consommé)';
    let statusBadge = '<span style="background:rgba(16,185,129,0.12); color:#10b981; border:1px solid rgba(16,185,129,0.3); padding:3px 8px; border-radius:12px; font-size:11px; font-weight:700;">✅ Flux Valide</span>';

    const isInterProcess = item.producerProcs.size > 0 && item.consumerProcs.size > 0 &&
      (Array.from(item.producerProcs).some(p => !item.consumerProcs.has(p)) || item.producerProcs.size > 1 || item.consumerProcs.size > 1);

    if (item.producers.length === 0 && item.consumers.length > 0) {
      status = 'no_producer';
      statusLabel = 'Entrée Initiale (Sans producteur amont)';
      statusBadge = '<span style="background:rgba(59,130,246,0.12); color:#2563eb; border:1px solid rgba(59,130,246,0.3); padding:3px 8px; border-radius:12px; font-size:11px; font-weight:700;">📥 Entrée Initiale</span>';
    } else if (item.producers.length > 0 && item.consumers.length === 0) {
      status = 'dead_output';
      statusLabel = 'Sortie Finale / Non relue';
      statusBadge = '<span style="background:rgba(245,158,11,0.12); color:#d97706; border:1px solid rgba(245,158,11,0.3); padding:3px 8px; border-radius:12px; font-size:11px; font-weight:700;">⚠️ Sortie Non Consommée</span>';
    } else if (isInterProcess) {
      status = 'inter_process';
      statusLabel = 'Flux Inter-Processus';
      statusBadge = '<span title="Variable produite dans un processus et consommée dans un autre (ou dans plusieurs processus). Elle traverse les frontières entre BPMN / Call Activities." style="background:rgba(139,92,246,0.12); color:#7c3aed; border:1px solid rgba(139,92,246,0.3); padding:3px 8px; border-radius:12px; font-size:11px; font-weight:700; cursor:help;">🔄 Inter-Processus</span>';
    }

    return {
      ...item,
      status,
      statusLabel,
      statusBadge,
      isInterProcess
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  // Global KPIs
  const totalVars = allVarsList.length;
  const noProducerCount = allVarsList.filter(v => v.status === 'no_producer').length;
  const deadOutputCount = allVarsList.filter(v => v.status === 'dead_output').length;
  const completeCount = allVarsList.filter(v => v.status === 'complete').length;
  const interProcessCount = allVarsList.filter(v => v.isInterProcess).length;

  // Apply filters
  const state = window.pmgIoCrossState;
  const searchLower = (state.search || '').toLowerCase().trim();

  const filteredVars = allVarsList.filter(v => {
    if (searchLower) {
      const matchName = v.name.toLowerCase().includes(searchLower);
      const matchProd = v.producers.some(p => p.actName.toLowerCase().includes(searchLower) || p.process.toLowerCase().includes(searchLower));
      const matchCons = v.consumers.some(c => c.actName.toLowerCase().includes(searchLower) || c.process.toLowerCase().includes(searchLower));
      if (!matchName && !matchProd && !matchCons) return false;
    }

    if (state.statusFilter !== 'all') {
      if (state.statusFilter === 'inter_process') {
        if (!v.isInterProcess) return false;
      } else if (v.status !== state.statusFilter) {
        return false;
      }
    }

    if (state.processFilter !== 'all') {
      const inProds = v.producerRootIds && v.producerRootIds.has(state.processFilter);
      const inCons = v.consumerRootIds && v.consumerRootIds.has(state.processFilter);
      // Fallback legacy : match par nom de processus parent
      const selectedProj = parentProjects.find((p) => p.id === state.processFilter);
      const selectedName = selectedProj ? (selectedProj.name || '') : '';
      const inProdsName = selectedName && Array.from(v.producerProcs || []).includes(selectedName);
      const inConsName = selectedName && Array.from(v.consumerProcs || []).includes(selectedName);
      if (!inProds && !inCons && !inProdsName && !inConsName) return false;
    }

    if (state.fileFilter && state.fileFilter !== 'all') {
      const inProdFile = v.producerFiles && v.producerFiles.has(state.fileFilter);
      const inConsFile = v.consumerFiles && v.consumerFiles.has(state.fileFilter);
      if (!inProdFile && !inConsFile) return false;
    }

    return true;
  });

  // Event handlers
  window.onPmgIoCrossSearch = function(val) {
    window.pmgIoCrossState.search = val;
    window.pmgIoCrossState.page = 1;
    window.renderPmgIoCrossMatrix(containerId);
  };

  window.setPmgIoCrossFilter = function(key, val) {
    window.pmgIoCrossState[key] = val;
    if (key === 'processFilter') {
      window.pmgIoCrossState.fileFilter = 'all';
    }
    window.pmgIoCrossState.page = 1;
    window.renderPmgIoCrossMatrix(containerId);
  };

  window.setPmgIoCrossViewMode = function(mode) {
    window.pmgIoCrossState.viewMode = mode;
    window.renderPmgIoCrossMatrix(containerId);
  };

  window.exportPmgIoCrossCSV = function() {
    let csv = "\uFEFFVariable;Statut Lignage;Nb Producteurs;Producteurs (Activité [Processus]);Nb Consommateurs;Consommateurs (Activité [Processus]);Flux Inter-Processus\r\n";
    filteredVars.forEach(v => {
      const prodsStr = v.producers.map(p => `${p.actName} [${p.process}]`).join(' | ');
      const consStr = v.consumers.map(c => `${c.actName} [${c.process}]`).join(' | ');
      csv += `"${v.name}";"${v.statusLabel}";"${v.producers.length}";"${prodsStr}";"${v.consumers.length}";"${consStr}";"${v.isInterProcess ? 'OUI' : 'NON'}"\r\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `pmg_flux_io_lignage_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Pagination for Lineage View
  const page = state.page || 1;
  const pageSize = state.pageSize || 25;
  const totalPages = Math.ceil(filteredVars.length / pageSize) || 1;
  const pagedVars = filteredVars.slice((page - 1) * pageSize, page * pageSize);

  // 3. Render HTML Sub-sections
  let contentHtml = '';

  if (state.viewMode === 'lineage') {
    // -------------------------------------------------------------
    // MODE 1 : VUE TRAÇABILITÉ & DICTIONNAIRE LIGNAGE (ULTRA CLAIR)
    // -------------------------------------------------------------
    if (filteredVars.length === 0) {
      contentHtml = `
        <div style="padding:40px; text-align:center; color:var(--text-tertiary); background:var(--bg-card); border-radius:8px; border:1px solid var(--border-color);">
          <div style="font-size:28px; margin-bottom:8px;">🔍</div>
          <strong>Aucune variable ne correspond aux critères de filtre.</strong>
          <p style="margin:4px 0 0; font-size:12px;">Essayez de réinitialiser la recherche ou de changer les filtres de statut.</p>
        </div>
      `;
    } else {
      let rows = '';
      pagedVars.forEach((v, vIdx) => {
        const rowBg = vIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-hover)';

        // Format Producers chips
        let prodChips = '';
        if (v.producers.length === 0) {
          prodChips = '<span style="color:var(--text-tertiary); font-style:italic; font-size:11px;">Aucun producteur (Variable d\'entrée système ou utilisateur)</span>';
        } else {
          prodChips = v.producers.map(p => `
            <div style="background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.25); border-radius:6px; padding:4px 8px; margin-bottom:4px; font-size:11px; display:inline-block; margin-right:4px;">
              <strong style="color:var(--text-primary);">${escHtml(p.actName)}</strong>
              <div style="color:#009cd7; font-size:10px; margin-top:2px;">🏛️ ${escHtml(p.process)} ${p.entity !== 'Non défini' ? '&bull; 👤 ' + escHtml(p.entity) : ''}</div>
            </div>
          `).join('');
        }

        // Format Consumers chips
        let consChips = '';
        if (v.consumers.length === 0) {
          consChips = '<span style="color:var(--warn); font-style:italic; font-size:11px;">Aucun consommateur direct dans ce lot de processus</span>';
        } else {
          consChips = v.consumers.map(c => `
            <div style="background:rgba(59,130,246,0.08); border:1px solid rgba(59,130,246,0.25); border-radius:6px; padding:4px 8px; margin-bottom:4px; font-size:11px; display:inline-block; margin-right:4px;">
              <strong style="color:var(--text-primary);">${escHtml(c.actName)}</strong>
              <div style="color:#009cd7; font-size:10px; margin-top:2px;">🏛️ ${escHtml(c.process)} ${c.entity !== 'Non défini' ? '&bull; 👤 ' + escHtml(c.entity) : ''}</div>
            </div>
          `).join('');
        }

        // Flow diagram snippet
        const flowId = `pmgFlowSnippet_${vIdx}`;

        rows += `
          <tr style="background:${rowBg}; border-bottom:1px solid var(--border-color); vertical-align:top;">
            <td style="padding:10px 12px; font-family:var(--font-mono, monospace); font-weight:700; color:var(--text-primary); font-size:12px; width:220px; word-break:break-all;">
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="color:#009cd7;">📦</span>
                <span>${escHtml(v.name)}</span>
              </div>
            </td>
            <td style="padding:10px 8px; width:170px; text-align:center;">
              ${v.statusBadge}
            </td>
            <td style="padding:10px 12px; width:35%;">
              <div style="display:flex; align-items:center; gap:6px; margin-bottom:4px;">
                <span style="font-size:10px; font-weight:700; color:#10b981; background:rgba(16,185,129,0.15); padding:1px 6px; border-radius:4px;">SORTIE / ÉCRITURE (${v.producers.length})</span>
              </div>
              <div>${prodChips}</div>
            </td>
            <td style="padding:10px 12px; width:35%;">
              <div style="display:flex; align-items:center; gap:6px; margin-bottom:4px;">
                <span style="font-size:10px; font-weight:700; color:#3b82f6; background:rgba(59,130,246,0.15); padding:1px 6px; border-radius:4px;">ENTRÉE / LECTURE (${v.consumers.length})</span>
              </div>
              <div>${consChips}</div>
            </td>
          </tr>
        `;
      });

      contentHtml = `
        <div style="border:1px solid var(--border-color); border-radius:var(--border-radius-md); overflow:hidden; background:var(--bg-card); box-shadow:0 2px 8px rgba(0,0,0,0.04);">
          <div style="overflow-x:auto;">
            <table style="width:100%; font-size:12px; border-collapse:collapse;">
              <thead>
                <tr style="background:#002060; color:#fff;">
                  <th style="padding:10px 12px; text-align:left; font-size:11.5px;">Variable BPMN</th>
                  <th style="padding:10px 8px; text-align:center; font-size:11.5px;">Diagnostic Lignage</th>
                  <th style="padding:10px 12px; text-align:left; font-size:11.5px;">Activités Productrices (Écritures / Outputs)</th>
                  <th style="padding:10px 12px; text-align:left; font-size:11.5px;">Activités Consommatrices (Lectures / Inputs &amp; FEEL)</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
              </tbody>
            </table>
          </div>

          <!-- Pagination Bar -->
          <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 16px; background:var(--bg-card); border-top:1px solid var(--border-color); font-size:12px;">
            <div style="color:var(--text-secondary);">
              Affichage de <strong>${(page - 1) * pageSize + 1}</strong> à <strong>${Math.min(page * pageSize, filteredVars.length)}</strong> sur <strong>${filteredVars.length}</strong> variables
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              <button class="btn-ghost" style="padding:3px 8px; font-size:11px;" ${page <= 1 ? 'disabled' : ''} onclick="window.pmgIoCrossState.page--; window.renderPmgIoCrossMatrix('${containerId}');">
                &larr; Précédent
              </button>
              <span style="font-weight:700; color:var(--text-primary); padding:0 4px;">Page ${page} / ${totalPages}</span>
              <button class="btn-ghost" style="padding:3px 8px; font-size:11px;" ${page >= totalPages ? 'disabled' : ''} onclick="window.pmgIoCrossState.page++; window.renderPmgIoCrossMatrix('${containerId}');">
                Suivant &rarr;
              </button>
            </div>
          </div>
        </div>
      `;
    }
  } else {
    // -------------------------------------------------------------
    // MODE 2 : VUE MATRICE 2D AVEC SCROLLING ET COLONNES LISIBLES
    // -------------------------------------------------------------
    // Limit to max 30 variables at a time in 2D grid to keep it ultra-readable and performant
    const matrixVars = filteredVars.slice(0, 30);
    const hasMore = filteredVars.length > 30;

    let headersHtml = '<th style="padding:10px 12px; min-width:240px; max-width:280px; text-align:left; position:sticky; left:0; top:0; background:#002060; color:#fff; z-index:10; border-right:2px solid #001233;">Activité BPMN</th>';
    matrixVars.forEach(v => {
      headersHtml += `
        <th style="padding:8px 10px; min-width:150px; max-width:180px; text-align:center; position:sticky; top:0; background:#002060; color:#fff; font-family:var(--font-mono, monospace); font-size:11px; z-index:5; border-left:1px solid rgba(255,255,255,0.15); word-break:break-word;">
          <div style="font-weight:700; color:#fff;">${escHtml(v.name)}</div>
          <div style="font-size:9.5px; opacity:0.8; font-weight:normal; margin-top:2px;">${v.producers.length} prod / ${v.consumers.length} cons</div>
        </th>
      `;
    });

    let matrixRowsHtml = '';
    activities.forEach((act, actIdx) => {
      const inSet = new Set((act.inputs || []).map(getCleanVar));
      const outSet = new Set((act.outputs || []).map(getCleanVar));
      const parentProc = act.parentProcessName || act.rootParentName || 'Processus';

      // Check if activity is related to any of the displayed matrixVars
      const isRelevant = matrixVars.some(v => inSet.has(v.name) || outSet.has(v.name));
      if (!isRelevant && matrixVars.length > 0 && state.search) return; // skip unrelated in search

      let cells = '';
      matrixVars.forEach(v => {
        const isIn = inSet.has(v.name);
        const isOut = outSet.has(v.name);

        if (isIn && isOut) {
          cells += '<td style="padding:6px; text-align:center; background:rgba(99,102,241,0.08); border-left:1px solid var(--border-color);"><span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:10px; background:#6366f1; color:#fff;" title="Transformateur (Reçoit et Produit)">🟣 E/S</span></td>';
        } else if (isOut) {
          cells += '<td style="padding:6px; text-align:center; background:rgba(16,185,129,0.08); border-left:1px solid var(--border-color);"><span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:10px; background:#10b981; color:#fff;" title="Producteur (Sortie)">🟢 Sortie</span></td>';
        } else if (isIn) {
          cells += '<td style="padding:6px; text-align:center; background:rgba(59,130,246,0.08); border-left:1px solid var(--border-color);"><span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:10px; background:#3b82f6; color:#fff;" title="Consommateur (Entrée)">🔵 Entrée</span></td>';
        } else {
          cells += '<td style="padding:6px; text-align:center; color:var(--text-tertiary); opacity:0.3; border-left:1px solid var(--border-color);">&mdash;</td>';
        }
      });

      matrixRowsHtml += `
        <tr style="border-bottom:1px solid var(--border-color);">
          <td style="padding:8px 12px; position:sticky; left:0; background:var(--bg-card); font-weight:600; z-index:2; border-right:2px solid var(--border-color); min-width:240px; max-width:280px;">
            <div style="font-size:11.5px; color:var(--text-primary); font-weight:700;">${escHtml(act.name)}</div>
            <div style="font-size:10px; color:var(--text-tertiary); margin-top:2px;">
              🏛️ <strong style="color:#009cd7;">${escHtml(parentProc)}</strong> &bull; ${escHtml(act.entity || '')}
            </div>
          </td>
          ${cells}
        </tr>
      `;
    });

    contentHtml = `
      <div style="border:1px solid var(--border-color); border-radius:var(--border-radius-md); overflow:hidden; background:var(--bg-card);">
        ${hasMore ? `
          <div style="background:#FEF3C7; color:#92400E; padding:8px 12px; font-size:11.5px; font-weight:600; border-bottom:1px solid #FDE68A; display:flex; align-items:center; justify-content:space-between;">
            <span>ℹ️ Affichage des 30 premières variables sur ${filteredVars.length}. Utilisez le filtre de recherche ci-dessus pour cibler des variables spécifiques.</span>
            <button class="btn-ghost" style="padding:2px 8px; font-size:11px; background:#fff;" onclick="window.setPmgIoCrossViewMode('lineage')">Basculer en Vue Lignage Complète</button>
          </div>
        ` : ''}
        <div style="max-height:560px; overflow:auto;">
          <table style="width:max-content; min-width:100%; font-size:11.5px; border-collapse:separate; border-spacing:0;">
            <thead>
              <tr>${headersHtml}</tr>
            </thead>
            <tbody>
              ${matrixRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // 4. Overall Layout Construction
  const html = `
    <!-- KPI Header Banner -->
    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--border-radius-md); padding:16px 20px; margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:16px;">
        <div>
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="width:36px; height:36px; border-radius:8px; background:rgba(0,156,215,0.12); display:flex; align-items:center; justify-content:center; font-size:18px; color:var(--brand-primary);">
              🔄
            </div>
            <div>
              <h3 style="margin:0; font-size:16px; font-weight:700; color:var(--text-primary);">
                Traçabilité des Flux I/O &amp; Lignage des Variables
              </h3>
              <p style="margin:2px 0 0; font-size:12px; color:var(--text-secondary);">
                Cartographie complète des échanges de données entre activités et sous-processus BPMN.
              </p>
            </div>
          </div>
        </div>

        <!-- KPI Badges -->
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <div style="background:var(--bg-hover); padding:6px 12px; border-radius:8px; border:1px solid var(--border-color); text-align:center;">
            <div style="font-size:10px; text-transform:uppercase; color:var(--text-tertiary); font-weight:700;">Total Variables</div>
            <div style="font-size:16px; font-weight:800; color:var(--text-primary);">${totalVars}</div>
          </div>
          <div style="background:rgba(16,185,129,0.06); padding:6px 12px; border-radius:8px; border:1px solid rgba(16,185,129,0.25); text-align:center;">
            <div style="font-size:10px; text-transform:uppercase; color:#10b981; font-weight:700;">✅ Flux Valides</div>
            <div style="font-size:16px; font-weight:800; color:#10b981;">${completeCount}</div>
          </div>
          <div style="background:rgba(59,130,246,0.06); padding:6px 12px; border-radius:8px; border:1px solid rgba(59,130,246,0.25); text-align:center;">
            <div style="font-size:10px; text-transform:uppercase; color:#2563eb; font-weight:700;">📥 Entrées Initiales</div>
            <div style="font-size:16px; font-weight:800; color:#2563eb;">${noProducerCount}</div>
          </div>
          <div style="background:rgba(245,158,11,0.06); padding:6px 12px; border-radius:8px; border:1px solid rgba(245,158,11,0.25); text-align:center;">
            <div style="font-size:10px; text-transform:uppercase; color:#d97706; font-weight:700;">⚠️ Sorties Non Lues</div>
            <div style="font-size:16px; font-weight:800; color:#d97706;">${deadOutputCount}</div>
          </div>
          <div title="🔄 Inter-Processus : variable produite dans un processus et consommée dans un autre (ou dans plusieurs processus). Elle traverse les frontières entre BPMN / Call Activities."
            style="background:rgba(139,92,246,0.06); padding:6px 12px; border-radius:8px; border:1px solid rgba(139,92,246,0.25); text-align:center; cursor:help;">
            <div style="font-size:10px; text-transform:uppercase; color:#7c3aed; font-weight:700; display:flex; align-items:center; justify-content:center; gap:4px;">
              🔄 Inter-Processus
              <span aria-hidden="true" style="display:inline-flex; width:14px; height:14px; border-radius:50%; border:1px solid #7c3aed; color:#7c3aed; font-size:9px; font-weight:800; align-items:center; justify-content:center; line-height:1;">?</span>
            </div>
            <div style="font-size:16px; font-weight:800; color:#7c3aed;">${interProcessCount}</div>
          </div>
        </div>
      </div>

      <!-- Advanced Filter & Search Bar -->
      <div style="margin-top:16px; padding-top:14px; border-top:1px solid var(--border-color); display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
        <!-- Search -->
        <div style="position:relative; flex:1; min-width:220px;">
          <input type="text"
            class="srch"
            placeholder="🔍 Filtrer par nom de variable, activité, processus..."
            value="${escHtml(state.search)}"
            oninput="window.onPmgIoCrossSearch(this.value)"
            style="width:100%; height:36px; font-size:12px; padding-left:12px; border-radius:6px;">
        </div>

        <!-- Filter Statut -->
        <select class="srch"
          onchange="window.setPmgIoCrossFilter('statusFilter', this.value)"
          style="height:36px; font-size:12px; min-width:180px; border-radius:6px;">
          <option value="all" ${state.statusFilter === 'all' ? 'selected' : ''}>🎯 Tous les statuts (${totalVars})</option>
          <option value="complete" ${state.statusFilter === 'complete' ? 'selected' : ''}>✅ Flux Valides (${completeCount})</option>
          <option value="no_producer" ${state.statusFilter === 'no_producer' ? 'selected' : ''}>📥 Entrées Initiales (${noProducerCount})</option>
          <option value="dead_output" ${state.statusFilter === 'dead_output' ? 'selected' : ''}>⚠️ Sorties Non Relues (${deadOutputCount})</option>
          <option value="inter_process" ${state.statusFilter === 'inter_process' ? 'selected' : ''}>🔄 Inter-Processus (${interProcessCount})</option>
        </select>

        <!-- Processus Parent = racines des projets téléchargés uniquement -->
        <select class="srch"
          onchange="window.setPmgIoCrossFilter('processFilter', this.value)"
          title="Processus parents (racines) des projets importés"
          style="height:36px; font-size:12px; min-width:200px; border-radius:6px;">
          <option value="all" ${state.processFilter === 'all' ? 'selected' : ''}>🏛️ Tous les Processus Parent (${parentProjects.length})</option>
          ${parentProjects.map((p) => `<option value="${escHtml(p.id)}" ${state.processFilter === p.id ? 'selected' : ''}>${escHtml(p.name || p.id)}</option>`).join('')}
        </select>

        <!-- Fichiers BPMN du projet sélectionné -->
        <select class="srch"
          onchange="window.setPmgIoCrossFilter('fileFilter', this.value)"
          title="Fichiers BPMN du projet sélectionné"
          style="height:36px; font-size:12px; min-width:200px; border-radius:6px;">
          <option value="all" ${state.fileFilter === 'all' ? 'selected' : ''}>📄 Tous les fichiers BPMN (${bpmnFileEntries.length})</option>
          ${bpmnFileEntries.map((fn) => `<option value="${escHtml(fn)}" ${state.fileFilter === fn ? 'selected' : ''}>${escHtml(fn)}</option>`).join('')}
        </select>

        <!-- View Switcher (Lineage Cards vs 2D Matrix) -->
        <div style="display:flex; border:1px solid var(--border-color); border-radius:6px; overflow:hidden; height:36px;">
          <button style="padding:0 12px; font-size:11.5px; font-weight:700; border:none; cursor:pointer; background:${state.viewMode === 'lineage' ? 'var(--brand-primary)' : 'var(--bg-hover)'}; color:${state.viewMode === 'lineage' ? '#fff' : 'var(--text-primary)'};"
            onclick="window.setPmgIoCrossViewMode('lineage')">
            📋 Vue Dictionnaire &amp; Lignage
          </button>
          <button style="padding:0 12px; font-size:11.5px; font-weight:700; border:none; border-left:1px solid var(--border-color); cursor:pointer; background:${state.viewMode === 'matrix' ? 'var(--brand-primary)' : 'var(--bg-hover)'}; color:${state.viewMode === 'matrix' ? '#fff' : 'var(--text-primary)'};"
            onclick="window.setPmgIoCrossViewMode('matrix')">
            🎯 Matrice Croisée 2D
          </button>
        </div>

        <!-- Export CSV Button -->
        <button class="btn-ghost"
          style="height:36px; padding:0 12px; font-size:11.5px; font-weight:700; border-radius:6px;"
          onclick="window.exportPmgIoCrossCSV()">
          📥 Exporter Lignage CSV
        </button>
      </div>
    </div>

    <!-- Main Content Area -->
    ${contentHtml}
  `;

  container.innerHTML = html;
};


window.exportPmgMultiSheetExcel = function() {
  if (typeof XLSX === 'undefined') {
    window.exportPmgExcel();
    return;
  }

  const activities = window.pmgActivities.length > 0 ? window.pmgActivities : (window.pmgTempSubprocesses || []);
  if (activities.length === 0) {
    alert("La matrice PMG est vide.");
    return;
  }

  const processName = document.getElementById('pmgProcessNameStep')?.value || document.getElementById('pmgProcessName')?.value || 'Processus Principal';
  const processId = document.getElementById('pmgProcessIdStep')?.value || document.getElementById('pmgProcessId')?.value || 'process-principal';
  const owner = document.getElementById('pmgProcessOwnerStep')?.value || document.getElementById('pmgProcessOwner')?.value || 'Direction Métier';
  const exporter = document.getElementById('pmgExporterStep')?.value || document.getElementById('pmgExporter')?.value || 'Modélisateur PMG';
  const version = document.getElementById('pmgProcessVersionStep')?.value || document.getElementById('pmgProcessVersion')?.value || 'v1.0.0';

  const wb = XLSX.utils.book_new();

  // --- FEUILLE 1 : Synthèse Gouvernance ---
  const ws1Data = [
    ["BOUYGUES TELECOM - GOUVERNANCE DES PROCESSUS PMG"],
    ["Rapport Officiel de Cartographie & Conformité"],
    [],
    ["MÉTADONNÉES DU PROCESSUS", ""],
    ["Nom du Processus", processName],
    ["ID Technique (Process ID)", processId],
    ["Version", version],
    ["Propriétaire Métier (Owner)", owner],
    ["Modélisateur / Auteur", exporter],
    ["Date d'exportation", new Date().toLocaleDateString('fr-FR')],
    [],
    ["STATISTIQUES CLÉS", ""],
    ["Total Activités", activities.length],
    ["User Tasks (Tâches Humaines)", activities.filter(a => (a.type || '').toLowerCase().includes('user')).length],
    ["Services / Automatisations", activities.filter(a => (a.type || '').toLowerCase().includes('service')).length],
    ["Sous-processus / Call Activities", activities.filter(a => (a.type || '').toLowerCase().includes('call') || (a.type || '').toLowerCase().includes('sous')).length]
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(window.sanitizeAoA ? window.sanitizeAoA(ws1Data) : ws1Data);
  XLSX.utils.book_append_sheet(wb, ws1, "1_Synthese_Gouvernance");

  // --- FEUILLE 2 : Matrice PMG Officielle ---
  const ws2Data = [
    ["Activité / Call Activity", "ID Technique", "Type de Composant", "Entité Réalisatrice", "Groupe d'Utilisateurs", "Inputs (Entrées)", "Outputs (Sorties)", "Mode de Réalisation", "Applicable dans quel cas ?", "Commentaires / Documentation"]
  ];
  activities.forEach(act => {
    ws2Data.push([
      act.name,
      act.id,
      act.typeLabel || act.type,
      act.entity || 'Non défini',
      act.userGroup || '',
      (act.inputs || []).join(', '),
      (act.outputs || []).join(', '),
      act.realizationMode || 'Manuelle',
      act.applicableCase || '',
      act.comment || ''
    ]);
  });
  const ws2 = XLSX.utils.aoa_to_sheet(window.sanitizeAoA ? window.sanitizeAoA(ws2Data) : ws2Data);
  ws2['!autofilter'] = { ref: `A1:J${activities.length + 1}` };
  ws2['!cols'] = [{ wch: 35 }, { wch: 25 }, { wch: 20 }, { wch: 25 }, { wch: 25 }, { wch: 30 }, { wch: 30 }, { wch: 20 }, { wch: 25 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, ws2, "2_Matrice_PMG_Officielle");

  // --- FEUILLE 3 : Matrice RACI ---
  const entitySet = new Set(activities.map(a => a.entity).filter(Boolean));
  const entities = Array.from(entitySet);
  if (entities.length === 0) entities.push('Direction Métier');

  const ws3Header = ["Activité", "ID Technique", ...entities];
  const ws3Data = [ws3Header];

  activities.forEach(act => {
    const row = [act.name, act.id];
    entities.forEach(ent => {
      let role = "";
      if (ent === act.entity) role += "R ";
      if (ent === owner) role += "A ";
      row.push(role.trim() || "-");
    });
    ws3Data.push(row);
  });
  const ws3 = XLSX.utils.aoa_to_sheet(window.sanitizeAoA ? window.sanitizeAoA(ws3Data) : ws3Data);
  const lastColLetter = XLSX.utils.encode_col ? XLSX.utils.encode_col(ws3Header.length - 1) : 'Z';
  ws3['!autofilter'] = { ref: `A1:${lastColLetter}${activities.length + 1}` };
  XLSX.utils.book_append_sheet(wb, ws3, "3_Matrice_RACI");

  // --- FEUILLE 4 : Dictionnaire & Lignage I/O ---
  const varMap = new Map();
  activities.forEach(act => {
    (act.inputs || []).forEach(inVar => {
      const v = getVarName(inVar);
      if (!varMap.has(v)) varMap.set(v, { inTasks: [], outTasks: [] });
      varMap.get(v).inTasks.push(act.name);
    });
    (act.outputs || []).forEach(outVar => {
      const v = getVarName(outVar);
      if (!varMap.has(v)) varMap.set(v, { inTasks: [], outTasks: [] });
      varMap.get(v).outTasks.push(act.name);
    });
  });

  const ws4Data = [
    ["Nom de la Variable", "Producteurs (Écriture / Sorties)", "Consommateurs (Lecture / Entrées)", "Statut Lignage"]
  ];
  varMap.forEach((data, varName) => {
    let status = "Complet (Produit & Consommé)";
    if (data.outTasks.length === 0) status = "Entrée Initiale (Sans producteur amont)";
    else if (data.inTasks.length === 0) status = "Sortie Finale (Non consommée)";

    ws4Data.push([
      varName,
      data.outTasks.join(', ') || 'N/A',
      data.inTasks.join(', ') || 'N/A',
      status
    ]);
  });
  const ws4 = XLSX.utils.aoa_to_sheet(window.sanitizeAoA ? window.sanitizeAoA(ws4Data) : ws4Data);
  ws4['!autofilter'] = { ref: `A1:D${varMap.size + 1}` };
  ws4['!cols'] = [{ wch: 30 }, { wch: 40 }, { wch: 40 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, ws4, "4_Dictionnaire_Variables_IO");

  // Write and download .xlsx
  XLSX.writeFile(wb, `pmg_gouvernance_${processId || 'process'}.xlsx`);
};

// =========================================================================
// FEATURE 6: DIAGRAMMES & FLUX INTERACTIFS (INTERACTIVE FLOW & VISUALS)
// =========================================================================

window.pmgFlowActiveTab = window.pmgFlowActiveTab || 'treeflow';

window.renderPmgInteractiveFlow = function(containerId = 'pmgInteractiveFlowContainer') {
  const container = document.getElementById(containerId);
  if (!container) return;

  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  if (!activities || activities.length === 0) {
    container.innerHTML = '<div style="padding:30px; text-align:center; color:var(--text-tertiary); font-size:13px;">Chargez des fichiers BPMN pour visualiser les diagrammes de flux interactifs.</div>';
    return;
  }

  const activeTab = window.pmgFlowActiveTab || 'treeflow';

  const userTasksCount = activities.filter(a => (a.type || '').toLowerCase().includes('user')).length;
  const callActsCount = activities.filter(a => (a.type || '').toLowerCase().includes('call') || (a.type || '').toLowerCase().includes('sous')).length;
  const autoTasksCount = activities.filter(a => (a.type || '').toLowerCase().includes('service') || (a.type || '').toLowerCase().includes('script')).length;
  const maxLevel = activities.length > 0 ? Math.max(...activities.map(a => a.level || 1)) : 1;

  let tabContentHtml = '';
  if (activeTab === 'treeflow') {
    tabContentHtml = renderPmgTreeFlowContent(activities);
  } else if (activeTab === 'dataflow') {
    tabContentHtml = renderPmgDataFlowContent(activities);
  } else if (activeTab === 'journey') {
    tabContentHtml = renderPmgHumanJourneyContent(activities);
  }

  container.innerHTML = `
    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--border-radius-md); padding:18px; margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <div>
          <h4 style="margin:0 0 4px; font-size:16px; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
            🗺️ Visualisations &amp; Diagrammes de Flux Interactifs
          </h4>
          <div style="font-size:12px; color:var(--text-secondary);">
            Explorez la cartographie sous forme de flow-chart visuel, analysez les transferts de données inter-entités et suivez le parcours opérateur.
          </div>
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <div style="background:var(--bg-hover); padding:6px 12px; border-radius:6px; border:1px solid var(--border-color); font-size:12px;">
            Total Nœuds : <strong style="color:var(--brand-primary);">${activities.length}</strong>
          </div>
          <div style="background:var(--bg-hover); padding:6px 12px; border-radius:6px; border:1px solid var(--border-color); font-size:12px;">
            Profondeur : <strong>Niveau ${maxLevel}</strong>
          </div>
          <div style="background:var(--bg-hover); padding:6px 12px; border-radius:6px; border:1px solid var(--border-color); font-size:12px;">
            👤 Opérateurs : <strong style="color:#ea5b0c;">${userTasksCount}</strong>
          </div>
          <div style="background:var(--bg-hover); padding:6px 12px; border-radius:6px; border:1px solid var(--border-color); font-size:12px;">
            🤖 Automatisations : <strong style="color:var(--ok);">${autoTasksCount + callActsCount}</strong>
          </div>
        </div>
      </div>

      <!-- Onglets internes Flow -->
      <div style="display:flex; gap:8px; margin-top:16px; border-bottom:1px solid var(--border-color); padding-bottom:8px; flex-wrap:wrap;">
        <button class="btn-ghost" style="${activeTab === 'treeflow' ? 'background:rgba(0,156,215,0.15); color:var(--brand-primary); font-weight:700; border-color:var(--brand-primary);' : ''} padding:6px 14px; font-size:12px;" onclick="switchPmgFlowTab('treeflow')">
          🗺️ Flow Chart Hiérarchique
        </button>
        <button class="btn-ghost" style="${activeTab === 'dataflow' ? 'background:rgba(0,156,215,0.15); color:var(--brand-primary); font-weight:700; border-color:var(--brand-primary);' : ''} padding:6px 14px; font-size:12px;" onclick="switchPmgFlowTab('dataflow')">
          🔀 Flux de Données Inter-Entités
        </button>
        <button class="btn-ghost" style="${activeTab === 'journey' ? 'background:rgba(0,156,215,0.15); color:var(--brand-primary); font-weight:700; border-color:var(--brand-primary);' : ''} padding:6px 14px; font-size:12px;" onclick="switchPmgFlowTab('journey')">
          👤 Parcours Opérateur (User Tasks &amp; Formulaires)
        </button>
      </div>
    </div>

    <!-- Conteneur d'affichage de l'onglet actif -->
    <div id="pmgFlowTabContent">
      ${tabContentHtml}
    </div>
  `;
};

window.switchPmgFlowTab = function(tabKey) {
  window.pmgFlowActiveTab = tabKey;
  window.renderPmgInteractiveFlow('pmgInteractiveFlowContainer');
};

function renderPmgTreeFlowContent(activities) {
  // Group activities by level or parent
  const levelsMap = new Map();
  activities.forEach(act => {
    const lvl = act.level || 1;
    if (!levelsMap.has(lvl)) levelsMap.set(lvl, []);
    levelsMap.get(lvl).push(act);
  });

  const sortedLevels = Array.from(levelsMap.keys()).sort((a, b) => a - b);

  let levelsHtml = '';
  sortedLevels.forEach(lvl => {
    const lvlActs = levelsMap.get(lvl);
    const lvlColors = ['#3b82f6', '#06b6d4', '#f59e0b', '#8b5cf6', '#ec4899', '#ef4444', '#10b981'];
    const curColor = lvlColors[(lvl - 1) % lvlColors.length];

    let cardsHtml = '';
    lvlActs.forEach(act => {
      const typeKey = window.getPmgTypeKey(act.type || act.typeLabel);
      const meta = PMG_TYPE_META[typeKey] || { label: act.type || 'Task', icon: '📄', color: '#64748b' };
      const isSub = (act.type || '').toLowerCase().includes('call') || (act.type || '').toLowerCase().includes('sous');
      const safeId = act.id || '';

      cardsHtml += `
        <div class="pmg-flow-card" onclick="openPmgActivityInspector('${escAttr(safeId)}')" style="flex:1 1 280px; max-width:340px; background:var(--bg-card); border:1px solid var(--border-color); border-top:3px solid ${meta.color}; border-radius:8px; padding:12px; cursor:pointer; transition:all 0.2s ease; box-shadow:var(--shadow-sm); position:relative;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
            <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:10px; background:${meta.color}22; color:${meta.color}; border:1px solid ${meta.color}44;">
              ${meta.icon} ${meta.label}
            </span>
            <span style="font-size:10px; color:var(--text-tertiary); font-family:var(--font-mono, monospace);">
              ${escHtml(act.id)}
            </span>
          </div>
          <div style="font-weight:700; font-size:13px; color:var(--text-primary); margin-bottom:6px; line-height:1.3;">
            ${escHtml(act.name)}
          </div>
          ${act.entity ? `<div style="font-size:11px; color:var(--text-secondary); margin-bottom:6px; display:flex; align-items:center; gap:4px;">🏢 <span>${escHtml(act.entity)}</span></div>` : ''}
          ${act.userGroup ? `<div style="font-size:11px; color:#ea5b0c; font-weight:600; margin-bottom:6px; display:flex; align-items:center; gap:4px;">👥 <span>${escHtml(act.userGroup)}</span></div>` : ''}
          
          <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px dashed var(--border-color); padding-top:8px; margin-top:8px; font-size:10.5px; color:var(--text-tertiary);">
            <span>📥 Inputs : <strong>${(act.inputs || []).length}</strong></span>
            <span>📤 Outputs : <strong>${(act.outputs || []).length}</strong></span>
            <span style="color:var(--brand-primary); font-weight:600;">Détails ➔</span>
          </div>
        </div>
      `;
    });

    levelsHtml += `
      <div style="margin-bottom:20px; background:rgba(255,255,255,0.01); border:1px solid var(--border-color); border-radius:10px; padding:14px 16px;">
        <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
          <span style="background:${curColor}22; color:${curColor}; border:1px solid ${curColor}55; padding:3px 10px; border-radius:12px; font-size:12px; font-weight:700;">
            Niveau Hiérarchique ${lvl}
          </span>
          <span style="font-size:12px; color:var(--text-secondary);">
            (${lvlActs.length} activité${lvlActs.length > 1 ? 's' : ''})
          </span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:12px;">
          ${cardsHtml}
        </div>
      </div>
    `;
  });

  return `
    <div style="margin-bottom:12px; font-size:12px; color:var(--text-secondary); display:flex; justify-content:space-between; align-items:center;">
      <span>💡 Cliquez sur n'importe quel bloc d'activité pour inspecter ses variables I/O, règles et détails complets.</span>
    </div>
    <div style="display:flex; flex-direction:column; gap:4px;">
      ${levelsHtml}
    </div>
    <div id="pmgActivityInspectorModalContainer"></div>
  `;
}

function renderPmgDataFlowContent(activities) {
  // Compute entity-to-entity data exchanges
  const entityMap = new Map();
  activities.forEach(a => {
    const ent = a.entity || 'Direction Non Spécifiée';
    if (!entityMap.has(ent)) {
      entityMap.set(ent, { produced: new Set(), consumed: new Set(), activities: [] });
    }
    const data = entityMap.get(ent);
    data.activities.push(a.name);
    (a.outputs || []).forEach(v => { const n = getVarName(v); if (n) data.produced.add(n); });
    (a.inputs || []).forEach(v => { const n = getVarName(v); if (n) data.consumed.add(n); });
  });

  const entities = Array.from(entityMap.keys());

  let cardsHtml = '';
  entities.forEach(ent => {
    const d = entityMap.get(ent);
    const producedList = Array.from(d.produced);
    const consumedList = Array.from(d.consumed);

    cardsHtml += `
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:14px; margin-bottom:12px; box-shadow:var(--shadow-sm);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <div style="font-weight:700; font-size:14px; color:var(--brand-primary); display:flex; align-items:center; gap:6px;">
            🏢 ${escHtml(ent)}
          </div>
          <span style="font-size:11px; padding:2px 8px; border-radius:10px; background:var(--bg-hover); border:1px solid var(--border-color); color:var(--text-secondary);">
            ${d.activities.length} activité${d.activities.length > 1 ? 's' : ''}
          </span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <div style="background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.2); border-radius:6px; padding:10px;">
            <div style="font-size:11px; font-weight:700; color:var(--ok); margin-bottom:6px;">📤 Données Produites (${producedList.length}) :</div>
            <div style="font-size:11px; font-family:var(--font-mono, monospace); max-height:90px; overflow-y:auto;">
              ${producedList.length > 0 ? producedList.map(v => `<span style="display:inline-block; margin:2px; padding:2px 6px; border-radius:4px; background:rgba(16,185,129,0.15); color:var(--ok);">${escHtml(v)}</span>`).join('') : '<span style="color:#94a3b8;">Aucune donnée produite</span>'}
            </div>
          </div>
          <div style="background:rgba(59,130,246,0.06); border:1px solid rgba(59,130,246,0.2); border-radius:6px; padding:10px;">
            <div style="font-size:11px; font-weight:700; color:var(--brand-primary); margin-bottom:6px;">📥 Données Consommées (${consumedList.length}) :</div>
            <div style="font-size:11px; font-family:var(--font-mono, monospace); max-height:90px; overflow-y:auto;">
              ${consumedList.length > 0 ? consumedList.map(v => `<span style="display:inline-block; margin:2px; padding:2px 6px; border-radius:4px; background:rgba(59,130,246,0.15); color:var(--brand-primary);">${escHtml(v)}</span>`).join('') : '<span style="color:#94a3b8;">Aucune donnée requise</span>'}
            </div>
          </div>
        </div>
      </div>
    `;
  });

  return `
    <div style="margin-bottom:12px; font-size:12px; color:var(--text-secondary);">
      Traçabilité complète des données échangées entre chaque Entité du processus BPMN.
    </div>
    ${cardsHtml}
  `;
}

function renderPmgHumanJourneyContent(activities) {
  const humanTasks = activities.filter(a => {
    const t = (a.type || '').toLowerCase();
    return t.includes('user') || t.includes('manual');
  });

  if (humanTasks.length === 0) {
    return '<div style="padding:25px; text-align:center; color:var(--text-tertiary); font-size:12.5px;">Aucune tâche utilisateur humaine (User Task / Manual Task) n\'est présente dans la sélection active.</div>';
  }

  let stepsHtml = '';
  humanTasks.forEach((act, idx) => {
    const inputsList = (act.inputs || []).map(getVarName).filter(Boolean);
    const outputsList = (act.outputs || []).map(getVarName).filter(Boolean);

    stepsHtml += `
      <div style="display:flex; gap:14px; margin-bottom:14px; position:relative;">
        <div style="display:flex; flex-direction:column; align-items:center;">
          <div style="width:30px; height:30px; border-radius:50%; background:#ea5b0c; color:#ffffff; font-weight:700; font-size:12px; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
            ${idx + 1}
          </div>
          ${idx < humanTasks.length - 1 ? '<div style="width:2px; flex-grow:1; background:var(--border-color); margin-top:4px;"></div>' : ''}
        </div>
        <div style="flex-grow:1; background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:14px; box-shadow:var(--shadow-sm);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
            <div>
              <div style="font-weight:700; font-size:14px; color:var(--text-primary); margin-bottom:4px;">
                👤 ${escHtml(act.name)}
              </div>
              <div style="font-size:11px; color:var(--text-tertiary); font-family:var(--font-mono, monospace);">
                id: ${escHtml(act.id)} | Type: ${escHtml(act.typeLabel || act.type)}
              </div>
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              ${act.entity ? `<span style="font-size:11px; padding:2px 8px; border-radius:6px; background:rgba(0,156,215,0.1); color:#009cd7; border:1px solid rgba(0,156,215,0.25); font-weight:600;">🏢 ${escHtml(act.entity)}</span>` : ''}
              ${act.userGroup ? `<span style="font-size:11px; padding:2px 8px; border-radius:6px; background:rgba(234,91,12,0.1); color:#ea5b0c; border:1px solid rgba(234,91,12,0.25); font-weight:600;">👥 ${escHtml(act.userGroup)}</span>` : '<span style="font-size:11px; padding:2px 8px; border-radius:6px; background:rgba(239,68,68,0.1); color:#ef4444; border:1px solid rgba(239,68,68,0.25); font-weight:600;">⚠️ Sans groupe</span>'}
            </div>
          </div>

          <div style="margin-top:10px; display:grid; grid-template-columns:1fr 1fr; gap:10px; font-size:11.5px;">
            <div style="background:var(--bg-hover); padding:8px 10px; border-radius:6px;">
              <span style="font-weight:600; color:var(--text-secondary);">Champs requis à la saisie (Inputs) :</span>
              <div style="margin-top:4px; font-family:var(--font-mono, monospace); color:var(--text-primary);">
                ${inputsList.length > 0 ? inputsList.join(', ') : '<em>Aucun champ requis</em>'}
              </div>
            </div>
            <div style="background:var(--bg-hover); padding:8px 10px; border-radius:6px;">
              <span style="font-weight:600; color:var(--text-secondary);">Résultats validés (Outputs) :</span>
              <div style="margin-top:4px; font-family:var(--font-mono, monospace); color:var(--ok); font-weight:600;">
                ${outputsList.length > 0 ? outputsList.join(', ') : '<em>Aucune variable produite</em>'}
              </div>
            </div>
          </div>

          ${act.applicableCase ? `
            <div style="margin-top:8px; font-size:11.5px; color:var(--text-secondary);">
              <strong>Condition de déclenchement :</strong> <code>${escHtml(act.applicableCase)}</code>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  });

  return `
    <div style="margin-bottom:14px; font-size:12px; color:var(--text-secondary);">
      Chronologie complète des interactions et formulaires nécessitant l'intervention d'opérateurs humains.
    </div>
    ${stepsHtml}
  `;
}

window.openPmgActivityInspector = function(actId) {
  const acts = window.pmgActivities || window.pmgTempSubprocesses || [];
  const act = acts.find(a => (a.id || '').toLowerCase() === (actId || '').toLowerCase());
  if (!act) return;

  const container = document.getElementById('pmgActivityInspectorModalContainer');
  if (!container) return;

  const typeKey = window.getPmgTypeKey(act.type || act.typeLabel);
  const meta = PMG_TYPE_META[typeKey] || { label: act.type, icon: '📄', color: '#64748b' };

  container.innerHTML = `
    <div style="position:fixed; top:0; left:0; width:100vw; height:100vh; background:rgba(0,0,0,0.5); z-index:9999; display:flex; justify-content:center; align-items:center; backdrop-filter:blur(3px);">
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:12px; width:90%; max-width:650px; max-height:85vh; overflow-y:auto; box-shadow:0 20px 40px rgba(0,0,0,0.3); padding:24px;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
          <div>
            <span style="font-size:11px; padding:3px 8px; border-radius:10px; background:${meta.color}22; color:${meta.color}; border:1px solid ${meta.color}44; font-weight:700;">
              ${meta.icon} ${meta.label}
            </span>
            <h3 style="margin:8px 0 2px; font-size:17px; color:var(--text-primary); font-weight:700;">
              ${escHtml(act.name)}
            </h3>
            <div style="font-family:var(--font-mono, monospace); font-size:11px; color:var(--text-tertiary);">
              ID Technique : ${escHtml(act.id)} | Niveau : ${act.level || 1}
            </div>
          </div>
          <button class="btn-ghost" onclick="document.getElementById('pmgActivityInspectorModalContainer').innerHTML=''" style="font-size:16px; width:32px; height:32px; padding:0; line-height:30px;">✕</button>
        </div>

        <div style="display:flex; flex-direction:column; gap:12px; font-size:12.5px;">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div style="background:var(--bg-hover); padding:10px; border-radius:8px;">
              <strong>🏢 Entité :</strong>
              <div style="margin-top:2px; color:var(--text-primary);">${escHtml(act.entity || 'Non spécifiée')}</div>
            </div>
            <div style="background:var(--bg-hover); padding:10px; border-radius:8px;">
              <strong>👥 Groupe Assigné :</strong>
              <div style="margin-top:2px; color:#ea5b0c; font-weight:600;">${escHtml(act.userGroup || 'Non assigné')}</div>
            </div>
          </div>

          <div style="background:rgba(59,130,246,0.06); border:1px solid rgba(59,130,246,0.2); border-radius:8px; padding:12px;">
            <strong style="color:var(--brand-primary);">📥 Variables d'Entrée (Inputs) :</strong>
            <div style="margin-top:6px; font-family:var(--font-mono, monospace); font-size:11.5px;">
              ${(act.inputs && act.inputs.length > 0) ? act.inputs.map(i => `<span style="display:inline-block; margin:2px; padding:2px 6px; border-radius:4px; background:rgba(59,130,246,0.15);">${escHtml(i)}</span>`).join('') : '<span style="color:#94a3b8;">Aucun paramètre d\'entrée</span>'}
            </div>
          </div>

          <div style="background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.2); border-radius:8px; padding:12px;">
            <strong style="color:var(--ok);">📤 Variables Produites (Outputs) :</strong>
            <div style="margin-top:6px; font-family:var(--font-mono, monospace); font-size:11.5px;">
              ${(act.outputs && act.outputs.length > 0) ? act.outputs.map(o => `<span style="display:inline-block; margin:2px; padding:2px 6px; border-radius:4px; background:rgba(16,185,129,0.15);">${escHtml(o)}</span>`).join('') : '<span style="color:#94a3b8;">Aucune variable produite</span>'}
            </div>
          </div>

          <div style="background:var(--bg-hover); padding:10px; border-radius:8px;">
            <strong>🎯 Cas d'applicabilité :</strong>
            <div style="margin-top:4px; color:var(--text-secondary);">${escHtml(act.applicableCase || 'Applicable dans tous les cas par défaut.')}</div>
          </div>

          <div style="background:var(--bg-hover); padding:10px; border-radius:8px;">
            <strong>📝 Commentaires / Spécification :</strong>
            <div style="margin-top:4px; color:var(--text-secondary);">${escHtml(act.comment || 'Aucun commentaire.')}</div>
          </div>
        </div>

        <div style="display:flex; justify-content:flex-end; margin-top:20px;">
          <button class="btn-primary" onclick="document.getElementById('pmgActivityInspectorModalContainer').innerHTML=''">Fermer</button>
        </div>
      </div>
    </div>
  `;
};

// =========================================================================
// FEATURE 7: DEVOPS, USER STORIES JIRA & TEST PAYLOADS GENERATOR
// =========================================================================

window.pmgDevopsActiveTab = window.pmgDevopsActiveTab || 'jira';

window.renderPmgDevopsJira = function(containerId = 'pmgDevopsJiraContainer') {
  const container = document.getElementById(containerId);
  if (!container) return;

  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  if (!activities || activities.length === 0) {
    container.innerHTML = '<div style="padding:30px; text-align:center; color:var(--text-tertiary); font-size:13px;">Chargez des fichiers BPMN pour générer les spécifications Jira et les payloads de test.</div>';
    return;
  }

  const activeTab = window.pmgDevopsActiveTab || 'jira';

  let tabContentHtml = '';
  if (activeTab === 'jira') {
    tabContentHtml = renderPmgJiraStoriesContent(activities);
  } else if (activeTab === 'payloads') {
    tabContentHtml = renderPmgTestPayloadsContent(activities);
  }

  container.innerHTML = `
    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--border-radius-md); padding:18px; margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <div>
          <h4 style="margin:0 0 4px; font-size:16px; font-weight:700; color:var(--text-primary); display:flex; align-items:center; gap:8px;">
            🚀 Intégration Projet &amp; DevOps (Jira / Spécifications / Tests)
          </h4>
          <div style="font-size:12px; color:var(--text-secondary);">
            Générez instantanément vos User Stories Jira, fiches de spécifications fonctionnelles (FDD) et payloads de test Zeebe / Postman.
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn-ghost" style="border:1px solid var(--ok); color:var(--ok); font-weight:700; font-size:11.5px; height:32px;" onclick="exportPmgJiraCSV()">
            📥 Exporter CSV Jira (Bulk Import)
          </button>
          <button class="btn-ghost" style="border:1px solid var(--brand-primary); color:var(--brand-primary); font-weight:700; font-size:11.5px; height:32px;" onclick="exportPmgFddMarkdown()">
            📑 Télécharger Cahier des Spécifications (.md)
          </button>
        </div>
      </div>

      <!-- Onglets internes DevOps -->
      <div style="display:flex; gap:8px; margin-top:16px; border-bottom:1px solid var(--border-color); padding-bottom:8px; flex-wrap:wrap;">
        <button class="btn-ghost" style="${activeTab === 'jira' ? 'background:rgba(0,156,215,0.15); color:var(--brand-primary); font-weight:700; border-color:var(--brand-primary);' : ''} padding:6px 14px; font-size:12px;" onclick="switchPmgDevopsTab('jira')">
          📋 Générateur de User Stories Jira &amp; Confluence
        </button>
        <button class="btn-ghost" style="${activeTab === 'payloads' ? 'background:rgba(0,156,215,0.15); color:var(--brand-primary); font-weight:700; border-color:var(--brand-primary);' : ''} padding:6px 14px; font-size:12px;" onclick="switchPmgDevopsTab('payloads')">
          🧪 Payloads de Test &amp; Mocks API (Zeebe / Postman)
        </button>
      </div>
    </div>

    <!-- Contenu de l'onglet -->
    <div id="pmgDevopsTabContent">
      ${tabContentHtml}
    </div>
  `;
};

window.switchPmgDevopsTab = function(tabKey) {
  window.pmgDevopsActiveTab = tabKey;
  window.renderPmgDevopsJira('pmgDevopsJiraContainer');
};

function generatePmgUserStoryText(act, format = 'markdown') {
  const procName = document.getElementById('pmgProcessNameStep')?.value || window.pmgProcessDetails?.name || 'Processus';
  const inputs = (act.inputs || []).map(getVarName).filter(Boolean);
  const outputs = (act.outputs || []).map(getVarName).filter(Boolean);
  const role = act.userGroup || act.entity || 'Opérateur Métier';

  if (format === 'jira') {
    return `h3. [US-BPMN] ${act.name} (${role})
*Processus Parent :* ${procName}
*ID Technique BPMN :* \`${act.id}\`
*Type :* ${act.typeLabel || act.type}
*Acteur Responsable :* ${role}

h4. Description Fonctionnelle
*En tant que* ${role},
*Je souhaite* réaliser l'activité "${act.name}",
*Afin de* produire les résultats : ${outputs.join(', ') || "Validation de l'étape"}.

h4. Critères d'Acceptation (DoD)
* [ ] Le formulaire / tâche est accessible aux habilités du groupe : *${role}*
* [ ] Les données en entrée sont vérifiées : ${inputs.length > 0 ? inputs.map(i => `{{${i}}}`).join(', ') : 'Aucun prérequis'}
* [ ] Les variables de sortie sont valorisées dans l'instance : ${outputs.length > 0 ? outputs.map(o => `{{${o}}}`).join(', ') : 'Validation standard'}
${act.applicableCase ? `* [ ] Règle conditionnelle vérifiée : _${act.applicableCase}_` : ''}
${act.comment ? `* [ ] Note métier : _${act.comment}_` : ''}`;
  }

  // Markdown format
  return `### [US-BPMN] ${act.name} (${role})
- **Processus Parent** : ${procName}
- **ID Technique BPMN** : \`${act.id}\`
- **Type** : ${act.typeLabel || act.type}
- **Acteur Responsable** : ${role}

#### 🎯 Description
> **En tant que** ${role},  
> **Je souhaite** réaliser l'étape "${act.name}",  
> **Afin de** valoriser et produire : ${outputs.length > 0 ? outputs.map(o => `\`${o}\``).join(', ') : 'la validation du dossier'}.

#### ✅ Critères d'Acceptation (Definition of Done)
- [ ] Le formulaire est accessible pour le groupe **${role}**
- [ ] Les paramètres d'entrée sont disponibles : ${inputs.length > 0 ? inputs.map(i => `\`${i}\``).join(', ') : '_Aucun prérequis_'}
- [ ] Les variables de sortie suivantes sont générées : ${outputs.length > 0 ? outputs.map(o => `\`${o}\``).join(', ') : '_Validation standard_'}
${act.applicableCase ? `- [ ] Règle d'applicabilité : *${act.applicableCase}*` : ''}
${act.comment ? `- [ ] Documentation métier : *${act.comment}*` : ''}`;
}

function renderPmgJiraStoriesContent(activities) {
  let storiesHtml = '';
  activities.forEach((act, idx) => {
    const mdText = generatePmgUserStoryText(act, 'markdown');
    const jiraText = generatePmgUserStoryText(act, 'jira');
    const typeKey = window.getPmgTypeKey(act.type || act.typeLabel);
    const meta = PMG_TYPE_META[typeKey] || { label: act.type, icon: '📄', color: '#64748b' };
    const safeEscapedMd = encodeURIComponent(mdText);
    const safeEscapedJira = encodeURIComponent(jiraText);

    storiesHtml += `
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:16px; margin-bottom:14px; box-shadow:var(--shadow-sm);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <div>
            <span style="font-size:10px; font-weight:700; padding:2px 7px; border-radius:10px; background:${meta.color}22; color:${meta.color}; border:1px solid ${meta.color}44;">
              ${meta.icon} ${meta.label}
            </span>
            <span style="font-size:11px; color:var(--text-tertiary); margin-left:6px; font-family:var(--font-mono, monospace);">
              US #${idx + 1} • \`${act.id}\`
            </span>
            <h4 style="margin:6px 0 0; font-size:15px; color:var(--text-primary); font-weight:700;">
              [US-BPMN] ${escHtml(act.name)}
            </h4>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="btn-ghost" style="font-size:11px; padding:4px 8px; height:28px;" onclick="copyPmgEncodedText('${safeEscapedMd}', this, 'Markdown Copié !')">
              📋 Copier Markdown
            </button>
            <button class="btn-ghost" style="font-size:11px; padding:4px 8px; height:28px; border-color:var(--brand-primary); color:var(--brand-primary);" onclick="copyPmgEncodedText('${safeEscapedJira}', this, 'Jira Copié !')">
              📋 Copier Jira Markup
            </button>
          </div>
        </div>

        <div style="background:var(--bg-hover); border:1px solid var(--border-color); border-radius:6px; padding:12px; font-size:12px; line-height:1.5; color:var(--text-secondary);">
          <div style="margin-bottom:6px;">
            <strong>En tant que :</strong> <span style="color:#ea5b0c; font-weight:600;">${escHtml(act.userGroup || act.entity || 'Opérateur')}</span>
          </div>
          <div style="margin-bottom:6px;">
            <strong>Je souhaite :</strong> <span>exécuter la tâche "${escHtml(act.name)}"</span>
          </div>
          <div style="margin-bottom:8px;">
            <strong>Afin de :</strong> <span>générer et valider <code>${(act.outputs || []).join(', ') || 'le statut de l\'activité'}</code></span>
          </div>
          <div style="border-top:1px dashed var(--border-color); padding-top:6px; font-size:11.5px;">
            <strong>Critères d'Acceptation :</strong>
            <ul style="margin:4px 0 0; padding-left:18px;">
              <li>Habilitation groupe : <em>${escHtml(act.userGroup || act.entity || 'Tous les utilisateurs')}</em></li>
              <li>Champs en entrée vérifiés : <code>${(act.inputs || []).join(', ') || 'Aucun'}</code></li>
              <li>Variables de sortie générées : <code>${(act.outputs || []).join(', ') || 'Validation'}</code></li>
              ${act.applicableCase ? `<li>Règle conditionnelle : <em>${escHtml(act.applicableCase)}</em></li>` : ''}
            </ul>
          </div>
        </div>
      </div>
    `;
  });

  return `
    <div style="margin-bottom:12px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
      <span style="font-size:12px; color:var(--text-secondary);">
        ${activities.length} User Stories générées et prêtes pour l'importation dans votre backlog Jira ou Confluence.
      </span>
    </div>
    ${storiesHtml}
  `;
}

function renderPmgTestPayloadsContent(activities) {
  // Collect all input variables needed by root & initial steps
  const initialVars = new Set();
  const allOutputs = new Set();

  activities.forEach(a => {
    (a.inputs || []).forEach(v => {
      const n = getVarName(v);
      if (n && !allOutputs.has(n)) initialVars.add(n);
    });
    (a.outputs || []).forEach(v => {
      const n = getVarName(v);
      if (n) allOutputs.add(n);
    });
  });

  // Infer mock values
  const payloadObj = {};
  Array.from(initialVars).sort().forEach(v => {
    const low = v.toLowerCase();
    if (low.includes('flag') || low.includes('valid') || low.includes('is') || low.includes('has') || low.includes('conforme')) {
      payloadObj[v] = true;
    } else if (low.includes('list') || low.includes('items') || low.includes('array') || low.includes('skus')) {
      payloadObj[v] = ["ITEM_001", "ITEM_002"];
    } else if (low.includes('amount') || low.includes('score') || low.includes('count') || low.includes('loop') || low.includes('prix')) {
      payloadObj[v] = 100;
    } else if (low.includes('id') || low.includes('num') || low.includes('code') || low.includes('token')) {
      payloadObj[v] = `${v.toUpperCase()}_12345`;
    } else {
      payloadObj[v] = `valeur_test_${v}`;
    }
  });

  const payloadJson = JSON.stringify(payloadObj, null, 2);
  const safeEscapedJson = encodeURIComponent(payloadJson);

  // Mocks for worker tasks (service tasks & script tasks)
  const workerTasks = activities.filter(a => {
    const t = (a.type || '').toLowerCase();
    return t.includes('service') || t.includes('script');
  });

  let workerMocksJson = {};
  workerTasks.forEach(wt => {
    const mockRes = {};
    (wt.outputs || []).forEach(o => {
      const n = getVarName(o);
      if (n) mockRes[n] = `mock_result_${n}`;
    });
    workerMocksJson[wt.id || wt.name] = {
      taskName: wt.name,
      mockOutputs: mockRes
    };
  });
  const workerMocksStr = JSON.stringify(workerMocksJson, null, 2);
  const safeWorkerJson = encodeURIComponent(workerMocksStr);

  return `
    <div style="display:flex; flex-direction:column; gap:16px;">
      <!-- Carte 1 : Payload Démarrage -->
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
          <div>
            <h4 style="margin:0 0 2px; font-size:14px; color:var(--text-primary); font-weight:700;">
              📥 Payload JSON de Démarrage (Start Process Instance)
            </h4>
            <div style="font-size:11.5px; color:var(--text-secondary);">
              Payload d'initialisation prêt pour Camunda 8 Zeebe Client, Postman ou l'API REST Camunda.
            </div>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="btn-ghost" style="font-size:11px; padding:4px 8px; height:28px;" onclick="copyPmgEncodedText('${safeEscapedJson}', this, 'JSON Copié !')">
              📋 Copier JSON
            </button>
            <button class="btn-ghost" style="font-size:11px; padding:4px 8px; height:28px; border-color:var(--ok); color:var(--ok);" onclick="downloadPmgJson('${safeEscapedJson}', 'startProcessPayload.json')">
              📥 Télécharger JSON
            </button>
          </div>
        </div>
        <pre style="background:var(--bg-hover); border:1px solid var(--border-color); border-radius:6px; padding:12px; font-size:11.5px; font-family:var(--font-mono, monospace); color:var(--text-primary); max-height:220px; overflow:auto; margin:0;">${escHtml(payloadJson)}</pre>
      </div>

      <!-- Carte 2 : Mocks Workers -->
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
          <div>
            <h4 style="margin:0 0 2px; font-size:14px; color:var(--text-primary); font-weight:700;">
              🤖 Mocks de Réponses pour Service Tasks &amp; Scripts (${workerTasks.length} tâches)
            </h4>
            <div style="font-size:11.5px; color:var(--text-secondary);">
              Réponses simulées pour tester le processus en isolation sans dépendance backend.
            </div>
          </div>
          <button class="btn-ghost" style="font-size:11px; padding:4px 8px; height:28px;" onclick="copyPmgEncodedText('${safeWorkerJson}', this, 'Mocks Copiés !')">
            📋 Copier Mocks
          </button>
        </div>
        <pre style="background:var(--bg-hover); border:1px solid var(--border-color); border-radius:6px; padding:12px; font-size:11.5px; font-family:var(--font-mono, monospace); color:var(--text-primary); max-height:220px; overflow:auto; margin:0;">${escHtml(workerMocksStr)}</pre>
      </div>
    </div>
  `;
}

window.copyPmgEncodedText = function(encodedText, btnElement, successMsg = 'Copié !') {
  const text = decodeURIComponent(encodedText);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      if (btnElement) {
        const orig = btnElement.innerHTML;
        btnElement.innerHTML = `✅ ${successMsg}`;
        setTimeout(() => btnElement.innerHTML = orig, 1800);
      }
    });
  } else {
    prompt("Copiez le texte ci-dessous (Ctrl+C) :", text);
  }
};

window.downloadPmgJson = function(encodedJson, filename = 'payload.json') {
  const json = decodeURIComponent(encodedJson);
  dl(json, filename, 'application/json');
};

window.exportPmgJiraCSV = function() {
  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  if (!activities || activities.length === 0) {
    alert("Aucune activité disponible pour l'export Jira.");
    return;
  }

  const procName = document.getElementById('pmgProcessNameStep')?.value || window.pmgProcessDetails?.name || 'Processus';
  const procId = document.getElementById('pmgProcessIdStep')?.value || window.pmgProcessDetails?.id || 'process';

  let csv = 'Summary,Issue Type,Description,Assignee,Component,Labels\n';
  activities.forEach(act => {
    const isHuman = (act.type || '').toLowerCase().includes('user') || (act.type || '').toLowerCase().includes('manual');
    const issueType = isHuman ? 'Story' : 'Task';
    const summary = `[US-BPMN] ${act.name}`;
    const desc = generatePmgUserStoryText(act, 'jira').replace(/"/g, '""');
    const assignee = act.userGroup || act.entity || '';
    const component = procName;
    const labels = `BPMN,PMG,${act.type || 'Task'}`;

    csv += `"${summary}","${issueType}","${desc}","${assignee}","${component}","${labels}"\n`;
  });

  dl(csv, `jira_user_stories_${procId}.csv`, 'text/csv');
};

window.exportPmgFddMarkdown = function() {
  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  const procName = document.getElementById('pmgProcessNameStep')?.value || window.pmgProcessDetails?.name || 'Processus';
  const procId = document.getElementById('pmgProcessIdStep')?.value || window.pmgProcessDetails?.id || 'process';
  const owner = document.getElementById('pmgProcessOwnerStep')?.value || window.pmgProcessDetails?.owner || 'Direction Métier';

  let md = `# Cahier des Spécifications Fonctionnelles & User Stories (FDD)\n\n`;
  md += `**Processus :** ${procName} (\`${procId}\`)  \n`;
  md += `**Propriétaire Métier :** ${owner}  \n`;
  md += `**Date de Génération :** ${new Date().toLocaleDateString('fr-FR')}  \n\n`;
  md += `## 1. Sommaire des User Stories\n\n`;

  activities.forEach((act, idx) => {
    md += `${idx + 1}. [US #${idx + 1} - ${act.name}](#us-${idx + 1})\n`;
  });
  md += `\n---\n\n## 2. Détail des Spécifications par Activité\n\n`;

  activities.forEach((act, idx) => {
    md += `<a name="us-${idx + 1}"></a>\n`;
    md += generatePmgUserStoryText(act, 'markdown');
    md += `\n\n---\n\n`;
  });

  dl(md, `specifications_fonctionnelles_jira_${procId}.md`, 'text/markdown');
};

// =========================================================================
// FEATURE 3: GÉNÉRATEUR DE MODES OPÉRATOIRES MÉTIER (SOP)
// =========================================================================

window.pmgSopState = {
  filterRole: 'all',
  onlyHuman: false,
  mode: 'cards', // 'cards' | 'checklist' | 'doc'
  searchQuery: '',
  completedSteps: new Set()
};

window.renderPmgSop = function(containerId = 'pmgSopContainer') {
  const container = document.getElementById(containerId);
  if (!container) return;

  const allActs = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  if (!allActs || allActs.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="padding:40px; text-align:center;">
        <div class="empty-icon" style="font-size:36px; margin-bottom:10px;">📖</div>
        <h4 style="margin:0 0 6px; color:var(--text-primary); font-size:16px;">Aucune activité disponible pour générer les modes opératoires</h4>
        <p style="margin:0; color:var(--text-secondary); font-size:13px;">Veuillez importer des fichiers BPMN ou remplir la matrice PMG pour afficher les guides opérationnels (SOP).</p>
      </div>
    `;
    return;
  }

  // Extract unique roles / entities for filter dropdown
  const rolesSet = new Set();
  allActs.forEach(a => {
    if (a.entity && a.entity.trim()) rolesSet.add(a.entity.trim());
    if (a.userGroup && a.userGroup.trim()) rolesSet.add(a.userGroup.trim());
  });
  const rolesList = Array.from(rolesSet).sort();

  // Apply filters
  let filteredActs = allActs.filter(act => {
    if (window.pmgSopState.onlyHuman) {
      const isH = (act.type || '').toLowerCase().includes('user') || (act.type || '').toLowerCase().includes('manual');
      if (!isH) return false;
    }
    if (window.pmgSopState.filterRole !== 'all') {
      const ent = (act.entity || '').trim();
      const ug = (act.userGroup || '').trim();
      if (ent !== window.pmgSopState.filterRole && ug !== window.pmgSopState.filterRole) return false;
    }
    if (window.pmgSopState.searchQuery) {
      const q = window.pmgSopState.searchQuery.toLowerCase();
      const matchName = (act.name || '').toLowerCase().includes(q);
      const matchComment = (act.comment || '').toLowerCase().includes(q);
      const matchRole = (act.entity || '').toLowerCase().includes(q);
      if (!matchName && !matchComment && !matchRole) return false;
    }
    return true;
  });

  const procName = document.getElementById('pmgProcessNameStep')?.value || window.pmgProcessDetails?.name || 'Processus Métier';
  const procId = document.getElementById('pmgProcessIdStep')?.value || window.pmgProcessDetails?.id || 'PROC_01';
  const owner = document.getElementById('pmgProcessOwnerStep')?.value || window.pmgProcessDetails?.owner || 'Direction Opérationnelle';
  const version = document.getElementById('pmgProcessVersionStep')?.value || window.pmgProcessDetails?.version || 'v1.0';
  const desc = document.getElementById('pmgProcessDescStep')?.value || window.pmgProcessDetails?.desc || 'Guide standard d\'exécution des tâches opérationnelles pour les acteurs métier et opérateurs.';

  const totalSteps = allActs.length;
  const humanSteps = allActs.filter(a => (a.type || '').toLowerCase().includes('user') || (a.type || '').toLowerCase().includes('manual')).length;
  const completedCount = window.pmgSopState.completedSteps.size;
  const completionPct = totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;

  let html = `
    <div class="pmg-sop-wrapper" style="display:flex; flex-direction:column; gap:20px;">
      
      <!-- En-tête Guide SOP & KPIs -->
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:10px; padding:20px; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:16px; margin-bottom:16px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
              <span style="background:rgba(0,156,215,0.12); color:var(--brand-primary); font-size:11px; font-weight:700; padding:3px 8px; border-radius:6px; text-transform:uppercase;">
                SOP • Standard Operating Procedures
              </span>
              <span style="font-size:12px; color:var(--text-tertiary);">Version ${escHtml(version)} • ID: ${escHtml(procId)}</span>
            </div>
            <h3 style="margin:0 0 6px; font-size:20px; font-weight:800; color:var(--text-primary);">
              📖 Mode Opératoire Métier : ${escHtml(procName)}
            </h3>
            <p style="margin:0; font-size:13px; color:var(--text-secondary); max-width:850px; line-height:1.5;">
              ${escHtml(desc)}
            </p>
          </div>

          <!-- Boutons d'exportation SOP -->
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn-ghost" style="font-size:11.5px; height:32px; padding:0 10px;" onclick="window.exportPmgSopMarkdown()">
              📥 Export Markdown (Confluence)
            </button>
            <button class="btn-ghost" style="font-size:11.5px; height:32px; padding:0 10px; border-color:var(--brand-primary); color:var(--brand-primary);" onclick="window.exportPmgSopHtmlPackage()">
              🌐 Pack HTML Autonome
            </button>
            <button class="btn-primary" style="font-size:11.5px; height:32px; padding:0 12px;" onclick="window.exportPmgSopPrint()">
              🖨️ Imprimer / PDF A4
            </button>
          </div>
        </div>

        <!-- Badges Métriques Opérationnelles -->
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap:12px; padding-top:14px; border-top:1px solid var(--border-color);">
          <div style="background:var(--bg-hover); padding:10px 14px; border-radius:8px; border:1px solid var(--border-color);">
            <div style="font-size:11px; color:var(--text-tertiary); font-weight:600; text-transform:uppercase;">Étapes Totales</div>
            <div style="font-size:18px; font-weight:800; color:var(--text-primary); margin-top:2px;">${totalSteps}</div>
          </div>
          <div style="background:var(--bg-hover); padding:10px 14px; border-radius:8px; border:1px solid var(--border-color);">
            <div style="font-size:11px; color:var(--text-tertiary); font-weight:600; text-transform:uppercase;">Tâches Humaines</div>
            <div style="font-size:18px; font-weight:800; color:#ea5b0c; margin-top:2px;">${humanSteps}</div>
          </div>
          <div style="background:var(--bg-hover); padding:10px 14px; border-radius:8px; border:1px solid var(--border-color);">
            <div style="font-size:11px; color:var(--text-tertiary); font-weight:600; text-transform:uppercase;">Rôles &amp; Services</div>
            <div style="font-size:18px; font-weight:800; color:var(--brand-primary); margin-top:2px;">${rolesList.length}</div>
          </div>
          <div style="background:var(--bg-hover); padding:10px 14px; border-radius:8px; border:1px solid var(--border-color);">
            <div style="font-size:11px; color:var(--text-tertiary); font-weight:600; text-transform:uppercase;">Progression Checklist</div>
            <div style="font-size:18px; font-weight:800; color:var(--ok); margin-top:2px;">${completedCount} / ${totalSteps} (${completionPct}%)</div>
          </div>
        </div>
      </div>

      <!-- Barre de Filtres & Modes d'Affichage -->
      <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:8px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <!-- Recherche -->
          <input type="text" placeholder="🔍 Rechercher une consigne..." value="${escAttr(window.pmgSopState.searchQuery)}" 
                 oninput="window.pmgSopState.searchQuery = this.value; window.renderPmgSop('${containerId}');"
                 style="height:32px; width:220px; font-size:12px; padding:0 10px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">

          <!-- Filtre Rôle -->
          <select style="height:32px; font-size:12px; padding:0 10px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);"
                  onchange="window.pmgSopState.filterRole = this.value; window.renderPmgSop('${containerId}');">
            <option value="all" ${window.pmgSopState.filterRole === 'all' ? 'selected' : ''}>👥 Tous les Rôles &amp; Équipes</option>
            ${rolesList.map(r => `<option value="${escAttr(r)}" ${window.pmgSopState.filterRole === r ? 'selected' : ''}>${escHtml(r)}</option>`).join('')}
          </select>

          <!-- Filtre Tâches Humaines -->
          <label style="display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-secondary); cursor:pointer; user-select:none;">
            <input type="checkbox" ${window.pmgSopState.onlyHuman ? 'checked' : ''} 
                   onchange="window.pmgSopState.onlyHuman = this.checked; window.renderPmgSop('${containerId}');">
            👤 Tâches Humaines uniquement
          </label>
        </div>

        <!-- Switcher de Vue -->
        <div style="display:flex; background:var(--bg-hover); padding:3px; border-radius:6px; border:1px solid var(--border-color); gap:4px;">
          <button class="btn-ghost" style="height:26px; font-size:11.5px; padding:0 10px; border-radius:4px; ${window.pmgSopState.mode === 'cards' ? 'background:var(--bg-card); font-weight:700; color:var(--brand-primary); box-shadow:0 1px 3px rgba(0,0,0,0.08);' : 'border:none;'}"
                  onclick="window.pmgSopState.mode = 'cards'; window.renderPmgSop('${containerId}');">
            📇 Fiches Réflexes
          </button>
          <button class="btn-ghost" style="height:26px; font-size:11.5px; padding:0 10px; border-radius:4px; ${window.pmgSopState.mode === 'checklist' ? 'background:var(--bg-card); font-weight:700; color:var(--brand-primary); box-shadow:0 1px 3px rgba(0,0,0,0.08);' : 'border:none;'}"
                  onclick="window.pmgSopState.mode = 'checklist'; window.renderPmgSop('${containerId}');">
            📋 Checklist Opérateur
          </button>
          <button class="btn-ghost" style="height:26px; font-size:11.5px; padding:0 10px; border-radius:4px; ${window.pmgSopState.mode === 'doc' ? 'background:var(--bg-card); font-weight:700; color:var(--brand-primary); box-shadow:0 1px 3px rgba(0,0,0,0.08);' : 'border:none;'}"
                  onclick="window.pmgSopState.mode = 'doc'; window.renderPmgSop('${containerId}');">
            📑 Document Continu
          </button>
        </div>
      </div>

      <!-- Corps des Fiches SOP -->
      <div id="pmgSopCardsList" style="display:flex; flex-direction:column; gap:16px;">
        ${filteredActs.length === 0 ? `
          <div style="padding:30px; text-align:center; color:var(--text-secondary); background:var(--bg-card); border-radius:8px; border:1px solid var(--border-color);">
            Aucune étape ne correspond aux filtres sélectionnés.
          </div>
        ` : filteredActs.map((act, idx) => window.renderPmgSopStepItem(act, idx + 1, filteredActs.length)).join('')}
      </div>

    </div>
  `;

  container.innerHTML = html;
};

window.renderPmgSopStepItem = function(act, stepNum, total) {
  const isHuman = (act.type || '').toLowerCase().includes('user') || (act.type || '').toLowerCase().includes('manual');
  const isAuto = (act.type || '').toLowerCase().includes('service') || (act.type || '').toLowerCase().includes('script');
  const isSub = (act.type || '').toLowerCase().includes('call') || (act.type || '').toLowerCase().includes('sub');
  
  const isDone = window.pmgSopState.completedSteps.has(act.id);
  const mode = window.pmgSopState.mode;

  const typeBadge = isHuman 
    ? '<span style="background:rgba(234,91,12,0.1); color:#ea5b0c; border:1px solid rgba(234,91,12,0.25); font-size:10.5px; font-weight:700; padding:2px 7px; border-radius:5px;">👤 Tâche Humaine</span>'
    : (isAuto 
        ? '<span style="background:rgba(16,185,129,0.1); color:#10b981; border:1px solid rgba(16,185,129,0.25); font-size:10.5px; font-weight:700; padding:2px 7px; border-radius:5px;">⚙️ Automatique</span>'
        : '<span style="background:rgba(0,156,215,0.1); color:#009cd7; border:1px solid rgba(0,156,215,0.25); font-size:10.5px; font-weight:700; padding:2px 7px; border-radius:5px;">📦 Sous-processus</span>');

  const roleText = act.entity || act.userGroup || 'Opérateur Non Défini';
  const roleGroupText = act.userGroup ? ` (Groupe: ${act.userGroup})` : '';

  // Heuristic Operational Instructions
  let operationalGuidance = act.comment || '';
  if (!operationalGuidance) {
    if (isHuman) {
      operationalGuidance = `Prendre en charge la tâche "${act.name}". Consulter les informations transmises en entrée, procéder aux vérifications d'usage et valider le formulaire.`;
    } else if (isAuto) {
      operationalGuidance = `Traitement automatique exécuté par le système. Calcul ou appel API sur la base des variables en entrée.`;
    } else {
      operationalGuidance = `Délégation d'exécution vers le processus sous-jacent "${act.calledElement || act.name}".`;
    }
  }

  // Quality / Compliance Warning
  let qualityCheck = act.applicableCase ? `Condition requise : ${act.applicableCase}` : 'Vérifier la complétude et l\'intégrité des données avant validation.';

  // Mode Checklist
  if (mode === 'checklist') {
    return `
      <div style="background:var(--bg-card); border:1px solid ${isDone ? 'var(--ok)' : 'var(--border-color)'}; border-radius:8px; padding:14px 18px; display:flex; align-items:center; justify-content:space-between; gap:16px; transition:all 0.2s;">
        <div style="display:flex; align-items:center; gap:14px; flex:1;">
          <input type="checkbox" ${isDone ? 'checked' : ''} 
                 style="width:20px; height:20px; cursor:pointer; accent-color:var(--ok);"
                 onchange="window.togglePmgSopChecklistStep('${act.id}');">
          <div>
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:2px;">
              <span style="font-weight:800; font-size:12px; color:var(--brand-primary);">Étape ${stepNum}</span>
              ${typeBadge}
              <span style="font-size:11.5px; color:var(--text-tertiary);">Rôle : <strong>${escHtml(roleText)}</strong></span>
            </div>
            <div style="font-size:14px; font-weight:700; color:var(--text-primary); text-decoration:${isDone ? 'line-through' : 'none'}; opacity:${isDone ? 0.7 : 1};">
              ${escHtml(act.name)}
            </div>
            <div style="font-size:12px; color:var(--text-secondary); margin-top:3px;">
              👉 ${escHtml(operationalGuidance)}
            </div>
          </div>
        </div>
        <div style="text-align:right; font-size:11.5px; color:var(--text-tertiary);">
          ${act.inputs && act.inputs.length > 0 ? `<span>📥 ${act.inputs.length} E</span> ` : ''}
          ${act.outputs && act.outputs.length > 0 ? `<span>📤 ${act.outputs.length} S</span>` : ''}
        </div>
      </div>
    `;
  }

  // Mode Cards & Document Continu
  return `
    <div style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:10px; padding:18px 20px; box-shadow:0 2px 6px rgba(0,0,0,0.03); page-break-inside:avoid; margin-bottom:${mode === 'doc' ? '20px' : '0'};">
      
      <!-- Titre de la Fiche Réflexe -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px; margin-bottom:12px; border-bottom:1px solid var(--border-color); padding-bottom:10px;">
        <div>
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
            <span style="background:var(--bg-hover); color:var(--text-secondary); font-size:11px; font-weight:800; padding:2px 7px; border-radius:4px; border:1px solid var(--border-color);">
              FICHE OPÉRATOIRE #${stepNum}
            </span>
            ${typeBadge}
            ${act.realizationMode ? `<span style="font-size:11px; color:var(--text-tertiary);">Mode: <strong>${escHtml(act.realizationMode)}</strong></span>` : ''}
          </div>
          <h4 style="margin:0; font-size:16px; font-weight:800; color:var(--text-primary);">
            ${escHtml(act.name)}
          </h4>
        </div>

        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:12px; background:rgba(0,156,215,0.08); color:var(--brand-primary); padding:4px 10px; border-radius:6px; font-weight:600;">
            👤 ${escHtml(roleText)}${escHtml(roleGroupText)}
          </span>
        </div>
      </div>

      <!-- Corps du Mode Opératoire -->
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap:16px;">
        
        <!-- Colonne 1 : Consignes & Actions Métier -->
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div>
            <div style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--brand-primary); margin-bottom:4px;">
              🎯 1. Description de la Tâche &amp; Consignes d'Exécution
            </div>
            <div style="font-size:12.5px; color:var(--text-primary); background:var(--bg-hover); padding:10px 12px; border-radius:6px; border:1px solid var(--border-color); line-height:1.5;">
              ${escHtml(operationalGuidance)}
            </div>
          </div>

          <div>
            <div style="font-size:11px; font-weight:700; text-transform:uppercase; color:#ea5b0c; margin-bottom:4px;">
              ⚠️ 2. Point de Vigilance Qualité &amp; Règle Métier
            </div>
            <div style="font-size:12px; color:var(--text-secondary); background:rgba(234,91,12,0.05); border:1px solid rgba(234,91,12,0.2); padding:8px 12px; border-radius:6px;">
              ${escHtml(qualityCheck)}
            </div>
          </div>
        </div>

        <!-- Colonne 2 : Données E/S & Livrables -->
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div>
            <div style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-secondary); margin-bottom:4px;">
              📥 3. Données d'Entrée Requises (Inputs / Formulaires)
            </div>
            <div style="font-size:12px; color:var(--text-primary); background:var(--bg-hover); padding:8px 12px; border-radius:6px; border:1px solid var(--border-color); min-height:36px;">
              ${act.inputs && act.inputs.length > 0 
                ? act.inputs.map(i => `<span style="display:inline-block; background:rgba(0,156,215,0.1); color:var(--brand-primary); padding:2px 6px; border-radius:4px; margin:2px 4px 2px 0; font-family:var(--font-mono, monospace); font-size:11px;">${escHtml(i)}</span>`).join('')
                : '<span style="color:var(--text-tertiary); font-style:italic;">Aucune variable d\'entrée explicite</span>'}
            </div>
          </div>

          <div>
            <div style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--ok); margin-bottom:4px;">
              📤 4. Livrables &amp; Données Produites (Outputs / Décisions)
            </div>
            <div style="font-size:12px; color:var(--text-primary); background:var(--bg-hover); padding:8px 12px; border-radius:6px; border:1px solid var(--border-color); min-height:36px;">
              ${act.outputs && act.outputs.length > 0 
                ? act.outputs.map(o => `<span style="display:inline-block; background:rgba(16,185,129,0.1); color:var(--ok); padding:2px 6px; border-radius:4px; margin:2px 4px 2px 0; font-family:var(--font-mono, monospace); font-size:11px;">${escHtml(o)}</span>`).join('')
                : '<span style="color:var(--text-tertiary); font-style:italic;">Aucune variable de sortie explicite</span>'}
            </div>
          </div>
        </div>

      </div>

      <!-- Bas de fiche : Escalade & Enchaînement -->
      <div style="margin-top:12px; padding-top:10px; border-top:1px dashed var(--border-color); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:11.5px; color:var(--text-tertiary);">
        <div>
          🛡️ <strong>Escalade / Exception :</strong> En cas de blocage, avertir le responsable d'activité (<em>${escHtml(roleText)}</em>).
        </div>
        <div>
          ID Technique : <code>${escHtml(act.id)}</code>
        </div>
      </div>

    </div>
  `;
};

window.togglePmgSopChecklistStep = function(actId) {
  if (window.pmgSopState.completedSteps.has(actId)) {
    window.pmgSopState.completedSteps.delete(actId);
  } else {
    window.pmgSopState.completedSteps.add(actId);
  }
  window.renderPmgSop('pmgSopContainer');
};

window.exportPmgSopMarkdown = function() {
  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  const procName = document.getElementById('pmgProcessNameStep')?.value || window.pmgProcessDetails?.name || 'Processus Métier';
  const procId = document.getElementById('pmgProcessIdStep')?.value || window.pmgProcessDetails?.id || 'process';
  const owner = document.getElementById('pmgProcessOwnerStep')?.value || window.pmgProcessDetails?.owner || 'Direction Opérationnelle';
  const version = document.getElementById('pmgProcessVersionStep')?.value || window.pmgProcessDetails?.version || 'v1.0';
  const desc = document.getElementById('pmgProcessDescStep')?.value || window.pmgProcessDetails?.desc || 'Guide standard d\'exécution des tâches opérationnelles.';

  let md = `# 📖 Mode Opératoire Métier (SOP) : ${procName}\n\n`;
  md += `**Référence Processus :** \`${procId}\`  \n`;
  md += `**Version :** ${version}  \n`;
  md += `**Propriétaire Opérationnel :** ${owner}  \n`;
  md += `**Date de Génération :** ${new Date().toLocaleDateString('fr-FR')}  \n\n`;
  md += `> **Objectif & Portée :**  \n> ${desc}\n\n`;
  md += `## 📋 Sommaire des Fiches Opératoires\n\n`;

  activities.forEach((act, idx) => {
    md += `${idx + 1}. [Étape ${idx + 1} - ${act.name} (${act.entity || 'Opérateur'})](#etape-${idx + 1})\n`;
  });
  md += `\n---\n\n## 📇 Fiches Réflexes Détaillées par Étape\n\n`;

  activities.forEach((act, idx) => {
    const isHuman = (act.type || '').toLowerCase().includes('user') || (act.type || '').toLowerCase().includes('manual');
    md += `<a name="etape-${idx + 1}"></a>\n`;
    md += `### Étape ${idx + 1} : ${act.name}\n\n`;
    md += `- **Type d'activité :** ${act.typeLabel || act.type} (${isHuman ? '👤 Humaine' : '⚙️ Automatique'})\n`;
    md += `- **Acteur / Rôle Responsable :** **${act.entity || 'Non spécifié'}**\n`;
    if (act.userGroup) md += `- **Habilitations / Groupe requis :** \`${act.userGroup}\`\n`;
    md += `- **Mode de Réalisation :** ${act.realizationMode || 'Standard'}\n\n`;
    
    md += `#### 🎯 1. Consignes d'Exécution\n`;
    md += `${act.comment || 'Prendre en charge la tâche et appliquer les contrôles opérationnels en vigueur.'}\n\n`;

    if (act.applicableCase) {
      md += `#### ⚠️ 2. Condition d'Applicabilité & Points de Vigilance\n`;
      md += `${act.applicableCase}\n\n`;
    }

    md += `#### 📥 3. Données d'Entrée & Prérequis\n`;
    if (act.inputs && act.inputs.length > 0) {
      act.inputs.forEach(i => md += `- \`${i}\`\n`);
    } else {
      md += `_Aucun prérequis bloquant explicite_\n`;
    }
    md += `\n`;

    md += `#### 📤 4. Livrables & Résultats Attendus\n`;
    if (act.outputs && act.outputs.length > 0) {
      act.outputs.forEach(o => md += `- \`${o}\`\n`);
    } else {
      md += `_Transition vers l'activité suivante_\n`;
    }
    md += `\n---\n\n`;
  });

  dl(md, `mode_operatoire_SOP_${procId}.md`, 'text/markdown');
};

window.exportPmgSopHtmlPackage = function() {
  const activities = typeof window.getPmgFilteredActivities === 'function'
    ? window.getPmgFilteredActivities()
    : (window.pmgActivities || window.pmgTempSubprocesses || []);

  const procName = document.getElementById('pmgProcessNameStep')?.value || window.pmgProcessDetails?.name || 'Processus Métier';
  const procId = document.getElementById('pmgProcessIdStep')?.value || window.pmgProcessDetails?.id || 'process';
  const owner = document.getElementById('pmgProcessOwnerStep')?.value || window.pmgProcessDetails?.owner || 'Direction Métier';
  const version = document.getElementById('pmgProcessVersionStep')?.value || window.pmgProcessDetails?.version || 'v1.0';

  let docHtml = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>SOP - ${escHtml(procName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.5; color: #1e293b; background: #f8fafc; margin: 0; padding: 30px; }
    .container { max-width: 900px; margin: 0 auto; background: #ffffff; padding: 40px; border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.06); }
    h1 { color: #0f172a; margin-top: 0; border-bottom: 2px solid #009cd7; padding-bottom: 10px; font-size: 24px; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; background: #e0f2fe; color: #0369a1; }
    .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin-bottom: 20px; }
    .card-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #f1f5f9; padding-bottom: 10px; margin-bottom: 12px; }
    .card-title { font-size: 16px; font-weight: 700; color: #0f172a; margin: 0; }
    .tag { display: inline-block; background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 11px; margin-right: 4px; }
    @media print { body { background: #fff; padding: 0; } .container { box-shadow: none; padding: 0; } .card { page-break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="container">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <span class="badge">Standard Operating Procedures (SOP)</span>
      <span style="font-size:12px; color:#64748b;">Version ${escHtml(version)} • ${new Date().toLocaleDateString('fr-FR')}</span>
    </div>
    <h1>📖 Mode Opératoire : ${escHtml(procName)}</h1>
    <p style="color:#475569; font-size:13px;"><strong>Responsable Métier :</strong> ${escHtml(owner)} | <strong>Identifiant :</strong> ${escHtml(procId)}</p>
    
    <h2>Étapes &amp; Fiches Réflexes</h2>
    ${activities.map((act, idx) => `
      <div class="card">
        <div class="card-header">
          <div class="card-title">Étape ${idx + 1} : ${escHtml(act.name)}</div>
          <div style="font-size:12px; font-weight:600; color:#0284c7;">👤 ${escHtml(act.entity || 'Opérateur')}</div>
        </div>
        <p style="margin:0 0 10px; font-size:13px; color:#334155;"><strong>Consigne :</strong> ${escHtml(act.comment || 'Exécuter la tâche selon les directives de service.')}</p>
        ${act.inputs && act.inputs.length > 0 ? `<div style="font-size:12px; margin-bottom:6px;"><strong>📥 Données d'Entrée :</strong> ${act.inputs.map(i => `<span class="tag">${escHtml(i)}</span>`).join('')}</div>` : ''}
        ${act.outputs && act.outputs.length > 0 ? `<div style="font-size:12px;"><strong>📤 Données Produites :</strong> ${act.outputs.map(o => `<span class="tag">${escHtml(o)}</span>`).join('')}</div>` : ''}
      </div>
    `).join('')}
  </div>
</body>
</html>`;

  dl(docHtml, `mode_operatoire_SOP_${procId}.html`, 'text/html');
};

window.exportPmgSopPrint = function() {
  const container = document.getElementById('pmgSopContainer');
  if (!container) return;

  const prevMode = window.pmgSopState.mode;
  window.pmgSopState.mode = 'cards';
  window.renderPmgSop('pmgSopContainer');

  setTimeout(() => {
    window.print();
    window.pmgSopState.mode = prevMode;
    window.renderPmgSop('pmgSopContainer');
  }, 300);
};



