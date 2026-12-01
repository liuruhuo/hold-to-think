(() => {
  'use strict';
  const usage = HoldToThinkUsage;
  const $ = id => document.getElementById(id);
  const periods = {session:'Session limit', week:'Weekly limit'};
  const cards = {};
  const values = {};
  const local = chromeStorage();
  const watched = [...Object.values(usage.keys), usage.activityKey];
  const dialog = $('usage-dialog');
  const dateFormat = new Intl.DateTimeFormat('en-US', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false});
  let editing;
  let saving = false;
  let revision = 0;

  function chromeStorage() {
    const area = window.chrome?.storage?.local;
    return area?.get && area?.set ? area : null;
  }
  function duration(ms) {
    const minutes = Math.ceil(Math.max(0, ms) / usage.minute);
    if (minutes < 60) return minutes + ' min';
    if (minutes < 1440) return Math.floor(minutes / 60) + 'h ' + minutes % 60 + ' min';
    return Math.floor(minutes / 1440) + 'd ' + Math.floor(minutes % 1440 / 60) + 'h';
  }
  function localDateInput(timestamp) {
    const date = new Date(timestamp);
    return new Date(timestamp - date.getTimezoneOffset() * usage.minute).toISOString().slice(0,16);
  }
  function render() {
    const now = Date.now();
    for (const [id, card] of Object.entries(cards)) {
      const reading = values[usage.keys[id]];
      const budget = usage.project(reading, now);
      const official = reading?.source === 'page';
      const active = budget.left !== undefined;
      const estimated = budget.state === 'estimated';
      card.meter.hidden = !active;
      if (active) {
        card.meter.value = official ? budget.last.left : budget.left;
        const percent = official ? budget.last.left : estimated ? Math.round(budget.left) : budget.left;
        card.value.textContent = official ? `${percent}% left at last sync` : estimated ? `About ${percent}% left` : `${percent}% left at last reading`;
        card.reset.textContent = budget.last.reset === null ? 'Reset time unavailable' :
          (reading.approximate ? 'About ' : '') + duration(budget.last.reset - now) + ' until reset · ' + dateFormat.format(budget.last.reset);
        card.value.title = 'Recorded ' + dateFormat.format(budget.last.at) + ', remaining ' + budget.last.left + '%';
        card.forecast.textContent = estimated
          ? (budget.emptyAt >= budget.last.reset ? 'On track to last until reset' : budget.emptyAt <= now ? 'At the last recorded pace, you may have reached this limit' : 'At this pace, about ' + duration(budget.emptyAt - now) + ' left')
          : '';
        const stamp = (official ? 'Synced ' : 'Recorded ') + dateFormat.format(budget.last.at);
        card.forecast.textContent += (estimated ? ' · ' : '') + stamp;
        if (estimated && !official) card.forecast.textContent += ' (' + budget.last.left + '% left)';
      } else {
        card.value.removeAttribute('title');
        card.value.textContent = budget.state === 'expired' ? 'Reset time reached' : local ? 'Waiting for a reading' : 'No reading yet';
        card.reset.textContent = local ? 'Open ChatGPT usage to sync, or enter a reading.' : 'Enter the percentage shown on your usage page.';
        card.forecast.textContent = '';
      }
      const short = id === 'session';
      const count = usage.sendsSince(values[usage.activityKey], now, short ? 5 * usage.hour : usage.week);
      card.activity.textContent = local ? `${count} ${count === 1 ? 'send' : 'sends'} with Hold to Think in the past ${short ? '5 hours' : '7 days'}` : '';
    }
  }
  async function refresh() {
    const current = ++revision;
    try {
      const snapshot = local ? await local.get(watched) : Object.fromEntries(watched.map(key => [key, JSON.parse(localStorage.getItem(key))]));
      if (current !== revision) return;
      for (const key of watched) values[key] = snapshot[key];
      render();
    } catch {
      if (current === revision) document.querySelector('.usage-card .usage-guide').textContent = 'Couldn’t load this device’s usage history.';
    }
  }
  function edit(id) {
    if (saving) return;
    editing = id;
    const record = values[usage.keys[id]];
    const active = record?.last?.reset > Date.now();
    $('usage-dialog-heading').textContent = 'Record ' + periods[id].toLowerCase();
    $('usage-left').value = '';
    $('usage-reset').value = active ? localDateInput(record.last.reset) : '';
    $('usage-clear').hidden = !record;
    $('usage-error').textContent = '';
    dialog.showModal();
    $('usage-left').focus();
  }
  async function save(clear) {
    if (saving) return;
    saving = true;
    const key = usage.keys[editing];
    $('usage-save').disabled = $('usage-clear').disabled = $('usage-cancel').disabled = true;
    try {
      const left = $('usage-left').valueAsNumber;
      const reset = new Date($('usage-reset').value).getTime();
      if (clear) {
        if (local) await local.remove(key); else localStorage.removeItem(key);
      } else {
        const previous = local ? (await local.get(key))[key] : JSON.parse(localStorage.getItem(key));
        const reading = usage.record(previous, left, reset);
        if (local) await local.set({[key]:reading}); else localStorage.setItem(key,JSON.stringify(reading));
      }
      await refresh();
      dialog.close();
    } catch (error) { $('usage-error').textContent = error.message; }
    finally { saving = false; $('usage-save').disabled = $('usage-clear').disabled = $('usage-cancel').disabled = false; }
  }
  for (const [id, name] of Object.entries(periods)) {
    const node = $('usage-window').content.firstElementChild.cloneNode(true);
    node.querySelector('h3').textContent = name;
    const button = node.querySelector('[data-edit]');
    button.setAttribute('aria-label','Record ' + name.toLowerCase());
    button.onclick = () => edit(id);
    const meter = node.querySelector('progress');
    meter.setAttribute('aria-label', name + ' remaining');
    cards[id] = {meter, value:node.querySelector('.usage-value'), reset:node.querySelector('.usage-reset'), forecast:node.querySelector('.usage-forecast'), activity:node.querySelector('.usage-activity')};
    $('usage-windows').append(node);
  }
  if (local) document.querySelector('.usage-card .usage-guide').textContent = 'Open ChatGPT usage to sync. A forecast needs two readings at least five minutes apart, with a drop in the balance.';
  $('usage-form').onsubmit = event => { event.preventDefault(); save(false); };
  $('usage-clear').onclick = () => save(true);
  $('usage-cancel').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  if (local) window.chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && watched.some(key => key in changes)) refresh();
  });
  else window.addEventListener('storage', event => { if (!event.key || watched.includes(event.key)) refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) render(); }, 30000);
  render();
  refresh();
})();
