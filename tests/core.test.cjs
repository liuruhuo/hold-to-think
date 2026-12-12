const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../extension/core.js');

test('page-following taps migrate per profile, preserve fixed choices, and use the held threshold exactly', () => {
  const saved = {version:1,enabled:true,stages:core.defaults.stages};
  const config = core.restore(saved);
  assert.deepEqual(config.fixedTap,{chat:false,work:false});
  const work = {name:'work',model:'Custom model',effort:'Ultra'};
  const stages = config.stages.map(stage => core.resolveStage(stage,work,config.fixedTap.work));
  assert.deepEqual(core.atTime(stages,269), {...config.stages[0],usePageSelection:true,model:'Custom model',effort:'Ultra'});
  assert.deepEqual(core.atTime(stages,270), config.stages[1]);
  config.fixedTap.work = true;
  assert.deepEqual(core.restore(JSON.parse(JSON.stringify(config))),config);
  assert.deepEqual(core.resolveStage(config.stages[0],work,true),saved.stages[0]);
  assert.throws(() => core.validate({...saved,fixedTap:{work:'yes'}}),/tap/);
});

test('old configs gain a separate chat profile; custom mappings round-trip independently', () => {
  const stages = [{ id:'tap', ms:0, model:'GPT-6.2 Astra', effort:'Max' }];
  const config = core.restore({ version:1, enabled:true, stages });
  assert.deepEqual(config.stages, stages);
  assert.deepEqual(config.chatStages.map(s => [s.ms, s.effort]), [[0,'Instant'],[270,'Medium'],[490,'High'],[730,'Extra High']]);
  config.chatStages[0].model = 'GPT-6.2';
  config.chatStages[1].ms = 205;
  assert.deepEqual(core.restore(JSON.parse(JSON.stringify(core.validate(config)))), config);
  assert.equal(core.chatScheme.stages[1].ms, 270);
  config.chatStages[1].effort = '高';
  assert.throws(() => core.validate(config), /already used/);
  assert.throws(() => core.validate({ ...config, chatStages:[] }), /at least/);
});

test('built-in schemes are valid, unique and progressive; moving choices preserves every time slot', () => {
  for (const scheme of core.schemes) {
    const config = core.validate({ ...core.defaults, stages:scheme.stages });
    assert.deepEqual(config.stages, scheme.stages);
    for (let i = 1; i < config.stages.length; i++) {
      const prev = config.stages[i - 1], next = config.stages[i];
      assert(next.ms > prev.ms);
      if (prev.model === next.model) assert(core.efforts.indexOf(next.effort) > core.efforts.indexOf(prev.effort));
      else assert(prev.model.endsWith('Sol') && next.model.endsWith('Astra'));
    }
    const moved = core.reorderStages(config.stages, config.stages.length - 1, 0);
    assert.deepEqual(moved.map(s => s.ms), config.stages.map(s => s.ms));
    assert.equal(moved[0].id, config.stages.at(-1).id);
    assert.deepEqual(core.restore({ ...config, stages:moved }).stages, moved);
  }
});
test('accent defaults to following the host and survives config export and restore', () => {
  assert.equal(core.restore({ version:1, enabled:true, stages:core.defaults.stages }).accent, null);
  const saved = core.validate({ ...core.defaults, accent:'#77AABB' });
  assert.equal(core.restore(JSON.parse(JSON.stringify(saved))).accent, '#77aabb');
  assert.throws(() => core.validate({ ...saved, accent:'pink' }));
});

