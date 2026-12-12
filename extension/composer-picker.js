/* The ChatGPT composer combines the model list and the Power slider in one menu. */
(function (root) {
  'use strict';
  const core = HoldToThink;
  const internalKeys = new WeakSet();
  const selector = 'button[data-composer-navigation-target="reasoning"][aria-haspopup="menu"]';
  const available = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
    && !el.closest('[inert],[aria-hidden="true"],[hidden]');
  const enabled = el => available(el) && !el.matches(':disabled,[aria-disabled="true"],[data-disabled]');
  const active = (parent, query) => [...(parent?.querySelectorAll(query) || [])].filter(available);
  function triggerFor(editor) {
    const triggers = active(editor.closest('form'), selector);
    return triggers.length === 1 ? triggers[0] : null;
  }
  function modelLabel(trigger) {
    // The current Work picker moves its caption from the trigger to the open menu.
    const caption = trigger?.querySelector('[data-model-selection-label]');
    if (caption?.textContent.trim()) return caption.textContent.trim();
    const header = active(menuFor(trigger), '[data-model-picker-view-toggle] [data-model-selection-label]');
    return header.length === 1 ? header[0].textContent.trim() : '';
  }
  function surface(editor) {
    const trigger = triggerFor(editor);
    if (!trigger) return null;
    const model = modelLabel(trigger);
    const label = editor.getAttribute('aria-label') || '';
    let mode;
    const toggle = active(document, '[aria-label="Composer mode"] button[aria-pressed="true"]');
    if (toggle.length === 1 && /^(chat|work)$/i.test(toggle[0].innerText.trim())) mode = toggle[0].innerText.trim().toLowerCase();
    if (!mode && /ask chatgpt/i.test(label)) mode = 'chat';
    if (!mode) mode = /work with chatgpt/i.test(label) || model ? 'work' : 'chat';
    return { name:mode, model, effort:effort(trigger, mode === 'chat'), combined:true };
  }
  function menuFor(trigger) {
    const id = trigger?.getAttribute('aria-controls');
    const menu = id && document.getElementById(id);
    return available(menu) && menu.matches('[role="menu"]:not([data-state="closed"])') ? menu : null;
  }
  function key(element, name) {
    const event = new KeyboardEvent('keydown', { key:name, code:name, bubbles:true, cancelable:true });
    internalKeys.add(event);
    element.dispatchEvent(event);
  }
  function effort(trigger, chat) {
    const value = trigger?.getAttribute('data-selected-reasoning-effort');
    if (!value) return '';
    if (chat && /^(none|instant)$/i.test(value)) return 'Instant';
    const label = core.chatLevel(value);
    return (chat ? chatEfforts : knownEfforts).find(item => core.sameLabel(item,label)) || label;
  }
  const knownEfforts = ['None','Minimal','Light','Medium','High','Extra High','Max','Ultra','Persistent'];
  const chatEfforts = ['Instant','Medium','High','Extra High','Pro'];
  function isSelected(stage, editor, initial) {
    const button = triggerFor(editor);
    if (!enabled(button) || button.getAttribute('aria-expanded') === 'true' || menuFor(button)) return false;
    const chat = initial.name === 'chat';
    const modelMatches = (chat && stage.model === core.currentChatModel) || core.sameLabel(modelLabel(button),stage.model);
    return modelMatches && core.sameLabel(effort(button,chat), chat ? core.chatLevel(stage.effort) : stage.effort);
  }
  async function select(stage, editor, initial, guard, wait) {
    const chat = initial.name === 'chat';
    const target = chat ? core.chatLevel(stage.effort) : stage.effort;
    const keepModel = chat && stage.model === core.currentChatModel;
    let currentTrigger = triggerFor(editor);
    const trigger = () => currentTrigger?.isConnected ? currentTrigger : (currentTrigger = triggerFor(editor));
    const menu = () => menuFor(trigger());
    const openedHere = new Set();
    const restoreFocus = editor.contains(document.activeElement);
    const checked = () => active(menu(), '[role="menuitemradio"][aria-checked="true"]');
    const nameOf = row => row?.innerText.trim().split(/\r?\n/)[0].trim() || '';
    const matchesEffort = () => core.sameLabel(effort(trigger(),chat), target);
    const power = () => active(menu(), '[role="menuitem"][data-reasoning-slider="true"]').find(enabled);
    const listEntry = () => active(menu(), '[role="menuitem"]').find(el =>
      enabled(el) && (el.hasAttribute('data-model-picker-view-toggle') || /^(select model|选择模型)$/i.test(el.getAttribute('aria-label') || '')));
    function quietMenu() {
      const current = menu();
      if (current && !openedHere.has(current)) {
        current.dataset.httMenu = 'selecting';
        openedHere.add(current);
      }
      return current;
    }
    async function open() {
      guard();
      const button = trigger();
      if (!enabled(button)) throw new Error('The model menu is unavailable. Your draft is still here.');
      if (!menu()) {
        // The native Radix trigger listens to ArrowDown even when click is pointer-only.
        key(button, 'ArrowDown');
        if (!quietMenu() && button.getAttribute('aria-expanded') !== 'true') {
          await Promise.resolve();
          guard();
          if (!quietMenu() && button.getAttribute('aria-expanded') !== 'true') button.click();
        }
        return wait(quietMenu, 'The model menu didn’t open. Your draft is still here.');
      }
      return wait(menu, 'The model menu didn’t open. Your draft is still here.');
    }
    async function close() {
      const current = menu();
      if (current) {
        key(current.contains(document.activeElement) ? document.activeElement : current, 'Escape');
        await wait(() => !menu() || trigger()?.getAttribute('aria-expanded') === 'false', 'The model menu didn’t close. Your draft is still here.');
      }
    }
    async function modelList() {
      await open();
      if (!checked().length) {
        const entry = await wait(listEntry, 'Couldn’t find the model list. Your draft is still here.');
        guard(); entry.click();
      }
      return wait(() => checked().length === 1 && checked()[0], 'Couldn’t confirm the selected model. Your draft is still here.');
    }
    async function chooseModel() {
      if (keepModel || core.sameLabel(modelLabel(trigger()), stage.model)) return;
      const current = await modelList();
      if (!core.sameLabel(nameOf(current),stage.model)) {
        const options = active(menu(), '[role="menuitemradio"]').filter(row => enabled(row) && core.sameLabel(nameOf(row), stage.model));
        if (options.length !== 1) throw new Error(stage.model + ' is unavailable in this menu. Your draft is still here.');
        guard(); options[0].click();
        await wait(() => core.sameLabel(modelLabel(trigger()),stage.model) || !menu() || power()
          || checked().some(row => core.sameLabel(nameOf(row),stage.model)), 'The model switch didn’t finish. Your draft is still here.');
      }
      if (!power()) await close();
    }
    async function choosePower() {
      if (matchesEffort()) return;
      await open();
      await wait(power, 'Couldn’t find the effort slider. Your draft is still here.');
      const levels = chat ? chatEfforts : knownEfforts;
      const rank = value => levels.findIndex(level => core.sameLabel(level, value));
      const requested = rank(target);
      const visited = new Set();
      while (!matchesEffort()) {
        guard();
        const row = power();
        const slider = row?.querySelector('[role="slider"]');
        const value = effort(trigger(), chat);
        const from = rank(value);
        if (!row || !slider || from < 0 || requested < 0 || visited.has(from) || row.querySelector('[data-locked="true"]')) break;
        visited.add(from);
        const forward = requested > from;
        const at = Number(slider.getAttribute('aria-valuenow'));
        const bound = slider.getAttribute(forward ? 'aria-valuemax' : 'aria-valuemin');
        if (bound != null && at === Number(bound)) {
          if (forward) throw new Error(`This slider stops at ${value}. Choose a lower stage in Hold to Think. Your draft is still here.`);
          break;
        }
        key(row, forward ? 'ArrowRight' : 'ArrowLeft');
        await wait(() => !core.sameLabel(effort(trigger(),chat), value), 'ChatGPT didn’t confirm the effort change. Your draft is still here.');
      }
      if (!matchesEffort()) throw new Error(target + ' is unavailable for this model. Your draft is still here.');
    }
    try {
      await chooseModel();
      await choosePower();
      if (!keepModel) {
        const model = modelLabel(trigger()) || nameOf(await modelList());
        if (!core.sameLabel(model, stage.model)) throw new Error('The selected model doesn’t match this stage. Your draft is still here.');
      }
      await close();
      guard();
      const finalSurface = surface(editor);
      if (!matchesEffort() || finalSurface?.name !== initial.name || (!keepModel && finalSurface.model && !core.sameLabel(finalSurface.model, stage.model))) throw new Error('The effort changed. Your draft is still here.');
    } finally {
      const remaining = menu();
      if (remaining && openedHere.has(remaining)) key(remaining, 'Escape');
      for (const node of openedHere) {
        if (node.isConnected && node.dataset.state === 'closed') node.dataset.httMenu = 'closing';
        else delete node.dataset.httMenu;
      }
      const focus = document.activeElement;
      if (openedHere.size && restoreFocus && editor.isConnected && document.hasFocus()
          && (focus === document.body || focus === currentTrigger || [...openedHere].some(node => node.contains(focus)))) {
        editor.focus({preventScroll:true});
      }
    }
  }
  root.HoldToThinkComposerPicker = { triggerFor, surface, isSelected, select, internalKey:event => internalKeys.has(event) };
})(globalThis);
