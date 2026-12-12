/* Real settings UI, isolated from the user's saved preferences. */
(async function () {
  const fixture = { version: 1, enabled: true, fixedTap:{chat:true,work:true}, stages: [
    { id: 'tap', ms: 0, model: 'GPT-6 Astra', effort: 'Max' },
    { id: 'middle', ms: 80, model: 'GPT-6.1 Sol', effort: 'Medium' },
    { id: 'full', ms: 400, model: 'GPT-6 Astra', effort: 'Ultra' },
  ] };
  const frame = document.querySelector('iframe');
  const markup = await (await fetch('/index.html')).text();
  const setup = `<base href="/"><script>
    window.nativeSettings=${JSON.stringify(fixture)};
    const stored = {}, listeners = [];
    function notify(key) { listeners.forEach(fn => fn({[key]:{newValue:stored[key]}},'local')); }
    window.chrome={storage:{local:{
      get:async keys=>Object.fromEntries([].concat(keys).map(key=>[key,stored[key]])),
      set:async data=>{Object.assign(stored,data);Object.keys(data).forEach(notify);},
      remove:async key=>{delete stored[key];notify(key);}
    },onChanged:{addListener:fn=>listeners.push(fn)}}};
    <\/script>`;
  frame.srcdoc = markup.replace('<head>', '<head>' + setup);
  await new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  const $ = selector => doc.querySelector(selector);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const assert = (condition, text) => { if (!condition) throw new Error(text); };
  function key(type, options = {}, target = doc.body) {
    target.dispatchEvent(new win.KeyboardEvent(type, { bubbles: true, cancelable: true, key: 'Enter', ...options }));
  }
  const state = () => $('#power-popover').dataset.state;
  const checks = [
    ['Automatic sync displays the official balance, timestamps and partial readings', async () => {
      const usage=win.HoldToThinkUsage, storage=win.chrome.storage.local;
      const card=$('#usage-windows section'), now=Date.now(), key=usage.keys.session;
      const reset=now+2*usage.hour;
      try {
        const first=usage.fromPage(null,{left:80,reset,resolution:0},now-2*usage.hour,'session');
        const second=usage.fromPage(first,{left:60,reset,resolution:0},now-usage.hour,'session');
        await storage.set({[key]:second}); await wait(10);
        assert(card.querySelector('.usage-value').textContent==='60% left at last sync' && card.querySelector('progress').value===60,'Forecast overwrote the actual balance');
        assert(card.querySelector('.usage-forecast').textContent.includes('Synced '),'Missing sync timestamp');
        const partial=usage.fromPage(second,{left:40,reset:null,resolution:0},now,'session');
        await storage.set({[key]:partial}); await wait(10);
        assert(card.querySelector('.usage-value').textContent==='40% left at last sync' && card.querySelector('.usage-reset').textContent.includes('unavailable'),'A partial reading invented a reset');
      } finally { await storage.remove(key); }
    }],
    ['Calibrating one window shows its forecast, handles resets and leaves the other window alone', async () => {
      const usage = win.HoldToThinkUsage;
      const session = $('#usage-windows section'), weekly = session.nextElementSibling;
      const stored = win.chrome.storage.local;
      const now = Date.now(), reset = Math.floor((now + usage.hour) / usage.minute) * usage.minute;
      const baseline = usage.record(null, 80, reset, now - 30 * usage.minute);
      const value = () => session.querySelector('.usage-value').textContent;
      try {
        assert(value() === 'Waiting for a reading' && session.querySelector('progress').hidden, 'Empty window showed a balance');
        await stored.set({[usage.keys.session]:baseline}); await wait(10);
        assert(value() === '80% left at last reading', 'Recorded balance was not labeled');
        session.querySelector('button').click();
        assert($('#usage-dialog').open && $('#usage-reset').value && !$('#usage-left').value, 'Dialog reused the old balance as new');
        $('#usage-left').value = '60'; $('#usage-save').click(); await wait(10);
        assert(!$('#usage-dialog').open && value() === 'About 60% left' && !session.querySelector('progress').hidden, 'Calibration failed to render a forecast');
        assert(weekly.querySelector('.usage-value').textContent === 'Waiting for a reading','Short window modified weekly balance');
        session.querySelector('button').click(); $('#usage-clear').click(); await wait(10);
        assert(value() === 'Waiting for a reading', 'Clearing did not remove the reading');
        await stored.set({[usage.keys.week]:usage.record(null,42,now-1000,now-60000)}); await wait(10);
        assert(weekly.querySelector('.usage-value').textContent === 'Reset time reached', 'Expired data still appeared current');
      } finally { if ($('#usage-dialog').open) $('#usage-dialog').close(); await stored.remove(usage.keys.session); await stored.remove(usage.keys.week); }
    }],
    ['Following the page updates the tap preview and retains a separate fixed choice for each profile', async () => {
      const toggle = $('#fixed-tap');
      try {
        toggle.click();
        assert($('#model').disabled && $('#effort').disabled && $('#stage-list .stage-model').textContent==='Current model','Page selection not shown');
        key('keydown'); key('keyup');
        assert($('#preview-effort').textContent==='Current effort' && $('#preview-cost').textContent.includes('selected in ChatGPT'),'Tap preview advertised a fixed effort');
        $('#chat-profile').click();
        assert(toggle.checked && !$('#effort').disabled,'Work setting changed Chat');
        $('#work-profile').click();
        assert(!toggle.checked,'Work setting was lost');
      } finally {
        $('#work-profile').click();
        if (!toggle.checked) toggle.click();
      }
      assert($('#effort').value==='Max' && !$('#effort').disabled,'Turning fixed tap on lost its saved choice');
    }],
    ['Switching profiles isolates edits, presets and the Enter preview', async () => {
      const before = $('#stage-list').textContent;
      $('#chat-profile').click();
      try {
        assert($('#stage-list').children.length === 4 && $('#effort').value === 'Instant', 'Missing daily preset');
        key('keydown', {}, $('#chat-profile')); key('keyup', {}, $('#chat-profile'));
        assert(state() === 'settled' && $('#preview-effort').textContent === 'Instant', 'Chat preview used Work');
        $('#effort').value = 'Custom'; $('#effort').dispatchEvent(new win.Event('change'));
        $('#work-profile').click(); assert($('#stage-list').textContent === before, 'Chat edit changed Work');
        $('#chat-profile').click(); assert($('#effort').value === 'Custom', 'Chat edit lost');
        $('#schemes').click(); $('#scheme-choices').lastElementChild.click(); $('#scheme-apply').click();
        assert($('#stage-list').children.length === 3 && Number($('#range').value) === .49, 'Plus scheme has incorrect maximum');
        $('#schemes').click(); $('#scheme-choices').firstElementChild.click(); $('#scheme-apply').click();
        assert($('#stage-list').children.length === 4 && $('#effort').value === 'Instant', 'Could not restore daily preset');
      } finally { $('#work-profile').click(); }
    }],
    ['Custom Astra upgrades preserve timing and support undo without creating duplicate stages', async () => {
      const rows = () => [...doc.querySelectorAll('.stage-row')].map(row => row.textContent);
      const models = () => [...doc.querySelectorAll('.stage-model')].map(node => node.textContent);
      const original = rows();
      const setModel = (index, value) => {
        doc.querySelectorAll('.stage-row')[index].click();
        $('#model').value = value;
        $('#model').dispatchEvent(new win.Event('change'));
      };
      try {
        setModel(1, 'GPT-6.2 Astra');
        const previous = rows();
        assert(!$('#upgrade-astra').hidden, 'Missing upgrade action');
        $('#upgrade-astra').click();
        assert(models()[1] === 'GPT-6.3 Astra' && $('#time').value === '80' && $('#effort').value === 'Medium', 'Upgrade changed the time or effort');
        $('#undo-progressive').click();
        assert(JSON.stringify(rows()) === JSON.stringify(previous), 'Undo lost the old model');
        setModel(0, 'GPT-6.3 Astra');
        $('#effort').value = 'Medium';
        $('#effort').dispatchEvent(new win.Event('change'));
        const beforeConflict = rows();
        $('#upgrade-astra').click();
        assert($('#error').textContent.includes('already used') && JSON.stringify(rows()) === JSON.stringify(beforeConflict), 'Conflict overwrote a custom choice');
      } finally {
        setModel(0, fixture.stages[0].model);
        $('#effort').value = fixture.stages[0].effort;
        $('#effort').dispatchEvent(new win.Event('change'));
        setModel(1, fixture.stages[1].model);
        $('.stage-row').click();
      }
      assert(JSON.stringify(rows()) === JSON.stringify(original), 'Custom choice cleanup failed');
    }],
    ['Reorder by pointer and keyboard keeps the timeline fixed and updates the tap result', async () => {
      const list = $('#stage-list');
      const handle = id => [...list.querySelectorAll('.order-handle')].find(el => el.dataset.id === id);
      const before = [...list.querySelectorAll('.stage-time')].map(el => el.textContent).join();
      list.setPointerCapture = () => {};
      const start = handle('full').getBoundingClientRect().top + 12;
      const end = handle('tap').getBoundingClientRect().top + 4;
      const pointer = (target, type, y) => target.dispatchEvent(new win.PointerEvent(type,{ bubbles:true,cancelable:true,pointerId:11,clientY:y }));
      pointer(handle('full'), 'pointerdown', start); pointer(list,'pointermove',end); key('keydown',{key:'Escape'});
      assert(list.querySelector('.order-handle').dataset.id === 'tap','Cancel changed order');
      pointer(handle('full'), 'pointerdown', start); pointer(list,'pointerup',end);
      assert(list.querySelector('.order-handle').dataset.id === 'full' && before === [...list.querySelectorAll('.stage-time')].map(el => el.textContent).join(),'Drop moved a time slot');
      key('keydown',{},handle('full')); key('keyup',{},handle('full'));
      assert(state() === 'settled' && $('#preview-effort').textContent === 'Ultra','Focused reorder handle swallowed Enter');
      key('keydown',{key:'ArrowDown'},handle('full')); key('keydown',{key:'ArrowDown'},handle('full'));
      assert(doc.activeElement === handle('full') && list.querySelector('.order-handle').dataset.id === 'tap','Keyboard reorder lost focus or order');
    }],
    ['Schemes preview before applying, undo restores custom rows, and color updates the actual fill', async () => {
      const before = $('#stage-list').textContent;
      $('#schemes').click(); $('#scheme-choices').lastElementChild.click();
      assert($('#scheme-preview').children.length === 6 && $('#stage-list').textContent === before,'Preview replaced live settings');
      assert($('#scheme-times').textContent.includes('0.4 s') && $('#scheme-times').textContent.includes('1.14 s'), 'Preview missed the current or selected threshold');
      $('#scheme-cancel').click(); $('#schemes').click(); $('#scheme-choices').lastElementChild.click(); $('#scheme-apply').click();
      assert($('#stage-list').children.length === 6,'Apply did not replace stages');
      $('#schemes').click(); $('#scheme-apply').click();
      $('#accent').value = '#345abc'; $('#accent').dispatchEvent(new win.Event('change',{bubbles:true}));
      assert(win.getComputedStyle($('.charge-ink')).backgroundColor === 'rgb(52, 90, 188)','Preview ignored chosen color');
      $('#undo-progressive').click();
      assert($('#stage-list').textContent === before && $('#accent').value === '#345abc','Undo lost stage or color');
      $('#auto-color').click();
      assert($('#auto-color').getAttribute('aria-pressed') === 'true','Automatic theme did not rearm');
    }],
    ['Dense additions preview shifted times, allow manual precision, and undo in one step', async () => {
      const before = $('#stage-list').textContent;
      $('#schemes').click(); $('#scheme-choices').firstElementChild.click(); $('#scheme-apply').click();
      try {
        $('#add').click();
        assert(Number($('#range').value) === .73, 'Inserting within the range rescaled the ruler');
        for (let i = 0; i < 12 && !$('#space-stage').open; i++) $('#add').click();
        assert($('#space-stage').open, 'Too-close stages were silently inserted');
        const original = $('#stage-list').textContent;
        $('#space-cancel').click();
        assert($('#stage-list').textContent === original, 'Cancel changed the timeline');
        $('#add').click(); $('#space-manual').click();
        assert($('#custom-stage').open && $('#custom-model').value && $('#custom-time').value, 'Manual alternative is missing');
        $('#custom-cancel').click(); $('#add').click(); $('#space-apply').click();
        assert($('#stage-list').textContent !== original && !$('#undo-progressive').hidden, 'Confirmed addition was not undoable');
        $('#undo-progressive').click();
        assert($('#stage-list').textContent === original, 'Undo lost the previous timing');
      } finally {
        // Reload the isolated fixture's initial configuration through the ordinary import path.
        const transfer = new win.DataTransfer();
        transfer.items.add(new win.File([JSON.stringify(fixture)], 'fixture.json', {type:'application/json'}));
        $('#import-file').files = transfer.files;
        $('#import-file').dispatchEvent(new win.Event('change'));
        for (let i = 0; i < 30 && $('#stage-list').textContent !== before; i++) await wait(10);
        assert($('#stage-list').textContent === before, 'Fixture import did not restore its original stages');
        assert(Number($('#range').value) === .4, 'Import kept the preceding timeline scale');
      }
    }],
    ['Manual comparison times only matching selections and uses the actual release', async () => {
      const trial = $('#timing-trial'), effort = $('#trial-effort');
      const before = $('#stage-list').textContent;
      const toggled = new Promise(resolve => trial.addEventListener('toggle', resolve, { once:true }));
      trial.open = true; await toggled;
      try {
        key('keydown', { key:'ArrowDown' }, effort);
        key('keydown'); key('keyup');
        effort.value = 'Ultra'; effort.dispatchEvent(new win.Event('change', { bubbles:true }));
        assert($('#trial-manual').textContent === '—', 'A hold was counted as manual selection time');
        key('keydown', { key:'ArrowDown' }, effort);
        await wait(80);
        effort.value = 'High'; effort.dispatchEvent(new win.Event('change', { bubbles:true }));
        assert($('#trial-manual').textContent === '—', 'Wrong effort finished the trial');
        effort.value = 'Ultra'; effort.dispatchEvent(new win.Event('change', { bubbles:true }));
        assert(parseFloat($('#trial-manual').textContent) >= .07 && effort.disabled, 'Manual input did not record elapsed time');
        key('keydown'); key('keyup');
        assert($('#trial-hold').textContent === '—', 'Tap counted as the full stage');
        key('keydown'); await wait(480); key('keyup');
        assert(parseFloat($('#trial-hold').textContent) >= .47 && $('#trial-difference').textContent.includes('The menu was faster'), 'Comparison used threshold instead of actual release');
        $('#trial-reset').click();
        assert(!effort.disabled && $('#trial-manual').textContent === '—' && $('#trial-hold').textContent === '—' && $('#stage-list').textContent === before, 'Trial reset modified the configuration');
      } finally { trial.open = false; }
    }],
    ['Delayed release and unrelated pointer cancellation preserve the original keyboard gesture', async () => {
      key('keydown');
      const release = new win.KeyboardEvent('keyup', { key:'Enter', bubbles:true, cancelable:true });
      $('#try').dispatchEvent(new win.PointerEvent('pointercancel', { bubbles:true, pointerId:7 }));
      assert(state() === 'holding', 'Unrelated pointer cancelled a keyboard hold');
      await wait(130); doc.body.dispatchEvent(release);
      assert(state() === 'settled' && $('#preview-effort').textContent === 'Max', 'Queued release chose a later stage');
    }],
    ['Arrow left respects sub-10 ms thresholds; an empty time restores its saved value', async () => {
      const marker = () => doc.querySelector('.marker[data-id="middle"]');
      marker().click();
      const field = $('#time');
      const setTime = value => { field.value = value; field.dispatchEvent(new win.Event('change', { bubbles:true })); };
      try {
        setTime('2'); key('keydown', { key:'ArrowLeft' }, marker());
        assert(field.value === '1', 'Arrow left moved the threshold right');
        setTime('');
        assert(field.value === '1' && $('#error').textContent, 'Empty time disagreed with saved threshold');
      } finally { setTime('80'); doc.querySelector('.marker[data-id="tap"]').click(); }
    }],
    ['A drag stays within the ruler, ignores a second finger, and Escape restores the original tick', async () => {
      const marker = doc.querySelector('.marker[data-id="middle"]');
      const rect = $('#timeline').getBoundingClientRect();
      // Synthetic pointer IDs do not have native capture. Dispatch to the captured target.
      marker.setPointerCapture = () => {};
      const pointer = (type, x, id) => marker.dispatchEvent(new win.PointerEvent(type, {
        bubbles:true, cancelable:true, pointerId:id, clientX:x, button:0,
      }));
      const start = rect.left + rect.width * .2;
      pointer('pointerdown', start, 1);
      try {
        pointer('pointermove', rect.right + 40, 1);
        assert($('#time').value === '399', 'Drag moved past the occupied final tick');
        pointer('pointerup', rect.right, 2);
        pointer('pointermove', start + rect.width * .4, 1);
        assert($('#time').value === '240', 'Another finger ended the drag');
        key('keydown', { key:'Escape' });
        assert($('#time').value === '80', 'Cancelled drag kept the new time');
        assert(doc.activeElement.dataset.id === 'middle', 'Keyboard focus was lost on drag completion');
      } finally { pointer('pointercancel', start, 1); }
    }],
    ['Long custom model and effort names stay inside a narrow settings window', async () => {
      const oldWidth = frame.style.width;
      const setField = (id, value) => {
        const field = $(id); field.value = value; field.dispatchEvent(new win.Event('change', {bubbles:true}));
      };
      doc.querySelector('.marker[data-id="tap"]').click();
      try {
        frame.style.width = '360px';
        setField('#model', 'M'.repeat(100)); setField('#effort', 'E'.repeat(60));
        const row = $('.stage-row').getBoundingClientRect();
        const label = $('.stage-effort').getBoundingClientRect();
        assert(label.right <= row.right + 1 && doc.documentElement.scrollWidth <= win.innerWidth + 1, 'Custom name overflowed the card or viewport');
      } finally {
        setField('#model', fixture.stages[0].model); setField('#effort', fixture.stages[0].effort); frame.style.width = oldWidth;
      }
    }],
    ['Eight close ticks stay aligned; approach and crossing remain visible below the thumb', async () => {
      const panel = $('#power-popover').cloneNode(true);
      panel.removeAttribute('id');
      panel.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
      const rail = panel.querySelector('.power-rail');
      const fill = panel.querySelector('.power-fill');
      const thumb = panel.querySelector('.power-thumb');
      const ticks = panel.querySelector('.power-tick').parentElement;
      rail.querySelectorAll('.charge-notch').forEach(node => node.remove());
      for (const node of [fill, thumb, ticks]) node.replaceChildren();
      rail.style.width = '210px';
      doc.body.append(panel);
      const effort = panel.querySelector('.power-effort');
      const model = panel.querySelector('.power-model');
      const view = win.HoldToThinkCharge.create({ panel, effort, model, rail, fill, thumb, ticks });
      const times = [0, 270, 490, 1190, 1690, 2190, 2690, 3190];
      const stages = times.map((ms, i) => ({ ms, model: 'Test', effort: String(i) }));
      try {
        view.configure(stages); view.begin();
        const [approach, crossed] = rail.querySelectorAll('.charge-notch');
        const arcs = [...thumb.querySelectorAll('.charge-arc')];
        const arcDegrees = () => arcs.reduce((sum, arc) => sum + parseFloat(arc.style.transform.slice(7)), 0);
        const motion = !win.matchMedia('(prefers-reduced-motion:reduce)').matches;
        for (let i = 1; i < stages.length; i++) {
          view.update((times[i - 1] + times[i]) / 2);
          if (motion) assert(arcDegrees() === 180, 'Arc ignored the custom interval');
          view.update(times[i] - 1);
          assert(effort.textContent === String(i - 1), 'Early label change');
          const head = thumb.getBoundingClientRect();
          const ink = fill.querySelector('.charge-ink').getBoundingClientRect();
          assert(Math.abs(ink.right - (head.left + head.width / 2)) < .15, 'Fill detached from thumb');
          if (motion) {
            assert(Number(approach.style.opacity) > .6 && approach.getBoundingClientRect().top > head.bottom, 'Approach cue hidden by thumb');
          }
          view.update(times[i]);
          assert(effort.textContent === String(i), 'Late label change');
          if (motion) {
            assert(arcDegrees() === (i === times.length - 1 ? 360 : 0), 'Arc missed the detent');
            assert(crossed.style.left === ticks.children[i].style.left && crossed.getAnimations().length, 'Missing crossing feedback');
          }
        }
        view.configure(stages.slice(0, 1)); view.begin();
        const start = thumb.getBoundingClientRect().left;
        view.update(1000);
        assert(panel.dataset.state === 'full' && thumb.getBoundingClientRect().left === start, 'Single-stage charge left its only tick');
      } finally { view.destroy(); panel.remove(); }
    }],
    ['Thumb travels continuously across ticks while the rail and thumb keep their shape', async () => {
      const rail = $('.power-rail');
      const thumb = $('#preview-thumb');
      const baseRail = rail.getBoundingClientRect();
      const baseThumb = thumb.getBoundingClientRect();
      let previous = baseThumb.left;
      let moves = 0;
      const start = win.performance.now();
      key('keydown');
      try {
        while (win.performance.now() - start < 460) {
          await new Promise(resolve => win.requestAnimationFrame(resolve));
          const track = rail.getBoundingClientRect();
          const head = thumb.getBoundingClientRect();
          assert(Math.abs(track.top - baseRail.top) < .1 && Math.abs(track.height - baseRail.height) < .1, 'Rail jumped at a threshold');
          assert(Math.abs(head.width - baseThumb.width) < .1 && Math.abs(head.top - baseThumb.top) < .1, 'Thumb changed shape');
          assert(head.left >= previous - .1, 'Thumb moved backwards while held');
          if (head.left > previous + .1) moves++;
          previous = head.left;
        }
        assert(moves > 3 && state() === 'full', `Expected intermediate positions and full charge; saw ${moves} moves, ${state()}, width ${baseRail.width}px`);
      } finally { key('keyup'); }
    }],
    ['Enter works without focusing the test button', async () => {
      key('keydown'); assert(state() === 'holding', 'No immediate feedback');
      key('keyup'); assert(state() === 'settled', 'Release did not settle');
      assert($('#preview-effort').textContent === 'Max', 'Tap ignored custom stage');
    }],
    ['A delayed frame shows the stage reached while holding, before release', async () => {
      const schedule = win.requestAnimationFrame;
      const queuedAt = win.performance.now();
      let paint;
      try {
        win.requestAnimationFrame = callback => { paint = callback; return 0; };
        key('keydown');
        await wait(160);
      } finally { win.requestAnimationFrame = schedule; }
      paint(queuedAt);
      assert($('#preview-model').textContent === 'GPT-6.1 Sol' && $('#preview-effort').textContent === 'Medium', 'Live choice used a stale frame time');
      assert($('#preview-caption').textContent === 'Next · GPT-6 Astra · Ultra', 'Next choice missing');
      assert(doc.querySelectorAll('[data-preview-active=true]').length === 1, 'Current stage is not highlighted');
      key('keyup');
      assert($('#preview-caption').textContent.includes('Medium'), 'Release selected a different stage');
    }],
    ['Release lands on the chosen tick, not between stages', async () => {
      key('keydown'); await wait(180); key('keyup'); await wait(650);
      const thumb = $('#preview-thumb').getBoundingClientRect();
      const tick = $('#preview-ticks').children[1].getBoundingClientRect();
      assert(Math.abs(thumb.left + thumb.width / 2 - tick.left - tick.width / 2) < 1, 'Thumb did not settle on selected stage');
      assert($('#power-popover').hasAttribute('data-landed'), 'Confirmation did not follow landing');
    }],
    ['Full charge stays on the last stage and accepts repeat', async () => {
      key('keydown'); await wait(460); key('keydown', { repeat: true });
      assert(state() === 'full' && $('#preview-effort').textContent === 'Ultra', 'Full stage lost');
      key('keyup'); assert(state() === 'settled', 'Release stuck');
    }],
    ['Next press can interrupt settling immediately', async () => {
      key('keydown'); await wait(160); key('keyup'); key('keydown');
      assert(state() === 'holding' && $('#preview-effort').textContent === 'Max', 'New press retained old stage');
      await wait(180);
      assert(!$('#power-popover').hasAttribute('data-landed'), 'Old confirmation interrupted the new hold');
      key('keyup');
    }],
    ['Optional sound renders one detent and one landing; muted holds stay silent', async () => {
      const sound = $('#sound');
      assert(!sound.checked, 'Sound unexpectedly enabled on legacy settings');
      // Render real Web Audio nodes offline so the regression suite is quiet.
      const output = new win.OfflineAudioContext(1, 18000, 48000);
      const NativeAudio = win.AudioContext;
      let voices = 0;
      win.AudioContext = class {
        state = 'running';
        destination = output.destination;
        get currentTime() { return voices * .1; }
        createGain() { return output.createGain(); }
        createOscillator() { voices++; return output.createOscillator(); }
        async suspend() { this.state = 'suspended'; }
        async resume() { this.state = 'running'; }
      };
      try {
        key('keydown'); key('keyup'); await wait(220);
        assert(voices === 0, 'Muted tap produced sound');
        sound.click(); sound.focus();
        key('keydown', {}, sound); await wait(160); key('keyup', {}, sound);
        assert(sound.checked && state() === 'settled' && $('#preview-effort').textContent === 'Medium', 'Sound switch blocked preview');
        await wait(240);
        assert(voices === 2, 'Expected one detent plus one landing');
        const samples = (await output.startRendering()).getChannelData(0);
        for (const start of [0, 4800]) {
          const peak = samples.slice(start, start + 4800).reduce((max, v) => Math.max(max, Math.abs(v)), 0);
          assert(peak > .005 && peak < .09, 'Cue was inaudible or too loud');
        }
      } finally { if (sound.checked) sound.click(); sound.blur(); win.AudioContext = NativeAudio; }
    }],
    ['Escape consumes held repeats and cancels the result', async () => {
      key('keydown'); key('keydown', { key: 'Escape' }); key('keydown', { repeat: true }); key('keyup');
      assert(state() === 'idle' && $('#preview-caption').textContent.includes('Cancelled'), 'Escape restarted or selected a stage');
    }],
    ['Editing Enter commits first; next press can preview', async () => {
      const field = $('#model'); field.focus(); key('keydown', {}, field); key('keyup', {}, field);
      assert(state() === 'idle', 'Editing accidentally started a hold');
      assert(doc.activeElement === $('#try'), 'Focus did not move to preview');
      key('keydown', {}, doc.activeElement); key('keyup', {}, doc.activeElement);
      assert(state() === 'settled', 'Next Enter did not work');
    }],
    ['IME confirmation and Shift + Enter leave preview idle', async () => {
      doc.body.dispatchEvent(new win.CompositionEvent('compositionstart', { bubbles: true }));
      key('keydown', { isComposing: true }); key('keyup');
      doc.body.dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true }));
      key('keydown', { shiftKey: true }); key('keyup', { shiftKey: true });
      assert(state() === 'idle', 'Text input triggered a hold');
    }],
    ['Modified release cancels preview and a lost compositionend recovers on blur', () => {
      key('keydown'); key('keyup', {shiftKey:true});
      assert(state() === 'idle', 'Modified release selected a stage');
      doc.body.dispatchEvent(new win.CompositionEvent('compositionstart', {bubbles:true}));
      win.dispatchEvent(new win.Event('blur'));
      key('keydown'); key('keyup');
      assert(state() === 'settled', 'An interrupted composition blocked the next preview');
    }],
    ['Settled preview rearms and keeps the last result caption', async () => {
      key('keydown'); await wait(160); key('keyup'); await wait(1800);
      assert(state() === 'idle' && $('#preview-effort').textContent === 'Max', 'Preview did not return to tap stage');
      assert($('#preview-caption').textContent.includes('Last hold') && $('#preview-caption').textContent.includes('Medium'), 'Last result was lost');
      const thumb = $('#preview-thumb').getBoundingClientRect();
      const tick = $('#preview-ticks').firstElementChild.getBoundingClientRect();
      assert(Math.abs(thumb.left + thumb.width / 2 - tick.left - tick.width / 2) < 1, 'Reset did not return to first tick');
    }],
  ];
  document.querySelector('#run').addEventListener('click', async event => {
    event.target.disabled = true;
    const result = document.querySelector('#result'); result.replaceChildren();
    let failures = 0;
    for (const [name, run] of checks) {
      $('#reset-preview').click();
      const line = document.createElement('div'); result.append(line);
      try { await run(); line.textContent = `PASS · ${name}`; }
      catch (error) { failures++; line.textContent = `FAIL · ${name} · ${error.message}`; key('keyup'); }
    }
    const summary = document.createElement('strong');
    summary.textContent = `${checks.length - failures}/${checks.length} passed`; result.append(summary);
    event.target.disabled = false;
  });
})();