test('every supported preset size and every successive addition contains unique choices', () => {
  const times = Array.from({ length: 12 }, (_, i) => ({ id: String(i), ms: i * 500 }));
  for (let count = 1; count <= times.length; count++) {
    const stages = core.progressiveStages(times.slice(0, count));
    assert.deepEqual(core.validate({ ...core.defaults, stages }).stages, stages);
    assert.equal(stages.length, count);
    for (let i = 1; i < stages.length; i++) {
      if (stages[i].model === stages[i - 1].model) assert(core.efforts.indexOf(stages[i].effort) > core.efforts.indexOf(stages[i - 1].effort));
      else assert(stages[i - 1].model.endsWith('Sol') && stages[i].model.endsWith('Astra'));
    }
  }
  assert.throws(() => core.progressiveStages([...times, { id:'extra', ms:6500 }]), /12/);
  let stages = core.validate(core.defaults).stages;
  for (let i = 0; i < 20; i++) {
    const suggestion = core.suggestStage(stages);
    if (!suggestion) break;
    const planned = core.planAddition(stages, { ...suggestion, id: String(i) });
    stages = core.validate({ ...core.defaults, stages: planned }).stages;
    for (let j = 1; j < stages.length; j++) assert(stages[j].ms - stages[j - 1].ms >= 110);
  }
  assert(stages.length >= 8);
  assert.equal(core.suggestStage(stages), null);
});
test('addition preview leaves original times intact, absorbs shifts in free space, and respects the time limit', () => {
  const times = [0, 260, 300, 355, 1800];
  const stages = times.map((ms, i) => ({ id: String(i), ms }));
  const planned = core.planAddition(stages, { id:'new', ms:280 });
  assert.deepEqual(planned.map(s => s.ms), [0, 260, 370, 480, 590, 1800]);
  assert.deepEqual(stages.map(s => s.ms), times);
  assert.equal(planned.at(-1), stages.at(-1));
  assert.equal(core.planAddition([{ms:0},{ms:59999},{ms:60000}], {ms:60000}), null);
});

