(() => {
  'use strict';
  const START = 'bili-hold:begin-v1';
  const STOP = 'bili-hold:end-v1';
  const ROLL = '.bili-danmaku-x-roll,.bili-danmaku-x-reverse,.bili-danmaku-x-bidirection-reverse';
  const motions = new Set(['roll', 'roll-reverse', 'bidirection-reverse']);
  const animationRates = new WeakMap();
  let session = null;

  function engineFor(root) {
    const player = window.player;
    for (const obj of [player, player?.api, root?.player, window.bilibiliPlayer, window.bilibiliPlayer?.api]) {
      try {
        const dx = obj?.danmaku?.getDanmakuX?.() ?? obj?.danmakuX;
        const cfg = dx?.config?.setting;
        if (typeof dx?.setSetting !== 'function' || ![true,false,0,1].includes(cfg?.speedSync) ||
            !Number.isFinite(cfg.videoSpeed) || !Array.isArray(dx.manager?.visualArray)) continue;
        if (dx.container && (!dx.container.isConnected || (root && !root.contains(dx.container)))) continue;
        return dx;
      } catch { /* A player being replaced may already be disposed. */ }
    }
    return null;
  }

  function scrollAnimations(container) {
    const result = new Map();
    if (container?.getAnimations) {
      for (const anim of container.getAnimations({subtree:true})) {
        const el = anim.effect?.target;
        if (motions.has(anim.animationName) && el?.matches(ROLL)) result.set(el, anim);
      }
    }
    return result;
  }
  function multiplyAnimation(anim, factor) {
    // updatePlaybackRate is asynchronous. Keep the requested rate for rapid
    // release/repress sequences that occur before the next compositor frame.
    const next = (animationRates.get(anim) ?? anim.playbackRate) * factor;
    if (Number.isFinite(next) && next > 0) {
      anim.updatePlaybackRate(next);
      animationRates.set(anim, next);
    }
  }

  function retime(dx, factor) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    const manager = dx.manager;
    const current = manager.renderTime;
    if (!Number.isFinite(current)) return;
    // One batched animation read. Never reinsert nodes, reset currentTime or
    // seek the player. The engine uses a wall-clock in seconds for collision
    // checks, independent of the media clock used to schedule new comments.
    const moving = scrollAnimations(dx.container || dx.config.container);
    const now = Date.now();
    const pending = Array.isArray(manager.cDmlist) ? manager.cDmlist : [];
    for (const item of [...manager.visualArray, ...pending]) {
      try {
        if (!item.element?.matches(ROLL) || !(item.speed > 0) || !(item.duration > 0) ||
            !Number.isFinite(item.middle) || !Number.isFinite(item.endTime)) continue;
        const anim = moving.get(item.element);
        if (anim) multiplyAnimation(anim, factor);
        else if (!item.showed) {
          // The engine prepares a batch across several frames. A row may
          // already have a speed but not yet have its CSS animation.
          item.duration /= factor;
          if (item.element.style.getPropertyValue('--duration')) {
            item.element.style.setProperty('--duration', item.duration+'s');
          }
        } else continue;
        const t = item.isHover && item.stopTime ? current - Math.max(0,now-item.stopTime)/1000 : current;
        // Preserve x = (middle - t) * speed, and the remaining travel distance.
        item.middle = t + (item.middle-t)/factor;
        if (item._isReverse && Number.isFinite(item._reverseMiddle)) {
          item._reverseMiddle = t + (item._reverseMiddle-t)/factor;
        }
        item.endTime = t + (item.endTime-t)/factor;
        item.speed *= factor;
      } catch { /* Leave unrecognized special effects to the player. */ }
    }
  }

  function bindEngine(s, dx) {
    const cfg = dx.config.setting;
    const wasSynced = cfg.speedSync;
    const initial = wasSynced ? cfg.videoSpeed || 1 : 1;
    // These are runtime options of the current engine, not the user's saved
    // Bilibili preferences. Do not click a checkbox or send an account update.
    s.engine = dx;
    s.restore = () => {
      try { retime(dx, 1/s.rate); }
      finally {
        try { dx.setSetting('videoSpeed',1); }
        finally { if (!wasSynced) dx.setSetting('speedSync',wasSynced); }
      }
    };
    if (!wasSynced) dx.setSetting('speedSync',true);
    dx.setSetting('videoSpeed',s.rate);
    retime(dx,s.rate/initial);
  }

  // Some embedded pages hide their engine. Restrict the fallback to the
  // scrolling CSS animations, respecting the native sync switch if exposed.
  function bindDOM(s) {
    const area = s.root?.querySelector('.bpx-player-row-dm-wrap,.bpx-player-dm-wrap,.bpx-player-dm') || s.root;
    if (!area) return;
    const native = !!s.root.querySelector('.bpx-player-dm-setting-right-speedsync input:checked,.bpx-player-dm-setting-right-speedsync [aria-checked="true"]');
    const seen = new WeakSet();
    const adjust = (anim, factor) => {
      if (seen.has(anim)) return;
      seen.add(anim);
      multiplyAnimation(anim,factor);
    };
    for (const anim of scrollAnimations(area).values()) adjust(anim,s.rate/(native ? s.base : 1));
    const onNew = e => {
      if (native || !motions.has(e.animationName) || !e.target?.matches(ROLL)) return;
      for (const anim of e.target.getAnimations()) if (motions.has(anim.animationName)) adjust(anim,s.rate);
    };
    area.addEventListener('animationstart',onNew,true);
    s.restore = () => {
      area.removeEventListener('animationstart',onNew,true);
      for (const anim of scrollAnimations(area).values()) {
        if (native || seen.has(anim)) multiplyAnimation(anim,1/s.rate);
      }
    };
  }

  function stop() {
    const s = session;
    if (!s) return;
    session = null;
    clearTimeout(s.check);
    try { if (s.video.playbackRate !== 1) s.video.playbackRate = 1; }
    catch { /* A custom video element may have been destroyed. */ }
    try { s.restore?.(); } catch { /* Disposed danmaku instance. */ }
    window.dispatchEvent(new Event('bili-hold:finished-v1'));
  }
  function check(s) {
    if (s !== session) return;
    if (!s.video.isConnected || s.video.paused || s.video.ended || document.hidden ||
        location.pathname !== s.path || (s.src && s.video.currentSrc !== s.src)) return stop();
    // Covers lazy initialization and replacement after a renderer switch.
    if (!s.engine || s.engine.container?.isConnected === false) {
      try {
        const dx = engineFor(s.root);
        if (dx && dx !== s.engine) {
          s.restore?.();
          bindEngine(s,dx);
        }
      } catch { /* Retry on the next check. */ }
    }
    s.check = setTimeout(()=>check(s),400);
  }
  window.addEventListener(START, e => {
    const video = e.target, rate = e.detail;
    if (!(video instanceof Element) || !video.matches('video,bwp-video') ||
        video.paused || video.ended || !video.isConnected || document.hidden ||
        !Number.isFinite(rate) || rate < 1.25 || rate > 4 || rate*4 % 1) return;
    stop();
    const root = video.closest('.bpx-player, #bilibili-player, #bilibiliPlayer, #edu-player, .bilibili-player') ||
                 video.closest('.bpx-player-container') || video.parentElement?.parentElement;
    const s = session = {video, rate, root, base:video.playbackRate || 1, src:video.currentSrc, path:location.pathname};
    try {
      const dx = engineFor(root);
      video.playbackRate = rate;
      if (Math.abs(video.playbackRate-rate) > .01) return stop();
      e.preventDefault();
      if (dx) bindEngine(s,dx);
      else bindDOM(s);
    } catch {
      if (!e.defaultPrevented) return stop();
    }
    if (s === session) s.check = setTimeout(()=>check(s),400);
  },true);
  window.addEventListener(STOP,stop,true);
  window.addEventListener('blur',stop);
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) stop(); });
})();
