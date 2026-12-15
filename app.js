'use strict'

const $ = id => document.getElementById(id)
const esc = text => String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const pretty = date => new Date(date).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
const chips = values => '<div class="chips">'+values.map(v=>'<span>'+esc(v)+'</span>').join('')+'</div>'
const sourceName = {source:'Source',correction:'Correction',ruling:'Owner ruling'}
const editor=$('editor')
let view,creating=false,busy=false

function toggleMenu(show) {
  $('library').classList.toggle('expanded',show)
  $('menu').setAttribute('aria-expanded',String(show))
}
function setBusy(value) {
  busy=value
  for (const element of [$('workspace'),$('library'),editor]) element.inert=value
  $('mode').textContent=value?'Checking memory…':!view?'Unavailable':view.mode==='meko'?'Meko MCP':'Local memory'
}
function showError(message) {
  const error=$(editor.open?'editError':'error')
  error.textContent=message
  error.hidden=false
}
async function request(path,body) {
  if (busy) return
  setBusy(true)
  $('error').hidden=$('editError').hidden=true
  try {
    const response=await fetch(path,body===undefined?{}:{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    })
    const data=await response.json()
    if (!response.ok) {
      showError(data.error)
      if (response.status===409 || response.status===503) {
        if ($('save')) $('save').disabled=true
        $('decision').hidden=true
        $('error').hidden=false
        $('error').textContent=data.error+' Select Refresh to read memory again.'
      }
      return
    }
    view=data
    editor.close()
    render(!data.version)
  } catch {
    const message='Connection interrupted. Refresh before trying again to avoid a duplicate entry.'
    showError(message)
    $('error').hidden=false
    $('error').textContent=message
    $('decision').hidden=true
    if ($('save')) $('save').disabled=true
  } finally { setBusy(false) }
}

function render(starting) {
  creating=starting
  toggleMenu(false)
  $('error').hidden=true
  $('welcome').hidden=!creating
  $('decision').hidden=creating
  $('new').disabled=creating
  $('count').textContent=view.cases.length
  $('crumb').textContent=creating?'Journal / New decision':'Journal / Decision record'
  $('cases').innerHTML=view.cases.map(c=>
    '<button data-case="'+esc(c.caseId)+'" aria-current="'+(!creating && c.caseId===view.caseId)+'">'+
    '<span>'+esc(c.question)+'</span><small><i class="'+c.status+'"></i>'+(c.status==='ready'?'In scope':'On hold')+' &nbsp; · &nbsp; v'+c.total+'</small></button>'
  ).join('') || '<p>Your first decision will appear here.</p>'
  if (creating) setupForm()
  else {
    $('first').replaceChildren()
    renderDecision()
  }
  window.scrollTo(0,0)
}
function renderDecision() {
  const {version,total,question,records,current,status,scope,reason,readAt,session,mode}=view
  const old=version<total
  const held=status==='blocked'
  const ref=id=>'v'+records.find(r=>r.id===id).revision
  $('revision').textContent=(old?'Past decision':'Current decision')+'   /   v'+version
  $('question').textContent=question
  $('open').hidden=old
  $('versions').innerHTML=Array.from({length:total},(_,index)=>{
    const v=index+1
    return '<option value="'+v+'" '+(v===version?'selected':'')+'>v'+v+(v===total?' · Latest':' of '+total)+'</option>'
  }).join('')
  $('prev').disabled=version===1
  $('next').disabled=!old
  $('latest').hidden=!old
  $('stamp').textContent=pretty(records.at(-1).at)
  $('active').textContent=current.length+' active / '+version
  $('records').innerHTML=[...records].reverse().map(r=>{
    const replaced=records.find(other=>other.replaces.includes(r.id))
    const state=replaced?'Replaced by v'+replaced.revision:held?'In dispute':'Active'
    return '<article class="'+(replaced?'retired':held?'blocked':'ready')+'">'+
      '<div class="row"><div class="small">v'+r.revision+' &nbsp; / &nbsp; '+sourceName[r.kind]+'</div><span class="tag">'+state+'</span></div>'+
      '<h3>'+esc(r.title)+'</h3><blockquote>'+esc(r.quote)+'</blockquote>'+chips(r.scope)+
      '<div class="row meta"><span>'+pretty(r.at)+(r.replaces.length?' · Replaces '+r.replaces.map(ref).join(', '):'')+'</span>'+
      (!replaced && !old?'<button class="link" data-correct="'+r.revision+'">Correct ↗</button>':'')+'</div></article>'
  }).join('')
  const trace=records.map(r=>'<li><b>v'+r.revision+' · '+sourceName[r.kind]+'</b><span>'+
    esc(r.title)+(r.replaces.length?' → replaced '+r.replaces.map(ref).join(', '):'')+'</span></li>').join('')
  $('result').innerHTML=
    '<section class="outcome '+(held?'hold':'')+'"><div class="row"><span class="small">Planner · v'+version+'</span><span class="dot"></span></div>'+
    '<h2>'+(held?'Decision on hold':scope.length+' in scope')+'</h2><p>'+esc(reason)+'</p>'+
    (held?'<div class="contenders">'+records.filter(r=>current.includes(r.id)).map(r=>'<div><b>v'+r.revision+'</b> '+esc(r.scope.join(', '))+'</div>').join('')+'</div>':chips(scope))+
    (held && !old?'<button id="resolve">Resolve conflict →</button>':'')+'</section>'+
    '<section class="trace"><div class="row"><h2>Decision trace</h2><span class="small">'+session.slice(0,6)+'</span></div>'+
    '<p>Read '+esc(current.map(ref).join(', '))+' from '+(mode==='meko'?'Meko':'local memory')+' · '+pretty(readAt)+'</p>'+
    '<details><summary>Inspect '+version+' source'+(version===1?'':'s')+' and planner steps</summary><ol>'+trace+
    '<li><b>Planner · '+esc(view.trace.at(-2).tool)+'</b><span>Replayed through v'+version+' of '+total+'.</span></li>'+
    '<li><b>'+(held?'Held for review':'Scope confirmed')+'</b><span>'+esc(reason)+'</span></li></ol></details>'+
    '<div class="trace-actions"><button class="ghost" id="read">New session ↻</button><button class="primary" id="export">Export trace ↓</button></div>'+
    (mode==='meko'?(view.archive?'<p class="hash">Verified in Meko · SHA-256<br>'+esc(view.archive.sha256)+'</p>':
      '<button id="archive" class="ghost">Archive &amp; verify in Meko</button><small>Stores this decision’s trace in your datapack.</small>'):'')+'</section>'
  $('resolve')?.addEventListener('click',()=>setupForm('ruling'))
  $('read').onclick=()=>load(view.version<view.total?view.version:undefined)
  $('export').onclick=download
  $('archive')?.addEventListener('click',()=>request('/archive',{caseId:view.caseId,version}))
}