test('old eight-slot plateau is repaired on load; explicit duplicates and equivalent labels are rejected', () => {
  const times = [0, 270, 490, 1190, 1690, 2190, 2690, 3190];
  const stages = times.map((ms, i) => ({ ...core.defaults.stages[Math.min(i, 3)], ms, id: String(i) }));
  const saved = { ...core.defaults, stages };
  const result = core.restore(saved);
  assert.deepEqual(result.stages.map(s => [s.ms, s.id]), stages.map(s => [s.ms, s.id]));
  assert.deepEqual(core.validate(result), result);
  assert.deepEqual(core.restore(result), result);
  assert.equal(result.stages.at(-1).effort, 'Max');
  assert.throws(() => core.validate(saved), /already used/);
  for (const [first, later] of [
    [{model:'GPT-6.2 Sol',effort:'Extra High'}, {model:'6.2-sol',effort:'xhigh'}],
    [{model:'Instant',effort:'High'}, {model:'Instant',effort:'Default'}],
  ]) {
    assert.throws(() => core.validate({ ...saved, stages:[{...stages[0],...first},{...stages[1],...later}] }), /already used/);
  }
});
test('threshold boundaries use the last reached stage, including a tap and overshoot', () => {
  const { stages } = core.validate(core.defaults);
  assert.deepEqual(stages.map(stage => stage.ms), [0, 270, 490, 730]);
  for (const scheme of core.schemes) {
    scheme.stages.forEach((stage, i) => {
      if (i) assert.equal(core.atTime(scheme.stages, stage.ms - .01).id, scheme.stages[i - 1].id);
      assert.equal(core.atTime(scheme.stages, stage.ms).id, stage.id);
    });
  }
  assert.equal(core.atTime(stages, 99999).id, 'max');
  const oldTimes = [0, 550, 1250, 2200];
  const saved = { ...core.defaults, stages: stages.map((s,i) => ({ ...s, ms: oldTimes[i] })) };
  assert.deepEqual(core.restore(saved).stages, saved.stages);
});
test('custom models and reverse effort order survive reordering and JSON round-trip', () => {
  const stages = [{ id: 'later', ms: 1700, model: 'My model', effort: 'Light' }, { id: 'tap', ms: 0, model: 'GPT-6 Astra', effort: 'Max' }];
  const value = core.validate({ version: 1, enabled: true, stages });
  assert.equal(core.atTime(value.stages, 10).effort, 'Max');
  assert.equal(core.atTime(value.stages, 1700).model, 'My model');
  assert.deepEqual(core.validate(JSON.parse(JSON.stringify(value))), value);
});
test('invalid imports cannot silently replace the tap or produce ambiguous thresholds', () => {
  const invalid = [null, {}, { ...core.defaults, stages: [] }, { ...core.defaults, stages: core.defaults.stages.slice(1) }];
  for (const value of invalid) assert.throws(() => core.validate(value));
  for (const patch of [{ ms: 0 }, { ms: NaN }, { ms: -1 }, { ms: 1.5 }, { model: '' }, { effort: '' }, { id: 'tap' }]) {
    assert.throws(() => core.validate({ ...core.defaults, stages: [core.defaults.stages[0], { ...core.defaults.stages[1], ...patch }] }));
  }
});
test('single-stage configurations work and defaults are not mutated by validation', () => {
  const value = core.validate(core.defaults);
  value.stages[0].effort = 'Ultra';
  assert.equal(core.defaults.stages[0].effort, 'Medium');
  const one = core.validate({ ...core.defaults, stages: [value.stages[0]] });
  assert.equal(core.atTime(one.stages, 60000).effort, 'Ultra');
});
test('sound requires explicit opt-in and survives export and restore', () => {
  const legacy = { version: 1, enabled: true, stages: core.defaults.stages };
  assert.equal(core.restore(legacy).sound, false);
  assert.equal(core.validate({ ...legacy, sound: 'true' }).sound, false);
  const enabled = core.validate({ ...legacy, sound: true });
  assert.equal(core.restore(JSON.parse(JSON.stringify(enabled))).sound, true);
});
test('UI labels allow spelling variants without matching another model or effort', () => {
  assert(core.sameLabel('GPT‑6.3 Astra', 'gpt-6.3-astra'));
  assert(!core.sameLabel('GPT-6.2 Astra', 'GPT-6.3 Astra'));
  assert(core.sameLabel('6.2 Astra', 'gpt-6.2-astra'));
  assert(!core.sameLabel('GPT-6 Astra', 'GPT-6.2 Astra'));
  assert(!core.sameLabel('6.1 Sol', 'GPT-6.2 Sol'));
  assert(core.sameLabel('6.1 Sol', 'GPT-6.1 Sol'));
  assert(core.sameLabel('Extra high', 'xhigh'));
  assert(!core.sameLabel('GPT-6 Sol', 'GPT-6.1 Sol'));
  assert(!core.sameLabel('High', 'Extra High'));
  assert(!core.sameLabel('ChatGPT', 'Chat'));
  assert(!core.sameLabel('GPT', ''));
  assert(!core.sameLabel(undefined, ''));
  assert(!core.sameLabel('Low Gear', 'Light Gear'));
});

test('6.3 Work presets keep Sol, support Max by default and leave Ultra opt-in', () => {
  assert.deepEqual(core.defaults.stages.map(s => [s.model, s.effort]), [
    ['GPT-6.2 Sol', 'Medium'], ['GPT-6.2 Sol', 'High'],
    ['GPT-6.3 Astra', 'Extra High'], ['GPT-6.3 Astra', 'Max'],
  ]);
  assert(core.models.includes('GPT-6.2 Astra'));
  assert(core.schemes.find(s => s.name === 'Astra only').stages.every(s => s.model === 'GPT-6.3 Astra'));
  const progressive = core.progressiveStages(core.defaults.stages);
  assert.deepEqual(progressive, core.defaults.stages);
  assert.equal(core.progressiveStages(core.schemes.at(-1).stages).at(-1).effort, 'Ultra');
  for (const preset of core.schemes) {
    assert.equal(preset.name.includes('Ultra'), preset.stages.some(s => s.effort === 'Ultra'));
    assert(!preset.stages.some(s => s.model === 'GPT-6.2 Astra'));
  }
});

