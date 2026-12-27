(() => {
  'use strict';
  let settings;
  let held;
  let suppressClick;
  const START = 'bili-hold:begin-v1';
  const STOP = 'bili-hold:end-v1';

  function editable(e) {
    return e.composedPath().some(el => el instanceof Element &&
      (el.isContentEditable || el.matches('input,textarea,select,[role="textbox"],[role="searchbox"],[role="combobox"],[contenteditable]:not([contenteditable="false"]),bili-comment-box,bili-comment-textarea,bili-comment-rich-textarea,bili-comments')));
  }
  function pickVideo() {
    const player = '.bpx-player-video-wrap, .bpx-player-container, #bilibili-player, #bilibiliPlayer, #edu-player, .bpx-player, .bilibili-player-video';
    let best, largest = 0;
    for (const el of document.querySelectorAll('video,bwp-video')) {
      if (!el.closest(player) && location.hostname !== 'player.bilibili.com') continue;
      if (el.paused || el.ended || el.readyState === 0) continue;
      const rect = el.getBoundingClientRect();
      const area = (Math.min(innerWidth,rect.right)-Math.max(0,rect.left)) *
                   (Math.min(innerHeight,rect.bottom)-Math.max(0,rect.top));
      if (rect.bottom <= 0 || rect.top >= innerHeight || rect.left >= innerWidth || rect.right <= 0 ||
          rect.width < 80 || rect.height < 45 || area <= largest || getComputedStyle(el).visibility === 'hidden') continue;
      best = el;
      largest = area;
    }
    return best;
  }
  function release() {
    if (!held) return;
    const old = held;
    held = null;
    clearTimeout(old.timer);
    old.events.abort();
    if (old.started) window.dispatchEvent(new Event(STOP));
    old.hint?.remove();
    if (old.surface && old.started) {
      // A long press still produces a browser click on mouseup. Only swallow
      // the corresponding click, never a later click after a new pointerdown.
      suppressClick = {surface:old.surface, expires:performance.now()+650};
      setTimeout(()=>{if (suppressClick?.expires <= performance.now()) suppressClick = null;},700);
      if (old.surface.hasPointerCapture(old.id)) old.surface.releasePointerCapture(old.id);
    }
  }
  function consume(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function showHint(video,rate) {
    const area = video.closest('.bpx-player-video-area, .bpx-player-container, .bpx-player, #bilibili-player');
    if (!area) return;
    const hint = document.createElement('div');
    hint.setAttribute('aria-hidden','true');
    hint.textContent = '▶▶  ' + rate + '× 加速中';
    hint.style.cssText = 'position:absolute;top:7%;left:50%;transform:translateX(-50%);z-index:90;' +
      'color:white;background:rgba(15,22,32,.78);border-radius:24px;padding:8px 16px;'+
      'font:600 15px/20px system-ui,sans-serif;white-space:pre;pointer-events:none;user-select:none;';
    area.append(hint);
    return hint;
  }
  function down(e) {
    if (!e.isTrusted || !settings?.enabled || !chrome.runtime?.id) return;
    if (held) {
      if (e.code === held.code) consume(e);
      return;
    }
    if (!e.code || (e.code !== settings.key1 && e.code !== settings.key2) ||
        e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey ||
        e.defaultPrevented || e.isComposing || e.keyCode === 229 || document.hidden || editable(e)) return;

    const video = pickVideo();
    if (!video) return;
    consume(e);
    const rate = e.code === settings.key1 ? settings.speed1 : settings.speed2;
    arm(video,rate,settings.delay,{code:e.code});
  }
  function arm(video,rate,delay,source) {
    const key = held = {...source, events:new AbortController(), started:false};
    const opts = {signal:key.events.signal};
    for (const type of ['pause','ended','emptied','loadstart','error']) video.addEventListener(type,release,opts);
    function start() {
      if (held !== key) return;
      if (video !== pickVideo() || document.hidden || !document.hasFocus()) return release();
      // Only the selected media element and a numeric rate cross into the page.
      key.started = true;
      const handled = !video.dispatchEvent(new CustomEvent(START,{detail:rate, bubbles:true, cancelable:true}));
      if (!handled) {key.started=false; return release();}
      if (held !== key) return;
      if (settings.hint) key.hint = showHint(video,rate);
      if (key.surface) {
        try { key.surface.setPointerCapture(key.id); } catch { /* release still bubbles to window */ }
      }
    }
    if (delay) key.timer = setTimeout(start, delay);
    else start();
  }
  function pointerDown(e) {
    if (!e.isTrusted) return;
    suppressClick = null;
    if (held?.surface) { release(); return; }
    if (held || !settings?.enabled || !settings.pointer || !chrome.runtime?.id ||
        !e.isPrimary || e.button !== 0 || e.buttons !== 1 || e.ctrlKey || e.altKey ||
        e.metaKey || e.shiftKey || document.hidden || e.defaultPrevented || editable(e)) return;
    const target = e.target;
    if (!(target instanceof Element) || target.closest('a,button,[role="button"],[role="slider"],[draggable="true"]')) return;
    // Only accept presses on the picture, never on the controls, the seek
    // bar, interactive danmaku, panels or ACG Helper toolbar buttons.
    if (!target.matches('video,bwp-video,.bpx-player-video-perch,.bpx-player-video-wrap,.bpx-player-video-area,.bpx-player-row-dm-wrap,.bpx-player-dm-mask-wrap,.bpx-player-render-dm-wrap,.bilibili-player-video') &&
        !target.matches('.bpx-player-video-wrap canvas')) return;
    const video = pickVideo();
    const surface = video?.closest('.bpx-player-video-area,.bilibili-player-video') || video?.closest('.bpx-player-video-wrap') || video;
    if (!surface?.contains(target)) return;
    const rect = video.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
    arm(video,settings.speed1,settings.pointerDelay,{surface,id:e.pointerId,x:e.clientX,y:e.clientY,kind:e.pointerType});
    const opts = {signal:held.events.signal,capture:true};
    const finish = evt => {
      if (evt.pointerId !== held?.id) return;
      if (evt.type === 'lostpointercapture' && evt.target !== surface) return;
      release();
    };
    for (const name of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(name,finish,opts);
    window.addEventListener('pointermove', evt => {
      if (evt.pointerId !== held?.id) return;
      const tolerance = held.kind === 'mouse' ? 9 : 16;
      if (!(evt.buttons & 1) || (!held.started && Math.hypot(evt.clientX-held.x,evt.clientY-held.y)>tolerance)) release();
    },opts);
    window.addEventListener('contextmenu', evt => {
      if (held?.kind !== 'mouse' && surface.contains(evt.target)) consume(evt);
    },opts);
  }
  window.addEventListener('pointerdown',pointerDown,true);
  for (const type of ['click','dblclick']) window.addEventListener(type,e=>{
    if (suppressClick && e.isTrusted && e.detail && performance.now() < suppressClick.expires &&
        suppressClick.surface.contains(e.target)) consume(e);
  },true);
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', e => {
    if (!e.isTrusted || !held?.code || e.code !== held.code) return;
    consume(e);
    release();
  }, true);
  window.addEventListener('blur',release);
  window.addEventListener('pagehide',release);
  window.addEventListener('bili-hold:finished-v1',release);
  window.addEventListener('popstate',release);
  document.addEventListener('freeze',release);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) release(); });
  document.addEventListener('focusin',e=>{ if (held && editable(e)) release(); }, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.config) {
      release();
      settings = BiliHold.normalize(changes.config.newValue);
    }
  });
  chrome.storage.local.get('config').then(({config})=>{settings ??= BiliHold.normalize(config);});
})();
