// Inline line icons keep the entire interface available offline.
const paths = {
  library:'<path d="M4 4v16M9 4v16M14 5l6 14" stroke-width="2.6"/>',
  playlist:'<path d="M3 5h17M3 11h10M3 17h6M17 18V9l5 1.5"/><ellipse cx="14.5" cy="18.5" rx="2.5" ry="2"/>',
  queue:'<path d="M3 5h18M3 11h9M3 17h9"/><path fill="currentColor" d="M16 11l6 4-6 4z"/>',
  note:'<path d="M9 17V5l12-2v12M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="16" rx="3" ry="2.5"/>',
  cloud:'<path d="M7 18H6a5 5 0 0 1-.4-10 7 7 0 0 1 13 1 4.6 4.6 0 0 1-.5 9H17M8.5 14l2.4 2.4 4.6-5"/>',
  offline:'<path d="M2 2l20 20M9 5a7 7 0 0 1 9.6 4A4.6 4.6 0 0 1 21 17M6 8a5 5 0 0 0 0 10h10"/>',
  settings:'<path d="M10 2h4l.6 2.5 2 .9 2.3-1.1 2.8 3.8-1.8 1.9.1 3.6 1.6 2-2.4 4-2.7-1.1-2 .9L14 22h-4l-.6-2.6-2-.9-2.7 1.1-2.4-4 1.7-2V10L2.3 8.1l2.8-3.8 2.3 1.1 2-.9Z"/><circle cx="12" cy="12" r="3.4"/>',
  plus:'<path d="M12 4v16M4 12h16" stroke-width="2.3"/>',
  play:'<path fill="currentColor" stroke="none" d="M5.5 4.6q0-2.5 2.2-1.2L20 10.6q2.3 1.4 0 2.8L7.7 20.6q-2.2 1.2-2.2-1.2z"/>',
  pause:'<g fill="currentColor" stroke="none"><rect x="5" y="3.5" width="5" height="17" rx="1.4"/><rect x="14" y="3.5" width="5" height="17" rx="1.4"/></g>',
  next:'<path d="M5 5l10 7-10 7z" fill="currentColor" stroke-width="2.4"/><path d="M18 5v14" stroke-width="3.1"/>',
  prev:'<path d="M19 5L9 12l10 7z" fill="currentColor" stroke-width="2.4"/><path d="M6 5v14" stroke-width="3.1"/>',
  shuffle:'<path d="M3 6h2q3 0 5 3m4 6q2 3 5 3h2m-3-3 3 3-3 3M3 18h2c6 0 8-12 14-12h2m-3-3 3 3-3 3"/>',
  repeat:'<path d="M3 11V9a4 4 0 0 1 4-4h13m-3-3 3 3-3 3M21 13v2a4 4 0 0 1-4 4H4m3-3-3 3 3 3"/>',
  volume:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6M19 5a10 10 0 0 1 0 14"/>',
  mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"/>',
  expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  close:'<path d="M6 6l12 12m0-12L6 18"/>',
  back:'<path d="M15 5l-7 7 7 7"/>',
  down:'<path d="M5 9l7 7 7-7"/>',
  arrow:'<path d="M9 5l7 7-7 7"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>',
  edit:'<path d="M4 16L16 4q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4"/>',
  image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M4 18l5-5 3 3 4-5 5 6"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  minus:'<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  check:'<path d="M4 12l5 5L20 6" stroke-width="2.4"/>',
  more:'<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></g>',
  sort:'<path d="M3 6h17M3 12h12M3 18h7" stroke-width="2"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/>',
  disc:'<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.5"/><path d="M5.5 12A6.5 6.5 0 0 1 12 5.5M18.5 12a6.5 6.5 0 0 1-6.5 6.5"/>'
}
export function icon(name) {
  return `<svg class="i i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||''}</svg>`
}
export const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
export function btn(action, label, glyph=action, extra='') {
  return `<button class="icon" data-act="${action}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${icon(glyph)}</button>`
}
export function time(seconds) {
  const s = Math.floor(Number.isFinite(seconds) && seconds>0 ? seconds : 0)
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
}
export function bytes(size) {
  if (size < 1024*1024) return Math.ceil(size/1024)+' KB'
  return size < 1024**3 ? (size/1024**2).toFixed(1)+' MB' : (size/1024**3).toFixed(2)+' GB'
}
export function controls(){
  return `<div class="controls">
    ${btn('shuffle','シャッフル','shuffle','aria-pressed="false"')}
    ${btn('prev','前の曲')}
    ${btn('toggle','再生','play')}
    ${btn('next','次の曲')}
    ${btn('repeat','リピート','repeat','aria-pressed="false"')}
    </div>`
}
export function progress(){
  return `<div class="progress"><span class="elapsed">0:00</span>
      <input type="range" class="seek" aria-label="再生位置" min="0" max="1" step="0.1" value="0" disabled>
      <span class="length">0:00</span></div>`
}
export function dock(){
  return `<div class="dock-inner">
    <button id="mini" class="info" data-act="expand" aria-label="再生画面を開く"></button>
    <div class="center">${controls()}${progress()}</div>
    <div class="right">${btn('queue','再生キュー')}
      <div class="volume">${btn('volume','消音')}<input aria-label="音量" type="range" min="0" max="1" step=".01" value="1" id="volume"></div>
      ${btn('expand','再生画面を開く')}
    </div>
  </div>`
}
// Two banks of fine strands form the waveform behind the tape.
export function waves() {
  const lines = Array.from({length:32},(_,i)=>{
    const a = i / 31
    return `<path d="M -25 ${174-52*a} C 90 ${250-310*a}, 145 ${3+323*a}, 293 ${148+33*a} S 466 ${378-425*a}, 620 159 S 788 ${283-254*a}, 910 ${147+31*a} S 1080 ${328-349*a}, 1240 ${104+91*a}"/>`
  }).join('')
  return `<svg aria-hidden="true" class="wave" viewBox="0 0 1200 320" fill="none" preserveAspectRatio="none">
  <defs><linearGradient id="amber"><stop stop-color="#fb622f" stop-opacity=".13"/><stop offset=".33" stop-color="#ff6733" stop-opacity=".64"/><stop offset=".68" stop-color="#ff733b" stop-opacity=".65"/><stop offset="1" stop-color="#ff6228" stop-opacity=".13"/></linearGradient></defs>
  <g stroke="url(#amber)" stroke-width=".85">${lines}</g></svg>`
}
