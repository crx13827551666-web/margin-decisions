import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { meko } from './meko.mjs'

const root=fileURLToPath(new URL('./',import.meta.url))
const environment={PATH:process.env.PATH,PORT:'0'}
async function stop(child) {
  if (child?.exitCode===null && child?.signalCode===null) { child.kill(); await once(child,'exit') }
}

async function service(t,legacy) {
  const dir=await mkdtemp(join(tmpdir(),'margin-'))
  let child,base
  t.after(async()=>{await stop(child);await rm(dir,{recursive:true,force:true})})
  if (legacy) await writeFile(join(dir,'memory.json'),JSON.stringify(legacy))
  async function start() {
    child=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...environment,DATA_DIR:dir},stdio:['ignore','pipe','inherit']})
    const lines=createInterface({input:child.stdout})
    base=(await Promise.race([once(lines,'line'),once(child,'exit').then(()=>[''])]))[0]
    assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
  }
  async function post(action,data={},status=200) {
    const res=await fetch(base+'/'+action,{method:'POST',headers:{'Content-Type':'application/json',origin:base},body:JSON.stringify(data)})
    const output=await res.json()
    assert.equal(res.status,status,JSON.stringify(output))
    return output
  }
  await start()
  return {post,base,restart:async()=>{await stop(child);await start()}}
}
const source={title:'Operations interview',quote:'Launch in Harbor, Linden and Orchard.',scope:['Harbor','Linden','Orchard'],kind:'source'}
const first={...source,version:0,question:'Where should we pilot?'}
test('real entries survive restart, replay a correction and resolve an independent conflict',async t=>{
  const {base,post,restart}=await service(t)
  assert.match(await (await fetch(base)).text(),/Margin/)
  assert.equal((await (await fetch(base+'/history')).json()).version,0)
  const a=await post('record',first)
  const caseId=a.caseId
  assert.equal(a.status,'ready')
  const b=await post('record',{caseId,version:1,kind:'correction',target:a.current[0],title:'Correction',quote:'Keep the two smaller sites.',scope:['Harbor','Linden']})
  await restart()
  const revised=await post('plan',{caseId})
  assert.notEqual(b.session,revised.session)
  assert.deepEqual(revised.scope,['Harbor','Linden'])
  assert.equal(revised.records[0].quote,source.quote)
  assert.deepEqual((await post('plan',{caseId,version:1})).scope,source.scope)
  const c=await post('record',{caseId,version:2,kind:'source',title:'Regional brief',quote:'Only Orchard.',scope:['Orchard']})
  assert.deepEqual(c.scope,[])
  assert.equal(c.status,'blocked')
  assert.deepEqual(c.trace.at(-1).active,[b.current[0],c.records[2].id])
  const d=await post('record',{caseId,version:3,kind:'ruling',title:'Owner',quote:'Orchard has the only permit.',scope:['Orchard']})
  assert.deepEqual(d.scope,['Orchard'])
  assert.deepEqual(d.records[3].replaces,c.current)
  assert.equal(d.trace[3].actor,'project owner')
  assert.equal(d.trace[1].tool,'local.append')
  assert.equal(d.trace.at(-2).tool,'local.read')
  assert.equal((await post('plan',{caseId,version:3})).status,'blocked')
  const e=await post('record',{caseId,version:4,...source,scope:['orchard']})
  assert.equal(e.status,'ready')
  assert.equal(e.current.length,2)
})
test('independent scopes match as sets, stale writes and cross-decision edits are rejected',async t=>{
  const {post,base}=await service(t)
  const a=await post('record',first)
  const other=await post('record',{...first,question:'谁将参与复审？',scope:['宁波','苏州'],quote:'小组复审',title:'调研'})
  assert.equal(other.cases.length,2)
  const draft={...source,caseId:a.caseId,version:1,scope:['Orchard','Harbor','LINDEN']}
  await post('record',{...draft,kind:'correction',target:other.current[0]},400)
  await post('record',{...draft,kind:'ruling'},400)
  const submit=()=>fetch(base+'/record',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)})
  const results=await Promise.all([submit(),submit()])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  await post('record',draft,409)
  const agreed=await post('plan',{caseId:a.caseId})
  assert.equal(agreed.status,'ready')
  assert.equal(agreed.current.length,2)
  assert.equal(agreed.version,2)
  assert.equal((await post('plan',{caseId:other.caseId})).version,1)
  await post('plan',{caseId:a.caseId,version:3},400)
  await post('plan',{caseId:'missing'},404)
  await post('archive',{caseId:a.caseId,version:2},400)
})
test('rejects incomplete entries, duplicate names, forged identities and cross-origin writes',async t=>{
  const {post,base}=await service(t)
  for (const bad of [{},{...first,quote:' '},{...first,scope:[]},{...first,scope:['Oak','oak']},{...first,id:'A'},null]) await post('record',bad,400)
  const denied=await fetch(base+'/record',{method:'POST',headers:{origin:'https://other.invalid','Content-Type':'application/json'},body:JSON.stringify(first)})
  assert.equal(denied.status,403)
  assert.equal((await post('plan')).status,'empty')
})
test('a saved v1 correction remains readable after appending a new source and restarting',async t=>{
  const {post,restart}=await service(t,[
    {id:'A',at:new Date().toISOString(),quote:'We need nightly exports for all eight stores.'},
    {id:'B',at:new Date().toISOString(),quote:'Correction to the interview. Start nightly exports at Harbor and Linden only.'}
  ])
  assert.deepEqual((await post('plan')).scope,['Harbor','Linden'])
  await post('record',{...source,version:2,caseId:'A'})
  await restart()
  assert.equal((await post('plan')).version,3)
})
test('explicit Meko mode cannot become a local ledger when configuration is incomplete',async()=>{
  const p=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...environment,MEMORY_MODE:'meko'}})
  let error=''
  p.stderr.on('data',b=>error+=b)
  const timeout=setTimeout(()=>p.kill(),3000)
  const [code]=await once(p,'exit')
  clearTimeout(timeout)
  assert.equal(code,1)
  assert.match(error,/MEKO_DATAPACK_ID/)
})
async function launchMeko(t,dir,redirect) {
  const env={...environment,TMPDIR:dir,TEMP:dir,TMP:dir,MEMORY_MODE:'meko',MEKO_KEY:'fake-test',MEKO_DATAPACK_ID:'dedicated-test'}
  const rewrite='const send=globalThis.fetch;globalThis.fetch=(_,options)=>send('+JSON.stringify(redirect)+',options)'
  const child=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(rewrite),'server.mjs'],{cwd:root,env})
  t.after(()=>stop(child))
  let error=''
  child.stderr.on('data',chunk=>error+=chunk)
  const lines=createInterface({input:child.stdout})
  const [base]=await Promise.race([once(lines,'line'),once(child,'exit')])
  return {base,error,child}
}
test('a dedicated Meko datapack has one local writer and a crash releases its lock',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'margin-lock-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const writer=await launchMeko(t,dir)
  assert.match(writer.base,/^http:/)
  const other=await launchMeko(t,dir)
  assert.equal(other.base,1)
  assert.match(other.error,/another Margin server/i)
  writer.child.kill('SIGKILL')
  await once(writer.child,'exit')
  const next=await launchMeko(t,dir)
  assert.match(next.base,/^http:/)
  await stop(next.child)
})
test('loopback MCP contract covers session headers, SSE, paging, archive verification and incomplete history',async t=>{
  const rows=[]
  let artifact,corrupt=false,omit=false,contradiction=false,change='',fault=''
  const inputs={
    memory_add:['text'],memory_get_all:['page','page_size'],artifact_put:['filename','content_base64','content_type'],artifact_get:['content_hash']
  }
  const tools=Object.entries(inputs).map(([name,keys])=>({name,inputSchema:{properties:Object.fromEntries([...keys,'agent_id','datapack_id'].map(key=>[key,{}]))}}))
  const server=createServer(async(req,res)=>{
    let text=''
    for await (const chunk of req) text+=chunk
    const {id,method,params}=JSON.parse(text)
    const ok=(result,sse=false)=>{
      const jsonrpc=fault==='missingJsonrpc'?undefined:fault==='oldJsonrpc'?'1.0':'2.0'
      const msg=JSON.stringify({jsonrpc,id,result})
      const nl=fault==='cr'?'\r':'\r\n'
      res.setHeader('content-type',sse?'Text/Event-Stream; charset=utf-8':'application/json')
      res.end(sse?'event: message'+nl+'data: '+msg+nl+nl:msg)
    }
    assert.equal(req.headers.authorization,'Bearer fake-test')
    if (method==='initialize') {
      res.setHeader('Mcp-Session-Id','test-session')
      return ok({protocolVersion:fault==='version'?{}:'2025-06-18'})
    }
    assert.equal(req.headers['mcp-session-id'],'test-session')
    assert.equal(req.headers['mcp-protocol-version'],'2025-06-18')
    if (method==='notifications/initialized') {
      if (fault==='notification') return res.writeHead(202).end(JSON.stringify({error:{code:-32600}}))
      if (fault==='empty200') return res.writeHead(200).end()
      if (fault==='empty204') return res.writeHead(204).end()
      return res.writeHead(202).end()
    }
    if (method==='tools/list') return ok({tools},true)
    assert.equal(method,'tools/call')
    const {name,arguments:a}=params
    assert.equal(a.datapack_id,'dedicated-test')
    if (name==='memory_add') {
      assert.equal(a.agent_id,'margin-researcher')
      const text=change==='quote'?a.text.replace(source.quote,'Different evidence.'):
        change==='scope'?a.text.replace(JSON.stringify(source.scope),'["Changed"]'):a.text
      rows.unshift({memory:text})
      return ok({structuredContent:{success:true}})
    }
    if (name==='memory_get_all') {
      assert.equal(a.agent_id,'margin-planner')
      const body={total:rows.length,total_pages:rows.length,memories:omit?[]:rows.slice(a.page-1,a.page)}
      if (fault==='missing') delete body.total
      if (fault==='inconsistent') body.data={memories:[],total:0,total_pages:0}
      if (contradiction) { delete body.total; body.has_more=true; body.total_pages=1 }
      return ok({content:[{type:'text',text:JSON.stringify(body)}]},true)
    }
    if (name==='artifact_put') {
      artifact=a.content_base64
      return ok({structuredContent:{content_hash:createHash('sha256').update(Buffer.from(artifact,'base64')).digest('hex')}})
    }
    assert.equal(name,'artifact_get')
    assert.equal(a.agent_id,'margin-auditor')
    return ok({structuredContent:{content_base64:corrupt?'dGVzdA==':artifact}})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const adapter=meko({MEKO_KEY:'fake-test',MEKO_DATAPACK_ID:'dedicated-test'},(_,params)=>fetch(url,params))
  assert.deepEqual(await adapter.read(),[])
  await adapter.add([],{id:'source-1'})
  await adapter.add(await adapter.read(),{id:'source-2'})
  assert.deepEqual((await adapter.read()).map(r=>r.id),['source-1','source-2'])
  for (fault of ['inconsistent','missing','notification','version','oldJsonrpc','missingJsonrpc','empty200','empty204']) {
    const client=meko({MEKO_KEY:'fake-test',MEKO_DATAPACK_ID:'dedicated-test'},(_,params)=>fetch(url,params))
    await assert.rejects(client.read(),/Unverified Meko response/,fault)
  }
  fault='cr'
  assert.equal((await adapter.read()).length,2)
  fault=''
  const trace={caseId:'test',version:2,trace:['Synthetic trace']}
  assert.equal((await adapter.archive(trace)).filename,'margin-test-v2.json')
  corrupt=true
  await assert.rejects(adapter.archive(trace))
  omit=true
  await assert.rejects(adapter.read())
  omit=false
  rows[0]={memory:'Not a Margin record'}
  await assert.rejects(adapter.read())
  rows.length=0
  await Promise.all([adapter.add([],{id:'a'}),adapter.add([],{id:'b'})])
  await assert.rejects(adapter.read())
  rows.length=0
  const dir=await mkdtemp(join(tmpdir(),'margin-receipt-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const live=await launchMeko(t,dir,url)
  for (change of ['quote','scope']) {
    const write=await fetch(live.base+'/record',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(first)})
    assert.equal(write.status,503)
    const received=await (await fetch(live.base+'/history')).json()
    assert.equal(received.version,1)
    assert.notDeepEqual(received.records[0][change],source[change])
    rows.length=0
  }
  await stop(live.child)
  contradiction=true
  await assert.rejects(adapter.read())
})

test('Meko only accepts the supported protocol and complete pagination metadata',async t=>{
  const empty={memories:[],total:0,total_pages:1}
  async function read(body,protocolVersion='2025-06-18',methods=[]) {
    const client=meko({MEKO_KEY:'fake-test',MEKO_DATAPACK_ID:'dedicated-test'},async (_,options)=>{
      const {id,method}=JSON.parse(options.body)
      methods.push(method)
      const ok=result=>Response.json({jsonrpc:'2.0',id,result})
      if (method==='initialize') return ok({protocolVersion})
      if (method==='notifications/initialized') return new Response(null,{status:202})
      if (method==='tools/list') return ok({tools:[{name:'memory_get_all',inputSchema:{
        properties:{agent_id:{},datapack_id:{},page:{},page_size:{}}
      }}]})
      return ok({structuredContent:body})
    })
    return client.read()
  }
  await t.test('empty first page may declare zero or one pages',async()=>{
    for (const body of [empty,{...empty,total_pages:0},{page:1,data:empty},{...empty,page:1,has_more:false}]) {
      assert.deepEqual(await read(body),[])
    }
  })
  for (const [name,body] of [
    ['wrong page',{...empty,page:2}],
    ['missing page count',{total:0,memories:[]}],
    ['contradictory page numbers',{page:1,data:{...empty,page:2}}],
    ['wrong outer page',{page:2,data:{...empty,page:1}}]
  ]) await t.test(name,async()=>{await assert.rejects(read(body),/Unverified Meko response/)})
  await t.test('unsupported protocol stops before initialization notice',async()=>{
    const methods=[]
    await assert.rejects(read(empty,'garbage',methods),/Unverified Meko response/)
    assert.deepEqual(methods,['initialize'])
  })
})

test('a conversation-aware Meko journal nests reads, writes and artifact checks under the returned ID',async()=>{
  const journal='3c11d7fd5f4346d7b7bb045f4c26bcac'
  const calls=[],memories=[]
  let content,malformed=false,extraField=false
  const send=async(_,options)=>{
    const {method,params,id}=JSON.parse(options.body)
    const ok=result=>Response.json({jsonrpc:'2.0',result,id})
    if(method==='initialize')return ok({protocolVersion:'2025-06-18'})
    if(method==='notifications/initialized')return new Response(null,{status:202})
    if(method==='tools/list'){
      const args={
        conversation_create:['session_id','title'],memory_get_all:['page','page_size'],memory_add:['text'],
        artifact_put:['content_type','filename','content_base64'],artifact_get:['content_hash']
      }
      return ok({tools:Object.entries(args).map(([name,fields])=>{
        const required=name==='conversation_create'?[]:['conversation_id']
        if (name==='memory_add' && extraField) required.push('unknown_field')
        const properties=Object.fromEntries([...fields,'datapack_id','agent_id',...required].map(k=>[k,{}]))
        return {name,inputSchema:{properties,required}}
      })})
    }
    const {name,arguments:a}=params
    calls.push(name)
    assert.equal(a.datapack_id,'audit-only')
    const result=data=>ok({content:[{type:'text',text:JSON.stringify(data)}]})
    if(name==='conversation_create'){
      assert.equal(a.session_id,'margin:journal:audit-only')
      return result({id:malformed?'':journal})
    }
    assert.equal(a.conversation_id,journal)
    if(name==='memory_get_all')return result({memories,total:memories.length,page:1,total_pages:1})
    if(name==='memory_add'){
      memories.push({data:a.text,user_name:'not saved',is_mine:true})
      return result({success:true})
    }
    if(name==='artifact_put'){
      content=a.content_base64
      return result({content_hash:createHash('sha256').update(Buffer.from(content,'base64')).digest('hex')})
    }
    assert.equal(name,'artifact_get')
    return result({content_base64:content})
  }
  const client=()=>meko({MEKO_KEY:'fake',MEKO_DATAPACK_ID:'audit-only'},send)
  const api=client()
  assert.deepEqual(await api.read(),[])
  await api.add([],{id:'synthetic'})
  await api.archive({caseId:'practice',version:4})
  assert.deepEqual(calls,['conversation_create','memory_get_all','memory_add','artifact_put','artifact_get'])
  assert.deepEqual(await client().read(),[{position:1,id:'synthetic'}])
  assert.deepEqual(calls.slice(-2),['conversation_create','memory_get_all'])
  malformed=true
  const before=calls.length
  await assert.rejects(client().add([],{id:'invalid-setup'}),/Unverified Meko response/)
  assert.deepEqual(calls.slice(before),['conversation_create'])
  malformed=false
  extraField=true
  const checkpoint=calls.length
  await assert.rejects(client().add([],{id:'unsupported-schema'}),/Unverified Meko response/)
  assert.equal(calls.length,checkpoint)
})

test('a connect timeout permits one more read but never repeats a memory write',async()=>{
  const attempts={memory_get_all:0,memory_add:0}
  let alwaysFail=false
  const send=async(_,options)=>{
    const {method,params,id}=JSON.parse(options.body)
    const ok=result=>Response.json({jsonrpc:'2.0',result,id})
    if(method==='initialize')return ok({protocolVersion:'2025-06-18'})
    if(method==='notifications/initialized')return new Response(null,{status:202})
    if(method==='tools/list')return ok({tools:Object.keys(attempts).map(name=>({
      name,inputSchema:{properties:{datapack_id:{},agent_id:{},page:{},page_size:{},text:{}}}
    }))})
    const count=++attempts[params.name]
    if (alwaysFail || count===1) throw new TypeError('fetch failed',{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}})
    return ok({structuredContent:{memories:[],total:0,total_pages:1}})
  }
  const client=meko({MEKO_KEY:'fake',MEKO_DATAPACK_ID:'recovery-only'},send)
  assert.deepEqual(await client.read(),[])
  assert.equal(attempts.memory_get_all,2)
  await assert.rejects(client.add([],{id:'once'}),/fetch failed/)
  assert.equal(attempts.memory_add,1)
  alwaysFail=true
  await assert.rejects(client.read(),/fetch failed/)
  assert.equal(attempts.memory_get_all,4)
})

test('derived conversation notes never replace the journal or mask unexpected entries',async()=>{
  const main='c214ac15-f439-4784-bb22-ea3b2ace4d45'
  const thread='d6d55610-a580-4ae1-8c0c-81d296d71568'
  const note={id:'n1',is_mine:true,agent_id:'margin-planner',conversation_id:thread,data:'Pilot stores need training.'}
  const source={is_mine:true,agent_id:'margin-researcher',conversation_id:main,
    data:'Margin/decision/v2 '+JSON.stringify({position:1,id:'one',caseId:'one',question:'Pilot?',title:'Source',kind:'source',quote:'Train first.'})}
  let entries=[note,source],origin='Margin audit replay',lookups=0
  const send=async(_,options)=>{
    const {method,params,id}=JSON.parse(options.body)
    const ok=result=>Response.json({jsonrpc:'2.0',result,id})
    if(method==='initialize')return ok({protocolVersion:'2025-06-18'})
    if(method==='notifications/initialized')return new Response(null,{status:202})
    if(method==='tools/list')return ok({tools:['memory_get_all','conversation_get'].map(name=>({
      name,inputSchema:{required:name==='conversation_get'?['conversation_id']:[],
        properties:{datapack_id:{},agent_id:{},conversation_id:{},page:{},page_size:{},include_messages:{},offset:{},limit:{}}}
    }))})
    if(params.name==='memory_get_all')return ok({structuredContent:{memories:entries,total:entries.length,total_pages:1}})
    assert.equal(params.name,'conversation_get')
    assert.equal(params.arguments.conversation_id,thread)
    lookups++
    return ok({structuredContent:{id:thread.replaceAll('-',''),agent_id:'margin-planner',title:'Margin • 01 • Pilot',
      message_count:1,messages:[{metadata:{origin,synthetic:true,version:1},input:'Pilot?\n\nv1 · Source (source)\nTrain first.\nProposed scope — Harbor',output:'Ready'}]}})
  }
  const snapshot=values=>createHash('sha256').update(JSON.stringify(values.map(t=>
    JSON.stringify([t.conversation_id,t.id,t.data])).sort())).digest('hex')
  const client=(digest=snapshot([note]))=>meko({MEKO_KEY:'fake',MEKO_DATAPACK_ID:'audit-only',
    MEKO_REPLAY_NOTES_SHA256:digest},send)
  const service=client()
  assert.deepEqual((await service.read()).map(r=>r.id),['one'])
  assert.equal((await service.read()).length,1)
  assert.equal(lookups,2)
  await assert.rejects(client('').read())
  const sameThread={...note,conversation_id:main.replaceAll('-','')}
  entries=[sameThread,source]
  await assert.rejects(client(snapshot([sameThread])).read(),/Unverified Meko response/)
  entries=[note,source]
  origin='unrelated'
  await assert.rejects(service.read(),/Unverified Meko response/)
  origin='Margin audit replay'
  for(const malformed of [[note],[source,{...note,data:'Different note'}],[source,{...note,is_mine:false}],[source,{...note,agent_id:'other'}],
    [source,{...note,conversation_id:main}],[source,{...note,data:'Margin/decision/bad'}],
    [source,note,note],[source,{...note,memory:'invalid'}]]){
    entries=malformed
    await assert.rejects(service.read())
  }
})
