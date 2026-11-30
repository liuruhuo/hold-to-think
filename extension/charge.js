/* Shared by the settings preview and the composer overlay. */
(function (root) {
  'use strict';

  const styles = `
    .charge-view {
      --charge-ink:var(--accent,#161616);
      --charge-track:var(--track,#e9e9e8);
      --gloss:var(--panel,#fff);
      position:relative;
    }
    .charge-view .power-rail {
      height:34px; margin-top:25px; position:relative; isolation:isolate;
      border-radius:999px; background:var(--charge-track);
      box-shadow:inset 0 1px 2px #0000000c;
    }
    .charge-view .power-fill {
      position:absolute; inset:0; width:100%; min-width:0; overflow:hidden;
      border-radius:inherit; background:transparent; pointer-events:none;
    }
    .charge-view .charge-ink {
      position:absolute; inset:0; background:var(--charge-ink); will-change:transform;
    }
    .charge-view .charge-edge {
      position:absolute; inset:1px auto 1px 0; width:100%; pointer-events:none;
      background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--gloss) 8%,transparent) 42%,color-mix(in srgb,var(--gloss) 26%,transparent) 78%,transparent);
      transform-origin:right center; will-change:transform;
    }
    .charge-view .charge-edge:after {
      content:""; position:absolute; left:18%; right:6%; top:1px; height:1px;
      background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--gloss) 46%,transparent),transparent);
    }
    .charge-view .charge-ink:after {
      content:""; position:absolute; inset:0 0 50%; opacity:0;
      background:linear-gradient(color-mix(in srgb,var(--gloss) 20%,transparent),transparent);
      transition:opacity 200ms ease-out;
    }
    .charge-view[data-state=full] .charge-ink:after { opacity:1; }
    .charge-view .power-thumb {
      left:0; top:-2px; width:38px; height:38px; position:absolute; z-index:2;
      border-radius:50%; border:1px solid #00000010;
      background:linear-gradient(155deg,#fff 15%,#fbfbfa 65%,#efefed);
      box-shadow:0 1px 2px #0002,0 3px 7px #00000014,inset 0 1px 0 #fff;
      will-change:transform;
    }
    .charge-view .charge-glint {
      position:absolute; top:2px; left:4px; width:22px; height:12px; border-radius:50%;
      background:radial-gradient(ellipse,white 10%,transparent 72%); pointer-events:none;
    }
    .charge-view .charge-dial,.charge-view .charge-detent {
      position:absolute; inset:5px; border-radius:50%; pointer-events:none; opacity:0;
    }
    .charge-view .charge-dial {
      box-shadow:inset 0 0 0 1.5px #d7d7d3;
      transition:opacity 110ms ease-out;
    }
    .charge-view .charge-half,.charge-view .charge-arc { position:absolute; inset:0; }
    .charge-view .charge-arc { border-radius:50%; box-shadow:inset 0 0 0 1.5px #545451; }
    .charge-view .charge-half:first-child,.charge-view .charge-half:last-child .charge-arc { clip-path:inset(0 0 0 50%); }
    .charge-view .charge-half:last-child,.charge-view .charge-half:first-child .charge-arc { clip-path:inset(0 50% 0 0); }
    .charge-view:is([data-state=holding],[data-state=full]) .charge-dial { opacity:.95; }
    .charge-view .charge-detent { border:1.5px solid #545451; }
    .charge-view .power-thumb:after {
      content:""; position:absolute; inset:0; border-radius:inherit;
      box-shadow:0 1px 3px #0003,inset 0 1px 3px #0002,inset 0 -1px 1px #fff;
      opacity:0; transition:opacity 170ms ease-out;
    }
    .charge-view:is([data-state=holding],[data-state=full]) .power-thumb:after { opacity:1; transition-duration:65ms; }
    .charge-view .power-tick {
      position:absolute; top:14.5px; width:5px; height:5px; border-radius:50%;
      transform:translateX(-50%); background:#aaa;
      transition:background-color 140ms ease;
    }
    .charge-view .power-tick[data-passed=true] { background:#828280; }
    .charge-view .charge-notch {
      position:absolute; top:calc(100% + 5px); width:9px; height:2px; margin-left:-4.5px;
      pointer-events:none; border-radius:2px; background:var(--charge-ink); opacity:0;
    }
    .charge-view .power-effort { font-size:24px; font-weight:600; letter-spacing:-.6px; line-height:1.35; min-height:33px; }
    .charge-view .power-model { font-size:15px; line-height:1.45; min-height:22px; margin-top:3px; }
    .charge-view .charge-check { position:absolute; inset:0; pointer-events:none; }
    .charge-view .charge-check:before,.charge-view .charge-check:after {
      content:""; position:absolute; height:2px; background:#41413f; border-radius:1px;
      transform-origin:1px 1px; transform:rotate(var(--tilt)) scaleX(0); opacity:0;
    }
    .charge-view .charge-check:before { left:11px; top:17px; width:7px; --tilt:45deg; }
    .charge-view .charge-check:after  { left:15px; top:21px; width:13px; --tilt:-48deg; }
    .charge-view[data-landed] .charge-check:before,.charge-view[data-landed] .charge-check:after {
      opacity:1; transform:rotate(var(--tilt)) scaleX(1); transition:transform 54ms ease-out;
    }
    .charge-view[data-landed] .charge-check:after { transition:transform 85ms 42ms ease-out; }
    @media(prefers-color-scheme:dark) {
      .charge-view { --charge-ink:var(--accent,#eee); --charge-track:var(--track,#444); }
    }
    @media(prefers-reduced-motion:reduce) {
      .charge-view .charge-glint,.charge-view .charge-edge,.charge-view .charge-notch,.charge-view .charge-dial,.charge-view .charge-detent { display:none; }
      .charge-view .charge-ink:after,.charge-view .power-thumb:after,.charge-view .power-tick,
      .charge-view[data-landed] .charge-check:before,.charge-view[data-landed] .charge-check:after { transition:none; }
    }
  `;

  function layer(parent, name, text = '') {
    const node = document.createElement('span');
    node.className = name;
    node.setAttribute('aria-hidden', 'true');
    node.textContent = text;
    parent.append(node);
    return node;
  }

  function create({ panel, effort, model, rail, fill, thumb, ticks, resetAfterRelease = 0, onStageChange }) {
    const tree = panel.getRootNode();
    if (!tree.querySelector('style[data-charge-motion]')) {
      const style = document.createElement('style');
      style.dataset.chargeMotion = '';
      style.textContent = styles;
      (tree.head || tree).append(style);
    }
    panel.classList.add('charge-view');
    const ink = layer(fill, 'charge-ink');
    const edge = layer(ink, 'charge-edge');
    const glint = layer(thumb, 'charge-glint');
    const dial = layer(thumb, 'charge-dial');
    const firstArc = layer(layer(dial, 'charge-half'), 'charge-arc');
    const secondArc = layer(layer(dial, 'charge-half'), 'charge-arc');
    const detent = layer(thumb, 'charge-detent');
    const approaching = layer(rail, 'charge-notch');
    const crossed = layer(rail, 'charge-notch');
    layer(thumb, 'charge-check');

    const reduced = matchMedia('(prefers-reduced-motion:reduce)');
    const radius = 19;
    let stages = [];
    let tickNodes = [];
    let index = -1;
    let maximum = 1;
    let width = rail.clientWidth;
    let position = 0;
    let lapPosition = -1;
    let frame = 0;
    let settleTimer;
    let crossingAnimation;
    let detentAnimation;
    let audio;
    let soundOn = false;
    let suspendTimer;
    let lastClick = -Infinity;

    function wakeSound(enabled) {
      clearTimeout(suspendTimer);
      soundOn = enabled && typeof root.AudioContext === 'function';
      if (!soundOn) { restSound(); return; }
      try {
        audio ??= new root.AudioContext({ latencyHint: 'interactive' });
        if (audio.state !== 'running') audio.resume().catch(() => {});
      } catch { soundOn = false; }
    }
    function restSound() {
      soundOn = false;
      clearTimeout(suspendTimer);
      if (audio) suspendTimer = setTimeout(() => audio.suspend().catch(() => {}), 120);
    }
    // A short pitched contact and a softer, lower note on landing.
    function clickSound(hz, decay, volume) {
      if (!soundOn || audio?.state !== 'running') return;
      const now = audio.currentTime;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(hz, now);
      oscillator.frequency.exponentialRampToValueAtTime(hz * .62, now + decay);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + .003);
      gain.gain.exponentialRampToValueAtTime(.0001, now + decay);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now);
      oscillator.stop(now + decay + .005);
    }

    function setState(state) {
      if (panel.dataset.state !== state) panel.dataset.state = state;
    }
    function drawLap(fraction) {
      if (lapPosition === fraction) return;
      const angle = 360 * fraction;
      // Rotate two prepainted half-rings inside fixed clips.
      firstArc.style.transform = `rotate(${Math.min(180, angle)}deg)`;
      secondArc.style.transform = `rotate(${Math.max(0, angle - 180)}deg)`;
      lapPosition = fraction;
    }
    function draw(progress) {
      position = progress;
      const offset = progress * Math.max(0, width - 2 * radius);
      const front = offset + radius;
      thumb.style.transform = `translate3d(${offset}px,0,0)`;
      ink.style.transform = `translate3d(${front - width}px,0,0)`;
      if (!reduced.matches) {
        const trail = Math.min(width * .42, 34 + 76 * progress);
        edge.style.transform = `scaleX(${width ? trail / width : 0})`;
        glint.style.transform = `translateX(${8 * progress}px)`;
      }
    }
    function showStage(next, crossing = false) {
      if (next === index) return;
      const stage = stages[next];
      if (effort.textContent !== stage.effort) effort.textContent = stage.effort;
      if (model.textContent !== stage.model) model.textContent = stage.model;
      onStageChange?.(stage);
      for (let i = Math.max(0, Math.min(index, next)); i <= Math.max(index, next); i++) {
        tickNodes[i].dataset.passed = String(i <= next);
      }
      index = next;
      approaching.style.opacity = '0';
      if (tickNodes[next + 1]) approaching.style.left = tickNodes[next + 1].style.left;
      if (crossing && !reduced.matches) {
        const interval = stages[next + 1] ? stages[next + 1].ms - stage.ms : Infinity;
        crossingAnimation?.cancel();
        crossed.style.left = tickNodes[next].style.left;
        crossingAnimation = crossed.animate([{ opacity: .84 }, { opacity: .84, offset: .2 }, { opacity: 0 }],
          { duration: Math.min(320, interval * .8), easing: 'ease-out' });
        // The completed lap remains briefly as the next lap starts underneath.
        detentAnimation?.cancel();
        detentAnimation = detent.animate([{ opacity: .9 }, { opacity: 0 }], { duration: Math.min(200, interval * .5), easing: 'ease-out' });
      }
      const now = performance.now();
      if (crossing && soundOn && now - lastClick >= 65) {
        clickSound(650 * 2 ** (.9 * next / (stages.length - 1)), .047, .052);
        lastClick = now;
      }
    }
    function stop() {
      clearTimeout(settleTimer);
      cancelAnimationFrame(frame);
      crossingAnimation?.cancel();
      detentAnimation?.cancel();
      delete panel.dataset.landed;
      drawLap(0);
      restSound();
      approaching.style.opacity = '0';
    }
    // Keep settling monotonic. The next press can take control on any frame.
    function glide(target, duration, onRest) {
      cancelAnimationFrame(frame);
      const start = performance.now();
      const from = position;
      if (Math.abs(from - target) * Math.max(1, width - radius * 2) < .5 || reduced.matches) {
        draw(target); onRest?.(); return;
      }
      function step(now) {
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        draw(t === 1 ? target : target + (from - target) * (1 - t) ** 3);
        if (t < 1) frame = requestAnimationFrame(step);
        else onRest?.();
      }
      frame = requestAnimationFrame(step);
    }
    function configure(nextStages) {
      stop();
      stages = nextStages.map(stage => ({ ...stage }));
      maximum = Math.max(1, stages.at(-1).ms);
      index = -1;
      ticks.replaceChildren();
      tickNodes = stages.map(stage => {
        const tick = layer(ticks, 'power-tick');
        tick.style.left = `calc(${radius}px + (100% - ${radius * 2}px) * ${stage.ms / maximum})`;
        return tick;
      });
      setState('idle'); showStage(0); draw(0);
    }
    function reset() {
      stop(); setState('idle'); showStage(0); glide(0, 240);
    }
    function begin(withSound = false) {
      stop(); setState('holding'); showStage(0); draw(0);
      lastClick = -Infinity;
      wakeSound(withSound);
    }
    function update(elapsed, crossing = true) {
      const ms = Math.max(0, elapsed);
      const next = HoldToThink.stageIndexAtTime(stages, ms);
      showStage(next, crossing);
      setState(next === stages.length - 1 ? 'full' : 'holding');
      const progress = stages.length === 1 ? 0 : Math.min(1, ms / maximum);
      if (progress !== position) draw(progress);
      const ahead = stages[next + 1];
      if (!reduced.matches) drawLap(ahead ? (ms - stages[next].ms) / (ahead.ms - stages[next].ms) : 1);
      if (ahead && !reduced.matches) {
        // Keep the hint visible at both narrow widths and closely spaced thresholds.
        const travel = Math.max(1, width - 2 * radius);
        const windowMs = Math.min(ahead.ms - stages[next].ms, Math.max(180, Math.min(560, 34 * maximum / travel)));
        const near = Math.max(0, 1 - (ahead.ms - ms) / windowMs);
        approaching.style.opacity = String(.65 * near * near * (3 - 2 * near));
      }
      return stages[next];
    }
    function release(elapsed) {
      const stage = update(elapsed, false);
      approaching.style.opacity = '0';
      const target = stage.ms / maximum;
      setState('settled');
      glide(target, 75 + 105 * Math.sqrt(Math.abs(position - target)), () => {
        panel.dataset.landed = '';
        clickSound(470, .075, .04);
        restSound();
      });
      if (resetAfterRelease) settleTimer = setTimeout(reset, resetAfterRelease);
      return stage;
    }
    function finish() {
      clickSound(470, .075, .04);
      stop();
    }
    const resize = new ResizeObserver(() => { width = rail.clientWidth; draw(position); });
    resize.observe(rail);
    function destroy() {
      stop(); resize.disconnect(); clearTimeout(suspendTimer);
      audio?.close().catch(() => {});
    }
    return { configure, begin, update, release, finish, cancel: reset, reset, destroy };
  }
  root.HoldToThinkCharge = { create };
})(globalThis);
