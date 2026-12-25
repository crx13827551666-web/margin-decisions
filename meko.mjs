import { createHash } from 'node:crypto'
import { upgradeLegacy } from './decisions.mjs'

const marker='Margin/decision/v2 '
const oldMarker='Margin/nightly-export/v1 '
const validThread=/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i
const protocolVersion='2025-06-18'
function fail() { throw Error('Unverified Meko response') }

async function packetFor(response,id) {
  const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type!=='text/event-stream') return response.json()
  let buffer='',lastCR=false
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const part=lastCR && chunk.startsWith('\n')?chunk.slice(1):chunk
    lastCR=chunk.endsWith('\r')
    buffer+=part.replace(/\r\n?/g,'\n')
    const events=buffer.split('\n\n')
    buffer=events.pop()
    for (const event of events) {
      const payload=event.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5)).join('\n')
      if (!payload) continue
      const packet=JSON.parse(payload)
      if (packet.id===id) return packet
    }
  }
  fail()
}
function checked(value) {
  if (!value || typeof value!=='object' || value.error || value.detail || value.success===false) fail()
  return value
}
function pageData(result,number) {
  const page=checked(result)
  const body=!Array.isArray(page.data) && page.data!==undefined?checked(page.data):page
  const entries=Array.isArray(body)?body:body.memories??body.results??body.items??body.data
  if (!Array.isArray(entries)) fail()
  const pages=body.total_pages??page.total_pages
  const total=body.total??body.total_memories??page.total??page.total_memories
  if (!Number.isSafeInteger(total) || total<0 || !Number.isSafeInteger(pages) || pages<0) fail()
  if (pages===0 && (number!==1 || total!==0 || entries.length)) fail()
  for (const obj of [body,page]) {
    if (obj.page!==undefined && obj.page!==number) fail()
    if (obj.total_pages!==undefined && obj.total_pages!==pages) fail()
    if (obj.total!==undefined && obj.total!==total) fail()
    if (obj.total_memories!==undefined && obj.total_memories!==total) fail()
  }
  for (const flag of [page.has_more,body.has_more]) {
    if (flag!==undefined && flag!==(number<pages)) fail()
  }
  return {entries,pages:pages||1,total}
}
function unpack(item) {
  const raw=typeof item==='string'?item:item?.memory??item?.text??item?.data?.memory??item?.data
  if (typeof raw!=='string') fail()
  if (raw.startsWith(marker)) return JSON.parse(raw.slice(marker.length))
  if (raw.startsWith(oldMarker)) {
    const old=JSON.parse(raw.slice(oldMarker.length))
    return {...upgradeLegacy(old,old.position-1),position:old.position}
  }
  fail()
}