function download() {
  const {cases,archive,...decision}=view
  const blob=new Blob([JSON.stringify(decision,null,2)],{type:'application/json'})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob)
  link.download='margin-'+view.caseId+'-v'+view.version+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
function setupForm(kind='source',target) {
  $('editError').hidden=true
  $('editBody').replaceChildren()
  $('first').replaceChildren()
  $(creating?'first':'editBody').append($('entry').content.cloneNode(true))
  $('createFields').hidden=!creating
  $('editFields').hidden=creating
  $('subject').required=creating
  $('cancel').hidden=creating && !view.version
  $('destination').textContent=view.mode==='meko'?'Saves to the connected Meko datapack. Only enter approved test data.':'Saved on this computer. No data is sent to a cloud service.'
  $('cancel').onclick=()=>creating?render(false):editor.close()
  $('form').onsubmit=save
  if (creating) return
  const candidates=view.records.filter(r=>view.current.includes(r.id))
  const radios=$('form').elements.kind
  radios.value=kind
  radios[2].disabled=view.status!=='blocked'
  $('target').innerHTML=candidates.map(r=>'<option value="'+esc(r.id)+'">v'+r.revision+' · '+esc(r.title)+'</option>').join('')
  if (target) $('target').value=target
  function describe() {
    const choice=radios.value
    $('hint').textContent={
      source:'An independent source keeps all previous active evidence in play.',
      correction:'This entry replaces one active source. The original stays in history.',
      ruling:'As the decision owner, settle every active claim. Choose a scope below or enter your own.'
    }[choice]
    $('targetWrap').hidden=choice!=='correction'
    $('options').innerHTML=choice==='ruling'?candidates.map(r=>'<button type="button" class="ghost" data-use="'+r.revision+'">Use v'+r.revision+' · '+esc(r.scope.join(', '))+'</button>').join(''):''
    $('quoteLabel').textContent=choice==='ruling'?'Reason for ruling':'Evidence'
    $('save').textContent={source:'Save evidence',correction:'Save correction',ruling:'Confirm ruling'}[choice]+' →'
  }
  for (const radio of radios) radio.onchange=describe
  $('options').onclick=e=>{
    if (!e.target.dataset.use) return
    $('scope').value=view.records[Number(e.target.dataset.use)-1].scope.join(', ')
  }
  describe()
  editor.showModal()
  $('title').focus()
}
function save(e) {
  e.preventDefault()
  const scope=$('scope').value.split(/[,，\n]/).map(s=>s.trim()).filter(Boolean)
  const kind=creating?'source':$('form').elements.kind.value
  const body={title:$('title').value,quote:$('quote').value,scope,kind,version:creating?0:view.version}
  if (creating) body.question=$('subject').value
  else body.caseId=view.caseId
  if (kind==='correction') body.target=$('target').value
  request('/record',body)
}
function load(version) { return request('/plan',{caseId:view.caseId,version}) }
$('menu').onclick=()=>toggleMenu(!$('library').classList.contains('expanded'))
$('new').onclick=()=>{if (view) { render(true); $('subject').focus() }}
$('reload').onclick=()=>view?.caseId?load():request('/history')
$('cases').onclick=e=>{
  const button=e.target.closest('[data-case]')
  if (button) request('/plan',{caseId:button.dataset.case})
}
$('open').onclick=()=>setupForm()
$('close').onclick=()=>editor.close()
editor.oncancel=e=>{if (busy) e.preventDefault()}
$('records').onclick=e=>{
  if (e.target.dataset.correct) setupForm('correction',view.records[Number(e.target.dataset.correct)-1].id)
}
$('versions').onchange=e=>load(Number(e.target.value))
$('prev').onclick=()=>load(view.version-1)
$('next').onclick=()=>load(view.version+1)
$('latest').onclick=()=>load()
request('/history')
