import { createHash } from 'node:crypto'
import { upgradeLegacy } from './decisions.mjs'

const marker='Margin/decision/v2 '
const oldMarker='Margin/nightly-export/v1 '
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
  const raw=typeof item==='string'?item:item?.memory??item?.text??item?.data?.memory
  if (typeof raw!=='string') fail()
  if (raw.startsWith(marker)) return JSON.parse(raw.slice(marker.length))
  if (raw.startsWith(oldMarker)) {
    const old=JSON.parse(raw.slice(oldMarker.length))
    return {...upgradeLegacy(old,old.position-1),position:old.position}
  }
  fail()
}

export function meko({MEKO_DATAPACK_ID:datapack_id,MEKO_KEY:key},send=fetch) {
  if (!key?.trim() || !datapack_id?.trim()) throw Error('Set MEKO_KEY and MEKO_DATAPACK_ID for a dedicated test datapack.')
  let id=0,catalog
  const headers={Authorization:'Bearer '+key.trim(),'User-Agent':'Margin/2.0','Content-Type':'application/json',Accept:'application/json, text/event-stream'}
  async function rpc(method,params,notify=false) {
    const request={jsonrpc:'2.0',method,params}
    if (!notify) request.id=++id
    const res=await send('https://mcp.mekodata.ai/mcp',{method:'POST',headers,redirect:'error',body:JSON.stringify(request),signal:AbortSignal.timeout(15000)})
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
      if (!schema?.properties || Object.keys(args).some(k=>!Object.hasOwn(schema.properties,k)) ||
          schema.required?.some(k=>!Object.hasOwn(args,k))) fail()
      const result=await rpc('tools/call',{name,arguments:args})
      if (result.structuredContent) return checked(result.structuredContent)
      const parts=result.content?.filter(x=>x.type==='text')
      if (parts?.length!==1) fail()
      return checked(JSON.parse(parts[0].text))
    } catch (e) {
      catalog=undefined
      delete headers['Mcp-Session-Id']
      delete headers['MCP-Protocol-Version']
      throw e
    }
  }

  return {
    async read() {
      const rows=[]
      let pages=1,total
      for (let page=1;page<=pages;page++) {
        const data=pageData(await call('memory_get_all',{agent_id:'margin-planner',page,page_size:100}),page)
        if (page===1) { pages=data.pages; total=data.total }
        if (data.pages!==pages || data.total!==total || (pages>1 && !data.entries.length)) fail()
        rows.push(...data.entries.map(unpack))
      }
      rows.sort((a,b)=>a.position-b.position)
      if (rows.length!==total || rows.some((r,i)=>r.position!==i+1)) fail()
      return rows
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
