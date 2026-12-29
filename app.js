import * as db from './storage.js'
import {Player} from './player.js'
import {prepareFile, thumbnail} from './import.js'
import {icon, btn, esc, time, bytes, controls, progress, dock, waves} from './ui.js'

const $ = (sel, el=document)=>el.querySelector(sel)
const $$ = (sel, el=document)=>Array.from(el.querySelectorAll(sel))
const main=$('#main'), sheet=$('#sheet'), audio=$('#audio'), files=$('#files'), notice=$('#notice')
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
const homeApp=navigator.standalone || matchMedia('(display-mode: standalone)').matches
const local=location.protocol==='file:'
if (isIOS) document.body.classList.add('ios')
$$('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
$('#dock').innerHTML=dock()
let tracks=[], lists=[], byId=new Map(), covers=new Map()
let view='library', activeId=null, query='', sort='new', noticeTimer, cacheState='準備中', busy=false
let cleanup, dialogAction, lastVolume=1, lastTrack, choosingFor=null
const active=()=>lists.find(p=>p.id===activeId)
const player=new Player({audio, getAudio:db.getAudio, getTrack:id=>byId.get(id), onChange:paintPlayback, onError:msg=>toast(msg,5000)})
const now=()=>byId.get(player.currentId)
const repeatLabel=()=>({off:'リピートなし',all:'全曲リピート',one:'1曲リピート'})[player.repeat]
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('')
const info=t=>`<span class="words"><b>${esc(t.title)}</b><small>${esc(t.artist||'不明なアーティスト')}</small></span>`
const pill=(act,label,glyph='plus',style='primary')=>`<button class="pill ${style}" data-act="${act}">${glyph?icon(glyph):''}${esc(label)}</button>`
const menuItem=(act,name,glyph,style='',extra='')=>`<button class="option ${style}" data-act="${act}" ${extra}>${icon(glyph)}<span>${esc(name)}</span></button>`
const actions=label=>`<div class="bottom">${pill('close','キャンセル','','secondary')}${pill('save',label,'')}</div>`

function toast(message,ms=2700) {
  clearTimeout(noticeTimer)
  ;(sheet.open ? sheet : document.body).append(notice)
  notice.textContent=message
  notice.classList.add('visible')
  noticeTimer=setTimeout(()=>notice.classList.remove('visible'),ms)
}
function report(err) {
  console.error(err)
  toast(err.name==='QuotaExceededError'?'保存容量が足りません。空き容量を確認してください。':
    /[ぁ-熙]/.test(err.message||'')?err.message:'操作できませんでした。端末の空き容量と保存設定を確認してください。',5500)
}
function status(state) {
  cacheState=state
  $('#cacheState').textContent=state
  $('#offline span:first-child').innerHTML=icon(state==='オフライン対応'?'cloud':local?'disc':'offline')
  if ($('#swInfo')) $('#swInfo').textContent=state
}
async function offline() {
  if (local) return status('PC版')
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return status('オンラインのみ')
  status('準備中')
  try {
    const workers=navigator.serviceWorker
    const existing=await workers.getRegistration('./')
    if (!existing?.active || existing.scope!==new URL('./',location).href) {
      await workers.register('./sw.js',{updateViaCache:'none'})
    } else if (navigator.onLine) {
      existing.update().catch(()=>{})
    }
    const checked=workers.ready.then(registration=>new Promise(resolve=>{
      const channel=new MessageChannel()
      channel.port1.onmessage=event=>resolve(event.data)
      registration.active?.postMessage('verify',[channel.port2])
    }))
    const ok=await Promise.race([checked,new Promise(resolve=>setTimeout(()=>resolve(false),18000))])
    status(ok?'オフライン対応':'準備未完了')
  } catch { status('準備未完了') }
}
function cover(t, custom='') {
  if (!t) return `<span class="cover blank">${icon('note')}</span>`
  if (t.art && !custom && !covers.has(t.id)) covers.set(t.id,URL.createObjectURL(t.art))
  const url=custom || covers.get(t.id)
  const hue=t.title?.split('').reduce((n,c)=>(n+c.charCodeAt(0))%360,0) || 14
  return `<span class="cover" style="--h:${hue}">${url?`<img src="${url}" loading="${custom?'eager':'lazy'}" alt="">`:icon('disc')}</span>`
}
function listCover(p) {
  const items=p.trackIds.map(id=>byId.get(id)).filter(Boolean)
  if (!items.length) return `<span class="cover empty-art">${icon('playlist')}</span>`
  if (items.length<4) return cover(items[0])
  return `<span class="mosaic">${items.slice(0,4).map(t=>cover(t)).join('')}</span>`
}
async function load() {
  const [all,playlists]=await Promise.all([db.listTracks(),db.listPlaylists()])
  tracks=all
  byId=new Map(all.map(t=>[t.id,t]))
  lists=playlists
  for (const u of covers.values()) URL.revokeObjectURL(u)
  covers.clear()
  lastTrack=undefined
}
function ids() {
  if (active()) return active().trackIds.filter(id=>byId.has(id))
  return idsForLibrary()
}
const pendingKeys=()=>active()?.trackIds.length ? ids() : idsForLibrary()
const shownTrack=()=>now() || byId.get(pendingKeys()[0])
function matches(track,term) {
  return (track.title+' '+track.artist).normalize('NFKC').toLowerCase().includes(term.normalize('NFKC').toLowerCase().trim())
}
function visibleIds(){return ids().filter(id=>matches(byId.get(id),query))}
function go(page,id=null) {
  close()
  view=page
  activeId=id
  query=''
  render()
  main.scrollTop=0
}
function empty(kind) {
  const library=kind==='library', detail=kind==='detail'
  const title=library?'最初の曲を追加しよう':detail?'まだ曲がありません':'プレイリストを作ろう'
  const subtitle=library?'「ファイル」のMP3をこの端末に保存できます。':detail?'好きな曲をこのプレイリストに追加できます。':'お気に入りの曲を自由にまとめられます。'
  const cassette=`<img class="tape" src="./tape.webp" alt="" width="1000" height="650" draggable="false">`
  return `<section class="empty ${kind}">
    <div class="art">${waves()}<div class="tapes">${!library?cassette:''}${cassette}</div></div>
    <h1>${title}</h1><p>${subtitle}</p>
    ${pill(library?'import':detail?'selectTracks':'newList',library||detail?'曲を追加':'新規作成')}
    ${library&&isIOS&&!homeApp?`<button class="hint" data-act="install">${icon('upload')}先にホーム画面に追加する方法</button>`:''}
    </section>`
}
function rows(keys,act='play') {
  return keys.map(id=>{
    const t=byId.get(id)
    return `<div class="track" data-id="${esc(id)}">
      <button class="info" data-act="${act}">${cover(t)}${info(t)}<span class="eq"><i></i><i></i><i></i><i></i></span>
        <span class="duration">${t.duration?time(t.duration):''}</span></button>
      ${act==='play'?btn('trackMenu',t.title+' のメニュー','more'):''}</div>`
  }).join('')
}
function results(){
  const keys=visibleIds()
  $('#results').innerHTML=keys.length?rows(keys):'<p class="none">一致する曲が見つかりません。</p>'
  $('[data-act="all"]',main).disabled=!keys.length
  paintPlayback()
}
function render(){
  $$('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.act===view?'page':'false'))
  const p=active()
  const library=view==='library'
  const blank=library?!tracks.length:!lists.length
  main.classList.toggle('vacant',blank)
  if (blank) main.innerHTML=empty(view)
  else if(!library && !p){
    main.innerHTML=`<div class="collection">
      <div class="title"><h1>プレイリスト</h1>${pill('newList','新規作成')}</div>
      <div class="grid">${lists.map(l=>`<button class="album" data-id="${esc(l.id)}" data-act="openList">
      ${listCover(l)}<span class="words"><b>${esc(l.name)}</b><small>${l.trackIds.length}曲</small></span></button>`).join('')}</div>
    </div>`
  } else {
    const keys=ids()
    const duration=keys.reduce((s,id)=>s+byId.get(id).duration,0)
    main.innerHTML=`<div class="collection">
      ${p?`<button class="breadcrumb" data-act="playlists">${icon('back')}プレイリスト</button>`:''}
      <div class="title"><div class="truncate"><h1>${p?esc(p.name):'すべての曲'}</h1>
        <small>${keys.length}曲${duration?' ・ '+(duration<60?Math.round(duration)+'秒':Math.floor(duration/60)+'分'):''}</small></div>
        ${p?btn('listMenu','プレイリストのメニュー','more'):''}
        ${keys.length?pill(p?'selectTracks':'import','曲を追加'):''}</div>
      ${keys.length?`<div class="filters">
        ${pill('all','再生','play','secondary')}
        <label class="search">${icon('search')}<input type="search" id="search" value="${esc(query)}" placeholder="曲名・アーティスト" aria-label="曲名またはアーティスト名で検索"></label>
        ${p?'':btn('sort','並べ替え')}</div><div id="results"></div>`:empty('detail')}
    </div>`
    if (keys.length) results()
  }
  paintPlayback()
}
function position(){
  const d=Number.isFinite(audio.duration)&&player.src?audio.duration:(now()?.duration||0)
  const t=player.src?Math.min(d,audio.currentTime||0):0
  $$('.progress').forEach(el=>{
    const seek=$('.seek',el)
    if (seek.matches(':active')) return
    seek.disabled=!d||!player.src
    seek.max=d||1
    seek.value=t
    seek.style.setProperty('--pos',(d?t/d*100:0)+'%')
    seek.setAttribute('aria-valuetext',time(t)+' / '+time(d))
    $('.elapsed',el).textContent=time(t)
    $('.length',el).textContent=time(d)
  })
}
function paintPlayback(){
  const t=now(), first=shownTrack()
  document.body.classList.toggle('started',!!t)
  document.body.classList.toggle('playing',player.playing)
  if (lastTrack!==first || !first || !$('#mini').firstChild) {
    $('#mini').innerHTML=cover(first)+(first?info(first)+icon('down'):'<span class="idle">曲が選択されていません</span>')
    lastTrack=first
  }
  if (sheet.open && sheet.dataset.mode==='expanded') {
    if (!first) return close()
    if ($('#largeArt').dataset.id!==first.id) {
      $('#largeArt').innerHTML=cover(first)
      $('#largeArt').dataset.id=first.id
      $('#largeName').innerHTML=info(first)
    }
  }
  $$('.track').forEach(row=>row.classList.toggle('current',row.dataset.id===t?.id))
  $$('[data-act="toggle"]').forEach(b=>{
    b.innerHTML=icon(player.playing?'pause':'play')
    b.title=player.playing?'一時停止':'再生'
    b.setAttribute('aria-label',b.title)
  })
  for (const a of ['next','prev','queue','expand']) $$('[data-act="'+a+'"]').forEach(b=>b.disabled=!first)
  for (const a of ['shuffle','repeat']) $$('[data-act="'+a+'"]').forEach(b=>{
    b.setAttribute('aria-pressed',String(a==='shuffle'?player.shuffle:player.repeat!=='off'))
    b.classList.toggle('once',a==='repeat'&&player.repeat==='one')
    b.title=a==='shuffle'?'シャッフル'+(player.shuffle?'オン':'オフ'):repeatLabel()
    b.setAttribute('aria-label',b.title)
  })
  position()
}
function start(id) {
  if(!tracks.length) return choose()
  const inList=active()?.trackIds.length
  const keys=pendingKeys()
  return player.play(keys,id,inList?activeId:'library')
}
function modal(title,body,mode='',handler=null,remove=null){
  resetModal()
  sheet.dataset.mode=mode
  dialogAction=handler
  cleanup=remove
  sheet.innerHTML=`<div class="sheet-head"><h2 id="dialogTitle">${esc(title)}</h2>${btn('close','閉じる',mode==='expanded'?'down':'close')}</div>
    <div class="sheet-body">${body}</div>`
  if(!sheet.open) sheet.showModal()
  sheet.scrollTop=0
}
function resetModal(){
  if (notice.parentElement===sheet) document.body.append(notice)
  cleanup?.()
  cleanup=null
  dialogAction=null
}
function close(){
  if(!sheet.open) return
  resetModal()
  sheet.close()
  sheet.replaceChildren()
  sheet.dataset.mode=''
}
function expand(){
  if(!tracks.length) return
  modal('再生プレーヤー',`<div id="largeArt"></div><div class="now-text"><div id="largeName"></div>${btn('nowMenu','曲のメニュー','more')}</div>
    ${progress()}${controls()}<button class="queue-link" data-act="queue">${icon('queue')}再生キュー</button>`,'expanded')
  paintPlayback()
}
function queue(){
  const keys=player.currentId?player.queue:pendingKeys()
  const context=player.currentId?player.context:active()?.trackIds.length?activeId:'library'
  modal('再生キュー',`<p class="minor">${esc(lists.find(p=>p.id===context)?.name||'ライブラリ')} ・ ${keys.length}曲</p>${rows(keys,'inQueue')}`,'queue',(act,id)=>{
    if(act==='inQueue'){
      if (player.currentId===id) player.toggle()
      else if(player.currentId) player.jumpTo(id)
      else player.play(keys,id,context)
      close()
    }
  })
  paintPlayback()
}
function choose(dest=null){
  close()
  choosingFor=dest
  files.value=''
  files.click()
}
function install(){
  modal('ホーム画面に追加',`<div class="explain">
    <p>Safariの共有ボタン ${icon('upload')} から「ホーム画面に追加」を選びます。「Webアプリとして開く」があればオンにしてください。</p>
    <p>追加後、ホーム画面のMUJKをオンラインで開き、「オフライン対応」と表示されたら曲を追加します。</p>
    <p>Safariとホーム画面版の曲は別々に保存されます。</p>
    ${pill('close','閉じる','')}</div>`)
}
function settings() {
  const size=tracks.reduce((sum,t)=>sum+(t.size||0)+(t.art?.size||0),0)
  modal('設定と使い方',`<div class="explain">
    <div class="stat">${icon('disc')}<b>この端末の曲</b><span>${tracks.length}曲 ・ ${bytes(size)}</span></div>
    <div class="stat">${icon('cloud')}<b>アプリの状態</b><span id="swInfo">${cacheState}</span></div>
    ${!local&&!['オフライン対応','準備中'].includes(cacheState)?pill('retry','準備をやり直す','','secondary'):''}
    <h3>オフラインで使う</h3>
    <p>${local?'PC用の単体ファイルです。iPhoneでは設置ガイドに従い、HTTPSのURLをSafariで開いてください。':'初回はオンラインで開き、「オフライン対応」と表示されるまで待ちます。ホーム画面版を使う場合は、そちらで曲を取り込んでください。'}</p>
    ${!homeApp?menuItem('install','ホーム画面への追加方法','upload'):''}
    <h3>曲を追加・編集する</h3><p>MP3を複数選択できます。保存した曲の「…」から曲名や画像を変更したり、プレイリストに追加したりできます。</p>
    <h3>バックグラウンド再生</h3><p>再生を始めてから画面をロックしてください。iOSの動作状況によって、次の曲への切り替えや再生が止まることがあります。アプリを終了すると再生も止まります。</p>
    <h3>曲と画像はこの端末に保存</h3><p>サーバーへの送信や同期はありません。空き容量の不足やアプリ・サイトデータの削除で消える場合があります。元のファイルは残してください。</p></div>`)
}

function editTrack(t,save,back=close,create=false){
  let art=t.art, previewURL, imageBusy=false
  const release=()=>{ if(previewURL) URL.revokeObjectURL(previewURL) }
  modal(create?'曲を追加':'曲の情報を編集',`<div class="editor">
    <div class="edit-cover"><div id="preview"></div><div>
      <input type="file" accept="image/*" hidden id="picture">
      ${pill('art','画像を選択','image','secondary')}
      <button data-act="removeArt" class="plain">画像を外す</button></div></div>
    <label>曲名<input type="text" id="song" maxlength="240" value="${esc(t.title)}" placeholder="曲名を入力" required></label>
    <label>アーティスト名<input type="text" id="artist" maxlength="240" value="${esc(t.artist)}" placeholder="アーティスト名を入力"></label>
    ${create?`<p class="private">${icon('lock')}曲と画像はこの端末だけに保存されます。</p>`:''}
    ${actions('保存')}</div>`,'editor',async act=>{
    if(act==='art') { $('#picture').value=''; $('#picture').click() }
    if(act==='removeArt'&&!imageBusy) {art=null; preview()}
    if(act==='close') back()
    if(act==='save'&&!imageBusy) {
      const title=$('#song').value.trim()
      if(!title) { $('#song').focus(); return toast('曲名を入力してください。') }
      await save({...t,art,title,artist:$('#artist').value.trim()})
    }
  },release)
  function preview(){
    release()
    previewURL=art?URL.createObjectURL(art):''
    $('#preview').innerHTML=cover({...t,art:null,id:'preview'},previewURL)
    $('[data-act="removeArt"]').hidden=!art
  }
  preview()
  const input=$('#picture')
  input.onchange=async()=>{
    if(!input.files.length) return
    imageBusy=true
    const buttons=$$('button:not([data-act="close"])',sheet)
    buttons.forEach(b=>b.disabled=true)
    try {
      art=await thumbnail(input.files[0])
      if(input.isConnected) preview()
    } catch(err){ if(input.isConnected) report(err) }
    finally { imageBusy=false; buttons.forEach(b=>b.disabled=false) }
  }
}
async function importFiles(source,dest){
  if(!source.length||busy) return
  busy=true
  const entries=[], failed=[]
  modal('MP3を読み込み中',`<p class="minor" id="count"></p><progress max="${source.length}" value="0"></progress>`,'busy')
  try {
    for(const file of source) {
      $('#count').textContent=(entries.length+failed.length+1)+' / '+source.length+'　'+file.name
      try { entries.push({file,track:await prepareFile(file)}) }
      catch(err){failed.push({name:file.name,reason:err.message})}
      $('progress',sheet).value=entries.length+failed.length
    }
  } finally { busy=false }
  const issue=()=>failed.length?`<div class="warning">${failed.length}件を読み込めませんでした。${failed.slice(0,3).map(f=>`<div>${esc(f.name)}　${esc(f.reason)}</div>`).join('')}</div>`:''
  if(!entries.length) return modal('MP3を確認してください',issue()+pill('close','閉じる',''))
  async function save(){
    navigator.storage?.persist?.().catch(()=>{})
    const button=$('[data-act="save"]',sheet)
    button.disabled=true
    const saved=[]
    let error
    const base=Date.now()
    for (const [i,entry] of entries.entries()) {
      button.textContent=`保存中 ${i+1}/${entries.length}`
      entry.track.addedAt=base-i
      try {
        await db.addTrack(entry.track,entry.file)
        saved.push(entry.track.id)
      } catch (err) {error=err; break}
    }
    if(saved.length && dest) {
      const p=lists.find(l=>l.id===dest)
      if(p) {
        try {await db.putPlaylist({...p,trackIds:[...p.trackIds,...saved]})}
        catch { error=new Error('ライブラリに保存しました。プレイリストには改めて追加してください。') }
      }
    }
    if(saved.length) {
      close()
      await load()
      if(player.context===dest&&dest) player.reconcile(active()?.trackIds)
      else if(player.context==='library') player.reconcile(idsForLibrary())
      else player.reconcile()
      go(dest?'playlists':'library',dest)
      if(error) return toast(error.name==='QuotaExceededError'?`${saved.length}曲を保存しました。残りは空き容量が不足しています。`:`${saved.length}曲を保存しました。${error.message}`,6200)
      toast(`${saved.length}曲を保存しました`)
    } else {
      button.disabled=false
      button.textContent='保存'
      throw error
    }
  }
  if(source.length===1) return editTrack(entries[0].track,t=>{entries[0].track=t;return save()},close,true)
  function review(){
    const urls=entries.map(e=>e.track.art?URL.createObjectURL(e.track.art):'')
    modal('曲を追加',`<p class="minor">曲をタップすると情報を編集できます。</p>${issue()}
      <div class="picker">${entries.map(({track:t},i)=>`<button data-act="batchEdit" data-id="${i}" class="info">${cover(t,urls[i])}${info(t)}${icon('edit')}</button>`).join('')}</div>${actions(entries.length+'曲を保存')}`,'batch',async(act,id)=>{
        if(act==='batchEdit') editTrack(entries[id].track,t=>{entries[id].track=t;review()},review)
        if(act==='save') await save()
      },()=>urls.filter(Boolean).forEach(u=>URL.revokeObjectURL(u)))
  }
  review()
}
function idsForLibrary(){
  const ordered=[...tracks]
  if(sort!=='new') ordered.sort((a,b)=>a[sort].localeCompare(b[sort],'ja',{numeric:true}))
  return ordered.map(t=>t.id)
}
function confirmRemove(title,text,action,fn){
  modal(title,`<p class="minor">${esc(text)}</p><div class="bottom">${pill('close','キャンセル','','secondary')}${pill('remove',action,'','danger')}</div>`,'confirm',act=>{if(act==='remove') return fn()})
}
function trackMenu(t,fromList){
  if (!t) return
  modal(t.title,menuItem('edit','曲の情報を編集','edit')+menuItem('addTo','プレイリストに追加','playlist')+
    (fromList?menuItem('detach','このプレイリストから外す','minus'):'')+menuItem('delete','ライブラリから削除','trash','red'),'menu',act=>{
    if(act==='edit') editTrack(t,async next=>{
      await db.updateTrack(next)
      await load()
      close()
      player.reconcile()
      render()
      toast('曲の情報を更新しました')
    })
    if(act==='addTo') addTo(t)
    if(act==='detach') confirmRemove('プレイリストから外す',`「${t.title}」はライブラリに残ります。`,'外す',async()=>{
      await changeList({...active(),trackIds:active().trackIds.filter(id=>id!==t.id)})
      toast('プレイリストから外しました')
    })
    if(act==='delete') confirmRemove('曲を削除しますか？',`「${t.title}」をライブラリとすべてのプレイリストから削除します。「ファイル」の元のMP3は残ります。`,'削除',async()=>{
      await db.deleteTrack(t.id)
      await load()
      close()
      player.reconcile()
      render()
      toast('曲を削除しました')
    })
  })
}
async function changeList(next){
  await db.putPlaylist(next)
  lists=await db.listPlaylists()
  close()
  if(player.context===next.id) player.reconcile(next.trackIds)
  render()
}
function addTo(t){
  modal('プレイリストに追加',menuItem('createFor','新規作成','plus','accent')+
    lists.map(p=>`<button data-act="addOne" data-id="${esc(p.id)}" class="info pick" ${p.trackIds.includes(t.id)?'disabled':''}>${listCover(p)}<span class="words"><b>${esc(p.name)}</b><small>${p.trackIds.length}曲</small></span>${icon(p.trackIds.includes(t.id)?'check':'plus')}</button>`).join(''),'menu',async(act,id)=>{
    if(act==='createFor') nameList(null,t)
    if(act==='addOne'){
      const p=lists.find(p=>p.id===id)
      await changeList({...p,trackIds:[...p.trackIds,t.id]})
      toast('プレイリストに追加しました')
    }
  })
}
function nameList(p=null,t=null){
  modal(p?'プレイリスト名を変更':'プレイリストを新規作成',`<div class="editor">
    <label>プレイリスト名<input type="text" id="name" maxlength="80" placeholder="名前を入力" value="${esc(p?.name||'')}" required></label>
    ${actions(p?'保存':'作成')}</div>`,'name',async act=>{
    if(act!=='save') return
    const name=$('#name').value.trim()
    if(!name) {$('#name').focus(); return toast('プレイリスト名を入力してください。')}
    const next=p?{...p,name}:{name,id:uid(),createdAt:Date.now(),trackIds:t?[t.id]:[]}
    await changeList(next)
    if(!p&&!t){
      go('playlists',next.id)
      selectTracks()
    } else toast(t?'新しいプレイリストに追加しました':'名前を変更しました')
  })
  $('#name').focus()
}
function selectTracks(){
  const p=active()
  const items=tracks.filter(t=>!p.trackIds.includes(t.id))
  const chosen=new Set()
  const body=items.length?`<div class="picker">${items.map(t=>`<button data-act="pick" class="info pick" aria-pressed="false" data-id="${esc(t.id)}">${cover(t)}${info(t)}<span class="tick">${icon('check')}</span></button>`).join('')}</div>${actions('追加')}`:`<p class="minor">${tracks.length?'保存した曲はすべて追加済みです。':'ライブラリに曲がありません。MP3を取り込むと、このプレイリストにも追加されます。'}</p>${pill('direct','MP3を取り込む','upload')}`
  modal('曲を追加',body,'select',async(act,id,b)=>{
    if(act==='direct') return choose(p.id)
    if(act==='pick'){
      if(chosen.has(id)) chosen.delete(id)
      else chosen.add(id)
      b.setAttribute('aria-pressed',String(chosen.has(id)))
      $('[data-act="save"]').disabled=!chosen.size
      $('[data-act="save"]').textContent=chosen.size?chosen.size+'曲を追加':'追加'
    }
    if(act==='save'&&chosen.size){
      await changeList({...p,trackIds:[...p.trackIds,...chosen]})
      toast(chosen.size+'曲を追加しました')
    }
  })
  if(items.length) $('[data-act="save"]').disabled=true
}
function listMenu(){
  const p=active()
  modal(p.name,menuItem('rename','名前を変更','edit')+menuItem('direct','MP3を取り込む','upload')+menuItem('delete','プレイリストを削除','trash','red'),'menu',act=>{
    if(act==='rename') nameList(p)
    if(act==='direct') choose(p.id)
    if(act==='delete') confirmRemove('プレイリストを削除しますか？',`「${p.name}」を削除します。曲はライブラリに残ります。`,'削除',async()=>{
      await db.deletePlaylist(p.id)
      if(player.context===p.id) player.stop()
      lists=await db.listPlaylists()
      go('playlists')
    })
  })
}
function sorting(){
  modal('並べ替え',Object.entries({new:'追加が新しい順',title:'曲名順',artist:'アーティスト名順'}).map(([key,label])=>
    menuItem('order',label,key===sort?'check':'',key===sort?'accent':'',`data-id="${key}"`)).join(''),'sort',(act,id)=>{
    if(act!=='order') return
    sort=id
    close()
    render()
    if(player.context==='library') player.reconcile(idsForLibrary())
  })
}

function volume(value){
  audio.volume=value
  audio.muted=!value
  $('#volume').value=value
  $('#volume').style.setProperty('--pos',value*100+'%')
  const b=$('[data-act="volume"]')
  b.innerHTML=icon(value?'volume':'mute')
  b.title=value?'消音':'消音を解除'
  b.setAttribute('aria-label',b.title)
}
function handle(act,id,b){
  switch(act){
    case 'close':
      if(sheet.dataset.mode==='editor') return dialogAction(act,id,b)
      return close()
    case 'library': case 'playlists': return go(act)
    case 'settings': case 'offline': return settings()
    case 'retry': close(); offline(); return
    case 'install': return install()
    case 'import': return choose()
    case 'play':
      if(player.currentId===id&&player.context===(activeId||'library')) player.toggle()
      else start(id)
      return
    case 'toggle':
      if(now()) player.toggle()
      else start()
      return
    case 'all':
      player.play(visibleIds(),undefined,activeId||'library')
      return
    case 'prev': case 'next':
      if(now()) player[act]()
      else {
        const k=pendingKeys()
        start(act==='prev'?k.at(-1):k[1]||k[0])
      }
      return
    case 'shuffle':
      player.toggleShuffle()
      toast(player.shuffle?'シャッフル オン':'シャッフル オフ')
      return
    case 'repeat':
      player.cycleRepeat()
      toast(repeatLabel())
      return
    case 'expand': return expand()
    case 'queue': return queue()
    case 'volume':
      if(audio.volume) { lastVolume=audio.volume; volume(0) }
      else volume(lastVolume)
      return
    case 'nowMenu': return trackMenu(shownTrack(),false)
    case 'trackMenu': return trackMenu(byId.get(id),!!active())
    case 'listMenu': return listMenu()
    case 'newList': return nameList()
    case 'openList': return go('playlists',id)
    case 'selectTracks': return selectTracks()
    case 'sort': return sorting()
    default: return dialogAction?.(act,id,b)
  }
}
document.addEventListener('click',async event=>{
  if(busy) return
  const b=event.target.closest('button[data-act]')
  if(!b||b.disabled) return
  try {
    const result=handle(b.dataset.act,b.closest('[data-id]')?.dataset.id,b)
    if(result?.then) {
      busy=true
      await result
      busy=false
    }
  } catch(err) {busy=false;report(err)}
})
sheet.addEventListener('cancel',event=>{
  event.preventDefault()
  if(!busy) $('[data-act="close"]',sheet)?.click()
})
sheet.addEventListener('click',event=>{
  if(event.target!==sheet || busy) return
  const r=sheet.getBoundingClientRect()
  if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) $('[data-act="close"]',sheet)?.click()
})
document.addEventListener('input',({target:el})=>{
  if(el.id==='search') {query=el.value;results()}
  if(el.id==='volume') volume(+el.value)
  if(el.matches('.seek')){
    el.style.setProperty('--pos',el.value/el.max*100+'%')
    $('.elapsed',el.parentNode).textContent=time(+el.value)
    player.seek(+el.value)
  }
})
document.addEventListener('keydown',event=>{
  if(event.isComposing) return
  if(event.key==='Enter'&&event.target.id==='name') $('[data-act="save"]')?.click()
  if(event.key===' '&&event.target===document.body&&tracks.length&&!sheet.open) {
    event.preventDefault()
    handle('toggle')
  }
})
files.onchange=()=>importFiles(Array.from(files.files),choosingFor).catch(report)
for(const name of ['timeupdate','durationchange','loadedmetadata','seeked']) audio.addEventListener(name,position)
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) paintPlayback() })
window.addEventListener('online',()=>{if(cacheState==='準備未完了') offline()})
document.addEventListener('dragover',event=>{if(event.dataTransfer.types.includes('Files')) event.preventDefault()})
document.addEventListener('drop',event=>{
  if(!event.dataTransfer.types.includes('Files')) return
  event.preventDefault()
  if(!busy&&!sheet.open) importFiles(Array.from(event.dataTransfer.files),activeId).catch(report)
})
async function boot(){
  offline()
  if(!isIOS) volume(1)
  try {await load(); render()}
  catch(err){
    console.error(err)
    main.innerHTML=`<div class="empty"><h1>保存領域を開けません</h1><p>通常のブラウザで開き、サイトデータの保存を許可してください。</p>${pill('retryDB','再試行','')}</div>`
    $('[data-act="retryDB"]').onclick=boot
  }
}
boot()
