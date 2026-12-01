/* All mutations go through visible controls. An unrecognized state fails closed. */
(function (root) {
  'use strict';
  const { sameLabel, normalizeLabel } = HoldToThink;
  const editorSelector = '#prompt-textarea, #mobile-composer-prompt, [data-testid="composer-input"], [contenteditable="true"][data-lexical-editor="true"]';
  const visible = element => element && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
    && !element.closest('[inert],[aria-hidden="true"],[hidden]');
  const label = element => element?.getAttribute('aria-label') || element?.textContent?.trim() || '';
  const controls = () => [...document.querySelectorAll('button,[role="button"],[role="combobox"]')].filter(el => visible(el) && !el.closest('[role="menu"],[role="listbox"]'));
  const menus = () => [...document.querySelectorAll('[role="menu"],[role="listbox"],[role="dialog"],[data-state="open"][data-radix-popper-content-wrapper]')].filter(visible);
  const effortPickerLabel = /^(select effort|reasoning effort|思考强度|推理强度|选择推理强度|选择思考强度)$/i;
  const modelPickerLabel = /^(model|select model|model selector|模型|选择模型)$/i;
  const chatFamily = /^(?:Latest|最新(?:模型)?|GPT[-‐‑ ]?\d+(?:\.\d+)*)$/i;
  const workFamily = /^(?:GPT[-‐‑ ])?6[.\d]*\s+(Sol|Astra|Terra|Luna)$/i;
  const thinkingLabel = /^(thinking|thinking level|select thinking level|thinking effort|思考|思考级别|思考强度|思考档位)$/i;
  const level = HoldToThink.chatLevel;
  const sliderSelector = 'input[type="range"],[role="slider"]';
  function accessibleName(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    const name = el.getAttribute('aria-label') || ids.map(id => document.getElementById(id)?.textContent.trim()).join(' ');
    if (name || !el.labels?.length) return name || '';
    const associated = el.labels[0].cloneNode(true);
    associated.querySelectorAll('select,input').forEach(child => child.remove());
    return associated.textContent.trim();
  }
  function thinkingControl(editor) {
    const scope = editor.closest('form,[data-testid="composer"]') || document;
    const candidates = [...scope.querySelectorAll('button,[role="button"],[role="combobox"],select,' + sliderSelector)]
      .filter(el => visible(el) && !el.closest('[role="menu"],[role="listbox"],[role="dialog"]'));
    const named = candidates.filter(el => thinkingLabel.test(accessibleName(el)) || thinkingLabel.test(label(el)));
    if (named.length) return named.length === 1 ? named[0] : null;
    const plain = candidates.filter(el => HoldToThink.chatLevels.includes(level(label(el))));
    return plain.length === 1 ? plain[0] : null;
  }
  function surface(editor) {
    const combined = HoldToThinkComposerPicker.surface(editor);
    if (combined) return combined;
    const picker = currentPicker('model');
    const choices = picker ? [picker.innerText.trim(), picker.getAttribute('data-value'), label(picker)] : [];
    const model = choices.find(name => name && !modelPickerLabel.test(name)) || '';
    const thinking = workFamily.test(model) ? null : thinkingControl(editor);
    const chat = chatFamily.test(model) || (thinking && (thinkingLabel.test(accessibleName(thinking)) || thinkingLabel.test(label(thinking))));
    const value = displayedLevel(chat ? thinking : currentPicker('effort'));
    const effort = thinkingLabel.test(value) || effortPickerLabel.test(value) ? '' : value;
    return { name:chat ? 'chat' : 'work', model, effort };
  }

  function composer(target) {
    if (!(target instanceof Element)) return null;
    const legacy = target.closest(editorSelector);
    if (legacy) return legacy;
    const textbox = target.closest('[contenteditable="true"][role="textbox"][aria-multiline="true"]');
    return textbox && HoldToThinkComposerPicker.triggerFor(textbox) ? textbox : null;
  }
  function hasSuggestions(editor) {
    return editor.getAttribute('aria-expanded') === 'true' || !!editor.getAttribute('aria-activedescendant')
      || [...document.querySelectorAll('[role="listbox"]')].some(visible);
  }
  function draft(editor) { return editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement ? editor.value : editor.innerText; }
  function sendButton(editor) {
    const form = editor.closest('form');
    const container = '[data-testid="composer"]';
    const scope = form || editor.closest(container);
    const matches = [...(scope || document).querySelectorAll('button[data-testid="send-button"],button[aria-label="Send prompt"],button[aria-label="Send message"],button[aria-label="发送消息"],button[aria-label="发送提示"],button[type="submit"][aria-label="Send"],button[type="submit"][aria-label="发送"]')]
      .filter(button => button.form === form && (form || button.closest(container) === scope) && visible(button));
    return matches.length === 1 ? matches[0] : null;
  }
  function currentPicker(kind) {
    if (kind === 'model') {
      const primary = [...document.querySelectorAll('[data-testid="model-switcher-dropdown-button"],[data-testid="model-selector"]')].filter(visible);
      if (primary.length) return primary.length === 1 ? primary[0] : null;
      const possible = controls().filter(el => modelPickerLabel.test(accessibleName(el)) || chatFamily.test(label(el)) || workFamily.test(label(el)));
      return possible.length === 1 ? possible[0] : null;
    }
    const candidates = controls();
    return candidates.find(control => effortPickerLabel.test(label(control)))
      || candidates.find(control => /^(Light|Low|Medium|High|Extra High|xhigh|Max|Ultra|Default)$/i.test(label(control)));
  }
  function selectedValue(picker, value) {
    if (!picker) return false;
    const text = picker.innerText.trim();
    if (text && !modelPickerLabel.test(text) && !effortPickerLabel.test(text)) return sameLabel(text, value);
    const data = picker.getAttribute('data-value');
    return sameLabel(data || label(picker), value);
  }
  function waitFor(read, guard, description, signal) {
    guard();
    const ready = read();
    if (ready) return ready;
    return new Promise((resolve, reject) => {
      const observer = new MutationObserver(check);
      // Property-only legacy controls and cancellations may not mutate the DOM.
      const fallback = setInterval(check, 80);
      const timeout = setTimeout(() => finish(reject, new Error(description)), 1800);
      function finish(done, value) {
        observer.disconnect();
        signal?.removeEventListener('abort', check);
        clearInterval(fallback); clearTimeout(timeout);
        done(value);
      }
      function check() {
        try {
          guard();
          const value = read();
          if (value) finish(resolve, value);
        } catch (error) { finish(reject, error); }
      }
      observer.observe(document.documentElement, {subtree:true,childList:true,attributes:true,characterData:true});
      signal?.addEventListener('abort', check, {once:true});
    });
  }
  function ownedMenus(picker) {
    const ids = [picker.getAttribute('aria-controls'), picker.getAttribute('aria-owns')].filter(Boolean).join(' ').split(/\s+/);
    return ids.filter(Boolean).map(id => document.getElementById(id)).filter(visible);
  }
  function matchingOption(popups, value, normalize = text => text) {
    const options = popups.flatMap(menu => [...menu.querySelectorAll('[role="option"],[role="menuitem"],[role="menuitemradio"],[role="radio"],button')]);
    const matching = [...new Set(options)].filter(option => visible(option) && option.getAttribute('aria-disabled') !== 'true' && !option.disabled && sameLabel(normalize(label(option)), normalize(value)));
    return matching.length === 1 ? matching[0] : null;
  }
  function confirmed(kind, value, option) {
    const picker = currentPicker(kind);
    if (selectedValue(picker, value)) return true;
    if (!picker || !visible(option) || !sameLabel(label(option), value)) return false;
    // Some triggers show only a caption. A checked option from the actual
    // picker can confirm those, but cannot override an explicit different value.
    const generic = kind === 'model' ? modelPickerLabel : effortPickerLabel;
    const captions = [label(picker), picker.innerText.trim()].filter(Boolean);
    if (picker.getAttribute('data-value') || !captions.every(text => generic.test(text))) return false;
    return option.matches('[aria-selected="true"],[aria-checked="true"],[data-state="checked"]');
  }
  async function choose(kind, value, guard) {
    const picker = currentPicker(kind);
    if (!picker) throw new Error(`Couldn’t find the ${kind === 'model' ? 'model' : 'effort'} selector. Your draft is still here.`);
    if (selectedValue(picker, value)) return;
    const before = new Set(menus());
    guard();
    if (!ownedMenus(picker).length || picker.getAttribute('aria-expanded') !== 'true') picker.click();
    const option = await waitFor(() => {
      const trigger = currentPicker(kind) || picker;
      const popups = trigger.hasAttribute('aria-controls') || trigger.hasAttribute('aria-owns')
        ? ownedMenus(trigger) : menus().filter(menu => !before.has(menu));
      return matchingOption(popups, value);
    }, guard, `ChatGPT doesn’t offer ${value} here. Check your stage settings.`);
    option.click();
    await waitFor(() => confirmed(kind, value, option), guard, `Couldn’t confirm the selection of ${value}. Your draft is still here.`);
    return option;
  }
  function displayedLevel(control) {
    if (!control) return '';
    if (control.matches(sliderSelector)) return level(control.getAttribute('aria-valuetext') || '');
    if (control instanceof HTMLSelectElement) return level(control.selectedOptions[0]?.textContent.trim() || '');
    const text = control.innerText.trim();
    return level(text && !thinkingLabel.test(text) && !effortPickerLabel.test(text) ? text : control.getAttribute('data-value') || label(control));
  }
  async function moveThinkingSlider(slider, target, guard) {
    const levels = HoldToThink.chatLevels;
    for (let i = 0; i < levels.length; i++) {
      guard();
      const current = displayedLevel(slider);
      if (current === target) return;
      if (!visible(slider) || slider.matches(':disabled,[aria-disabled="true"]') || !levels.includes(current) || !levels.includes(target)) break;
      const up = levels.indexOf(target) > levels.indexOf(current);
      if (slider instanceof HTMLInputElement) {
        if (up) slider.stepUp(); else slider.stepDown();
        slider.dispatchEvent(new Event('input', { bubbles:true }));
        slider.dispatchEvent(new Event('change', { bubbles:true }));
      } else {
        const key = up ? 'ArrowRight' : 'ArrowLeft';
        for (const type of ['keydown','keyup']) slider.dispatchEvent(new KeyboardEvent(type, { key, bubbles:true, cancelable:true }));
      }
      await waitFor(() => displayedLevel(slider) !== current, guard, 'Couldn’t confirm that the effort slider moved. Your draft is still here.');
    }
    throw new Error('Couldn’t confirm this effort. Your draft is still here.');
  }
  async function chooseThinking(editor, value, guard) {
    const target = level(value);
    const separate = thinkingControl(editor);
    const trigger = separate || currentPicker('model');
    const error = 'Couldn’t confirm the Chat effort. Your draft is still here.';
    if (!trigger) throw new Error(error);
    const before = new Set(menus());
    const opener = () => separate ? thinkingControl(editor) : currentPicker('model');
    let openedHere = false;
    function popups() {
      const current = opener();
      if (!current) return [];
      return current.hasAttribute('aria-controls') || current.hasAttribute('aria-owns')
        ? ownedMenus(current) : menus().filter(menu => !before.has(menu));
    }
    function popupControl() {
      const visibleMenus = popups();
      const sections = separate ? visibleMenus : visibleMenus.flatMap(menu =>
        [menu, ...menu.querySelectorAll('[role="group"],[role="radiogroup"],fieldset')].filter(group =>
          thinkingLabel.test(accessibleName(group) || group.querySelector(':scope > legend')?.textContent.trim())));
      const option = matchingOption(sections, target, level);
      const sliders = [...new Set(visibleMenus.flatMap(menu => [...menu.querySelectorAll(sliderSelector)]))]
        .filter(el => visible(el) && (separate || thinkingLabel.test(accessibleName(el)) || sections.some(group => group.contains(el))));
      if (option && !sliders.length) return option;
      return !option && sliders.length === 1 ? sliders[0] : null;
    }
    function isSelected() {
      const current = opener();
      if (!current || !visible(current) || current.matches(':disabled,[aria-disabled="true"]')) return false;
      const caption = separate ? displayedLevel(current) : '';
      if (caption === target) return true;
      if (caption && !thinkingLabel.test(caption)) return false;
      const selectedControl = popupControl();
      if (!selectedControl || selectedControl.matches(':disabled,[aria-disabled="true"]')) return false;
      return selectedControl.matches(sliderSelector) ? displayedLevel(selectedControl) === target :
        selectedControl.matches('[aria-selected="true"],[aria-checked="true"],[data-state="checked"]') && level(label(selectedControl)) === target;
    }
    function dismiss() {
      const current = opener();
      if (openedHere && current?.getAttribute('aria-expanded') === 'true' && popups().length) current.click();
    }
    const selection = { isSelected, dismiss };
    if (isSelected()) return selection;
    guard();
    if (trigger.matches(':disabled,[aria-disabled="true"]')) throw new Error(error);
    if (trigger.matches(sliderSelector)) await moveThinkingSlider(trigger, target, guard);
    else if (trigger instanceof HTMLSelectElement) {
      const options = [...trigger.options].filter(opt => !opt.matches(':disabled') && level(opt.textContent.trim()) === target);
      if (options.length !== 1) throw new Error(error);
      trigger.selectedIndex = options[0].index;
      for (const type of ['input','change']) trigger.dispatchEvent(new Event(type, { bubbles:true }));
    } else {
      if (!popups().length) { openedHere = true; trigger.click(); }
      const selectedControl = await waitFor(popupControl, guard, error);
      guard();
      if (selectedControl.matches(sliderSelector)) await moveThinkingSlider(selectedControl, target, guard);
      else if (!isSelected()) {
        selectedControl.click();
        // A combined picker may expose its selected radio only while open.
        if (!separate && !popups().length && opener()?.getAttribute('aria-expanded') !== 'true') {
          guard(); opener()?.click();
        }
      }
    }
    await waitFor(isSelected, guard, error);
    return selection;
  }
  async function selectAndSend(stage, editor, signal, initialSurface = surface(editor)) {
    const originalDraft = draft(editor);
    const originalURL = location.href;
    const guard = () => {
      if (signal.aborted) throw new Error('Send cancelled.');
      if (document.hidden || location.href !== originalURL || !editor.isConnected || draft(editor) !== originalDraft) throw new Error('The draft or conversation changed. Press Enter again to send.');
    };
    guard();
    const now = surface(editor);
    if (now.combined !== initialSurface.combined || now.name !== initialSurface.name || (now.name === 'chat' && now.model !== initialSurface.model)) throw new Error('The model picker changed. Press Enter again to send.');
    if (stage.usePageSelection) {
      if (now.model !== initialSurface.model || now.effort !== initialSurface.effort) throw new Error('The selection changed. Press Enter again to send.');
      return sendVerified();
    }
    if (now.combined) {
      if (HoldToThinkComposerPicker.isSelected(stage, editor, now)) return sendVerified();
      await HoldToThinkComposerPicker.select(stage, editor, now, guard, (read, message) => waitFor(read, guard, message, signal));
      return sendVerified();
    }
    if (stage.model === HoldToThink.currentChatModel) throw new Error('Couldn’t read the current Chat model. Your draft is still here.');
    const modelOption = await choose('model', stage.model, guard);
    const chat = initialSurface.name === 'chat';
    const hasEffort = !chat && normalizeLabel(stage.model) !== 'instant';
    const checkThinking = chat ? await chooseThinking(editor, stage.effort, guard) : null;
    const effortOption = hasEffort ? await choose('effort', stage.effort, guard) : null;
    guard();
    // Verify both again: changing reasoning may also change the selected model.
    if (!confirmed('model', stage.model, modelOption)) throw new Error('Couldn’t verify the model. Your draft is still here.');
    if (chat && (!checkThinking.isSelected() || surface(editor).name !== 'chat')) throw new Error('Couldn’t verify the Chat effort. Your draft is still here.');
    if (hasEffort && !confirmed('effort', stage.effort, effortOption)) throw new Error('Couldn’t verify the reasoning effort. Your draft is still here.');
    sendVerified();
    if (chat && editor.isConnected && location.href === originalURL) checkThinking.dismiss();
    function sendVerified() {
      guard();
      const send = sendButton(editor);
      if (!send || send.disabled || send.getAttribute('aria-disabled') === 'true') throw new Error('Send is unavailable. Wait for the current upload or task to finish.');
      send.click();
    }
  }
  root.HoldToThinkAdapter = { composer, draft, hasSuggestions, sendButton, surface, selectAndSend };
})(globalThis);