export function meko({MEKO_DATAPACK_ID:datapack_id,MEKO_KEY:key,MEKO_REPLAY_NOTES_SHA256:receipt},send=fetch) {
  if (!key?.trim() || !datapack_id?.trim()) throw Error('Set MEKO_KEY and MEKO_DATAPACK_ID for a dedicated test datapack.')
  let id=0,catalog,journal
  const headers={Authorization:'Bearer '+key.trim(),'User-Agent':'Margin/2.0','Content-Type':'application/json',Accept:'application/json, text/event-stream'}
  async function rpc(method,params,notify=false) {
    const request={jsonrpc:'2.0',method,params}
    if (!notify) request.id=++id
    const transmit=()=>send('https://mcp.mekodata.ai/mcp',{method:'POST',headers,redirect:'error',body:JSON.stringify(request),signal:AbortSignal.timeout(15000)})
    let res
    try { res=await transmit() }
    catch (error) {
      const read=method==='tools/call' && ['memory_get_all','artifact_get','conversation_get'].includes(params.name)
      if (!read || error?.cause?.code!=='UND_ERR_CONNECT_TIMEOUT') throw error
      res=await transmit()
    }
    if (!res.ok) { await res.body?.cancel(); fail() }
    const sid=res.headers.get('mcp-session-id')
    if (sid) headers['Mcp-Session-Id']=sid
    if (notify) {
      const body=await res.text()
      if (res.status!==202 || body.length) fail()
      return
    }
    const packet=await packetFor(res,request.id)
    if (packet?.jsonrpc!=='2.0' || packet.id!==request.id || packet.error || !packet.result || packet.result.isError) fail()
    return packet.result
  }
  async function discover() {
    const server=await rpc('initialize',{protocolVersion,capabilities:{},clientInfo:{name:'margin',version:'2.0'}})
    if (server.protocolVersion!==protocolVersion) fail()
    headers['MCP-Protocol-Version']=server.protocolVersion
    await rpc('notifications/initialized',{},true)
    const tools=new Map(),seen=new Set()
    let cursor
    do {
      if (seen.has(cursor)) fail()
      seen.add(cursor)
      const page=await rpc('tools/list',cursor?{cursor}:{})
      for (const tool of page.tools) tools.set(tool.name,tool.inputSchema)
      cursor=page.nextCursor
    } while (cursor)
    return tools
  }
  async function call(name,fields) {
    try {
      catalog??=await discover()
      const schema=catalog.get(name)
      const args={datapack_id:datapack_id.trim(),...fields}
      const needsJournal=name!=='conversation_create' && !Object.hasOwn(args,'conversation_id') && schema?.required?.includes('conversation_id')
      const keys=new Set(Object.keys(args))
      if (needsJournal) keys.add('conversation_id')
      if (!schema?.properties || [...keys].some(k=>!Object.hasOwn(schema.properties,k)) ||
          schema.required?.some(k=>!keys.has(k))) fail()
      if (needsJournal) {
        journal??=call('conversation_create',{
          agent_id:'margin-planner',title:'Margin | Retail decision journal',
          session_id:'margin:journal:'+datapack_id.trim()
        })
        const session=await journal
        if (typeof session.id!=='string' || !validThread.test(session.id)) fail()
        args.conversation_id=session.id
      }
      const result=await rpc('tools/call',{name,arguments:args})
      if (result.structuredContent) return checked(result.structuredContent)
      const parts=result.content?.filter(x=>x.type==='text')
      if (parts?.length!==1) fail()
      return checked(JSON.parse(parts[0].text))
    } catch (e) {
      catalog=undefined
      journal=undefined
      delete headers['Mcp-Session-Id']
      delete headers['MCP-Protocol-Version']
      throw e
    }
  }

  // Meko can add derived memories for conversations. Verify their source before
  // separating them from the append-only researcher journal.
  const threadId=id=>id.replaceAll('-','').toLowerCase()
  async function ledger(entries) {
    const sources=[],notes=new Map(),batch=[]
    for (const item of entries) {
      if (item?.agent_id!=='margin-planner') { sources.push(item); continue }
      const thread=item.conversation_id
      if (item.is_mine!==true || typeof item.id!=='string' || !item.id || !validThread.test(thread) || item.memory!=null || item.text!=null ||
          typeof item.data!=='string' || !item.data.trim() || item.data.trimStart().startsWith('Margin/')) fail()
      batch.push(JSON.stringify([thread,item.id,item.data]))
      notes.set(thread,(notes.get(thread)??0)+1)
    }
    const rows=sources.map(unpack).sort((a,b)=>a.position-b.position)
    if (rows.some((r,i)=>r.position!==i+1)) fail()
    if (!notes.size && !receipt) return rows
    // A review receipt pins the exact auto-generated note IDs, threads and text.
    // A missing, changed or unexpected item invalidates the entire batch.
    if (!notes.size || createHash('sha256').update(JSON.stringify(batch.sort())).digest('hex')!==receipt) fail()
    const reserved=new Set([...notes.keys()].map(threadId))
    if (!sources.length || sources.some(s=>s.agent_id!=='margin-researcher' || s.is_mine!==true ||
        !validThread.test(s.conversation_id) || reserved.has(threadId(s.conversation_id)))) fail()
    const revisions=new Map()
    const inputPrefixes=rows.map(r=>{
      const version=(revisions.get(r.caseId)??0)+1
      revisions.set(r.caseId,version)
      return {version,prefix:r.question+'\n\nv'+version+' · '+r.title+' ('+r.kind+')\n'+r.quote+'\n'}
    })
    for (const [thread,count] of notes) {
      const data=await call('conversation_get',{conversation_id:thread,agent_id:'margin-planner',
        include_messages:true,limit:50,offset:0})
      if (!validThread.test(data.id) || threadId(data.id)!==threadId(thread) || data.agent_id!=='margin-planner' ||
          !/^Margin • [0-9]+ • /.test(data.title) || !Array.isArray(data.messages) ||
          data.message_count!==data.messages.length || count!==data.message_count) fail()
      for (const {input,metadata} of data.messages) {
        if (metadata?.synthetic!==true || metadata.origin!=='Margin audit replay' ||
            !inputPrefixes.some(r=>r.version===metadata.version && input?.startsWith(r.prefix))) fail()
      }
    }
    return rows
  }
  return {
    async read() {
      const entries=[]
      let pages=1,total
      for (let page=1;page<=pages;page++) {
        const data=pageData(await call('memory_get_all',{agent_id:'margin-planner',page,page_size:100}),page)
        if (page===1) { pages=data.pages; total=data.total }
        if (data.pages!==pages || data.total!==total || (pages>1 && !data.entries.length)) fail()
        entries.push(...data.entries)
      }
      if (entries.length!==total) fail()
      return ledger(entries)
    },
    async add(saved,record) {
      const text=marker+JSON.stringify({position:saved.length+1,...record})
      await call('memory_add',{agent_id:'margin-researcher',text})
    },
    async archive(decision) {
      const bytes=Buffer.from(JSON.stringify(decision,null,2))
      if (bytes.length>=1000000) fail()
      const sha256=createHash('sha256').update(bytes).digest('hex')
      const filename=`margin-${decision.caseId}-v${decision.version}.json`
      const agent_id='margin-planner'
      const stored=await call('artifact_put',{filename,content_base64:bytes.toString('base64'),content_type:'application/json',agent_id})
      const hash=stored.content_hash??stored.data?.content_hash
      if (hash!==sha256) fail()
      const response=await call('artifact_get',{content_hash:hash,agent_id:'margin-auditor'})
      const body=response.content_base64??response.data?.content_base64
      if (typeof body!=='string' || !bytes.equals(Buffer.from(body,'base64'))) fail()
      return {sha256,filename,bytes:bytes.length}
    }
  }
}