test('stored 6.2 factory presets upgrade once, preserving custom timing, fixed taps, imports and edits', () => {
  const saved = { ...core.defaults, presetRevision:2, fixedTap:{chat:false,work:true}, stages:[
    {id:'tap', ms:0, model:'GPT-6.2 Sol', effort:'Medium'},
    {id:'high', ms:290, model:'GPT-6.2 Sol', effort:'High'},
    {id:'astra', ms:500, model:'GPT-6.2 Astra', effort:'Extra High'},
    {id:'ultra', ms:987, model:'GPT-6.2 Astra', effort:'Ultra'},
  ] };
  const upgraded = core.restore(saved);
  assert.deepEqual(upgraded.stages.map(s => s.ms), [0,290,500,987]);
  assert.deepEqual(upgraded.stages.slice(2).map(s => [s.model,s.effort]), [['GPT-6.3 Astra','Extra High'],['GPT-6.3 Astra','Max']]);
  assert.deepEqual(upgraded.fixedTap, saved.fixedTap);
  assert.deepEqual(core.restore(upgraded), upgraded);
  assert.deepEqual(core.restore(core.validate(saved)).stages, saved.stages);
  const quick = core.schemes.find(s => s.name === 'Quick switch').stages;
  const previous = quick.map(s => s.model === 'GPT-6.3 Astra' ? {...s,model:'GPT-6.2 Astra'} : s);
  assert.deepEqual(core.restore({...saved,stages:previous}).stages, quick);
  saved.stages[1].effort = 'Max';
  assert.deepEqual(core.restore(saved).stages, saved.stages);
  assert.deepEqual(core.restore({...saved,stages:core.reorderStages(saved.stages,3,0)}).stages, core.reorderStages(saved.stages,3,0));
});

test('saved factory choices upgrade to 6.2 without resetting custom thresholds, effort or model choices', () => {
  const saved = { version: 1, enabled: false, stages: [
    { id: 'tap', ms: 0, model: 'GPT-6.1 Sol', effort: 'Max' },
    { id: 'high', ms: 270, model: 'GPT-6 Astra', effort: 'Light' },
    { id: 'astra', ms: 490, model: 'GPT-6 Astra', effort: 'Extra High' },
    { id: 'ultra', ms: 1190, model: 'My model', effort: 'Ultra' },
    { id: 'added', ms: 2030, model: 'GPT-6.1 Sol', effort: 'High' },
  ] };
  const expected = structuredClone(saved);
  expected.stages[0].model = 'GPT-6.2 Sol';
  expected.stages[2].model = 'GPT-6.2 Astra';
  const restored = core.restore(saved);
  assert.deepEqual(restored, core.validate(expected));
  assert.deepEqual(core.restore(restored), restored);
  // Explicitly importing an old preset or choosing the old model again pins it.
  assert.deepEqual(core.restore(core.validate(saved)).stages, saved.stages);
  assert.equal(saved.stages[0].model, 'GPT-6.1 Sol');
});

test('legacy current-model labels follow the page after storage restore and JSON import', () => {
  const config = structuredClone(core.defaults);
  const legacy = '当前 Chat 模型';
  config.chatStages[0].model = legacy;
  config.chatStages[1].model = 'My custom model';
  config.stages[1].model = legacy;
  for (const read of [core.restore, core.validate]) {
    const migrated = read(config);
    assert.equal(migrated.chatStages[0].model, core.currentChatModel);
    assert.equal(core.resolveStage(migrated.chatStages[0], {name:'chat', model:'Page model'}, true).model, 'Page model');
    assert.equal(migrated.chatStages[1].model, 'My custom model');
    assert.equal(migrated.stages[1].model, legacy);
  }
  config.chatStages[1].model = core.currentChatModel;
  config.chatStages[1].effort = config.chatStages[0].effort;
  assert.throws(() => core.validate(config), /already used/);
});
