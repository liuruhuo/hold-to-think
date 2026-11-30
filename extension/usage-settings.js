(() => {
  'use strict';
  const usage = HoldToThinkUsage;
  const $ = id => document.getElementById(id);
  const periods = {session:'短期额度', week:'每周额度'};
  const cards = {};
  const values = {};
  const local = chromeStorage();
  const watched = [...Object.values(usage.keys), usage.activityKey];
  const dialog = $('usage-dialog');
  const dateFormat = new Intl.DateTimeFormat('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false});
  let editing;
  let saving = false;
  let revision = 0;

  function chromeStorage() {
    const area = window.chrome?.storage?.local;
    return area?.get && area?.set ? area : null;
  }
  function duration(ms) {
    const minutes = Math.ceil(Math.max(0, ms) / usage.minute);
    if (minutes < 60) return minutes + ' 分钟';
    if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分钟';
    return Math.floor(minutes / 1440) + ' 天 ' + Math.floor(minutes % 1440 / 60) + ' 小时';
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
        card.value.textContent = (official ? '官网剩余 ' : estimated ? '预计剩余 ' : '上次剩余 ') + percent + '%';
        card.reset.textContent = budget.last.reset === null ? '页面未显示可识别的重置时间' :
          (reading.approximate ? '约 ' : '') + duration(budget.last.reset - now) + '后重置 · ' + dateFormat.format(budget.last.reset);
        card.value.title = '上次记录 ' + dateFormat.format(budget.last.at) + '，剩余 ' + budget.last.left + '%';
        card.forecast.textContent = estimated
          ? (budget.emptyAt >= budget.last.reset ? '按当前速度，可用到重置' : budget.emptyAt <= now ? '按上次速度，额度可能已用尽' : '按当前速度，约 ' + duration(budget.emptyAt - now) + '后用尽')
          : '';
        const stamp = (official ? '自动同步于 ' : '记录于 ') + dateFormat.format(budget.last.at);
        card.forecast.textContent += (estimated ? ' · ' : '') + stamp;
        if (estimated && !official) card.forecast.textContent += '（剩余 ' + budget.last.left + '%）';
      } else {
        card.value.removeAttribute('title');
        card.value.textContent = budget.state === 'expired' ? '已到重置时间' : local ? '等待用量读数' : '待校准';
        card.reset.textContent = local ? '打开 ChatGPT 用量页即可同步，也可手动校准。' : '填入官方读数后显示剩余额度。';
        card.forecast.textContent = '';
      }
      const short = id === 'session';
      const count = usage.sendsSince(values[usage.activityKey], now, short ? 5 * usage.hour : usage.week);
      card.activity.textContent = local ? (short ? '近 5 小时' : '近 7 天') + '通过扩展触发发送 ' + count + ' 次' : '';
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
      if (current === revision) document.querySelector('.usage-card .usage-guide').textContent = '暂时无法读取此设备的用量记录。';
    }
  }
  function edit(id) {
    if (saving) return;
    editing = id;
    const record = values[usage.keys[id]];
    const active = record?.last?.reset > Date.now();
    $('usage-dialog-heading').textContent = '校准' + periods[id];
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
    button.setAttribute('aria-label','校准' + name);
    button.onclick = () => edit(id);
    const meter = node.querySelector('progress');
    meter.setAttribute('aria-label', name + '剩余比例');
    cards[id] = {meter, value:node.querySelector('.usage-value'), reset:node.querySelector('.usage-reset'), forecast:node.querySelector('.usage-forecast'), activity:node.querySelector('.usage-activity')};
    $('usage-windows').append(node);
  }
  if (local) document.querySelector('.usage-card .usage-guide').textContent = '打开 ChatGPT「设置 → 用量」或官方用量页后自动读取。两次读数相隔至少 5 分钟且额度下降后，会显示用量预测。';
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
