(async function () {
  'use strict';
  const core = HoldToThink;
  const adapter = HoldToThinkAdapter;
  const usage = HoldToThinkUsage;
  const tokenFormat = new Intl.NumberFormat('en-US', {notation:'compact', maximumFractionDigits:1});
  const budgets = {};
  const budgetKeys = Object.values(usage.keys);
  function watchBudgets() {
    const changed = new Set();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      for (const key of budgetKeys) if (key in changes) {
        changed.add(key);
        budgets[key] = changes[key].newValue;
      }
    });
    chrome.storage.local.get(budgetKeys).then(values => {
      for (const key of budgetKeys) if (!changed.has(key)) budgets[key] = values[key];
    }).catch(() => {});
  }
  let config;
  try { config = await core.load(); } catch { return; }
  watchBudgets();
  let active = null;
  let suppressEnter = false;
  let composing = false;
  let pending = null;
  let frame = 0;
  let fullTimer;
  let dismissTimer;
  let overlay;
  let ui;
  let charge;
  let renderedStages;
  let stagePreview;
  let lastPalette = '';
  let colorContext;
  let lastHostColor;
  const darkMedia = matchMedia('(prefers-color-scheme: dark)');

  function normalizeHostColor(raw, scheme) {
    const color = raw.trim();
    if (!color || color.toLowerCase() === 'currentcolor') return null;
    if (lastHostColor?.color === color && lastHostColor.scheme === scheme) return lastHostColor.hex;
    if (!CSS.supports('color', color)) return null;
    if (!colorContext) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      colorContext = canvas.getContext('2d', { willReadFrequently: true });
      if (!colorContext) return null;
    }
    colorContext.canvas.style.colorScheme = scheme;
    colorContext.clearRect(0, 0, 1, 1);
    colorContext.fillStyle = 'transparent';
    colorContext.fillStyle = color;
    colorContext.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
    if (a < 230) return null;
    const hex = '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');
    lastHostColor = { color, scheme, hex };
    return hex;
  }
  function readAppearance(editor) {
    const root = document.documentElement;
    const css = getComputedStyle(editor || root);
    const explicit = root.dataset.theme || [...root.classList].find(name => name === 'dark' || name === 'light');
    const mode = ['dark','light'].includes(explicit) ? explicit : css.colorScheme;
    const scheme = ['dark','light'].includes(mode) ? mode : (darkMedia.matches ? 'dark' : 'light');
    const send = editor && adapter.sendButton(editor);
    const colors = [css.getPropertyValue('--theme-submit-btn-bg'), css.getPropertyValue('--theme-entity-accent')];
    if (send && !send.disabled && send.getAttribute('aria-disabled') !== 'true') colors.push(getComputedStyle(send).backgroundColor);
    let accent = null;
    for (const raw of colors) {
      accent = normalizeHostColor(raw, scheme);
      if (accent) break;
    }
    return { scheme, accent };
  }
  function syncAppearance(editor = document.querySelector('#prompt-textarea,[data-testid="composer-input"],#mobile-composer-prompt')) {
    const palette = readAppearance(editor);
    if (overlay) {
      overlay.dataset.theme = palette.scheme;
      const accent = config.accent || palette.accent;
      if (accent) overlay.style.setProperty('--accent', accent);
      else overlay.style.removeProperty('--accent');
    }
    const snapshot = JSON.stringify(palette);
    if (snapshot !== lastPalette) {
      lastPalette = snapshot;
      chrome.storage.local.set?.({ [core.paletteKey]: palette })?.catch(() => {});
    }
  }
  function watchAppearance() {
    syncAppearance();
    new MutationObserver(() => syncAppearance()).observe(document.documentElement, {
      attributes:true, attributeFilter:['class','style','data-theme','data-accent-color'],
    });
    darkMedia.addEventListener('change', () => syncAppearance());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchAppearance, { once:true });
  else watchAppearance();

  function ensureOverlay() {
    if (overlay?.isConnected) return;
    charge?.destroy();
    overlay = document.createElement('div');
    overlay.hidden = true;
    overlay.setAttribute('data-hold-to-think', '');
    overlay.style.cssText = 'position:fixed;z-index:2147483647;width:min(326px,calc(100vw - 24px));pointer-events:none;';
    const shadow = overlay.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host{font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;color:#1b1b1b;color-scheme:light;--accent:#161616;--panel:#fff;--track:#e9e9e8}
      *{box-sizing:border-box}
      .panel{padding:22px 20px 17px;background:var(--panel);border:1px solid #ddd;border-radius:22px;box-shadow:0 8px 25px #00000012;text-align:center}
      .effort,.model{overflow-wrap:anywhere}.model{color:#777}
      .status{font-size:11px;line-height:1.5;margin-top:12px;color:#888;min-height:17px}.error{color:#b34141}
      .estimate{font-size:11px;line-height:1.5;margin-top:10px;font-variant-numeric:tabular-nums}.estimate:not([hidden])+.status{margin-top:3px}
      :host([data-theme=dark]){color-scheme:dark;color:#eee;--accent:#eee;--panel:#252525;--track:#484848}
      :host([data-theme=dark]) .panel{border-color:#444}
      :host([data-theme=dark]) :is(.model,.status){color:#aaa}
      `;
    shadow.append(style);
    function part(parent, classes) {
      const element = document.createElement('div');
      element.className = classes; parent.append(element);
      return element;
    }
    const panel = part(shadow, 'panel');
    const effort = part(panel, 'effort power-effort');
    const model = part(panel, 'model power-model');
    const rail = part(panel, 'rail power-rail');
    ui = { panel, effort, model, rail, fill:part(rail, 'fill power-fill'), ticks:part(rail, 'ticks'),
      thumb:part(rail, 'thumb power-thumb'), estimate:part(panel,'estimate'), status:part(panel, 'status') };
    ui.status.setAttribute('role', 'status');
    document.documentElement.append(overlay);
    charge = HoldToThinkCharge.create(ui);
    renderedStages = null;
  }
  function prepare(stages) {
    ensureOverlay();
    if (renderedStages !== stages) {
      charge.configure(stages);
      renderedStages = stages;
    }
  }
  function stagesFor(surface) {
    const source = surface.name === 'chat' ? config.chatStages : config.stages;
    const fixed = config.fixedTap[surface.name];
    if (stagePreview?.source !== source || stagePreview.fixed !== fixed || stagePreview.model !== surface.model || stagePreview.effort !== surface.effort) {
      const stages = source.map(stage => core.resolveStage(stage, surface, fixed));
      stagePreview = { source, fixed, model:surface.model, effort:surface.effort, stages };
    }
    return stagePreview.stages;
  }
  function show(editor, stages, sound = config.sound) {
    const rect = editor.getBoundingClientRect();
    prepare(stages); syncAppearance(editor); clearTimeout(dismissTimer);
    overlay.style.left = `${Math.max(12, Math.min(innerWidth - 338, rect.right - 326))}px`;
    overlay.style.top = `${Math.max(12, rect.top - 215)}px`;
    ui.status.className = 'status';
    ui.estimate.hidden = true;
    ui.status.textContent = 'Release to send · Esc to cancel';
    charge.begin(sound);
    overlay.hidden = false;
  }
  function hide(delay = 0) {
    clearTimeout(dismissTimer);
    if (delay) dismissTimer = setTimeout(hide, delay);
    else if (overlay) overlay.hidden = true;
  }
  function cancel() {
    active = null; cancelAnimationFrame(frame); clearTimeout(fullTimer); pending?.abort(); charge?.cancel(); hide();
    // Consume the eventual keyup and key-repeat events after cancellation.
  }
  function block(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  document.addEventListener('focusout', event => {
    if (active && adapter.composer(event.target) === active.editor && adapter.composer(event.relatedTarget) !== active.editor) cancel();
  }, true);
  document.addEventListener('focusin', event => {
    if (!config.enabled || overlay?.isConnected) return;
    const editor = adapter.composer(event.target);
    if (editor) prepare(stagesFor(adapter.surface(editor)));
  }, true);
  document.addEventListener('compositionstart', () => { composing = true; cancel(); }, true);
  document.addEventListener('compositionend', () => { composing = false; }, true);
  document.addEventListener('keydown', event => {
    if (HoldToThinkComposerPicker.internalKey(event)) return;
    if (event.key === 'Escape' && (active || pending)) { block(event); cancel(); return; }
    if (event.key !== 'Enter') return;
    if (suppressEnter) { block(event); return; }
    if (!config.enabled || composing || core.modifiedEnter(event) || event.repeat) return;
    const editor = adapter.composer(event.target);
    if (!editor) return;
    if (pending) { block(event); suppressEnter = true; return; }
    const draft = adapter.draft(editor);
    const preview = !draft.trim();
    // Keep native Enter for attachment-only messages and unfinished uploads.
    if (preview && (!HoldToThinkComposerPicker.triggerFor(editor) || adapter.sendButton(editor))) return;
    // Let suggestion menus consume Enter for candidate / command selection.
    if (adapter.hasSuggestions(editor)) return;
    block(event); suppressEnter = true;
    const surface = adapter.surface(editor);
    const stages = stagesFor(surface);
    active = { editor, surface, stages, start: core.inputTime(event), draft, url: location.href };
    show(editor, stages);
    if (preview) ui.status.textContent = 'Empty draft · Release to preview · Esc to cancel';
    else {
      const hint = usage.budgetHint(budgets);
      if (hint) ui.status.textContent = hint + ' · Release to send · Esc to cancel';
    }
    const draftSize = preview ? '' : 'Draft: about ' + tokenFormat.format(usage.inputTokens(draft)) + ' tokens';
    let shownStage;
    const tick = now => {
      if (!active) return;
      if (!editor.isConnected || location.href !== active.url) { cancel(); return; }
      const elapsed = Math.max(0, now - active.start);
      const stage = charge.update(elapsed);
      if (!preview && stage.id !== shownStage) {
        shownStage = stage.id;
        ui.estimate.textContent = draftSize + ' · ' + usage.effortHint(stage, surface.name);
        ui.estimate.hidden = false;
      }
      if (elapsed < stages.at(-1).ms) frame = requestAnimationFrame(tick);
      else fullTimer = setTimeout(() => tick(performance.now()), 250);
    };
    tick(performance.now());
  }, true);
  document.addEventListener('keyup', async event => {
    if (event.key !== 'Enter' || !suppressEnter) return;
    block(event); suppressEnter = false;
    if (!active) return;
    const { editor, surface, stages, start, draft, url } = active;
    if (composing || core.modifiedEnter(event) || location.href !== url || !editor.isConnected || adapter.composer(event.target) !== editor || adapter.draft(editor) !== draft) {
      cancel(); return;
    }
    const elapsed = core.inputTime(event) - start;
    active = null; cancelAnimationFrame(frame); clearTimeout(fullTimer);
    if (!draft.trim()) {
      const stage = charge.release(elapsed);
      ui.status.textContent = 'Preview · ' + stage.effort;
      hide(1200); return;
    }
    hide();
    charge.finish();
    const stage = core.atTime(stages, elapsed);
    const operation = new AbortController(); pending = operation;
    try {
      await adapter.selectAndSend(stage, editor, operation.signal, surface);
      // The local activity counter runs after the native click and never gates sending.
      try { chrome.runtime?.sendMessage({type:'htt-sent'})?.catch(() => {}); } catch {}
    } catch (error) {
      if (!operation.signal.aborted && editor.isConnected && location.href === url) {
        show(editor, stages, false);
        charge.release(elapsed);
        ui.status.className = 'status error'; ui.status.textContent = error.message; hide(6000);
      }
    } finally { if (pending === operation) pending = null; }
  }, true);
  function interrupt() { cancel(); suppressEnter = false; composing = false; }
  window.addEventListener('blur', interrupt);
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[core.storageKey]) return;
    cancel();
    try { config = core.restore(changes[core.storageKey].newValue); } catch { config.enabled = false; }
  });
})();
