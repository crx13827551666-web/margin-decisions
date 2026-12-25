import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import sample from './inventory.json' with { type:'json' }

const dir=await mkdtemp(join(tmpdir(),'margin-pilot-'))
const child=spawn(process.execPath,['server.mjs'],{
  cwd:new URL('.',import.meta.url),
  env:{MEMORY_MODE:'local',DATA_DIR:dir,PORT:'0'},
  stdio:['ignore','pipe','inherit']
})
const ended=once(child,'exit')
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill())

try {
  const [base]=await Promise.race([once(createInterface({input:child.stdout}),'line'),ended])
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
  async function post(route,data) {
    const response=await fetch(base+route,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
      redirect:'error',signal:AbortSignal.timeout(5000)
    })
    const result=await response.json()
    assert.equal(response.status,200,result.error)
    assert.equal(result.mode,'local')
    return result
  }
  let state=await post('/plan',{})
  assert.equal(state.status,'empty')
  for (const [version,step] of sample.steps.entries()) {
    const context=version?{caseId:state.caseId}:{question:sample.question}
    if (step.kind==='correction') context.target=state.current[0]
    state=await post('/record',{...step,...context,version})
    console.log('v'+state.version,state.status,state.scope.join(', '))
  }
  const hold=await post('/plan',{caseId:state.caseId,version:3})
  assert.equal(hold.status,'blocked')
  assert.deepEqual(hold.scope,[])
  assert.deepEqual(state.records[3].replaces,hold.current)
  assert.deepEqual(state.scope,['Harbor','Linden'])
  if (process.argv.includes('--check')) {
    console.log('Verified the local hold, ruling and replay.')
  } else {
    console.log('Open',base+'/','and select v3 in Replay. Choose Back to latest for the ruling.')
    console.log('Temporary example only. Press Control+C to stop and discard this session.')
    await ended
  }
} finally {
  if (child.exitCode===null && child.signalCode===null) child.kill()
  await ended
  await rm(dir,{recursive:true,force:true})
}
