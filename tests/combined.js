/* Reproduces the form, nested model view and keyboard Power control observed in Chrome. */
function combinedFixture(mode, run) {
  const form = document.createElement('form');
  const make = (parent, tag, attrs, text) => {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    if (text) el.textContent = text;
    parent.append(el); return el;
  };
  const chat = mode === 'chat';
  const edit = make(form, 'div', {contenteditable:'true',role:'textbox','aria-multiline':'true','aria-label':chat ? 'Ask ChatGPT' : 'Work with ChatGPT'}, 'Draft');
  const trigger = make(form,'button',{type:'button',id:'combined-model-trigger','aria-label':'Select ChatGPT model','aria-haspopup':'menu','data-composer-navigation-target':'reasoning'});
  const send = make(form,'button',{type:'submit','aria-label':'Send'},'Send');
  const names = chat ? ['GPT-6.2','GPT-6'] : ['GPT-6.1 Sol','GPT-6.2 Sol','GPT-6.2 Astra','GPT-6.3 Astra'];
  const levels = chat ? ['Instant','Medium','High'] : ['Light','Medium','High','Extra High','Max','Ultra'];
  const codes = chat ? ['none','medium','high'] : ['low','medium','high','xhigh','max','ultra'];
  const state = {model:names[0], index:chat ? 2 : 0, maxIndex:levels.length-1, sent:[], inactiveClicks:0, ignored:false, opens:0, lists:0, commitMs:0};
  let menu;
  function refresh() {
    trigger.replaceChildren();
    if (!chat && !menu) make(trigger,'span',{'data-model-selection-label':'selected'},state.model);
    make(trigger,'span',{},levels[state.index]);
    trigger.setAttribute('data-selected-reasoning-effort',codes[state.index]);
    if (menu) menu.querySelector('[role=slider]').setAttribute('aria-valuenow',state.index);
  }
  function close() { menu?.remove(); menu=null; trigger.removeAttribute('aria-controls'); trigger.setAttribute('aria-expanded','false'); refresh(); }
  function open() {
    if (menu) return;
    state.opens++;
    menu = make(document.body,'div',{role:'menu',id:'combined-model-menu','aria-labelledby':trigger.id});
    trigger.setAttribute('aria-controls',menu.id); trigger.setAttribute('aria-expanded','true');
    const home = make(menu,'div',{});
    const list = make(menu,'div',{inert:'','aria-hidden':'true'});
    const entry = make(home,'div',{role:'menuitem','aria-label':'Select model','data-model-picker-view-toggle':'true'});
    if (!chat) make(entry,'span',{'data-model-selection-label':'selected'},state.model);
    entry.onclick = () => { state.lists++; list.inert=false; list.removeAttribute('aria-hidden'); home.inert=true; home.setAttribute('aria-hidden','true'); };
    const power = make(home,'div',{role:'menuitem','aria-label':'Power','data-reasoning-slider':'true'});
    make(power,'span',{role:'slider','aria-hidden':'true','aria-valuemin':'0','aria-valuemax':state.maxIndex,'aria-valuenow':state.index});
    refresh();
    power.tabIndex=-1; power.focus({preventScroll:true});
    power.onkeydown = e => {
      if (!state.ignored && ['ArrowLeft','ArrowRight'].includes(e.key)) {
        const commit = () => {
          state.index = Math.max(0, Math.min(state.maxIndex, state.index + (e.key==='ArrowLeft' ? -1 : 1)));
          refresh();
        };
        if (state.commitMs) setTimeout(commit,state.commitMs);
        else commit();
      }
    };
    for (const model of names) {
      const row = make(list,'div',{role:'menuitemradio','aria-checked':String(state.model===model)},model);
      row.onclick = () => { if (list.inert) state.inactiveClicks++; else {state.model=model; state.index=0; close();} };
    }
    menu.onkeydown = e => { if(e.key==='Escape') { close(); trigger.focus({preventScroll:true}); } };
  }
  trigger.onkeydown = e => { if (e.key==='ArrowDown') open(); };
  form.onsubmit = e => { e.preventDefault(); state.sent.push(state.model+' · '+levels[state.index]); };
  document.body.append(form); refresh();
  function key(type, name='Enter') { edit.dispatchEvent(new KeyboardEvent(type,{key:name,bubbles:true,cancelable:true})); }
  return Promise.resolve().then(()=>run({state,edit,form,send,trigger,key})).finally(()=>{close();form.remove();});
}
