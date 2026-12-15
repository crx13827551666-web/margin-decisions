import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { readFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { meko } from './meko.mjs'
import { issue,fields,rebuild,newEntry,plan,upgradeLegacy } from './decisions.mjs'

async function openStore(dir) {
  const {DatabaseSync}=await import('node:sqlite')
  process.umask(0o077)
  await mkdir(dir,{recursive:true,mode:0o700})
  const db=new DatabaseSync(join(dir,'margin.sqlite'),{timeout:3000})
  db.exec('CREATE TABLE IF NOT EXISTS ledger (seq INTEGER PRIMARY KEY, entry TEXT NOT NULL)')
  const insert=db.prepare('INSERT INTO ledger (seq, entry) VALUES (?,?)')
  const list=db.prepare('SELECT seq, entry FROM ledger ORDER BY seq')
  if (!db.prepare('SELECT seq FROM ledger LIMIT 1').get()) {
    const legacy=await readFile(join(dir,'memory.json'),'utf8').catch(e=>{
      if (e.code!=='ENOENT') throw e
    })
    if (legacy!==undefined) {
      const rows=JSON.parse(legacy).map(upgradeLegacy)
      rebuild(rows)
      db.exec('BEGIN IMMEDIATE')
      try {
        rows.forEach((row,i)=>insert.run(i+1,JSON.stringify(row)))
        db.exec('COMMIT')
      } catch (err) { db.exec('ROLLBACK'); throw err }
    }
  }
  return {
    read() {
      return list.all().map(({seq,entry},i)=>{
        if (seq!==i+1) throw Error('Missing entry')
        return JSON.parse(entry)
      })
    },
    add(saved,row) {
      try { insert.run(saved.length+1,JSON.stringify(row)) }
      catch (e) {
        if (e.errcode===1555) throw issue('The ledger changed. Read the latest version and retry.',409)
        throw e
      }
    }
  }
}
const mode=process.env.MEMORY_MODE??'local'
if (!['local','meko'].includes(mode)) throw Error('Unknown MEMORY_MODE')
const dir=process.env.DATA_DIR || fileURLToPath(new URL('.store/',import.meta.url))
let memory=mode==='meko'?meko(process.env):undefined
if (mode==='meko') {
  const {DatabaseSync}=await import('node:sqlite')
  process.umask(0o077)
  const name=createHash('sha256').update(process.env.MEKO_DATAPACK_ID.trim()).digest('hex')
  const lock=new DatabaseSync(join(tmpdir(),'margin-'+name+'.sqlite'))
  try { lock.exec('BEGIN EXCLUSIVE') }
  catch (e) {
    lock.close()
    if (e.errcode===5) throw Error('Another Margin server already owns this Meko datapack. Stop that server before starting a new writer.')
    throw e
  }
  process.once('exit',()=>lock.close())
}

async function readBook() {
  try {
    if (!memory && !existsSync(join(dir,'margin.sqlite')) && !existsSync(join(dir,'memory.json'))) {
      return {saved:[],book:new Map()}
    }
    memory??=await openStore(dir)
    const saved=await memory.read()
    return {saved,book:rebuild(saved)}
  } catch {
    throw issue(mode==='meko'?'Cannot verify Meko memory. Check the dedicated datapack, key, availability and response format. No local fallback.':
      'Cannot verify this ledger. Check your storage and restore an intact backup before planning.',503)
  }
}
async function act(route,args) {
  const {saved,book}=await readBook()
  if (route==='/record') {
    const record=newEntry(book,args)
    try {
      memory??=await openStore(dir)
      try { await memory.add(saved,record) }
      catch (e) { if (mode!=='meko') throw e }
      const latest=await readBook()
      const received=latest.book.get(record.caseId)?.records[args.version]
      if (latest.saved[saved.length]?.id!==record.id || !received ||
          Object.keys(record).some(k=>JSON.stringify(received[k])!==JSON.stringify(record[k]))) {
        throw Error('Record not verified')
      }
      return plan(latest.book,mode,{caseId:record.caseId})
    } catch (e) {
      if (e.status===409) throw e
      throw issue('Could not confirm the write. Reload the latest version before you retry.',503)
    }
  }
  fields(args,['caseId','version'])
  const output=plan(book,mode,args)
  if (route==='/archive') {
    if (!output.version || !args.caseId || !args.version || mode!=='meko') throw issue('Select a Meko revision to archive.')
    try {
      const {cases,...decision}=output
      output.archive=await memory.archive(decision)
    } catch {
      throw issue('Unable to verify the archived trace in Meko. Check the datapack before retrying.',503)
    }
  }
  return output
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0]!=='application/json') throw issue('Expected JSON.',415)
  let length=0
  const chunks=[]
  for await (const chunk of req) {
    length+=chunk.length
    if (length>32768) throw issue('Input is too large.',413)
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw issue('Invalid JSON.') }
}

let queue=Promise.resolve()
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']}
const app=createServer(async (req,res)=>{
  const reply=(code,body,type='application/json')=>{
    res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
      'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'})
    res.end(type==='application/json'?JSON.stringify(body):body)
  }
  try {
    const host='127.0.0.1:'+app.address().port
    const route=req.url
    if (req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host) ||
        (route!=='/' && req.headers['sec-fetch-site'] && !['none','same-origin'].includes(req.headers['sec-fetch-site']))) {
      throw issue('Only local access is enabled.',403)
    }
    if (req.method==='GET' && Object.hasOwn(assets,route)) {
      const [file,type]=assets[route]
      return reply(200,await readFile(new URL(file,import.meta.url)),type)
    }
    let args={}
    if (req.method==='POST' && ['/record','/plan','/archive'].includes(route)) args=await readBody(req)
    else if (!(req.method==='GET' && route==='/history')) throw issue('Unknown route.',404)
    const result=queue.then(()=>act(route,args))
    queue=result.catch(()=>{})
    reply(200,await result)
  } catch (e) {
    reply(e.status||503,{error:e.status?e.message:'The ledger is unavailable. No decision issued.'})
  }
})
app.listen(Number(process.env.PORT??8660),'127.0.0.1',()=>console.log('http://127.0.0.1:'+app.address().port))
