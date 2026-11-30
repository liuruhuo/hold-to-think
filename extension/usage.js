(function (root) {
  'use strict';
  const minute = 60000;
  const hour = 60 * minute;
  const week = 168 * hour;
  const keys = { session:'hold-to-think.usage.session', week:'hold-to-think.usage.week' };
  const activityKey = 'hold-to-think.usage.activity';

  function validReading(reading) {
    return reading && Number.isFinite(reading.left) && reading.left >= 0 && reading.left <= 100
      && Number.isSafeInteger(reading.at) && Number.isSafeInteger(reading.reset) && reading.reset > reading.at;
  }

  // Keep a reference reading across closely spaced updates so short intervals
  // and rounded percentages do not produce an exaggerated consumption rate.
  function record(previous, left, reset, at = Date.now()) {
    const last = {left, reset, at};
    if (!validReading(last)) throw new Error('请填写 0–100 的剩余百分比和将来的重置时间。');
    let anchor = last;
    if (validReading(previous?.last) && previous.last.reset === reset &&
        previous.last.at <= at && left <= previous.last.left && validReading(previous.anchor)) {
      anchor = previous.anchor;
    }
    return {anchor, last};
  }

  function project(record, now = Date.now()) {
    const last = record?.last;
    if (!validReading(last) || last.at > now) return {state:'empty'};
    if (now >= last.reset) return {state:'expired', last};
    const anchor = record.anchor;
    const result = {state:'recorded', last, left:last.left};
    if (!validReading(anchor) || anchor.reset !== last.reset || last.at - anchor.at < 5 * minute || anchor.left <= last.left) return result;
    const rate = (anchor.left - last.left) / (last.at - anchor.at);
    const emptyAt = last.at + last.left / rate;
    return {...result, state:'estimated', left:Math.max(0, last.left - rate * (now - last.at)), emptyAt};
  }

  function budgetHint(records, now = Date.now()) {
    let lowest;
    for (const [id,key] of Object.entries(keys)) {
      const budget = project(records[key], now);
      if (budget.left !== undefined && (!lowest || budget.left < lowest.left)) lowest = {...budget, id};
    }
    if (!lowest) return '';
    const period = lowest.id === 'session' ? '短期' : '每周';
    return period + (lowest.state === 'estimated' ? '预计剩余 ' : '上次剩余 ') + Math.round(lowest.left) + '%';
  }

  // This measures the submitted draft only. Sample long pastes so keydown
  // stays bounded even for a multi-megabyte editor.
  function inputTokens(text) {
    if (!text.length) return 0;
    const sample = text.length <= 768 ? text : text.slice(0,256) + text.slice(Math.floor(text.length/2)-128,Math.floor(text.length/2)+128) + text.slice(-256);
    let units = 0;
    for (const ch of sample) {
      const code = ch.codePointAt(0);
      units += code < 128 ? 0.25 : code > 65535 ? 1.8 : 1;
    }
    return Math.max(1, Math.round(units * text.length / sample.length));
  }

  function effortHint(stage, profile) {
    const level = String(stage.effort).toLowerCase();
    if (profile === 'chat' && ['instant','即时','即时回复'].includes(level)) return 'Instant · 共享额度下免计';
    if (/^(ultra|max|extra[ -]?high|xhigh|pro|超高|极高)$/i.test(level)) return '预计推理开销较高';
    if (/^(light|low|minimal|轻量)$/i.test(level)) return '预计推理开销较低';
    if (/^(high|高)$/i.test(level)) return '预计推理开销偏高';
    if (/^(medium|中|中等)$/i.test(level)) return '预计推理开销中等';
    return '推理开销待定';
  }

  // One [minute, count] bucket across all tabs. No text, model or URL is stored.
  function addSend(buckets, now = Date.now()) {
    const tick = Math.floor(now / minute);
    const kept = recentBuckets(buckets, now, week);
    const last = kept.at(-1);
    if (last?.[0] === tick) kept[kept.length - 1] = [tick, last[1] + 1];
    else kept.push([tick, 1]);
    return kept;
  }
  function recentBuckets(buckets, now, windowMs) {
    const tick = Math.floor(now / minute);
    return (Array.isArray(buckets) ? buckets : []).filter(row => Array.isArray(row) &&
      Number.isSafeInteger(row[0]) && row[0] > tick - windowMs / minute && row[0] <= tick &&
      Number.isSafeInteger(row[1]) && row[1] > 0);
  }
  function sendsSince(buckets, now, windowMs) {
    return recentBuckets(buckets, now, windowMs).reduce((sum, row) => sum + row[1], 0);
  }
  const api = {keys, activityKey, minute, hour, week, record, project, budgetHint, inputTokens, effortHint, addSend, sendsSince};
  root.HoldToThinkUsage = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
