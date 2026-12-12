/* Shared by the extension options page, local preview and macOS settings window. */
(async function () {
  'use strict';
  const core = HoldToThink;
  const $ = id => document.getElementById(id);
  let config;
  try { config = window.nativeSettings ? core.restore(window.nativeSettings) : await core.load(); }
  catch (error) { config = core.validate(core.defaults); $('error').textContent = `Couldn’t load settings. Showing defaults. ${error.message}`; }
  let stageKey = 'stages';
  const editingChat = () => stageKey === 'chatStages';
  const profile = () => editingChat() ? 'chat' : 'work';
  const previewStage = stage => core.resolveStage(stage, {name:profile()}, config.fixedTap[profile()]);
  const modelChoices = () => editingChat() ? [core.currentChatModel, 'GPT-6.2', 'GPT-6', 'Latest'] : core.models;
  const usesPreviousAstra = stage => core.sameLabel(stage.model, core.previousAstra);
  const effortChoices = () => editingChat() ? core.chatLevels : core.efforts;
  const chatSchemes = [core.chatScheme, { name:'Plus (3 stages)', stages:core.chatScheme.stages.slice(0, 3) }];
  const schemes = () => editingChat() ? chatSchemes : core.schemes;
  let selectedId = config[stageKey][0].id;
  let range = Math.max(100, config[stageKey].at(-1).ms);
  let drag = null;
  let hold = null;
  let frame = 0;
  let enterHeld = false;
  let composing = false;
  let activePreviewId = null;
  let writeQueue = Promise.resolve();
  let undoStages = null;
  let hostPalette = null;
  let manualTheme = false;
  const trial = $('timing-trial');
  let manualStart = null;
  let manualMs = null;
  let holdMs = null;
  const charge = HoldToThinkCharge.create({
    panel: $('power-popover'), effort: $('preview-effort'), model: $('preview-model'),
    rail: $('preview-fill').parentElement, fill: $('preview-fill'),
    thumb: $('preview-thumb'), ticks: $('preview-ticks'), resetAfterRelease: 1200,
    onStageChange(stage) {
      $('preview-cost').textContent = stage.usePageSelection ? 'Uses the effort selected in ChatGPT' : HoldToThinkUsage.effortHint(stage, profile());
    },
  });
  let previewConfig = '';

  function persist() {
    const snapshot = structuredClone(config);
    // Any later stage edit supersedes this undo, including drag and import.
    if (undoStages && undoStages.applied !== JSON.stringify(config[stageKey])) undoStages = null;
    $('undo-progressive').hidden = !undoStages;
    $('save-status').textContent = 'Saving…';
    writeQueue = writeQueue.catch(() => {}).then(() => core.save(snapshot)).then(() => {
      $('save-status').textContent = 'Saved on this device';
    }).catch(error => {
      $('save-status').textContent = 'Save failed';
      $('error').textContent = `Couldn’t save settings. ${error.message}`;
    });
  }
  function selected() { return config[stageKey].find(stage => stage.id === selectedId); }
  function selectStage(id) { selectedId = id; render(); }
  function renderMarkers() {
    $('markers').replaceChildren();
    config[stageKey].map(previewStage).forEach(stage => {
      const marker = document.createElement('button');
      marker.className = 'marker';
      marker.dataset.id = stage.id;
      marker.dataset.base = String(stage.ms === 0);
      marker.setAttribute('aria-label', `${core.formatTime(stage.ms)}, ${stage.model}, ${stage.effort}${stage.ms ? '. Use the left and right arrow keys to adjust the time' : ''}`);
      marker.setAttribute('aria-pressed', String(stage.id === selectedId));
      marker.style.left = `${stage.ms / range * 100}%`;
      const label = document.createElement('span');
      label.className = 'marker-label';
      label.textContent = core.formatTime(stage.ms);
      // Only the selected marker shows a label, so nearby thresholds stay legible.
      label.hidden = stage.id !== selectedId;
      marker.append(label);
      marker.addEventListener('click', () => { if (!drag) selectStage(stage.id); });
      marker.addEventListener('pointerdown', event => startDrag(event, stage));
      marker.addEventListener('keydown', event => {
        if (drag || stage.ms === 0 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        selectedId = stage.id;
        const delta = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 100 : 10);
        const ms = availableTime(stage.ms + delta, stage.id, 60000, Math.sign(delta));
        if (ms !== stage.ms) updateStage({ ms });
      });
      $('markers').append(marker);
    });
  }
  function renderRows() {
    $('stage-list').replaceChildren();
    config[stageKey].map(previewStage).forEach((stage, index) => {
      const item = document.createElement('div');
      item.className = 'stage-item';
      const row = document.createElement('button');
      row.className = 'stage-row';
      row.dataset.id = stage.id;
      if (activePreviewId === stage.id) row.dataset.previewActive = 'true';
      row.setAttribute('aria-pressed', String(stage.id === selectedId));
      const values = [['stage-dot', ''], ['stage-time', core.formatTime(stage.ms)], ['stage-model', stage.model], ['stage-effort', stage.effort]];
      values.forEach(([className, value]) => {
        const span = document.createElement('span');
        span.className = className;
        span.textContent = value;
        if (className === 'stage-model') span.title = value;
        row.append(span);
      });
      row.addEventListener('click', () => selectStage(stage.id));
      const handle = document.createElement('button');
      handle.type = 'button'; handle.className = 'order-handle'; handle.dataset.id = stage.id;
      handle.title = 'Drag or use the up and down arrow keys to reorder. Hold Enter to preview.';
      handle.setAttribute('aria-label', `Reorder ${core.formatTime(stage.ms)} stage, ${stage.model}, ${stage.effort}`);
      handle.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown Enter');
      handle.disabled = config[stageKey].length === 1;
      handle.addEventListener('pointerdown', event => beginOrder(event, stage.id));
      handle.addEventListener('keydown', event => {
        if (drag || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        moveStage(index, index + (event.key === 'ArrowUp' ? -1 : 1));
      });
      item.append(row, handle); $('stage-list').append(item);
    });
  }
  function renderFields() {
    const stage = previewStage(selected());
    $('edit-heading').textContent = stage.ms === 0 ? 'Edit tap' : `Edit ${core.formatTime(stage.ms)} stage`;
    $('time').value = stage.ms;
    $('time').disabled = stage.ms === 0;
    $('delete').disabled = stage.ms === 0;
    $('delete').hidden = stage.ms === 0;
    $('tap-option').hidden = stage.ms !== 0;
    $('fixed-tap').checked = config.fixedTap[profile()];
    $('model').disabled = $('effort').disabled = !!stage.usePageSelection;
    $('model').value = stage.model;
    $('effort').value = stage.effort;
    $('time-hint').textContent = stage.usePageSelection ? 'A tap uses the model and effort selected in ChatGPT.'
      : stage.ms === 0
      ? 'A tap starts at 0 ms.'
      : 'Enter model and effort names as they appear in ChatGPT.';
  }
  function renderTicks() {
    const stages = config[stageKey].map(previewStage);
    const snapshot = JSON.stringify(stages);
    if (snapshot !== previewConfig) {
      charge.configure(stages);
      previewConfig = snapshot;
      trial.hidden = config[stageKey].length === 1;
      if (trial.hidden) trial.open = false;
      if (trial.open) resetTrial();
    }
  }
  function render() {
    const focused = document.activeElement;
    if (drag?.kind === 'order') drag.cancel();
    range = Math.max(range, config[stageKey].at(-1).ms, 100);
    $('range').value = range / 1000;
    $('enabled').checked = config.enabled;
    $('sound').checked = config.sound;
    $('upgrade-astra').hidden = editingChat() || !config.stages.some(usesPreviousAstra);
    renderColor();
    renderMarkers(); renderRows(); renderFields(); renderTicks();
    if (focused?.matches('.marker,.stage-row,.order-handle')) {
      const peers = document.getElementsByClassName(focused.classList[0]);
      [...peers].find(item => item.dataset.id === focused.dataset.id)?.focus({ preventScroll: true });
    }
  }
  function moveStage(from, to) {
    if (from === to || to < 0 || to >= config[stageKey].length) return;
    cancelHold();
    selectedId = config[stageKey][from].id;
    config[stageKey] = core.reorderStages(config[stageKey], from, to);
    render(); persist();
    const stage = previewStage(selected());
    $('preview-caption').textContent = `Moved to ${core.formatTime(stage.ms)} · ${stage.model} · ${stage.effort}`;
  }
  function beginOrder(event, id) {
    if (event.button !== 0 || drag) return;
    if (document.activeElement?.matches('.fields input')) document.activeElement.blur();
    event.preventDefault(); cancelHold();
    const list = $('stage-list');
    const items = [...list.children];
    const from = config[stageKey].findIndex(stage => stage.id === id);
    const source = items[from];
    source.querySelector('.order-handle').focus({ preventScroll: true });
    const top = list.getBoundingClientRect().top;
    const bounds = items.map((item, i) => {
      const r = item.getBoundingClientRect();
      return { top:r.top - top, center:r.top - top + r.height / 2, height:r.height, ms:config[stageKey][i].ms };
    });
    let pointerY = event.clientY;
    let to = from;
    let scrollFrame = 0;
    let moving = false;
    function position() {
      const dy = pointerY - list.getBoundingClientRect().top - (event.clientY - top);
      if (!moving && Math.abs(dy) < 4) return;
      moving = true; source.classList.add('order-source');
      const center = bounds[from].center + dy;
      const last = bounds.at(-1);
      const offset = Math.max(bounds[0].top - bounds[from].top, Math.min(last.top + last.height - bounds[from].height - bounds[from].top, dy));
      source.style.transform = `translateY(${offset}px)`;
      const target = bounds.reduce((index, row, i) => index + Number(i !== from && row.center < center), 0);
      if (target === to) return;
      to = target;
      items.forEach((item, i) => {
        let slot = i;
        if (i === from) slot = to;
        else if (from < i && i <= to) slot--;
        else if (to <= i && i < from) slot++;
        if (i !== from) item.style.transform = `translateY(${Math.sign(slot - i) * bounds[from].height}px)`;
        const time = core.formatTime(bounds[slot].ms);
        const label = item.querySelector('.stage-time');
        if (label.textContent !== time) label.textContent = time;
      });
    }
    function scroll() {
      scrollFrame = 0;
      const edge = 52;
      const speed = pointerY < edge ? -Math.min(14, (edge - pointerY) / 3) : Math.min(14, Math.max(0, pointerY - innerHeight + edge) / 3);
      if (!speed || !moving) return;
      const before = scrollY;
      window.scrollBy(0, speed);
      if (before !== scrollY) { position(); scrollFrame = requestAnimationFrame(scroll); }
    }
    function move(next) {
      if (next.pointerId !== event.pointerId) return;
      pointerY = next.clientY; position();
      if (!scrollFrame) scrollFrame = requestAnimationFrame(scroll);
    }
    function end(next) {
      if (next.pointerId !== event.pointerId) return;
      if (next.type === 'pointerup') { pointerY = next.clientY; position(); }
      finish(next.type === 'pointerup');
    }
    function finish(commit) {
      drag = null; cancelAnimationFrame(scrollFrame);
      list.removeEventListener('pointermove', move);
      for (const type of ['pointerup','pointercancel','lostpointercapture']) list.removeEventListener(type, end);
      if (list.hasPointerCapture(event.pointerId)) list.releasePointerCapture(event.pointerId);
      list.classList.remove('ordering'); source.classList.remove('order-source');
      items.forEach((item, i) => {
        item.style.removeProperty('transform');
        item.querySelector('.stage-time').textContent = core.formatTime(bounds[i].ms);
      });
      if (commit && moving) moveStage(from, to);
    }
    drag = { kind:'order', cancel:() => finish(false) };
    list.classList.add('ordering'); list.setPointerCapture(event.pointerId);
    list.addEventListener('pointermove', move);
    for (const type of ['pointerup','pointercancel','lostpointercapture']) list.addEventListener(type, end);
  }
  function updateStage(patch) {
    try {
      const candidate = { ...config, [stageKey]: config[stageKey].map(stage => stage.id === selectedId ? { ...stage, ...patch } : stage) };
      config = core.validate(candidate);
      $('error').textContent = '';
      cancelHold(); render(); persist();
      $('preview-caption').textContent = 'Stage updated. Hold Enter to try it.';
      return true;
    } catch (error) { renderFields(); $('error').textContent = error.message; return false; }
  }
  function availableTime(ms, id, limit = 60000, direction = 1) {
    const occupied = new Set(config[stageKey].filter(stage => stage.id !== id).map(stage => stage.ms));
    const target = Math.max(1, Math.min(limit, ms));
    if (!occupied.has(target)) return target;
    for (let distance = 1; distance < limit; distance++) {
      for (const value of [target + direction * distance, target - direction * distance]) {
        if (value >= 1 && value <= limit && !occupied.has(value)) return value;
      }
    }
    return null;
  }
  function startDrag(event, stage) {
    if (event.button !== 0 || drag) return;
    // A field's change handler can replace the stages and markers on blur.
    const id = stage.id;
    if (document.activeElement?.matches('.fields input')) document.activeElement.blur();
    stage = config[stageKey].find(item => item.id === id);
    cancelHold();
    selectedId = stage.id;
    if (stage.ms === 0) { render(); return; }
    const target = [...$('markers').children].find(item => item.dataset.id === id);
    event.preventDefault();
    target.focus({ preventScroll: true });
    const initialTime = stage.ms;
    const rect = $('timeline').getBoundingClientRect();
    drag = { startX: event.clientX, moved: false, cancel: () => finish(false) };
    target.setPointerCapture(event.pointerId);
    [...$('markers').children].forEach(item => {
      item.setAttribute('aria-pressed', String(item === target));
      item.querySelector('span').hidden = item !== target;
    });
    renderRows(); renderFields();
    function move(next) {
      if (!drag || next.pointerId !== event.pointerId) return;
      if (Math.abs(next.clientX - drag.startX) > 3) drag.moved = true;
      if (!drag.moved) return;
      target.classList.add('dragging');
      const offset = next.clientX - drag.startX;
      const ms = Math.round((initialTime + offset / rect.width * range) / 10) * 10;
      const time = availableTime(ms, stage.id, range, offset < 0 ? -1 : 1);
      if (time === stage.ms) return;
      stage.ms = time;
      config[stageKey].sort((a, b) => a.ms - b.ms);
      target.style.left = `${stage.ms / range * 100}%`;
      target.querySelector('span').textContent = `${stage.ms} ms`;
      renderRows(); renderFields(); renderTicks();
    }
    function end(next) {
      if (next.pointerId !== event.pointerId) return;
      if (next.type === 'pointerup') move(next);
      finish(next.type === 'pointerup');
    }
    function finish(commit) {
      if (!drag) return;
      const changed = stage.ms !== initialTime;
      if (!commit && changed) {
        stage.ms = initialTime;
        config[stageKey].sort((a, b) => a.ms - b.ms);
      }
      drag = null;
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      target.removeEventListener('lostpointercapture', end);
      if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
      render();
      if (commit && changed) persist();
    }
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
    target.addEventListener('lostpointercapture', end);
  }

  function beginHold(source, event) {
    if (hold || drag) return;
    if (manualStart !== null) resetTrial();
    hold = { start: core.inputTime(event), source, pointerId: event.pointerId, nextById: new Map(config[stageKey].map((stage, i) => [stage.id, config[stageKey][i + 1]])) };
    $('try').classList.add('holding');
    $('try').querySelector('span:last-child').textContent = 'Release to select';
    charge.begin(config.sound);
    function tick() {
      if (!hold) return;
      // A queued frame's timestamp can predate keydown. Read the clock at paint.
      const elapsed = performance.now() - hold.start;
      const stage = charge.update(elapsed);
      if (stage.id !== activePreviewId) {
        const next = hold.nextById.get(stage.id);
        $('preview-caption').textContent = next
          ? `Next · ${next.model === stage.model ? next.effort : next.model + ' · ' + next.effort}`
          : 'Last stage · Release to select';
        document.querySelectorAll('.stage-row').forEach((row, index) => {
          row.dataset.previewActive = String(config[stageKey][index].id === stage.id);
        });
        activePreviewId = stage.id;
      }
      if (hold.nextById.get(stage.id)) frame = requestAnimationFrame(tick);
    }
    tick();
  }
  function finishHold(event) {
    if (!hold) return;
    const elapsed = Math.max(0, core.inputTime(event) - hold.start);
    const stage = charge.release(elapsed);
    if (trial.open) {
      const hit = stage.id === config[stageKey].at(-1).id;
      holdMs = hit ? Math.round(elapsed) : null;
      showTrialResult(hit ? '' : 'Released before the target. Try holding a little longer.');
    }
    hold = null; cancelAnimationFrame(frame);
    $('try').classList.remove('holding');
    $('try').querySelector('span:last-child').textContent = 'Try again';
    $('preview-caption').textContent = `Last hold: ${(elapsed / 1000).toFixed(2)} s · ${stage.model} · ${stage.effort}`;
    document.querySelectorAll('.stage-row').forEach(row => delete row.dataset.previewActive);
    activePreviewId = null;
  }
  function cancelHold() {
    if (!hold) return;
    hold = null; cancelAnimationFrame(frame);
    $('try').classList.remove('holding');
    charge.cancel();
    $('try').querySelector('span:last-child').textContent = 'Hold Enter to try';
    document.querySelectorAll('.stage-row').forEach(row => delete row.dataset.previewActive);
    activePreviewId = null;
    $('preview-caption').textContent = 'Cancelled';
  }
  document.addEventListener('compositionstart', () => { composing = true; cancelHold(); });
  document.addEventListener('compositionend', () => { composing = false; });
  document.addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') { drag?.cancel(); cancelHold(); return; }
    if (event.key !== 'Enter' || composing || core.modifiedEnter(event)) return;
    if (enterHeld) { event.preventDefault(); return; }
    if (event.repeat) return;
    if (event.target !== $('sound') && event.target.closest('input,textarea,select,[contenteditable=true]')) {
      if (event.target.closest('.fields')) { event.preventDefault(); event.target.blur(); $('try').focus(); }
      return;
    }
    if (event.target.closest('button,a,summary') && !event.target.closest('#try,.order-handle,.profile-switch [aria-pressed="true"]')) return;
    event.preventDefault();
    enterHeld = true;
    beginHold('keyboard', event);
  });
  document.addEventListener('keyup', event => {
    if (event.key !== 'Enter') return;
    if (enterHeld) event.preventDefault();
    enterHeld = false;
    if (hold?.source !== 'keyboard') return;
    if (composing || core.modifiedEnter(event)) cancelHold();
    else finishHold(event);
  });
  for (const surface of [$('try'), $('power-popover')]) {
    surface.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('#reset-preview') || hold || drag) return;
      event.preventDefault(); surface.focus({ preventScroll: true });
      surface.setPointerCapture(event.pointerId); beginHold('pointer', event);
    });
    surface.addEventListener('pointerup', event => { if (hold?.pointerId === event.pointerId) finishHold(event); });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      surface.addEventListener(type, event => { if (hold?.pointerId === event.pointerId) cancelHold(); });
    }
  }
  function interrupt() { enterHeld = false; composing = false; drag?.cancel(); cancelHold(); }
  window.addEventListener('blur', interrupt);
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
  $('reset-preview').addEventListener('click', () => { cancelHold(); charge.reset(); $('preview-caption').textContent = 'Release to select a stage'; $('try').querySelector('span:last-child').textContent = 'Hold Enter to try'; });
  function showTrialResult(message = '') {
    const seconds = ms => (Math.round(ms / 10) / 100).toFixed(2) + ' s';
    $('trial-manual').textContent = manualMs === null ? '—' : seconds(manualMs);
    $('trial-hold').textContent = holdMs === null ? '—' : seconds(holdMs);
    if (manualMs !== null && holdMs !== null) {
      const delta = (Math.round(manualMs / 10) - Math.round(holdMs / 10)) * 10;
      message = delta === 0 ? 'Both took the same time.' : `${delta > 0 ? 'Holding Enter' : 'The menu'} was faster by ${seconds(Math.abs(delta))}`;
    }
    $('trial-difference').textContent = message;
  }
  function resetTrial() {
    manualStart = manualMs = holdMs = null;
    const stages = config[stageKey].map(previewStage);
    const first = stages[0], last = stages.at(-1);
    $('trial-target').textContent = `Target · ${last.model} · ${last.effort} (${core.formatTime(last.ms)})`;
    for (const [field, catalog] of [['model', modelChoices()], ['effort', effortChoices()]]) {
      const select = $('trial-' + field);
      select.replaceChildren();
      for (const value of new Set([...catalog, ...stages.map(stage => stage[field])])) {
        select.add(new Option(value, value));
      }
      select.value = first[field];
      select.disabled = !editingChat() && field === 'effort' && core.sameLabel(first.model, 'Instant');
    }
    showTrialResult();
  }
  trial.addEventListener('toggle', () => { if (trial.open) resetTrial(); else manualStart = null; });
  $('trial-reset').addEventListener('click', () => { resetTrial(); $('trial-model').focus(); });
  trial.addEventListener('pointerdown', event => {
    if (event.button === 0 && event.target.matches('select') && manualStart === null && manualMs === null) manualStart = core.inputTime(event);
  });
  trial.addEventListener('keydown', event => {
    if (!event.target.matches('select') || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Escape') { resetTrial(); return; }
    if (event.key.length !== 1 && !['ArrowUp','ArrowDown','Enter','Home','End','PageUp','PageDown','F4'].includes(event.key)) return;
    if (manualStart === null && manualMs === null) manualStart = core.inputTime(event);
  });
  trial.addEventListener('change', event => {
    const model = $('trial-model').value, effort = $('trial-effort');
    const last = config[stageKey].at(-1);
    const instant = !editingChat() && core.sameLabel(model, 'Instant');
    effort.disabled = instant;
    if (!core.sameLabel(model, last.model) || (!instant && !core.sameLabel(effort.value, last.effort))) return;
    if (manualStart === null) {
      resetTrial();
      showTrialResult('Open a menu first, then choose the target.');
      return;
    }
    manualMs = Math.max(0, Math.round(core.inputTime(event) - manualStart));
    manualStart = null;
    $('trial-model').disabled = effort.disabled = true;
    showTrialResult();
    $('try').focus({ preventScroll:true });
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && manualStart !== null) resetTrial(); });
  $('time').addEventListener('change', () => {
    if ($('time').value.trim()) updateStage({ ms: Number($('time').value) });
    else { renderFields(); $('error').textContent = 'Enter a hold time. The previous time has been restored.'; }
  });
  $('model').addEventListener('change', () => updateStage({ model: $('model').value }));
  $('effort').addEventListener('change', () => updateStage({ effort: $('effort').value }));
  $('range').addEventListener('change', () => {
    const value = Math.round(Number($('range').value) * 1000);
    if (!Number.isFinite(value) || value < 100 || value > 60000) { $('range').value = range / 1000; return; }
    range = Math.max(value, config[stageKey].at(-1).ms); render();
  });
  function addStage(suggestion) {
    const stage = { ...suggestion, id: crypto.randomUUID() };
    config = core.validate({ ...config, [stageKey]: [...config[stageKey], stage] });
    selectedId = stage.id;
    $('error').textContent = '';
    cancelHold(); render(); persist();
  }
  function openCustomStage(choice) {
    $('custom-form').reset();
    $('custom-time').value = availableTime(choice?.ms ?? config[stageKey].at(-1).ms + 500) ?? '';
    $('custom-model').value = choice?.model || '';
    $('custom-effort').value = choice?.effort || '';
    $('custom-error').textContent = '';
    $('custom-stage').showModal();
  }
  let pendingAddition = null;
  $('add').addEventListener('click', () => {
    if (editingChat()) return openCustomStage({ model: core.currentChatModel });
    const choice = core.suggestStage(config[stageKey]);
    if (!choice) return openCustomStage();
    const id = crypto.randomUUID();
    const planned = core.planAddition(config[stageKey], { ...choice, id });
    if (!planned) return openCustomStage(choice);
    const added = planned.find(s => s.id === id);
    const existing = new Set(config[stageKey]);
    const changed = planned.filter(s => s !== added && !existing.has(s));
    if (!changed.length) return addStage(added);
    const lastMs = planned.at(-1).ms;
    $('space-description').textContent = `At ${core.formatTime(added.ms)}, add ${added.model} · ${added.effort} and shift ${changed.length} later stage${changed.length === 1 ? '' : 's'}. The last stage${lastMs === config[stageKey].at(-1).ms ? ' stays at' : ' changes to'} ${core.formatTime(lastMs)}.`;
    pendingAddition = { planned, id, choice };
    $('space-stage').showModal();
  });
  $('space-stage').addEventListener('close', () => { if (!$('space-stage').open) pendingAddition = null; });
  $('space-cancel').addEventListener('click', () => $('space-stage').close());
  $('space-manual').addEventListener('click', () => {
    const { choice } = pendingAddition;
    $('space-stage').close(); openCustomStage(choice);
  });
  $('space-apply').addEventListener('click', () => {
    const { planned, id } = pendingAddition;
    $('space-stage').close();
    applyStages(planned, 'Stage added. Later stages shifted.', 'Undo add', { id });
    $('try').focus({ preventScroll:true });
  });
  $('custom-cancel').addEventListener('click', () => $('custom-stage').close());
  $('custom-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      addStage({ ms: $('custom-time').valueAsNumber, model: $('custom-model').value, effort: $('custom-effort').value });
      $('custom-stage').close();
    } catch (error) { $('custom-error').textContent = error.message; }
  });
  function applyStages(stages, message, undoLabel, view = {}) {
    drag?.cancel(); cancelHold();
    undoStages = { original: structuredClone(config[stageKey]), applied: JSON.stringify(stages), selectedId, range };
    $('undo-progressive').textContent = undoLabel;
    config = { ...config, [stageKey]: stages };
    selectedId = view.id ?? selectedId;
    range = view.range ?? range;
    $('error').textContent = '';
    render(); persist();
    $('preview-caption').textContent = message;
  }
  let schemeIndex = 0;
  function matchesCurrentStages({ stages }) {
    return stages.length === config[stageKey].length && stages.every((stage, i) => {
      const saved = config[stageKey][i];
      return stage.ms === saved.ms && stage.model === saved.model && stage.effort === saved.effort;
    });
  }
  function previewScheme(index) {
    schemeIndex = index;
    const stages = schemes()[index].stages;
    $('scheme-times').textContent = `Current: ${core.formatTime(config[stageKey].at(-1).ms)} → Preset: ${core.formatTime(stages.at(-1).ms)}`;
    [...$('scheme-choices').children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    $('scheme-preview').replaceChildren();
    for (const stage of stages.map(previewStage)) {
      const li = document.createElement('li');
      for (const value of [core.formatTime(stage.ms), stage.model, stage.effort]) {
        const part = document.createElement('span'); part.textContent = value; li.append(part);
      }
      $('scheme-preview').append(li);
    }
  }
  $('schemes').addEventListener('click', () => {
    drag?.cancel(); cancelHold();
    const index = schemes().findIndex(matchesCurrentStages);
    previewScheme(Math.max(0, index)); $('scheme-dialog').showModal();
    $('scheme-choices').children[schemeIndex].focus();
  });
  $('scheme-cancel').addEventListener('click', () => $('scheme-dialog').close());
  $('upgrade-astra').textContent = 'Use ' + core.astra;
  $('upgrade-astra').title = `Replace ${core.previousAstra} and keep all hold times and effort levels`;
  $('upgrade-astra').addEventListener('click', () => {
    const stages = config.stages.map(stage => usesPreviousAstra(stage) ? { ...stage, model:core.astra } : stage);
    try {
      core.validate({ ...config, stages });
    } catch (error) {
      $('error').textContent = error.message;
      return;
    }
    applyStages(stages, `Switched to ${core.astra}. Hold Enter to try it.`, 'Undo model change');
    $('try').focus({ preventScroll:true });
  });
  $('scheme-apply').addEventListener('click', () => {
    const scheme = schemes()[schemeIndex];
    $('scheme-dialog').close();
    if (matchesCurrentStages(scheme)) $('preview-caption').textContent = `Already using ${scheme.name}`;
    else applyStages(structuredClone(scheme.stages), `Applied ${scheme.name}`, 'Undo preset', {
      id: scheme.stages[0].id, range: scheme.stages.at(-1).ms,
    });
    $('try').focus({ preventScroll:true });
  });
  $('progressive').addEventListener('click', () => {
    $('try').focus({ preventScroll: true });
    let stages;
    try { stages = core.progressiveStages(config[stageKey]); }
    catch (error) { $('error').textContent = error.message; return; }
    const applied = JSON.stringify(stages);
    if (applied === JSON.stringify(config[stageKey])) {
      persist();
      $('preview-caption').textContent = 'Stages are already in ascending effort order.';
      return;
    }
    applyStages(stages, 'Assigned stages by effort.', 'Undo assignment');
  });
  $('undo-progressive').addEventListener('click', () => {
    if (!undoStages) return;
    $('try').focus({ preventScroll: true });
    config = { ...config, [stageKey]: undoStages.original };
    selectedId = undoStages.selectedId; range = undoStages.range;
    undoStages = null;
    cancelHold(); render(); persist();
    $('preview-caption').textContent = 'Previous stages restored.';
  });
  $('delete').addEventListener('click', () => {
    if (selected().ms === 0) return;
    config[stageKey] = config[stageKey].filter(stage => stage.id !== selectedId);
    selectedId = config[stageKey][0].id; cancelHold(); render(); persist();
  });
  $('enabled').addEventListener('change', () => { config.enabled = $('enabled').checked; persist(); });
  $('fixed-tap').addEventListener('change', () => {
    cancelHold();
    config.fixedTap[profile()] = $('fixed-tap').checked;
    render(); persist();
    $('preview-caption').textContent = 'Release to select a stage';
  });
  $('sound').addEventListener('change', () => {
    cancelHold(); charge.reset();
    config.sound = $('sound').checked;
    persist();
  });
  function renderColor() {
    const root = document.documentElement;
    if (hostPalette && !manualTheme) root.dataset.theme = hostPalette.scheme;
    const matched = root.dataset.theme === hostPalette?.scheme ? hostPalette?.accent : null;
    const accent = config.accent || matched;
    if (accent) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    $('auto-color').setAttribute('aria-pressed', String(config.accent === null));
    $('accent').value = accent || (getComputedStyle(root).colorScheme === 'dark' ? '#f4f4f0' : '#171716');
    $('accent').parentElement.style.setProperty('--swatch', $('accent').value);
  }
  function pickColor(value) {
    config.accent = value; renderColor();
  }
  $('accent').addEventListener('input', event => pickColor(event.target.value));
  $('accent').addEventListener('change', event => { pickColor(event.target.value); persist(); });
  $('auto-color').addEventListener('click', () => { pickColor(null); persist(); });
  function useHostPalette(palette) {
    if (!palette || !['dark','light'].includes(palette.scheme) || (palette.accent !== null && !/^#[0-9a-f]{6}$/i.test(palette.accent))) return;
    hostPalette = palette; renderColor();
  }
  window.chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes[core.paletteKey]) useHostPalette(changes[core.paletteKey].newValue);
  });
  if (window.chrome?.storage?.local?.get) {
    window.chrome.storage.local.get(core.paletteKey).then(values => useHostPalette(values[core.paletteKey])).catch(() => {});
  }
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', renderColor);
  $('theme').addEventListener('click', () => {
    manualTheme = true;
    const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches);
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    renderColor();
  });
  $('export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    if (window.webkit?.messageHandlers?.exportSettings) { window.webkit.messageHandlers.exportSettings.postMessage(config); return; }
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'hold-to-think.json'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  $('import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async event => {
    try {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 100000) throw new Error('Settings file is too large.');
      const imported = core.validate(JSON.parse(await file.text()));
      drag?.cancel(); cancelHold();
      config = imported;
      selectedId = config[stageKey][0].id;
      range = Math.max(100, config[stageKey].at(-1).ms);
      render(); persist(); $('error').textContent = '';
    } catch (error) { $('error').textContent = `Import failed. ${error.message}`; }
    event.target.value = '';
  });
  function renderProfileControls() {
    $('work-profile').setAttribute('aria-pressed', String(!editingChat()));
    $('chat-profile').setAttribute('aria-pressed', String(editingChat()));
    $('progressive').hidden = editingChat();
    $('scheme-choices').replaceChildren();
    schemes().forEach((scheme, i) => {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = scheme.name;
      button.addEventListener('click', () => previewScheme(i));
      $('scheme-choices').append(button);
    });
    for (const [id, values] of [['models', modelChoices()], ['efforts', effortChoices()]]) {
      $(id).replaceChildren(...values.map(value => new Option(value, value)));
    }
  }
  function switchProfile(key) {
    if (key === stageKey) return;
    drag?.cancel(); cancelHold();
    stageKey = key;
    previewConfig = null;
    selectedId = config[key][0].id; range = Math.max(100, config[key].at(-1).ms);
    undoStages = null; $('undo-progressive').hidden = true;
    $('error').textContent = '';
    $('preview-caption').textContent = 'Release to select a stage';
    $('try').querySelector('span:last-child').textContent = 'Hold Enter to try';
    renderProfileControls(); render();
  }
  $('chat-profile').addEventListener('click', () => switchProfile('chatStages'));
  $('work-profile').addEventListener('click', () => switchProfile('stages'));
  renderProfileControls();
  if (window.webkit?.messageHandlers?.settings) $('platform-note').textContent = 'Export these Mac settings to use them in the browser extension.';
  render();
})();
