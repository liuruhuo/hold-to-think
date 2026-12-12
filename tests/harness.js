// This page is only served from /tests and is excluded from the extension package.
const fixtureConfig = { version: 1, enabled: true, fixedTap:{chat:true,work:true}, stages: [
  { id: 'tap', ms: 0, model: 'GPT-6.2 Astra', effort: 'Max' },
  { id: 'hold', ms: 180, model: 'GPT-6.2 Sol', effort: 'Medium' },
] };
const fixtureListeners = [];
const usageMessages = [];
window.changeFixtureConfig = (changes, area) => fixtureListeners.forEach(fn => fn(changes, area));
window.chrome = {
  runtime:{sendMessage: async message => {usageMessages.push(message);}},
  storage:{local:{get:async () => ({[HoldToThink.storageKey]:fixtureConfig})}, onChanged:{addListener:fn => fixtureListeners.push(fn)}}
};
window.addEventListener('DOMContentLoaded', () => {
  const editor = document.querySelector('#prompt-textarea');
  const model = document.querySelector('[data-testid="model-switcher-dropdown-button"]');
  const effort = document.querySelector('#reason');
  const menu = document.querySelector('#menu');
  const result = document.querySelector('#result');
  let sent = [];
  let brokenPicker = false;
  let unavailableLevel;
  function showMenu(type) {
    menu.replaceChildren();
    const list = document.createElement('div'); list.setAttribute('role', 'menu');
    const chat = effort.getAttribute('aria-label') === 'Thinking level';
    const effortOptions = chat ? HoldToThink.chatLevels : HoldToThink.efforts;
    const modelOptions = chat ? ['Latest', 'GPT-6.2', 'GPT-6'] : HoldToThink.models;
    for (const name of type === 'model' ? modelOptions : effortOptions.filter(name => name !== unavailableLevel)) {
      const option = document.createElement('button'); option.type = 'button'; option.textContent = name; option.setAttribute('role', 'menuitemradio');
      option.addEventListener('click', () => {
        if (!brokenPicker) (type === 'model' ? model : effort).textContent = name;
        menu.replaceChildren();
      });
      list.append(option);
    }
    menu.append(list);
  }
  model.addEventListener('click', () => showMenu('model'));
  effort.addEventListener('click', () => showMenu('effort'));
  document.querySelector('[data-testid="send-button"]').addEventListener('click', () => {
    sent.push({ model: model.textContent, effort: effort.textContent });
    document.querySelector('#sent').textContent = JSON.stringify(sent, null, 2);
  });
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  function key(type, options = {}) { editor.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true, ...options })); }
  function reset() { sent = []; document.querySelector('#sent').textContent = ''; brokenPicker = false; editor.textContent = 'Test message'; model.textContent = 'GPT-6.1 Sol'; effort.textContent = 'Medium'; menu.replaceChildren(); editor.focus(); }
  function expect(condition, message) { if (!condition) throw new Error(message); }
  function timedTap(form, key) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No submit within 2 seconds')), 2000);
      let start, delay;
      form.addEventListener('submit', () => {
        delay = performance.now() - start;
        clearTimeout(timer);
        // Let the outer keyup handler finish before the next sample.
        setTimeout(() => resolve({delay, synchronous}), 0);
      }, {once:true});
      key('keydown'); start = performance.now(); key('keyup');
      const synchronous = delay !== undefined;
    });
  }
  const checks = [
    ['A full Work hold selects 6.3 Max on a five-level slider and reuses the open menu caption', () =>
      combinedFixture('work', async ({state,key,form,edit}) => {
        const update = value => changeFixtureConfig({[HoldToThink.storageKey]:{newValue:value}}, 'local');
        state.maxIndex = 4;
        update(HoldToThink.defaults);
        try {
          edit.focus();
          key('keydown'); await wait(760); key('keyup'); await wait(100);
          expect(state.sent.join() === 'GPT-6.3 Astra · Max', 'Wrong 6.3 full hold');
          expect(state.lists === 1 && !state.inactiveClicks, 'The picker reopened the model list to confirm Power');
          const before = state.opens;
          expect((await timedTap(form,key)).synchronous && state.opens === before, 'Tap reopened the picker');
          expect(state.sent[1] === 'GPT-6.3 Astra · Max', 'Tap did not keep 6.3 Max');
          key('keydown'); await wait(530); key('keyup'); await wait(100);
          expect(state.sent[2] === 'GPT-6.3 Astra · Extra High' && state.lists === 1, 'Effort-only switch opened the list');
        } finally { update(fixtureConfig); }
      })],
    ['Ultra is verified against the actual slider before sending a 6.3 draft', () =>
      combinedFixture('work', async ({state,key,edit}) => {
        const update = value => changeFixtureConfig({[HoldToThink.storageKey]:{newValue:value}}, 'local');
        update({...fixtureConfig, stages:[{id:'tap',ms:0,model:'GPT-6.3 Astra',effort:'Ultra'}]});
        try {
          state.maxIndex = 4;
          key('keydown'); key('keyup'); await wait(100);
          expect(!state.sent.length && edit.innerText === 'Draft', 'An unsupported stage silently submitted at Max');
          state.maxIndex = 5;
          key('keydown'); key('keyup'); await wait(100);
          expect(state.sent.join() === 'GPT-6.3 Astra · Ultra', 'A supported Ultra stage failed');
        } finally { update(fixtureConfig); }
      })],
    ['Usage counts only a submitted draft and never includes its text', async () => {
      const before = usageMessages.length;
      key('keydown'); key('keydown',{key:'Escape'}); key('keyup');
      const send = document.querySelector('[data-testid="send-button"]');
      send.disabled = true;
      try { key('keydown'); key('keyup'); await wait(100); }
      finally { send.disabled = false; }
      expect(usageMessages.length === before, 'Cancelled or failed send was counted');
      key('keydown'); key('keyup'); await wait(100);
      expect(JSON.stringify(usageMessages.slice(before)) === '[{"type":"htt-sent"}]', 'Expected a single content-free usage message');
    }],
    ['Modified or composing keyup cancels an active press and the next tap sends once', async () => {
      for (const option of ['shiftKey','ctrlKey','metaKey','altKey','isComposing']) {
        key('keydown'); key('keyup', { [option]:true });
        expect(!sent.length && document.querySelector('[data-hold-to-think]').hidden, option + ' did not cancel');
      }
      key('keydown'); key('keyup'); await wait(80);
      expect(sent.length === 1, 'Next tap was lost');
    }],
    ['Focus leaving the editor cancels a hold even when it returns before keyup', async () => {
      key('keydown'); effort.focus(); editor.focus(); key('keyup'); await wait(80);
      expect(!sent.length && editor.textContent === 'Test message', 'Refocusing resumed the old hold');
    }],
    ['Window blur clears an interrupted IME session', async () => {
      editor.dispatchEvent(new CompositionEvent('compositionstart', {bubbles:true}));
      window.dispatchEvent(new Event('blur'));
      key('keydown'); key('keyup'); await wait(80);
      expect(sent.length === 1, 'Interrupted composition blocked future taps');
    }],
    ['Send belongs to the draft even when another form is visible or buttons overlap', async () => {
      const edit = document.createElement('textarea');
      edit.id = 'mobile-composer-prompt'; edit.value = 'Separate draft'; document.body.append(edit);
      const submit = document.createElement('button');
      submit.dataset.testid = 'send-button'; submit.textContent = 'Send';
      let localClicks = 0;
      submit.onclick = () => localClicks++;
      const tap = () => { for (const type of ['keydown','keyup']) edit.dispatchEvent(new KeyboardEvent(type,{key:'Enter',bubbles:true,cancelable:true})); };
      const duplicate = submit.cloneNode(true);
      changeFixtureConfig({[HoldToThink.storageKey]:{newValue:{...fixtureConfig,fixedTap:{work:false,chat:false}}}},'local');
      try {
        edit.focus(); tap(); await wait(0);
        expect(!sent.length && edit.value === 'Separate draft','Tapped another form’s Send');
        document.body.append(submit,duplicate); tap(); await wait(0);
        expect(!localClicks && !sent.length,'Ambiguous buttons accepted a send');
        duplicate.setAttribute('aria-hidden','true'); tap(); await wait(0);
        expect(localClicks === 1 && !sent.length, 'Hidden duplicate blocked the correct Send');
      } finally {
        edit.remove(); submit.remove(); duplicate.remove();
        changeFixtureConfig({[HoldToThink.storageKey]:{newValue:fixtureConfig}},'local');
      }
    }],
    ['Chat with a visible model caption keeps its own effort profile', () =>
      combinedFixture('chat', async ({state,trigger,edit,key}) => {
        const caption = document.createElement('span');
        caption.dataset.modelSelectionLabel = ''; caption.textContent = state.model; trigger.append(caption);
        expect(HoldToThinkAdapter.surface(edit).name === 'chat', 'Model caption overrode the editor label');
        key('keydown'); key('keyup'); await wait(100);
        expect(state.sent.join() === 'GPT-6.2 · Instant', 'Used Work configuration for Chat');
      })],
    ...['chat','work'].map(mode => ['A manual ' + mode + ' selection survives repeated taps, and a hold still selects the next stage', () =>
      combinedFixture(mode, async ({state,edit,form,trigger,key}) => {
        const update = value => changeFixtureConfig({[HoldToThink.storageKey]:{newValue:value}},'local');
        const oldConfig = {...fixtureConfig};
        delete oldConfig.fixedTap;
        update(oldConfig);
        const press = (el, key) => el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
        try {
          press(trigger,'ArrowDown');
          document.querySelector('#combined-model-menu [aria-label="Select model"]').click();
          const chosen = mode === 'chat' ? 'GPT-6' : 'GPT-6.2 Astra';
          const options = document.querySelectorAll('#combined-model-menu [role="menuitemradio"]');
          [...options].find(row => row.textContent === chosen).click();
          press(trigger,'ArrowDown');
          const power = document.querySelector('#combined-model-menu [data-reasoning-slider]');
          press(power,'ArrowRight'); press(power,'ArrowRight'); press(power,'Escape');
          edit.focus();
          const opens = state.opens;
          for (let i = 0; i < 2; i++) {
            expect((await timedTap(form,key)).synchronous,'Tap waited for a picker');
          }
          expect(state.opens===opens && state.sent.join() === [chosen+' · High',chosen+' · High'].join(), 'Tap replaced the manual model or Power');
          key('keydown'); await wait(310); key('keyup'); await wait(120);
          const next = mode === 'chat' ? chosen : 'GPT-6.2 Sol';
          expect(state.sent.length===3 && state.sent[2]===next+' · Medium','Hold missed its configured stage');
        } finally { update(fixtureConfig); }
      })]),
    ['Legacy native tap leaves both selectors alone and checks that Send is enabled', async () => {
      const update = value => changeFixtureConfig({[HoldToThink.storageKey]:{newValue:value}},'local');
      const send = document.querySelector('[data-testid="send-button"]');
      update({...fixtureConfig,fixedTap:{chat:false,work:false}});
      try {
        model.textContent='GPT-6.2 Astra'; effort.textContent='Ultra';
        key('keydown'); key('keyup'); await wait(0);
        expect(sent.length===1 && sent[0].effort==='Ultra' && sent[0].model==='GPT-6.2 Astra' && !menu.childElementCount,'Tap overwrote the legacy selection');
        send.disabled=true; key('keydown'); key('keyup'); await wait(0);
        expect(sent.length===1 && editor.textContent==='Test message','Disabled Send lost the draft');
      } finally { send.disabled=false; update(fixtureConfig); }
    }],
    ['The charging panel is ready to paint during keydown and hides during keyup', () =>
      combinedFixture('chat', async ({state,edit,key}) => {
        const visible = () => !!document.querySelector('[data-hold-to-think]')?.getClientRects().length;
        edit.focus();
        expect(!visible(), 'Focusing the composer showed the panel');
        const start = performance.now();
        key('keydown');
        const visibleOnPress = visible();
        const delay = performance.now() - start;
        key('keyup');
        expect(visibleOnPress, 'Keydown left the panel waiting for another frame');
        expect(!visible(), 'Keyup left the panel onscreen');
        await new Promise(requestAnimationFrame);
        expect(!visible(), 'A queued frame reopened the panel');
        key('keydown'); await wait(320);
        const stillVisible = visible(); key('keyup');
        expect(stillVisible && !visible(), 'The held panel disappeared early or lingered on release');
        await wait(100);
        expect(state.sent.join()==='GPT-6.2 · Instant,GPT-6.2 · Medium', 'Unexpected submissions: ' + state.sent.join(', '));
        return delay.toFixed(1) + ' ms from keydown dispatch to panel layout';
      })],
    ['Matching Chat tap submits within keyup, without opening a menu', () =>
      combinedFixture('chat', async ({state,key,form}) => {
        await timedTap(form,key); // Move to Instant once.
        state.opens=0; state.lists=0;
        const samples = [];
        for (let i=0;i<7;i++) samples.push(await timedTap(form,key));
        const median = samples.map(sample => sample.delay).sort((a,b)=>a-b)[3];
        const detail = 'median ' + median.toFixed(1) + ' ms, ' + state.opens + ' menu opens in 7 taps';
        expect(state.sent.length===8 && !state.opens && samples.every(sample=>sample.synchronous), detail);
        return detail;
      })],
    ['Chat effort change uses one quiet menu and sends on host confirmation', () =>
      combinedFixture('chat', async ({state,key,form,edit}) => {
        state.commitMs=12; edit.focus();
        let frame, visibleFrames=0;
        const sample = () => {
          const menu=document.querySelector('#combined-model-menu');
          if(menu && Number(getComputedStyle(menu).opacity)>0) visibleFrames++;
          frame=requestAnimationFrame(sample);
        };
        sample();
        try {
          const {delay} = await timedTap(form,key);
          const detail = delay.toFixed(1) + ' ms, ' + state.opens + ' menu opens, ' + state.lists + ' model lists, ' + visibleFrames + ' visible menu frames';
          expect(state.sent.join()==='GPT-6.2 · Instant' && state.opens===1 && !state.lists && !visibleFrames,detail);
          return detail;
        } finally { cancelAnimationFrame(frame); }
      })],
    ['Matching Work tap submits synchronously with the configured model and effort', () =>
      combinedFixture('work', async ({state,key,form}) => {
        await timedTap(form,key);
        state.opens=0;
        const {synchronous} = await timedTap(form,key);
        expect(synchronous && !state.opens && state.sent.length===2 && state.sent.every(value=>value==='GPT-6.2 Astra · Max'), 'Work reopened the picker or submitted another stage');
      })],
    ['Escape while waiting for Power closes the owned menu and preserves the draft and focus', () =>
      combinedFixture('chat', async ({state,key,edit}) => {
        state.commitMs=80; edit.focus(); key('keydown'); key('keyup');
        await wait(20);
        expect(document.querySelector('#combined-model-menu')?.dataset.httMenu==='selecting','No pending switch to cancel');
        key('keydown','Escape'); await wait(180);
        expect(!state.sent.length && edit.textContent==='Draft' && !document.querySelector('#combined-model-menu') && document.activeElement===edit, 'Cancel lost the draft or focus, left the menu open, or submitted');
      })],
    ['A manually opened picker stays visible while its Power change is pending', () =>
      combinedFixture('chat', async ({state,key,trigger}) => {
        trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
        state.commitMs=35; key('keydown'); key('keyup');
        await wait(14);
        const menu=document.querySelector('#combined-model-menu');
        const shown = menu && Number(getComputedStyle(menu).opacity)===1;
        await wait(160);
        expect(shown && state.sent.join()==='GPT-6.2 · Instant','An existing menu was hidden or submitted the wrong effort');
      })],
    ['Modern Work textbox switches model in the active list, changes Power and submits once', () =>
      combinedFixture('work', async ({state,key}) => {
        key('keydown'); key('keyup'); await wait(180);
        expect(!state.inactiveClicks && state.sent.join() === 'GPT-6.2 Astra · Max', 'Modern Work selection or send failed');
      })],
    ['Modern Chat keeps the checked model and moves the Power slider from High to Instant', () =>
      combinedFixture('chat', async ({state,key}) => {
        key('keydown'); key('keyup'); await wait(180);
        expect(!state.inactiveClicks && state.sent.join() === 'GPT-6.2 · Instant', 'Modern Chat did not select Instant');
      })],
    ['Modern Chat respects explicit model overrides before setting Power', () =>
      combinedFixture('chat', async ({state,key}) => {
        changeFixtureConfig({[HoldToThink.storageKey]:{newValue:{...fixtureConfig,chatStages:[{id:'c',ms:0,model:'GPT-6',effort:'Medium'}]}}},'local');
        try {
          key('keydown'); key('keyup'); await wait(180);
          expect(state.sent.join()==='GPT-6 · Medium','Explicit Chat model or effort changed');
        } finally { changeFixtureConfig({[HoldToThink.storageKey]:{newValue:fixtureConfig}},'local'); }
      })],
    ['Modern Chat retains a draft when the maximum available level is High', () =>
      combinedFixture('chat', async ({state,edit,key}) => {
        key('keydown'); await wait(760); key('keyup'); await wait(150);
        expect(!state.sent.length && edit.innerText==='Draft','Unavailable Extra High fell back to High');
      })],
    ['An empty modern composer previews a hold without sending or changing Power', () =>
      combinedFixture('chat', async ({state,edit,key,send}) => {
        send.remove(); edit.replaceChildren(); key('keydown');
        expect(!document.querySelector('[data-hold-to-think]').hidden,'Empty preview did not appear');
        key('keyup'); await wait(60);
        expect(!state.sent.length && state.index===2 && !document.querySelector('#combined-model-menu'),'An empty preview selected or sent');
      })],
    ['Chat switches High → Instant → High → Instant and keeps the selected model', async () => {
      let modelClicks = 0;
      const counted = () => modelClicks++;
      model.addEventListener('click', counted);
      model.textContent = 'Latest'; effort.textContent = 'High'; effort.setAttribute('aria-label','Thinking level');
      try {
        for (const duration of [0,540,0]) {
          key('keydown'); if (duration) await wait(duration); key('keyup'); await wait(120);
        }
        expect(!modelClicks && sent.map(row => row.effort).join() === 'Instant,High,Instant' && sent.every(row => row.model === 'Latest'), 'Chat sent the wrong level or changed the model');
      } finally { effort.removeAttribute('aria-label'); model.removeEventListener('click', counted); }
    }],
    ['Chat reads a localized native Thinking slider after stepping it', async () => {
      model.textContent = 'GPT-6.2'; effort.textContent = '高'; effort.hidden = true;
      const slider = document.createElement('input');
      slider.type = 'range'; slider.min = 0; slider.max = 3; slider.value = 2;
      slider.setAttribute('aria-label','思考档位'); slider.setAttribute('aria-valuetext','高');
      slider.addEventListener('input', () => {
        effort.textContent = ['即时','中等','高','超高'][slider.value];
        slider.setAttribute('aria-valuetext', effort.textContent);
      });
      editor.before(slider);
      try {
        key('keydown'); key('keyup'); await wait(180);
        expect(sent.length === 1 && sent[0].effort === '即时' && slider.value === '0','Localized slider missed Instant');
      } finally { slider.remove(); effort.hidden = false; }
    }],
    ['A combined picker reopens to verify the checked Thinking radio in its own section', async () => {
      model.textContent = 'Latest'; effort.textContent = 'High'; effort.hidden = true;
      let decoyClicks = 0;
      function combined() {
        const list = menu.firstElementChild;
        list.id = 'combined-picker'; model.setAttribute('aria-controls', list.id); model.setAttribute('aria-expanded','true');
        const decoy = document.createElement('button'); decoy.textContent = 'Instant';
        decoy.onclick = () => decoyClicks++; list.replaceChildren(decoy);
        const group = document.createElement('div'); group.setAttribute('role','radiogroup'); group.setAttribute('aria-label','Thinking');
        for (const name of HoldToThink.chatLevels) {
          const option = document.createElement('button'); option.textContent = name; option.setAttribute('role','radio');
          option.setAttribute('aria-checked', String(effort.textContent === name));
          option.onclick = () => { effort.textContent = name; menu.replaceChildren(); model.setAttribute('aria-expanded','false'); };
          group.append(option);
        }
        list.append(group);
      }
      model.addEventListener('click', combined);
      try {
        key('keydown'); key('keyup'); await wait(180);
        expect(!decoyClicks && sent.length === 1 && sent[0].effort === 'Instant', 'Incorrect combined picker verification');
      } finally { model.removeEventListener('click', combined); model.removeAttribute('aria-controls'); model.removeAttribute('aria-expanded'); effort.hidden = false; menu.replaceChildren(); }
    }],
    ['Chat keeps the draft when a stale data value says Instant but the displayed level stays High', async () => {
      model.textContent = 'Latest'; effort.textContent = 'High'; effort.dataset.value = 'Instant'; brokenPicker = true;
      effort.setAttribute('aria-label','Thinking level');
      try {
        key('keydown'); key('keyup'); await wait(1950);
        expect(!sent.length && editor.textContent === 'Test message','Stale Instant allowed sending');
      } finally { effort.removeAttribute('aria-label'); delete effort.dataset.value; }
    }],
    ['A Chat model change during a hold cancels the send', async () => {
      model.textContent = 'Latest'; key('keydown'); model.textContent = 'GPT-6.2'; key('keyup'); await wait(120);
      expect(!sent.length && editor.textContent === 'Test message', 'Different Chat model was accepted');
    }],
    ['A custom Chat tap can request a different model and High', async () => {
      model.textContent = 'Latest'; effort.textContent = 'Medium'; effort.setAttribute('aria-label','Thinking level');
      const chatStages = [{id:'custom', ms:0, model:'GPT‑6.2', effort:'High'}];
      try {
        changeFixtureConfig({ [HoldToThink.storageKey]:{newValue:{...fixtureConfig, chatStages}} },'local');
        key('keydown'); key('keyup'); await wait(180);
        expect(sent.length === 1 && sent[0].model === 'GPT-6.2' && sent[0].effort === 'High', 'Custom tap did not apply both choices');
      } finally { effort.removeAttribute('aria-label'); changeFixtureConfig({ [HoldToThink.storageKey]:{newValue:fixtureConfig} },'local'); }
    }],
    ['A missing Chat level leaves the draft without falling back to the previous level', async () => {
      model.textContent = 'GPT-6.2'; effort.textContent = 'Medium'; effort.setAttribute('aria-label','Thinking level');
      unavailableLevel = 'Extra High';
      try {
        key('keydown'); await wait(760); key('keyup'); await wait(1950);
        expect(!sent.length && editor.textContent === 'Test message', 'Unavailable Extra High submitted with Medium');
      } finally { effort.removeAttribute('aria-label'); unavailableLevel = null; }
    }],
    ['an unrelated open menu cannot select or confirm the requested model', async () => {
      const unrelated = document.createElement('div');
      unrelated.setAttribute('role', 'menu');
      const entry = document.createElement('button');
      entry.textContent = fixtureConfig.stages[0].model;
      entry.setAttribute('role', 'menuitemradio'); entry.setAttribute('aria-checked', 'true');
      let clicks = 0;
      entry.addEventListener('click', () => clicks++);
      unrelated.append(entry); document.body.prepend(unrelated);
      try {
        brokenPicker = true; effort.textContent = fixtureConfig.stages[0].effort;
        key('keydown'); key('keyup'); await wait(1950);
        expect(!clicks && !sent.length && editor.textContent === 'Test message', 'A background menu accepted an unverified model');
      } finally { unrelated.remove(); }
    }],
    ['an already open linked model menu selects directly and repeated holds keep working', async () => {
      model.click();
      const owned = menu.firstElementChild;
      owned.id = 'owned-model-menu'; model.setAttribute('aria-controls', owned.id);
      model.setAttribute('aria-expanded','true');
      let toggles = 0;
      function count() { toggles++; }
      model.addEventListener('click', count);
      try {
        key('keydown'); key('keyup'); await wait(80);
        key('keydown'); key('keyup'); await wait(80);
        expect(!toggles && sent.length === 2 && sent.every(row => row.model === fixtureConfig.stages[0].model && row.effort === 'Max'), 'Open menu was toggled or a repeated hold selected incorrectly');
      } finally { model.removeEventListener('click', count); model.removeAttribute('aria-controls'); model.removeAttribute('aria-expanded'); }
    }],
    ['Overlay follows the host theme, reacts to changes, and honors a custom accent', async () => {
      const root = document.documentElement;
      const overlay = () => document.querySelector('[data-hold-to-think]');
      const accent = () => getComputedStyle(overlay()).getPropertyValue('--accent').trim();
      try {
        root.dataset.theme = 'dark'; root.style.setProperty('--theme-submit-btn-bg','#2899bc');
        key('keydown'); await wait(140); expect(overlay().dataset.theme === 'dark' && accent() === '#2899bc','Missed host palette');
        root.style.setProperty('--theme-submit-btn-bg','#010203'); await wait(30);
        expect(accent() === '#010203','Open overlay did not update'); key('keydown',{key:'Escape'}); key('keyup');
        changeFixtureConfig({ [HoldToThink.storageKey]:{newValue:{...fixtureConfig,accent:'#bf708e'}} }, 'local');
        key('keydown'); await wait(140); expect(accent() === '#bf708e','Custom color was overwritten');
      } finally {
        key('keydown',{key:'Escape'}); key('keyup'); delete root.dataset.theme; root.style.removeProperty('--theme-submit-btn-bg');
        changeFixtureConfig({ [HoldToThink.storageKey]:{newValue:fixtureConfig} }, 'local');
      }
    }],
    ['editing the draft before release keeps the new text unsent', async () => {
      key('keydown'); editor.textContent = 'Edited before release'; key('keyup'); await wait(200);
      expect(!sent.length && editor.textContent === 'Edited before release', 'Sent a different draft from the one held');
    }],
    ['changing conversations between frames cancels release', async () => {
      const url = location.href;
      try {
        key('keydown'); history.replaceState(null, '', '#other-conversation'); key('keyup'); await wait(200);
        expect(!sent.length, 'Sent after conversation change');
      } finally { history.replaceState(null, '', url); }
    }],
    ['queued keyup uses release time even when delivered after a threshold', async () => {
      key('keydown');
      const release = new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true });
      await wait(230); editor.dispatchEvent(release); await wait(150);
      expect(sent.length === 1 && sent[0].effort === 'Max', 'Delayed dispatch selected a longer hold');
    }],
    ['a CSS-hidden suggestion list permits a hold while an open one retains Enter', async () => {
      const list = document.createElement('div'); list.setAttribute('role', 'listbox'); list.textContent = 'suggestion'; menu.append(list);
      try {
        key('keydown'); key('keyup'); await wait(80); expect(!sent.length, 'Visible suggestions lost Enter');
        list.style.display = 'none'; key('keydown'); key('keyup'); await wait(180);
        expect(sent.length === 1, 'Hidden list blocked Enter');
      } finally { list.remove(); }
    }],
    ['a labeled reasoning picker reads back its visible value including Default', async () => {
      effort.setAttribute('aria-label', 'Reasoning effort');
      const custom = structuredClone(fixtureConfig); custom.stages[0].effort = 'Default';
      try {
        changeFixtureConfig({ [HoldToThink.storageKey]: { newValue: custom } }, 'local');
        key('keydown'); key('keyup'); await wait(180);
        expect(sent.length === 1 && sent[0].effort === 'Default', 'Previous effort sent for Default');
      } finally { effort.removeAttribute('aria-label'); changeFixtureConfig({ [HoldToThink.storageKey]: { newValue: fixtureConfig } }, 'local'); }
    }],
    ['tap switches model + effort and sends once', async () => { key('keydown'); key('keyup'); await wait(180); expect(sent.length === 1 && sent[0].model === 'GPT-6.2 Astra' && sent[0].effort === 'Max', 'Incorrect target or duplicate send'); }],
    ['hold supports descending custom model order', async () => { key('keydown'); await wait(230); key('keyup'); await wait(120); expect(sent.length === 1 && sent[0].model === 'GPT-6.2 Sol' && sent[0].effort === 'Medium', 'Hold selection incorrect'); }],
    ['key repeat produces a single send', async () => { key('keydown'); for (let index = 0; index < 5; index++) key('keydown', { repeat: true }); key('keyup'); key('keyup'); await wait(180); expect(sent.length === 1, 'Repeated send'); }],
    ['IME confirmation does not send', async () => { editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); key('keydown', { isComposing: true }); editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); key('keyup'); await wait(80); expect(!sent.length, 'IME submitted'); }],
    ['Shift + Enter does not send', async () => { key('keydown', { shiftKey: true }); key('keyup', { shiftKey: true }); await wait(80); expect(!sent.length, 'Newline submitted'); }],
    ['Escape cancels and consumes held repeats', async () => { key('keydown'); key('keydown', { key: 'Escape' }); key('keydown', { repeat: true }); key('keyup'); await wait(80); expect(!sent.length, 'Cancelled gesture submitted'); }],
    ['empty draft does not send', async () => { editor.textContent = ' '; key('keydown'); key('keyup'); await wait(80); expect(!sent.length, 'Empty draft submitted'); }],
    ['unavailable effort retains draft', async () => { const bad = structuredClone(fixtureConfig); bad.stages[0].effort = 'Unavailable'; changeFixtureConfig({ [HoldToThink.storageKey]: { newValue: bad } }, 'local'); key('keydown'); key('keyup'); await wait(2000); expect(!sent.length && editor.textContent === 'Test message', 'Unavailable target sent or lost draft'); changeFixtureConfig({ [HoldToThink.storageKey]: { newValue: fixtureConfig } }, 'local'); }],
    ['failed selection verification prevents send', async () => { brokenPicker = true; key('keydown'); key('keyup'); await wait(2000); expect(!sent.length, 'Unverified target submitted'); }],
    ['editing during a pending switch cancels send', async () => { key('keydown'); key('keyup'); editor.textContent = 'New draft'; await wait(200); expect(!sent.length && editor.textContent === 'New draft', 'Changed draft submitted'); }],
    ['disabled extension leaves Enter alone', async () => { changeFixtureConfig({ [HoldToThink.storageKey]: { newValue: { ...fixtureConfig, enabled: false } } }, 'local'); key('keydown'); key('keyup'); await wait(80); expect(!sent.length, 'Disabled extension submitted'); changeFixtureConfig({ [HoldToThink.storageKey]: { newValue: fixtureConfig } }, 'local'); }],
  ];
  document.querySelector('#run').addEventListener('click', async event => {
    event.target.disabled = true; result.replaceChildren(); let failures = 0;
    for (const [name, run] of checks) {
      reset(); const line = document.createElement('div'); result.append(line);
      try { const detail = await run(); line.textContent = `PASS · ${name}` + (detail ? ' · ' + detail : ''); }
      catch (error) { failures++; line.textContent = `FAIL · ${name} · ${error.message}`; }
    }
    const summary = document.createElement('strong'); summary.textContent = `${checks.length - failures}/${checks.length} passed`; result.append(summary);
    event.target.disabled = false;
  });
});
