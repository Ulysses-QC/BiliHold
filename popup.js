'use strict';
const field=id=>document.getElementById(id);
const {keys, speeds, delays, defaults, normalize}=BiliHold;
function fill(id, values, label) {
  for (const v of values) field(id).add(new Option(label(v),v));
}
const label=k=>k==='Backquote' ? '`' : k.slice(3) || '关闭';
fill('key1',keys,label);
fill('key2',['',...keys],label);
for (const id of ['speed1','speed2']) fill(id,speeds,v=>v+'×');
fill('delay',delays,v=>v?v+' ms':'立即');
fill('pointerDelay',delays.filter(v=>v>=250),v=>v+' ms');

function render(cfg) {
  for (const k of Object.keys(defaults)) {
    const el=field(k);
    if (el.type==='checkbox') el.checked=cfg[k];
    else el.value=cfg[k];
  }
  field('panel').disabled=!cfg.enabled;
  field('speed2').disabled=!cfg.key2;
  field('pointerDelay').disabled=!cfg.pointer;
  field('gesture').textContent=cfg.pointer ?
    '按住鼠标左键或用手指长按，跟随主按键 '+cfg.speed1+'×。' :
    '已关闭画面长按，仍可使用键盘。';
  for (const opt of field('key2').options) opt.disabled=opt.value===cfg.key1;
  field('warning').hidden=![cfg.key1,cfg.key2].some(k=>/^Key[BCDEFGKLMNPQRSTWXY]$/.test(k));
}
let savedTimeout;
async function save(cfg) {
  render(cfg);
  clearTimeout(savedTimeout);
  try {
    await chrome.storage.local.set({config:cfg});
    field('status').textContent='已保存 · 当前页面立即生效';
    savedTimeout=setTimeout(()=>{field('status').textContent='松开恢复 1× · 滚动弹幕同步';},1800);
  } catch {
    field('status').textContent='保存失败，请重新打开设置';
  }
}
async function init() {
  const {config}=await chrome.storage.local.get('config');
  render(normalize(config));
  document.addEventListener('change',()=>{
    const cfg={};
    for(const [k,v] of Object.entries(defaults)){
      const el=field(k);
      cfg[k]=typeof v==='boolean'?el.checked:typeof v==='number'?Number(el.value):el.value;
    }
    save(normalize(cfg));
  });
  field('reset').addEventListener('click',()=>save(defaults));
}
init().catch(()=>{field('status').textContent='无法读取设置，请重新加载扩展';});
