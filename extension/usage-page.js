/* Read only the rendered limit cards inside the official usage panel. */
(function () {
  'use strict';
  const usage = globalThis.HoldToThinkUsage;
  const minute = usage.minute;
  const normalize = value => (value || '').normalize('NFKC').replace(/[‐‑–—]/g,'-').replace(/\s+/g,' ').trim();
  const titles = {
    session:/^(?:(?:5|five)[ -]?(?:h|hours?)(?: (?:usage |rate )?(?:window|limit|allowance|usage))?|short[ -]term (?:usage |rate )?limit|current session(?: limit)?|(?:5|五)\s*小时(?:的)?(?:使用|用量)?(?:上限|限额|限制|额度|窗口)?|(?:短期|当前会话)(?:用量|额度|限额)?)$/i,
    week:/^(?:(?:weekly|7[ -]day)(?: (?:usage |rate )?(?:window|limit|allowance|usage))?|(?:每周|本周|周|(?:7|七)\s*天)(?:的)?(?:使用|用量)?(?:上限|限额|限制|额度|窗口)?)$/i
  };
  const headingSelector = 'h1,h2,h3,h4,[role="heading"]';
  const excluded = '[hidden],[inert],[aria-hidden="true"],[data-message-author-role],[contenteditable="true"],nav,script,style,template';
  const visible = element => !element.closest(excluded) && !!element.getClientRects().length &&
    getComputedStyle(element).visibility === 'visible';
  const usageTitle = /^(?:(?:plan |account |codex )?usage(?: dashboard| limits)?|用量(?:面板|概览|限制)?|使用情况|使用量)$/i;

  function panel(doc, url) {
    if (url.hostname !== 'chatgpt.com' || url.protocol !== 'https:') return null;
    const path = /^\/(?:codex\/|work\/)?settings\/usage\/?$/i.test(url.pathname);
    const fragment = /^#\/?settings[\/-]usage(?:[/?]|$)/i.test(url.hash);
    for (const dialog of doc.querySelectorAll('dialog[open],[role="dialog"]')) {
      if (!visible(dialog)) continue;
      const active = dialog.querySelectorAll('h1,h2,[role="heading"],[role="tab"][aria-selected="true"],[aria-current="page"]');
      const showsUsage = usageTitle.test(normalize(dialog.getAttribute('aria-label'))) ||
        [...active].some(el => visible(el) && usageTitle.test(normalize(el.innerText)));
      const isSettings = [...active].some(el => visible(el) && /^(settings|设置|設定)$/i.test(normalize(el.innerText))) ||
        /^(settings|设置|設定)$/i.test(normalize(dialog.getAttribute('aria-label'))) ||
        [...dialog.querySelectorAll('[role="tab"][aria-selected="true"]')].some(el => visible(el) && usageTitle.test(normalize(el.innerText)));
      if (showsUsage && (path || fragment || isSettings)) return dialog;
      if (fragment && dialog.querySelector('[role="tabpanel"]:not([hidden])')) {
        const tab = [...dialog.querySelectorAll('[role="tabpanel"]')].find(visible);
        if (tab) return tab;
      }
    }
    if (path) return doc.querySelector('main,[role="main"]') || doc.body;
    if (fragment) {
      const main = doc.querySelector('main,[role="main"]');
      if (main && [...main.querySelectorAll('h1,h2')].some(el => visible(el) && usageTitle.test(normalize(el.innerText)))) return main;
    }
    return null;
  }

  function percent(text) {
    const number = '(?<![\\d.,+-])(\\d{1,3}(?:[.,]\\d+)?)\\s*%';
    const left = '(?:remaining(?: usage| allowance)?|left|(?:可用|剩余|剩餘)(?:用量|额度)?)';
    const spent = '(?:used|consumed|(?:已使用|已用|已消耗)(?:用量|额度)?)';
    const found = new Set();
    for (const [label, used] of [[left,false],[spent,true]]) {
      for (const pattern of [label + '\\s*[:：]?\\s*' + number, number + '\\s*' + label]) {
        for (const match of text.matchAll(new RegExp(pattern,'gi'))) {
          const value = Number(match[1].replace(',','.'));
          if (value > 100) return null;
          found.add(used ? Math.round((100-value)*1000)/1000 : value);
        }
      }
    }
    return found.size === 1 ? [...found][0] : null;
  }

  const relativePart = /(\d+)\s*(days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms]|天|小[时時]|分[钟鐘]?|秒[钟鐘]?)/gi;
  function resetTime(raw, now, id, lang = '') {
    let text = normalize(raw).replace(/^(?:will\s+)?resets?\b(?:\s+(?:at|on|in))?\s*:?\s*|^(?:将于|將於|将在|將在|于|於|在)?\s*(?:重置(?:时间|時間)?|恢复时间)\s*(?:于|於|在|为|為|:)?\s*|^(?:将于|將於|将在|將在|于|於|在)\s*/i,'')
      .replace(/\s*(?:后|後)?\s*(?:重置|恢复)$/,'').trim();
    text = text.replace(/^in\s+|^(?:将于|将在|于|在)/i,'').replace(/(?:后|後)$/,'').trim();
    const limit = id === 'session' ? 6*usage.hour : 8*24*usage.hour;
    const result = (reset, resolution = 0) => reset > now && reset <= now + limit ? {reset, resolution} : null;
    const parts = [...text.matchAll(relativePart)];
    if (parts.length && !text.replace(relativePart,'').replace(/\band\b|[\s,，]/gi,'')) {
      let total = 0, resolution = Infinity;
      for (const [,digits,unit] of parts) {
        const scale = /^(d|天)/i.test(unit) ? 24*usage.hour : /^(h|小)/i.test(unit) ? usage.hour : /^(m|分)/i.test(unit) ? minute : 1000;
        total += Number(digits)*scale;
        resolution = Math.min(resolution, scale);
      }
      return result(now + total, resolution);
    }
    // Accept machine-readable ISO timestamps and explicit local calendar dates.
    if (/^\d{4}-\d{2}-\d{2}T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/i.test(text)) return result(Date.parse(text));
    const clock = text.match(/(?:(上午|下午|晚上|中午|凌晨)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(am|pm))?/i);
    if (!clock) return null;
    let hours = Number(clock[2]), mins = Number(clock[3]);
    const meridiem = clock[1] || clock[5];
    const secs = Number(clock[4] || 0);
    if (mins > 59 || secs > 59 || hours > 23 || (meridiem && (hours < 1 || hours > 12))) return null;
    if (meridiem) hours = hours % 12 + (/^(pm|下午|晚上|中午)$/i.test(meridiem) ? 12 : 0);
    const day = new Date(now);
    day.setHours(hours,mins,secs,0);
    const rest = text.replace(clock[0],'').replace(/\b(?:at|on)\b|[,，]/gi,' ').trim();
    if (!rest || /^(today|tomorrow|今天|今日|明天|明日)$/i.test(rest)) {
      if (!rest && id !== 'session') return null;
      if (/^(tomorrow|明天|明日)$/i.test(rest) || (!rest && day.getTime() <= now)) day.setDate(day.getDate()+1);
      return result(+day);
    }
    const days = ['sun','mon','tue','wed','thu','fri','sat'];
    const weekday = /^(sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)$/i.exec(rest);
    const zhWeekday = /^(?:周|星期|礼拜)([日天一二三四五六])$/.exec(rest);
    if (weekday || zhWeekday) {
      const index = weekday ? days.indexOf(weekday[1].slice(0,3).toLowerCase()) : '日一二三四五六'.indexOf(zhWeekday[1].replace('天','日'));
      day.setDate(day.getDate() + (index-day.getDay()+7)%7);
      if (+day <= now) day.setDate(day.getDate()+7);
      return result(+day);
    }
    const cn = /^(?:(\d{4})年\s*)?(\d{1,2})月\s*(\d{1,2})日?$/.exec(rest);
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(rest);
    const en = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)\s+)?([a-z]{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?$/i.exec(rest);
    const usa = /^en-US$/i.test(lang) && /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(rest);
    let year, month, date;
    if (cn || iso) [,year,month,date] = cn || iso;
    else if (usa) [,month,date,year] = usa;
    else if (en) {
      const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
      month = months.findIndex(m => m === en[1].toLowerCase() || m.slice(0,3) === en[1].toLowerCase())+1;
      date = en[2]; year = en[3];
    } else return null;
    if (!month || +month > 12 || +date < 1) return null;
    day.setFullYear(year ? +year : day.getFullYear(),+month-1,+date);
    if (!year && +day <= now) day.setFullYear(day.getFullYear()+1);
    return day.getMonth() === +month-1 && day.getDate() === +date ? result(+day) : null;
  }

  function readCard(card, id, now) {
    const text = card.innerText;
    const bars = [...card.querySelectorAll('progress,[role="progressbar"],[role="meter"],meter')].filter(visible);
    const labels = [text];
    for (const bar of bars) {
      labels.push(bar.getAttribute('aria-valuetext') || '');
      const name = bar.getAttribute('aria-label') || '';
      const value = bar.getAttribute('aria-valuenow') ?? bar.getAttribute('value');
      const max = bar.getAttribute('aria-valuemax') ?? bar.getAttribute('max') ?? (bar.matches('progress,meter') ? '1' : '100');
      if (value !== null && Number(max) === 100) labels.push(name + ': ' + value + '%');
    }
    const left = percent(normalize(labels.join(' ')));
    if (left === null) return null;
    const resetLabel = /\bresets?\b|重置|恢复时间/i;
    const times = [...card.querySelectorAll('time[datetime]')].filter(el => {
      if (!visible(el)) return false;
      const row = el.parentElement.innerText;
      return resetLabel.test(row) && !/last updated|updated at|上次更新|更新时间/i.test(row);
    });
    let raw = '';
    if (times.length === 1) {
      raw = times[0].dateTime;
      if (/^\d{4}-\d{2}-\d{2}T/.test(raw) && Date.parse(raw) <= now) return null;
    }
    const lines = text.split(/\n/).map(normalize).filter(Boolean);
    const index = lines.findIndex(line => resetLabel.test(line));
    const lang = card.closest('[lang]')?.lang;
    let time = raw && resetTime(raw,now,id,lang);
    if (!time && index !== -1) {
      raw = lines[index].replace(/^.*?(?=\bresets?\b)/i,'');
      time = resetTime(raw,now,id,lang);
      if (!time && lines[index+1]) {
        raw += ' ' + lines[index+1];
        time = resetTime(raw,now,id,lang);
      }
    }
    return {left, reset:time?.reset ?? null, resolution:time?.resolution ?? 0, fingerprint:left + '|' + raw};
  }

  function read(root, now = Date.now()) {
    const nodes = new Map();
    function label(element, text) {
      const title = normalize(text).replace(/:$/,'').trim().replace(/\s*\((?:all models|所有模型)\)$/i,'');
      const id = Object.keys(titles).find(key => titles[key].test(title));
      if (id && visible(element)) nodes.set(element,id);
    }
    const walker = root.ownerDocument.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) label(walker.currentNode.parentElement,walker.currentNode.nodeValue);
    root.querySelectorAll(headingSelector).forEach(el => label(el,el.textContent));
    const reads = {session:[],week:[]};
    for (const [el,id] of nodes) {
      if ([...nodes.keys()].some(other => other !== el && other.contains(el))) continue;
      let best = null, innerCard = null;
      for (let card=el.parentElement; card && card !== root && root.contains(card); card=card.parentElement) {
        if ([...nodes.keys()].some(other => !el.contains(other) && card.contains(other))) break;
        if ([...card.querySelectorAll(headingSelector)].some(h => !el.contains(h) && !h.contains(el) && visible(h))) break;
        // Layout grids may mix a weekly card with credit and code review cards.
        // A neighboring card's reset never completes an already identified balance.
        if (best && [...card.children].some(child => child !== innerCard && visible(child) &&
          (/%|额度|限额|credits?|limit/i.test(child.innerText) || child.querySelector('progress,[role="progressbar"],meter')))) break;
        const reading = readCard(card,id,now);
        if (reading) best = reading;
        if (best?.reset || card.matches('section,article,li,[role="group"]') && best) break;
        innerCard = card;
      }
      if (best) reads[id].push(best);
    }
    const result = {};
    for (const [id,list] of Object.entries(reads)) {
      if (list.length && list.every(r => r.left === list[0].left && r.reset === list[0].reset)) result[id] = list[0];
    }
    return result;
  }

  function start() {
    let scope, seen = {}, busy = false;
    async function scan() {
      if (busy || document.hidden) return;
      const root = panel(document,new URL(location.href));
      if (root !== scope) { scope = root; seen = {}; }
      if (!root) return;
      const at = Date.now();
      const readings = read(root,at), updates = {};
      for (const [id,r] of Object.entries(readings)) {
        const old = seen[id];
        if (old && (old.fingerprint === r.fingerprint || (old.left === r.left && old.reset && r.reset && Math.abs(old.reset-r.reset) <= r.resolution))) continue;
        updates[id] = {left:r.left,reset:r.reset,resolution:r.resolution};
      }
      if (!Object.keys(updates).length) return;
      busy = true;
      try {
        if (await chrome.runtime.sendMessage({type:'htt-usage-page',at,readings:updates})) {
          for (const id of Object.keys(updates)) seen[id] = readings[id];
        }
      } catch { /* An extension reload invalidates old content scripts. */ }
      finally { busy = false; }
    }
    // SPA navigation, deferred rendering and settings dialogs can all occur
    // after document load. Only a visible usage panel is parsed.
    setInterval(scan,2500);
    window.addEventListener('pageshow',scan);
    window.addEventListener('hashchange',scan);
    document.addEventListener('visibilitychange',scan);
    scan();
  }
  if (typeof module !== 'undefined') module.exports = {percent,resetTime,panel,read};
  else start();
})();
