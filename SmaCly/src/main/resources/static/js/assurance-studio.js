(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = {report: null, selected: null, language: localStorage.getItem('smacly.studio.language') === 'es' ? 'es' : 'en'};
  const labels = {
    en: {working: 'Compiling and analyzing…', ready: n => `Analysis complete: ${n} findings.`, failed: 'Analysis failed', empty: 'No findings match the current filter.', noFindings: 'No findings were reported for this source.', evidence: 'Verified source', location: 'Location', why: 'Why it occurs', impact: 'Possible impact', review: 'How to resolve', validation: 'Validation', limits: 'Limits', options: 'Repair plans', unknown: 'No verified source span', noSource: 'Add Solidity source before analyzing.'},
    es: {working: 'Compilando y analizando…', ready: n => `Análisis terminado: ${n} hallazgos.`, failed: 'No se pudo analizar', empty: 'Ningún hallazgo coincide con el filtro.', noFindings: 'No se han comunicado hallazgos para este código.', evidence: 'Código fuente verificado', location: 'Ubicación', why: 'Por qué se produce', impact: 'Posible efecto', review: 'Cómo resolverlo', validation: 'Validación', limits: 'Límites', options: 'Planes de corrección', unknown: 'No hay posición verificada', noSource: 'Añade código Solidity antes de analizar.'}
  };
  const say = key => labels[state.language][key];
  const add = (parent, tag, content, className) => {
    const node = document.createElement(tag);
    if (content !== undefined && content !== null) node.textContent = String(content);
    if (className) node.className = className;
    parent.append(node);
    return node;
  };
  const severity = item => String(item.severity || 'information').toLowerCase();
  const group = item => ['critical', 'high', 'error'].includes(severity(item)) ? 'high' : severity(item) === 'warning' ? 'warning' : 'other';
  const localized = item => item.localized?.[state.language] || {message: item.message || item.code, description: item.description || ''};
  const setStatus = (message, kind = '') => { $('status').textContent = message; $('status').className = 'status ' + kind; };

  function detail(item) {
    const root = $('detail');
    root.replaceChildren();
    if (!item) {root.textContent = state.language === 'es' ? root.dataset.es : root.dataset.en; return;}
    const loc = localized(item);
    add(root, 'h3', loc.message || item.code);
    add(root, 'p', `${item.code} · ${item.severity || 'information'}`, 'muted');
    const list = add(root, 'dl');
    const row = (title, value) => {if (!value) return; add(list, 'dt', title); add(list, 'dd', value);};
    row(say('location'), item.evidence?.status === 'verified' ? `${item.evidence.sourceUri}:${item.evidence.line}:${item.evidence.column}` : say('unknown'));
    row(state.language === 'es' ? 'Descripción' : 'Description', loc.description);
    const g = item.guidance?.[state.language] || {};
    row(say('why'), g.why);
    row(say('impact'), g.impact);
    row(say('review'), g.review);
    row(say('validation'), g.validation);
    row(say('limits'), g.limitations);
    if (item.evidence?.status === 'verified') {
      add(root, 'h3', say('evidence'));
      add(root, 'pre', item.evidence.codeLine || item.evidence.code || '', 'code');
    }
    const plans = state.report?.repairCatalog?.[item.code] || [];
    if (plans.length) {
      add(root, 'h3', say('options'));
      for (const plan of plans) {
        const box = add(root, 'div', null, 'option');
        add(box, 'strong', plan.title?.[state.language] || plan.id);
        add(box, 'span', plan.rationale?.[state.language] || '');
      }
    }
  }

  function render() {
    const report = state.report;
    const findings = Array.isArray(report?.findings) ? report.findings : [];
    $('countAll').textContent = findings.length;
    $('countHigh').textContent = findings.filter(f => group(f) === 'high').length;
    $('countWarning').textContent = findings.filter(f => group(f) === 'warning').length;
    $('countOther').textContent = findings.filter(f => group(f) === 'other').length;
    const filter = $('search').value.toLocaleLowerCase();
    const level = $('severity').value;
    const visible = findings.filter(f => (level === 'all' || group(f) === level) &&
      `${f.code} ${localized(f).message} ${localized(f).description}`.toLocaleLowerCase().includes(filter));
    const root = $('findings');
    root.replaceChildren();
    if (!visible.length) add(root, 'p', report ? (findings.length ? say('empty') : say('noFindings')) :
      (state.language === 'es' ? 'Analiza un contrato para ver los hallazgos.' : 'Analyze a contract to see findings.'), 'muted');
    for (const finding of visible) {
      const selected = state.selected === finding;
      const button = add(root, 'button', null, 'finding' + (selected ? ' active' : ''));
      button.type = 'button'; button.setAttribute('role', 'listitem');
      add(button, 'span', finding.severity || 'information', `pill ${severity(finding)}`);
      add(button, 'span', localized(finding).message || finding.code);
      add(button, 'small', `${finding.code} · ${finding.evidence?.status === 'verified' ? `${finding.evidence.sourceUri}:${finding.evidence.line}` : say('unknown')}`);
      button.addEventListener('click', () => {state.selected = finding; render();});
    }
    detail(state.selected);
  }

  async function analyze() {
    const source = $('source').value;
    if (!source.trim()) {setStatus(say('noSource'), 'error'); return;}
    $('analyze').disabled = true;
    setStatus(say('working'));
    try {
      const response = await fetch('/api/assurance/analyze', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({source})});
      const report = await response.json();
      if (!response.ok) throw new Error(report.error || `HTTP ${response.status}`);
      state.report = report; state.selected = null;
      $('downloadReport').disabled = false;
      render(); setStatus(say('ready')(report.findings?.length || 0), 'success');
    } catch (error) {setStatus(`${say('failed')}: ${error.message}`, 'error');}
    finally {$('analyze').disabled = false;}
  }
  const download = (name, value, mime) => {
    const url = URL.createObjectURL(new Blob([value], {type: mime}));
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  function language(value) {
    state.language = value; localStorage.setItem('smacly.studio.language', value);
    document.documentElement.lang = value;
    document.querySelectorAll('[data-en][data-es]').forEach(node => {node.textContent = node.dataset[value];});
    $('search').placeholder = value === 'es' ? 'Buscar hallazgos' : 'Search findings';
    render();
  }
  $('source').value = sessionStorage.getItem('smacly.assurance.source.v1') || '';
  sessionStorage.removeItem('smacly.assurance.source.v1');
  $('language').value = state.language;
  $('language').addEventListener('change', event => language(event.target.value));
  $('analyze').addEventListener('click', analyze);
  $('search').addEventListener('input', render);
  $('severity').addEventListener('change', render);
  $('downloadSource').addEventListener('click', () => download('Contract.sol', $('source').value, 'text/plain;charset=utf-8'));
  $('downloadReport').addEventListener('click', () => {if (state.report) download('assurance-report.json', JSON.stringify(state.report, null, 2), 'application/json;charset=utf-8');});
  language(state.language);
})();
