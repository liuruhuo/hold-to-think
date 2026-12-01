const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const usage = require('../extension/usage.js');
const at = Date.UTC(2026, 10, 30, 12);
const reset = at + 5 * usage.hour;

test('a single reading never fabricates a current percentage or pace', () => {
  assert.equal(usage.project(null, at).state, 'empty');
  for (const left of [0, 100, 65.5]) {
    const saved = usage.record(null, left, reset, at);
    assert.equal(usage.project(saved, at + usage.hour).state, 'recorded');
    assert.equal(usage.project(saved, reset).state, 'expired');
  }
  for (const left of [NaN, 110, -1, null]) assert.throws(() => usage.record(null,left,reset,at));
  assert.throws(() => usage.record(null,50,at,at));
});
test('pace uses distinct readings from the same window with a minimum five-minute span', () => {
  const first = usage.record(null,90,reset,at);
  const early = usage.record(first,88,reset,at + usage.minute);
  assert.equal(usage.project(early,at + usage.minute).state,'recorded');
  const second = usage.record(early,80,reset,at + usage.hour);
  const forecast = usage.project(second,at + 2 * usage.hour);
  assert.equal(forecast.left,70);
  assert.equal(forecast.emptyAt,at + 9 * usage.hour);
  assert.equal(usage.project(usage.record(second,82,reset,at+2*usage.hour),at+2*usage.hour).state,'recorded');
  const renewed = usage.record(second,75,reset+usage.week,reset+100);
  assert.equal(usage.project(renewed,reset+100).state,'recorded');
  const fast = usage.record(first,10,reset,at + usage.hour);
  assert.equal(usage.project(fast,at + 2 * usage.hour).left,0);
});
test('overlay distinguishes latest readings and estimates, and omits expired windows', () => {
  const data = {[usage.keys.session]:usage.record(null,14,reset,at), [usage.keys.week]:usage.record(null,80,reset+usage.week,at)};
  assert.equal(usage.budgetHint(data,at),'Session · 14% left (last reading)');
  data[usage.keys.session] = usage.record(data[usage.keys.session],10,reset,at+usage.hour);
  assert.equal(usage.budgetHint(data,at+2*usage.hour),'Session · 6% left (estimate)');
  assert.equal(usage.budgetHint(data,reset),'Weekly · 80% left (last reading)');
  assert.equal(usage.budgetHint(data,reset+usage.week),'');
});
test('draft estimates support Chinese, English and long pastes; custom efforts stay unknown', () => {
  assert.equal(usage.inputTokens(''),0);
  assert.equal(usage.inputTokens('abcd'),1);
  assert.equal(usage.inputTokens('中文草稿'),4);
  assert.equal(usage.inputTokens('字'.repeat(100000)),100000);
  assert.match(usage.effortHint({effort:'Instant'},'chat'),/shared usage/i);
  assert.doesNotMatch(usage.effortHint({effort:'Instant'},'work'),/outside shared usage/i);
  assert.match(usage.effortHint({effort:'custom'},'work'),/unknown/);
});
test('local activity prunes expired buckets and does not mutate the stored history', () => {
  const saved = usage.addSend([],at);
  const two = usage.addSend(saved,at+1);
  assert.equal(saved[0][1],1);
  const later = usage.addSend(two,at+6*usage.hour);
  assert.equal(usage.sendsSince(later,at+6*usage.hour,5*usage.hour),1);
  assert.equal(usage.sendsSince(later,at+6*usage.hour,usage.week),3);
  assert.equal(usage.addSend(later,at+usage.week).length,2);
});
test('concurrent tab sends are serialized and store only minute buckets', async () => {
  let receive;
  const stored = {};
  const chrome = {
    action:{onClicked:{addListener(){}}},
    runtime:{id:'test',onMessage:{addListener(fn){receive=fn;}}},
    storage:{local:{async get(){await new Promise(resolve=>setImmediate(resolve));return {...stored};},async set(value){Object.assign(stored,value);}}}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../extension/background.js'),'utf8'),{chrome, HoldToThinkUsage:usage,importScripts(){}});
  const sender = {id:'test',url:'https://chatgpt.com/'};
  const notify = () => new Promise(resolve => receive({type:'htt-sent'},sender,resolve));
  assert.deepEqual(await Promise.all([notify(),notify(),notify()]),[true,true,true]);
  assert.equal(usage.sendsSince(stored[usage.activityKey],Date.now(),usage.week),3);
  assert.equal(receive({type:'other'},sender,()=>{}),undefined);
  assert.equal(receive({type:'htt-sent'},{...sender,url:'https://elsewhere.test/'},()=>{}),undefined);
  assert.deepEqual(Object.keys(stored),[usage.activityKey]);
});

const pageReader = require('../extension/usage-page.js');
test('official percentages have an explicit direction, including zero, decimals and full usage', () => {
  for (const [text, value] of [['84% remaining',84],['已用: 15.5%',84.5],['100% used',0],['剩余 0%',0],['剩餘 80%',80],['22% left · 78% used',22],['90% left · 7% used',null],['1000% used',null],['-4% remaining',null],['Credits 65%',null]]) {
    assert.equal(pageReader.percent(text),value,text);
  }
});
test('official reset timestamps support local dates, clock-only session resets and countdowns', () => {
  const now = +new Date(2026,11,31,23,0,0);
  const tomorrow = +new Date(2027,0,1,1,30,0);
  for (const time of ['Resets 1:30 AM','明天 凌晨1:30 重置','重置时间：1月1日 01:30','Resets Jan 1, 2027 at 1:30 AM','Resets 2027/01/01 01:30','2027-01-01T01:30:00']) {
    assert.equal(pageReader.resetTime(time,now,'session')?.reset,tomorrow,time);
  }
  assert.equal(pageReader.resetTime('Resets 01/01/2027, 1:30:00 AM',now,'session','en-US')?.reset,tomorrow);
  assert.equal(pageReader.resetTime('Resets 1:30 AM',now,'week'),null);
  assert.equal(pageReader.resetTime('Restarts soon',now,'week'),null);
  assert.equal(pageReader.resetTime('于 2 小时 30 分钟后重置',now,'session').reset,tomorrow);
  assert.equal(pageReader.resetTime('Resets in 2h 30m',now,'session').resolution,usage.minute);
});
test('official reads preserve anchors across rounded countdowns and reject late arrivals', () => {
  const sample = (left, end) => ({left,reset:end,resolution:usage.minute});
  const baseline = usage.fromPage(null,sample(80,reset),at,'session');
  const next = usage.fromPage(baseline,sample(70,reset+12000),at+usage.hour,'session');
  assert.equal(next.last.reset,reset);
  assert.equal(next.anchor.at,at);
  assert.equal(usage.project(next,at+2*usage.hour).left,60);
  assert.equal(usage.budgetHint({[usage.keys.session]:next},at+2*usage.hour),'Session · 70% left (last sync)');
  assert.equal(usage.fromPage(next,sample(90,reset),at+1,'session'),null);
  assert.equal(usage.fromPage(next,sample(100,reset-usage.week),at+usage.hour,'session'),null);
  assert.equal(usage.fromPage(next,sample(70,null),at+usage.hour,'session'),null);
});
test('a standalone official balance stays a dated reading without a reset forecast', () => {
  const raw = usage.fromPage(null,{left:100,reset:null,resolution:0},at,'week');
  assert.equal(usage.project(raw,at+usage.hour).state,'balance');
  assert.equal(usage.budgetHint({[usage.keys.week]:raw},at+usage.week),'');
  const complete = usage.fromPage(raw,{left:80,reset:reset+usage.hour,resolution:0},at+usage.hour,'week');
  assert.equal(usage.project(complete,at+usage.hour).state,'recorded');
});
