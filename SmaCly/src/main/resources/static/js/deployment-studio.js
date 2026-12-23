(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = {language: localStorage.getItem('smacly.studio.language') === 'es' ? 'es' : 'en', contracts: [], account: null, chain: null, wallet: null, compiledSource: null, busy: false};
  const words = {
    en: {empty: 'Add Solidity source first.', compiling: 'Compiling…', compiled: n => `${n} contracts compiled.`, failed: 'Compilation failed', walletMissing: 'No compatible browser wallet was found.', walletReady: 'Wallet connected.', noContract: 'Select a compiled contract.', sourceChanged: 'Source changed after compilation. Compile it again.', notReady: 'Connect a wallet, compile and review the transaction.', requesting: 'Requesting confirmation from wallet…', pending: 'Transaction submitted. Waiting for receipt…', done: 'Deployment confirmed.', reverted: 'Transaction reverted.', estimate: 'Estimated gas', networkChanged: 'Wallet account or network changed. Review again.'},
    es: {empty: 'Añade primero código Solidity.', compiling: 'Compilando…', compiled: n => `${n} contratos compilados.`, failed: 'Falló la compilación', walletMissing: 'No se encontró una cartera compatible en el navegador.', walletReady: 'Cartera conectada.', noContract: 'Selecciona un contrato compilado.', sourceChanged: 'El código ha cambiado después de compilar. Compílalo de nuevo.', notReady: 'Conecta la cartera, compila y revisa la transacción.', requesting: 'Solicitando confirmación a la cartera…', pending: 'Transacción enviada. Esperando el recibo…', done: 'Despliegue confirmado.', reverted: 'La transacción se ha revertido.', estimate: 'Gas estimado', networkChanged: 'Ha cambiado la cuenta o la red de la cartera. Revísalas de nuevo.'}
  };
  const t = key => words[state.language][key];
  const status = (id, value, kind = '') => {$(id).textContent = value; $(id).className = 'status ' + kind;};
  const item = (parent, tag, value, className) => {const e = document.createElement(tag); if (value !== undefined && value !== null) e.textContent = String(value); if (className) e.className = className; parent.append(e); return e;};
  const selected = () => state.contracts[Number($('contract').value)] || null;
  const ctor = contract => (Array.isArray(contract?.abi) ? contract.abi : []).find(x => x.type === 'constructor') || {inputs: [], stateMutability: 'nonpayable'};
  const validHex = x => typeof x === 'string' && /^(?:0x)?[0-9a-fA-F]+$/.test(x) && x.replace(/^0x/, '').length % 2 === 0;
  function etherToHex(value) {
    const text = value.trim();
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(text)) throw Error('Ether amount must have at most 18 decimal places / El importe debe tener como máximo 18 decimales.');
    const [whole, fraction = ''] = text.split('.');
    return '0x' + (BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'))).toString(16);
  }
  function constructorValues(inputs) {
    return inputs.map((descriptor, index) => {
      const value = $(`arg-${index}`).value.trim();
      if (descriptor.type === 'bool') {
        if (value !== 'true' && value !== 'false') throw Error(`${descriptor.name || index}: true/false required`);
        return value === 'true';
      }
      if (descriptor.type.includes('[') || descriptor.type.startsWith('tuple')) {
        try {return JSON.parse(value);} catch {throw Error(`${descriptor.name || index}: valid JSON required`);}
      }
      return value;
    });
  }
  function transaction() {
    const contract = selected();
    if (!contract) throw Error(t('noContract'));
    if ($('source').value !== state.compiledSource) throw Error(t('sourceChanged'));
    if (!state.account || !state.chain) throw Error(t('notReady'));
    const bytecode = contract.bytecode;
    if (!validHex(bytecode)) throw Error('Invalid or unlinked deployment bytecode / Bytecode inválido o sin enlazar.');
    const creation = '0x' + bytecode.replace(/^0x/, '');
    const constructor = ctor(contract);
    const args = constructorValues(constructor.inputs || []);
    const encoded = window.SmaCAbi.encodeConstructor(constructor.inputs || [], args);
    const value = etherToHex($('value').value);
    if (BigInt(value) !== 0n && constructor.stateMutability !== 'payable') throw Error('Constructor is not payable / El constructor no es payable.');
    return {from: state.account, data: creation + encoded.slice(2), value};
  }
  function refreshReady() {
    $('deploy').disabled = state.busy || !$('confirm').checked || !selected() || !state.account || !state.chain || $('source').value !== state.compiledSource;
  }
  function showConstructor() {
    const root = $('constructorFields'); root.replaceChildren();
    const contract = selected();
    if (!contract) {$('preview').textContent = t('noContract'); refreshReady(); return;}
    const constructor = ctor(contract);
    (constructor.inputs || []).forEach((descriptor, index) => {
      const row = item(root, 'div', null, 'field');
      const label = item(row, 'label', `${descriptor.name || `arg${index}`} · ${descriptor.type}`); label.htmlFor = `arg-${index}`;
      const input = item(row, 'input', null, 'input'); input.id = `arg-${index}`; input.type = 'text'; input.autocomplete = 'off';
      input.placeholder = descriptor.type === 'bool' ? 'true / false' : descriptor.type.includes('[') || descriptor.type.startsWith('tuple') ? 'JSON' : descriptor.type;
      input.addEventListener('input', () => {$('confirm').checked = false; refreshReady();});
    });
    $('preview').textContent = `${contract.nombreContrato || ''} · ${String(contract.bytecode || '').replace(/^0x/, '').length / 2} bytes · ${constructor.stateMutability || 'nonpayable'}`;
    $('confirm').checked = false; refreshReady();
  }
  async function compile() {
    const source = $('source').value;
    if (!source.trim()) {status('compileStatus', t('empty'), 'error'); return;}
    $('compile').disabled = true; status('compileStatus', t('compiling'));
    state.contracts = []; state.compiledSource = null; $('contract').replaceChildren(); $('contract').disabled = true; showConstructor();
    try {
      const response = await fetch('/api/compilarSolidity', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({codigoFuenteContrato: source, nombreArchivoContrato: 'Contract.sol', optimizadorActivo: true, ejecucionesOptimizador: 200})});
      const result = await response.json();
      if (!response.ok || result.resultadoCompilacion !== true) {
        const detail = (result.informacion || []).filter(x => String(x.claseMensaje).toLowerCase() === 'error').map(x => x.mensaje).join('\n');
        throw Error(detail || `HTTP ${response.status}`);
      }
      state.contracts = (result.contratos || []).filter(x => validHex(x.bytecode));
      state.compiledSource = source;
      state.contracts.forEach((contract, index) => {const option = item($('contract'), 'option', contract.nombreContrato || `Contract ${index + 1}`); option.value = String(index);});
      $('contract').disabled = !state.contracts.length;
      showConstructor(); status('compileStatus', t('compiled')(state.contracts.length), 'success');
    } catch (error) {status('compileStatus', `${t('failed')}: ${error.message}`, 'error');}
    finally {$('compile').disabled = false; refreshReady();}
  }
  async function readWallet() {
    if (!window.ethereum?.request) {status('walletStatus', t('walletMissing'), 'error'); return;}
    try {
      const accounts = await window.ethereum.request({method: 'eth_requestAccounts'});
      const chain = await window.ethereum.request({method: 'eth_chainId'});
      state.wallet = window.ethereum; state.account = accounts?.[0] || null; state.chain = chain;
      if (!state.account) throw Error('No account selected / No se ha seleccionado cuenta.');
      renderWallet();
      status('walletStatus', t('walletReady'), 'success');
      $('confirm').checked = false; refreshReady();
    } catch (error) {status('walletStatus', error.message, 'error');}
  }
  function renderWallet() {
    const root = $('walletDetails'); root.replaceChildren();
    if (!state.account || !state.chain) return;
    item(root, 'dt', state.language === 'es' ? 'Cuenta' : 'Account'); item(root, 'dd', state.account);
    item(root, 'dt', state.language === 'es' ? 'Cadena' : 'Chain'); item(root, 'dd', `${state.chain} (${parseInt(state.chain, 16)})`);
  }
  async function deploy() {
    if (!$('confirm').checked || state.busy) return;
    state.busy = true; refreshReady();
    try {
      const tx = transaction();
      const currentChain = await state.wallet.request({method: 'eth_chainId'});
      const accounts = await state.wallet.request({method: 'eth_accounts'});
      if (currentChain !== state.chain || accounts?.[0]?.toLowerCase() !== state.account.toLowerCase()) throw Error(t('networkChanged'));
      const gas = await state.wallet.request({method: 'eth_estimateGas', params: [tx]});
      status('deployStatus', `${t('estimate')}: ${BigInt(gas).toString()}. ${t('requesting')}`);
      const hash = await state.wallet.request({method: 'eth_sendTransaction', params: [tx]});
      const result = $('result'); result.replaceChildren();
      item(result, 'p', t('pending')); item(result, 'code', hash, 'code');
      for (let attempt = 0; attempt < 60; attempt++) {
        const receipt = await state.wallet.request({method: 'eth_getTransactionReceipt', params: [hash]});
        if (receipt) {
          const ok = BigInt(receipt.status || 0) === 1n && !!receipt.contractAddress;
          item(result, 'p', ok ? `${t('done')} ${receipt.contractAddress}` : t('reverted'));
          status('deployStatus', ok ? t('done') : t('reverted'), ok ? 'success' : 'error');
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
      status('deployStatus', t('pending'));
    } catch (error) {status('deployStatus', error.message, 'error');}
    finally {state.busy = false; $('confirm').checked = false; refreshReady();}
  }
  function language(value) {
    state.language = value; localStorage.setItem('smacly.studio.language', value); document.documentElement.lang = value;
    document.querySelectorAll('[data-en][data-es]').forEach(node => {node.textContent = node.dataset[value];});
    renderWallet(); refreshReady();
  }
  $('source').value = sessionStorage.getItem('smacly.deployment.source.v1') || '';
  sessionStorage.removeItem('smacly.deployment.source.v1');
  $('language').value = state.language;
  $('language').addEventListener('change', event => language(event.target.value));
  $('compile').addEventListener('click', compile);
  $('connect').addEventListener('click', readWallet);
  $('contract').addEventListener('change', showConstructor);
  $('source').addEventListener('input', () => {$('confirm').checked = false; refreshReady();});
  $('value').addEventListener('input', () => {$('confirm').checked = false; refreshReady();});
  $('confirm').addEventListener('change', refreshReady);
  $('deploy').addEventListener('click', deploy);
  if (window.ethereum?.on) {
    for (const event of ['accountsChanged', 'chainChanged']) window.ethereum.on(event, () => {state.account = null; state.chain = null; $('confirm').checked = false; status('walletStatus', t('networkChanged')); refreshReady();});
  }
  language(state.language);
})();
