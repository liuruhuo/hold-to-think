(function (root) {
  'use strict';
  const storageKey = 'hold-to-think.v1';
  const sol = 'GPT-6.2 Sol';
  const astra = 'GPT-6.3 Astra';
  const previousAstra = 'GPT-6.2 Astra';
  const models = [astra, sol, previousAstra, 'GPT-6.1 Sol', 'GPT-6.1 Terra', 'GPT-6 Astra', 'GPT-6 Sol', 'GPT-6 Luna', 'Instant'];
  const efforts = ['Light', 'Medium', 'High', 'Extra High', 'Max', 'Ultra', 'Default'];
  // A preset advances from Sol to Astra, with ascending effort within each model.
  const curve = [sol, astra].flatMap(model => efforts.slice(0, 6).map(effort => ({ model, effort })));
  // Add intermediate levels before widening the range on either end.
  const preferred = [1, 10, 9, 2, 8, 3, 4, 7, 0, 6, 11, 5];
  const suggestedGap = 110;
  const currentChatModel = 'Current Chat model';
  const chatLevels = ['Instant', 'Medium', 'High', 'Extra High'];
  const localizedLevels = new Map([['即时','Instant'],['即时回复','Instant'],['即时回答','Instant'],['中','Medium'],['中等','Medium'],['高','High'],['超高','Extra High'],['极高','Extra High']]);
  function chatLevel(value) {
    const text = String(value || '').trim();
    return localizedLevels.get(text) || chatLevels.find(name => sameLabel(name, text)) || text;
  }
  const chatScheme = { name: 'Everyday chat', stages: [0, 270, 490, 730].map((ms, i) => ({
    id: 'chat-' + i, ms, model: currentChatModel, effort: chatLevels[i],
  })) };
  const defaults = {
    version: 1,
    presetRevision: 3,
    enabled: true,
    fixedTap: { chat:false, work:false },
    sound: false,
    accent: null,
    chatStages: chatScheme.stages,
    stages: [
      { id: 'tap', ms: 0, model: sol, effort: 'Medium' },
      { id: 'high', ms: 270, model: sol, effort: 'High' },
      { id: 'astra', ms: 490, model: astra, effort: 'Extra High' },
      { id: 'max', ms: 730, model: astra, effort: 'Max' },
    ],
  };
  const schemes = [
    { name: 'Default', stages: defaults.stages },
    { name: 'Quick switch', levels: [[0, sol, 'Medium'], [220, sol, 'High'], [460, astra, 'Extra High']] },
    { name: 'Astra only', levels: [[0, astra, 'Medium'], [270, astra, 'High'], [490, astra, 'Extra High'], [730, astra, 'Max']] },
    { name: 'Deep reasoning · Ultra', levels: [[0, sol, 'High'], [300, astra, 'Extra High'], [600, astra, 'Max'], [920, astra, 'Ultra']] },
    { name: 'Six stages · Ultra', levels: [[0, sol, 'Medium'], [240, sol, 'High'], [460, sol, 'Extra High'], [680, astra, 'High'], [900, astra, 'Max'], [1140, astra, 'Ultra']] },
  ].map(({ name, stages, levels }) => ({
    name, stages: stages || levels.map(([ms, model, effort], i) => ({ id: 'level-' + i, ms, model, effort })),
  }));

  function reorderStages(stages, from, to) {
    const order = stages.slice();
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    return order.map((stage, index) => ({ ...stage, ms: stages[index].ms }));
  }

  function readConfig(input) {
    if (!input || input.version !== 1 || typeof input.enabled !== 'boolean' || !Array.isArray(input.stages) || !input.stages.length) {
      throw new Error('Choose a Hold to Think settings file.');
    }
    if (input.accent != null && (typeof input.accent !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.accent))) {
      throw new Error('Use a six-digit hex color.');
    }
    const chatStages = readStages(input.chatStages === undefined ? chatScheme.stages : input.chatStages);
    for (const stage of chatStages) {
      if (stage.model === '当前 Chat 模型') stage.model = currentChatModel;
    }
    checkUnique(chatStages, stage => JSON.stringify([normalizeLabel(stage.model), normalizeLabel(chatLevel(stage.effort))]));
    const fixedTap = input.fixedTap === undefined ? defaults.fixedTap : input.fixedTap;
    if (typeof fixedTap?.chat !== 'boolean' || typeof fixedTap?.work !== 'boolean') throw new Error('Set the tap behavior for both Chat and Work.');
    return { version: 1, presetRevision: defaults.presetRevision, enabled: input.enabled, fixedTap:{ chat:fixedTap.chat, work:fixedTap.work }, sound: input.sound === true, accent: input.accent?.toLowerCase() ?? null, stages: readStages(input.stages), chatStages };
  }
  function readStages(items) {
    if (!Array.isArray(items) || !items.length) throw new Error('Keep at least one stage.');
    const ids = new Set();
    const times = new Set();
    const stages = items.map(stage => {
      if (!stage || typeof stage.id !== 'string' || !stage.id || ids.has(stage.id)) throw new Error('Each stage needs a unique ID.');
      if (!Number.isSafeInteger(stage.ms) || stage.ms < 0 || stage.ms > 60000) throw new Error('Enter a whole number from 0 to 60000 ms.');
      if (times.has(stage.ms)) throw new Error('Each stage needs a different hold time.');
      if (typeof stage.model !== 'string' || !stage.model.trim() || stage.model.length > 100) throw new Error('Enter a model name (up to 100 characters).');
      if (typeof stage.effort !== 'string' || !stage.effort.trim() || stage.effort.length > 60) throw new Error('Enter a reasoning effort (up to 60 characters).');
      ids.add(stage.id);
      times.add(stage.ms);
      return { id: stage.id, ms: stage.ms, model: stage.model.trim(), effort: stage.effort.trim() };
    }).sort((a, b) => a.ms - b.ms);
    if (stages[0].ms !== 0) throw new Error('Keep a tap stage at 0 ms.');
    return stages;
  }

  function pairKey(stage) {
    const model = normalizeLabel(stage.model);
    const effort = model === 'instant' ? 'default' : normalizeLabel(stage.effort);
    return JSON.stringify([model, effort]);
  }

  function checkUnique(stages, keyFor = pairKey) {
    const seen = new Map();
    for (const stage of stages) {
      const key = keyFor(stage);
      if (seen.has(key)) throw new Error(`This pair is already used at ${formatTime(seen.get(key))}. Choose another model or effort.`);
      seen.set(key, stage.ms);
    }
  }
  function validate(input) {
    const config = readConfig(input);
    checkUnique(config.stages);
    return config;
  }

  // Only migrate complete built-in pairings. Timings may have been tuned by hand.
  // Explicit JSON imports go through validate() and pin the supplied model versions.
  function updateSavedPreset(stages) {
    const preset = schemes.find(({ stages: choices }) =>
      choices[0].model === sol && choices.length === stages.length && choices.every((choice, i) => {
        const saved = stages[i];
        if (choice.id === 'max') return saved.id === 'ultra' && saved.model === previousAstra && saved.effort === 'Ultra';
        const oldModel = choice.model === astra ? previousAstra : choice.model;
        return saved.id === choice.id && saved.model === oldModel && saved.effort === choice.effort;
      }));
    if (!preset) return stages;
    return stages.map((stage, i) => ({ ...preset.stages[i], ms: stage.ms }));
  }

  function restore(input) {
    const config = readConfig(input);
    if (input.presetRevision === undefined) {
      for (const stage of config.stages) {
        if (['tap', 'high'].includes(stage.id) && stage.model === 'GPT-6.1 Sol') stage.model = sol;
        if (['astra', 'ultra'].includes(stage.id) && stage.model === 'GPT-6 Astra') stage.model = previousAstra;
      }
    }

    if (input.presetRevision === undefined || input.presetRevision === 2) {
      config.stages = updateSavedPreset(config.stages);
    }
    const reserved = new Set(config.stages.map(pairKey));
    if (reserved.size === config.stages.length) return config;
    const ranks = config.stages.map(onCurve);
    if (ranks.length <= curve.length && ranks.every((rank, i) => rank >= 0 && (!i || rank >= ranks[i - 1]))) {
      config.stages = progressiveStages(config.stages);
    } else {
      // Preserve each distinct custom assignment. Reuse an old duplicate's time
      // for an unused preset when possible, keeping later unique choices reserved.
      const seen = new Set();
      config.stages = config.stages.flatMap(stage => {
        const key = pairKey(stage);
        if (!seen.has(key)) {
          seen.add(key);
          return [stage];
        }
        const replacement = curve.find(level => !reserved.has(pairKey(level)));
        if (!replacement) return [];
        reserved.add(pairKey(replacement));
        return [{ ...stage, ...replacement }];
      });
    }
    return config;
  }

  function stageIndexAtTime(stages, ms) {
    let low = 0;
    let high = stages.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (stages[mid].ms <= ms) low = mid;
      else high = mid - 1;
    }
    return low;
  }
  function atTime(stages, ms) {
    return stages[stageIndexAtTime(stages, ms)];
  }
  function resolveStage(stage, surface, fixedTap) {
    if (stage.ms === 0 && !fixedTap) {
      return { ...stage, usePageSelection:true, model:surface.model || 'Current model', effort:surface.effort || 'Current effort' };
    }
    if (surface.name === 'chat' && stage.model === currentChatModel && surface.model) {
      return { ...stage, model:surface.model };
    }
    return stage;
  }
  function inputTime(event) {
    const now = performance.now();
    // Event timestamps and animation frames normally share the performance clock.
    return event.timeStamp > 0 && event.timeStamp <= now ? event.timeStamp : now;
  }
  function onCurve(stage) {
    return curve.findIndex(level => sameLabel(level.model, stage.model) && sameLabel(level.effort, stage.effort));
  }
  function suggestStage(stages) {
    const ranks = stages.map(onCurve);
    const used = new Set(ranks);
    const hasUltra = stages.some(stage => sameLabel(stage.effort, 'Ultra'));
    let tight = null;
    for (const rank of preferred) {
      if (used.has(rank) || (!hasUltra && curve[rank].effort === 'Ultra')) continue;
      for (let i = 1; i < stages.length; i++) {
        if (ranks[i - 1] >= rank || rank >= ranks[i]) continue;
        const gap = stages[i].ms - stages[i - 1].ms;
        const ms = stages[i - 1].ms + Math.ceil(gap / 2);
        if (gap >= 2 * suggestedGap) return { ...curve[rank], ms };
        tight ??= { ...curve[rank], ms };
      }
      const last = stages.at(-1);
      if (rank > ranks.at(-1) && last.ms < 60000) return { ...curve[rank], ms: Math.min(60000, last.ms + 500) };
    }
    return tight;
  }
  // Only automatic additions use this spacing. Stop shifting as soon as an
  // existing gap absorbs the insertion, leaving the rest of the timeline alone.
  function planAddition(stages, choice) {
    const right = stages.findIndex(stage => stage.ms >= choice.ms);
    const at = right === -1 ? stages.length : right;
    const added = { ...choice, ms: Math.max(choice.ms, stages[at - 1].ms + suggestedGap) };
    const planned = [...stages.slice(0, at), added];
    let previous = added.ms;
    for (let i = at; i < stages.length; i++) {
      if (stages[i].ms >= previous + suggestedGap) return planned.concat(stages.slice(i));
      previous += suggestedGap;
      planned.push({ ...stages[i], ms: previous });
    }
    return previous <= 60000 ? planned : null;
  }
  function progressiveStages(stages) {
    if (stages.length > curve.length) throw new Error(`The preset has ${curve.length} unique pairs. Set additional stages individually.`);
    const keepUltra = stages.length > 1 && stages.some(stage => sameLabel(stage.effort, 'Ultra'));
    const ranks = preferred.slice(0, stages.length);
    if (keepUltra && !ranks.includes(11)) ranks[1] = 11;
    ranks.sort((a, b) => a - b);
    return stages.map((stage, index) => ({ ...stage, ...curve[ranks[index]] }));
  }
  function formatTime(ms) {
    return ms === 0 ? 'Tap' : `${Number((ms / 1000).toFixed(3))} s`;
  }
  function normalizeLabel(value) {
    return String(value ?? '').trim().toLowerCase().replace(/[‐‑]/g, '-').replace(/^gpt[\s-]*(?=\d)/, '').replace(/^(?:extra[\s-]*high|xhigh)$/, 'extrahigh').replace(/^low$/, 'light').replace(/[\s·›→-]/g, '');
  }
  function sameLabel(actual, expected) {
    const name = normalizeLabel(actual);
    return name.length > 0 && name === normalizeLabel(expected);
  }
  function modifiedEnter(event) {
    return event.isComposing || event.keyCode === 229 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
  }
  async function load() {
    if (root.chrome?.storage?.local) {
      const saved = await root.chrome.storage.local.get(storageKey);
      return restore(saved[storageKey] || defaults);
    }
    return restore(JSON.parse(root.localStorage.getItem(storageKey) || 'null') || defaults);
  }
  async function save(config) {
    const value = validate(config);
    if (root.chrome?.storage?.local) await root.chrome.storage.local.set({ [storageKey]: value });
    else root.localStorage.setItem(storageKey, JSON.stringify(value));
    root.webkit?.messageHandlers?.settings?.postMessage(value);
    return value;
  }
  const api = { storageKey, paletteKey: 'hold-to-think.host-palette', astra, previousAstra, models, efforts, defaults, schemes, chatScheme, chatLevels, chatLevel, currentChatModel, reorderStages, validate, restore, resolveStage, atTime, inputTime, stageIndexAtTime, suggestStage, planAddition, progressiveStages, formatTime, normalizeLabel, sameLabel, modifiedEnter, load, save };
  root.HoldToThink = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
