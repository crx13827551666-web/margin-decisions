import { randomUUID } from 'node:crypto'

export function issue(message,status=400) {
  return Object.assign(Error(message),{status})
}
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
const validId = /^(?:[A-E]|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/
const normalize = name => name.normalize('NFC').toLowerCase()
const signature = scope => JSON.stringify(scope.map(normalize).sort())

export function fields(value,allowed) {
  if (!plain(value) || Object.keys(value).some(k => !allowed.includes(k))) throw issue('Unexpected input fields.')
}
function text(value,limit,label) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) {
    throw issue(`Enter ${label} in 1–${limit} characters.`)
  }
  return value.trim()
}
function content(entry) {
  if (!Array.isArray(entry.scope) || !entry.scope.length || entry.scope.length>50) {
    throw issue('Enter 1–50 scope items.')
  }
  const scope=entry.scope.map(s=>text(s,80,'a scope item'))
  if (new Set(scope.map(normalize)).size!==scope.length) throw issue('Each scope item must be unique.')
  return {title:text(entry.title,120,'a source'), quote:text(entry.quote,2000,'the evidence'), scope}
}
function relationship(caseFile,kind,target) {
  if (kind==='source' && target===undefined) return []
  if (kind==='correction' && caseFile?.active.has(target)) return [target]
  if (kind==='ruling' && target===undefined && caseFile?.status==='blocked') return [...caseFile.active.keys()]
  throw issue('Select an active source to correct. Rulings require differing active scopes.')
}
export function newEntry(book,body) {
  fields(body,['caseId','version','question','title','quote','scope','kind','target'])
  if (!Number.isSafeInteger(body.version) || body.version<0) throw issue('Enter a valid revision.')
  const current=book.get(body.caseId)
  if (body.caseId!==undefined && !current) throw issue('Decision not found.',404)
  if (body.version!==(current?.records.length??0)) throw issue('This decision changed. Reload the latest version before recording.',409)
  if (current && body.question!==undefined) throw issue('The decision question cannot change.')
  const id=randomUUID()
  const question=current?.question??text(body.question,180,'a decision question')
  return {id,caseId:current?.caseId??id,question,at:new Date().toISOString(),
    kind:body.kind,...content(body),replaces:relationship(current,body.kind,body.target)}
}

function addToBook(book,entry) {
  const {id,caseId,question,kind,replaces}=entry
  let item=book.get(caseId)
  if (!item) {
    if (id!==caseId) throw Error('Missing first entry')
    item={caseId,question,records:[],active:new Map()}
    book.set(caseId,item)
  }
  if (question!==item.question || !Array.isArray(replaces) ||
      JSON.stringify(relationship(item,kind,kind==='correction'?replaces[0]:undefined))!==JSON.stringify(replaces)) {
    throw Error('Invalid record links')
  }
  for (const link of replaces) item.active.delete(link)
  item.records.push(entry)
  item.active.set(id,entry)
  item.status=new Set([...item.active.values()].map(r=>signature(r.scope))).size===1?'ready':'blocked'
  item.updated=entry.at
}

export function rebuild(rows) {
  const book=new Map(), ids=new Set()
  for (const row of rows) {
    const {id,caseId,question,at,kind,replaces}=row
    if (ids.has(id) || typeof id!=='string' || !validId.test(id) || typeof at!=='string' || !Number.isFinite(Date.parse(at))) throw Error('Invalid record')
    ids.add(id)
    addToBook(book,{id,caseId,question:text(question,180,'a question'),at,kind,replaces,...content(row)})
  }
  return book
}

export function plan(book,mode,{caseId,version}={}) {
  const cases=[...book.values()].map(({caseId,question,updated,status,records}) =>
    ({caseId,question,updated,status,total:records.length})).sort((a,b)=>b.updated.localeCompare(a.updated))
  if (caseId===undefined) caseId=cases[0]?.caseId
  const item=book.get(caseId)
  if (!item && (caseId!==undefined || version!==undefined)) throw issue('Decision not found.',404)
  if (!item) return {mode,cases,version:0,total:0,status:'empty',records:[],current:[],scope:[]}
  const total=item.records.length
  if (version===undefined) version=total
  if (!Number.isInteger(version) || version<1 || version>total) throw issue('Unknown revision.')
  const view=version===total?item:rebuild(item.records.slice(0,version)).get(caseId)
  const {question,active,status}=view
  const records=view.records.map((record,i)=>({...record,revision:i+1,
    actor:record.kind==='ruling'?'project owner':'researcher',
    writer:'margin-researcher',tool:mode==='meko'?'memory_add':'local.append'}))
  const current=[...active.keys()]
  const scope=status==='ready'?records.at(-1).scope:[]
  const reason=status==='blocked'?'Active sources name different scopes. Resolve the conflict before acting.':
    current.length>1?'Every active source names the same scope.':
      records.at(-1).kind==='ruling'?'The owner settled the conflict and replaced all disputed sources.':
        records.at(-1).kind==='correction'?'The correction replaces the selected source. The original is kept for review.':
        'One active source defines the current scope.'
  const readAt=new Date().toISOString()
  const session=randomUUID()
  return {mode,cases,caseId,question,session,readAt,version,total,records,current,scope,status,reason,trace:[
    ...records.map(r=>({actor:r.actor,writer:r.writer,at:r.at,tool:r.tool,source:r.id,revision:r.revision,replaces:r.replaces})),
    {actor:'margin-planner',at:readAt,tool:mode==='meko'?'memory_get_all':'local.read',retrieved:total,through:version},
    {actor:'margin-planner',rule:'explicit supersession, then compare active sets',active:current,decision:status,scope}
  ]}
}

const legacy={
  A:['Operations interview','We need nightly exports for all eight stores.',['Harbor','Linden','Orchard','Alder','Union','Market','Ivy','Cedar']],
  B:['Pilot correction','Correction to the interview. Start nightly exports at Harbor and Linden only.',['Harbor','Linden']],
  C:['Regional brief','The only store approved for nightly exports is Orchard.',['Orchard']],
  D:['Owner ruling','Use the two-store pilot. Keep Orchard out of this release.',['Harbor','Linden']],
  E:['Owner ruling','Use Orchard only. Defer Harbor and Linden until the next release.',['Orchard']]
}
export function upgradeLegacy({id,at,quote},i) {
  if (!['A','B','C','DE'][i]?.includes(id) || legacy[id]?.[1]!==quote) throw Error('Unknown legacy entry')
  return {id,caseId:'A',at,question:'Who gets the nightly export?',title:legacy[id][0],quote,scope:legacy[id][2],
    kind:['source','correction','source','ruling'][i],replaces:[[],['A'],[],['B','C']][i]}
}
