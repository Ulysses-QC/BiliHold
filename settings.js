'use strict';
const BiliHold = (() => {
  const defaults = {enabled:true, key1:'KeyZ', speed1:2, key2:'KeyV', speed2:3, delay:150,
                    pointer:true, pointerDelay:350, hint:true};
  const keys = ['Backquote', ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', c => 'Key'+c)];
  const delays = [0,150,250,350,500];
  const speeds = Array.from({length:12}, (_,i) => 1.25 + i * .25);
  function normalize(raw) {
    const data = {...defaults, ...raw};
    const key1 = keys.includes(data.key1) ? data.key1 : defaults.key1;
    return {
      enabled: data.enabled !== false,
      pointer: data.pointer !== false, hint: data.hint !== false,
      pointerDelay: delays.includes(data.pointerDelay) && data.pointerDelay >= 250 ? data.pointerDelay : 350,
      key1, key2: keys.includes(data.key2) && data.key2 !== key1 ? data.key2 : '',
      speed1: speeds.includes(data.speed1) ? data.speed1 : defaults.speed1,
      speed2: speeds.includes(data.speed2) ? data.speed2 : defaults.speed2,
      delay: delays.includes(data.delay) ? data.delay : defaults.delay
    };
  }
  return {defaults, keys, speeds, delays, normalize};
})();
