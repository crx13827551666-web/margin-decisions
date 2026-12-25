// Recompute saved answers with Margin's planner. No server, model or account access.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { plan, rebuild } from '../../decisions.mjs'

const dir = new URL('./observed/', import.meta.url)
const names = (await readdir(dir)).filter(f => /^\d\d\.json$/.test(f)).sort()
const cases = await Promise.all(names.map(async f => JSON.parse(await readFile(new URL(f, dir), 'utf8'))))
assert.equal(cases.length, 12)
assert.equal(new Set(cases.map(c => c.caseId)).size, cases.length)
assert.equal(new Set(cases.map(c => c.question)).size, cases.length)

const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const num = n => String(n).padStart(2,'0')
const writes = c => c.events.filter(e => e.action === 'record' && e.code === 200)
const final = c => c.replays.at(-1).output
const keys = ['mode','caseId','question','version','records','current','status','scope','reason']
for (const [index,c] of cases.entries()) {
  assert.equal(index + 1,c.number)
  const latest = final(c)
  const book = rebuild(latest.records)
  const turns = writes(c)
  assert.equal(c.replays.length,latest.records.length)
  assert.equal(turns.length,c.replays.length)
  assert.equal(c.question,latest.question)
  assert.deepEqual([...latest.scope].sort(),[...c.expected].sort())
  assert.equal(latest.status,c.expected.length ? 'ready' : 'blocked')
  for (const [i,event] of c.replays.entries()) {
    const state = plan(book,'local',{caseId:c.caseId,version:i+1})
    assert.deepEqual(event.request,{caseId:c.caseId,version:i+1})
    assert.equal(event.action,'plan')
    assert.equal(event.code,200)
    assert.equal(event.output.total,turns.length)
    assert.equal(turns[i].request.version,i)
    assert.equal(turns[i].output.total,i+1)
    for (const field of keys) {
      assert.deepEqual(state[field],event.output[field])
      assert.deepEqual(state[field],turns[i].output[field])
    }
    for (const field of ['quote','scope','kind','title']) {
      assert.deepEqual(turns[i].request[field],state.records[i][field])
    }
    assert.deepEqual(state.trace.at(-1),event.output.trace.at(-1))
    assert.deepEqual(state.trace.at(-1),turns[i].output.trace.at(-1))
    assert.equal(event.output.trace.at(-2).through,i+1)
    assert.equal(event.output.trace.at(-2).retrieved,turns.length)
  }
}
const first = cases[0]
const [failure,restored,resolved] = first.events.slice(3)
assert.equal(failure.code,409)
assert.equal(failure.request.version,2)
assert.equal(restored.action,'plan')
assert.deepEqual(restored.output.records,first.replays[2].output.records)
assert.equal(restored.output.status,'blocked')
assert.equal(resolved.request.version,3)
assert.deepEqual(resolved.output.records.at(-1).replaces,restored.output.current)
assert.deepEqual(resolved.output.scope,['Harbor','Linden'])

const allEvents = cases.flatMap(c => [...c.events,...c.replays])
const revisions = cases.flatMap(c => c.replays)
const held = cases.filter(c => final(c).status === 'blocked')
const rulings = cases.flatMap(c => final(c).records).filter(r => r.kind === 'ruling')
const corrections = cases.flatMap(c => final(c).records).filter(r => r.kind === 'correction')
const elapsed = allEvents.map(e => e.elapsedMs).sort((a,b)=>a-b)
const p50 = (elapsed[Math.floor((elapsed.length-1)/2)] + elapsed[Math.floor(elapsed.length/2)]) / 2
const p95 = elapsed[Math.ceil(elapsed.length*0.95)-1]
const summary = `${cases.length} decisions, ${revisions.length} matching revisions, ${cases.length-held.length} ready, ${held.length} on hold. Stale write rejected, original conflict recovered and resolved.`
if (process.argv.includes('--check')) {
  console.log(summary)
  process.exit(0)
}

function ref(c,ids) {
  const byId = new Map(final(c).records.map(r => [r.id,'v'+r.revision]))
  return ids.map(id=>byId.get(id)).join(' + ')
}
function body(c) {
  const state = final(c)
  const events = writes(c)
  const pause = state.status === 'blocked'
  const answer = pause ? 'On hold' : state.scope.join(' + ')
  const status = pause ? 'hold' : 'ready'
  const turns = c.replays.map(({output},i)=>{
    const rec = output.records[i]
    const outcome = output.status==='blocked' ? 'On hold' : output.scope.join(', ')
    const extra = rec.replaces.length ? ' · Replaces '+ref(c,rec.replaces) : ' · Independent'
    const why = rec.kind==='ruling' ? 'Owner ruling' : rec.kind==='correction' ? 'Correction' : 'Source'
    return `<li><div class="v">v${i+1}</div><div class="quote">
    <b>${escape(rec.title)}</b><small>${why}${extra}</small>
    <p>“${escape(rec.quote)}”</p>
    <small>Supports ${escape(rec.scope.join(', '))}</small>
    </div><div class="step"><strong class="${output.status==='blocked'?'warning':''}">${escape(outcome)}</strong>
    <small>Active ${ref(c,output.current)}</small><small>Write ${events[i].elapsedMs.toFixed(2)} ms · Replay ${c.replays[i].elapsedMs.toFixed(2)} ms</small>
    </div></li>`
  }).join('')
  const postmortem = c.number === 1 ? `<div class="incident"><h4>What if the owner approves an outdated plan?</h4><p>A ruling based on v${failure.request.version} arrived after v3. The server refused it with HTTP ${failure.code}. Its response was “${escape(failure.output.error)}”</p><p>After a server restart, a fresh read found the same ${restored.output.records.length} records and no recommendation. The owner reviewed the conflict and recorded a new ruling against v${resolved.request.version}. It replaced ${ref(c,restored.output.current)}. Replaying v3 still shows a hold.</p></div>` : ''
  return `<details class="case ${status}" id="case${c.number}" ${c.number===1?'open':''}>
  <summary><span class="idx">${num(c.number)}</span><span class="question">${escape(c.question)}<small>${escape(c.label)} · ${state.version} revisions</small></span><span class="pill">${escape(answer)}</span></summary>
  <div class="inside"><p class="why">${escape(state.reason)} <b>Active at the end · ${ref(c,state.current)}</b></p>
  <ol>${turns}</ol>${postmortem}
  <details class="raw"><summary>Inspect the recorded requests and replies · ${num(c.number)}.json</summary><pre>${escape(JSON.stringify(c,null,2))}</pre></details>
  </div></details>`
}

const stats=[
  [cases.length,'Independent decisions'],
  [revisions.length,'Revisions replayed'],
  [cases.length-held.length,'Ready to proceed'],
  [held.length,'Still on hold']
]
const css=`
*{box-sizing:border-box}body{margin:0;background:#f6f4eb;color:#173e34;font:16px/1.5 Arial,sans-serif}
main{max-width:1000px;margin:auto;padding:24px 24px 54px}header{background:#123f36;color:#fffdf4;padding:30px 34px;border-radius:14px}
.eyebrow,.idx,.v,.raw summary,header small{font:600 12px/1.5 Menlo,Consolas,monospace;letter-spacing:.4px}
.eyebrow,header small{color:#f9d894}h1,h2{font:normal 44px/1.1 Georgia,serif;letter-spacing:-.8px;margin:17px 0}
h2{font-size:29px;margin:30px 0 12px}h4,p{margin:0}p+p{margin-top:12px}header p{max-width:685px;font-size:17px;line-height:1.55}
.stats{display:grid;grid-template-columns:repeat(4,1fr);margin-top:26px;gap:9px}.stat{border-top:1px solid #ffffff4d;padding-top:8px}
.stat b{display:block;font:normal 33px/1.3 Georgia,serif}header small{font:14px Arial,sans-serif;letter-spacing:0}
.legend,footer{color:#496356;font-size:14px}summary{cursor:pointer}summary:focus-visible{outline:3px solid #df8428}
.case{background:#fffef8;border:1px solid #d5dcd0;border-radius:11px;margin-top:10px}
.case>summary{list-style:none;display:flex;gap:15px;padding:17px 21px;align-items:center}
summary::-webkit-details-marker{display:none}.case>summary:after{content:'+';font-size:22px;font-weight:400}
.case[open]>summary:after{content:'−'}.case>summary:hover{color:#865021}
.idx{color:#476953}.question{flex:1;font-weight:600;line-height:1.35}small{display:block;font:13px/1.5 Arial,sans-serif;color:#546c60;margin-top:3px}
.pill{background:#dff0dc;color:#175240;font-size:13px;font-weight:600;padding:6px 10px;border-radius:6px}
.hold .pill{color:#833c1c;background:#f9e0bc}.inside{padding:0 21px 18px}.why{padding:14px 15px;font-size:14px;background:#eef4ed;border-radius:6px}.why b{display:block;color:#446153;font-size:13px;margin-top:4px}
ol{margin:0;padding:0}li{display:grid;grid-template-columns:32px 1.45fr 1fr;gap:14px;border-bottom:1px solid #dae0d7;padding:17px 0}
.v{align-self:start;color:#36624e;background:#e8efde;text-align:center;border-radius:5px;padding:5px 0}
.quote p{font:18px/1.4 Georgia,serif;margin:6px 0}.step{border-left:1px solid #dbe1d7;padding-left:18px}.warning{color:#a2421c}
.incident{margin-top:15px;background:#f8edd8;padding:18px;border-radius:7px;color:#593919}.incident p{font-size:14px}.incident h4{margin-bottom:6px}
.raw{padding-top:16px}.raw summary{font-size:13px;letter-spacing:0}pre{word-break:break-word;white-space:pre-wrap;font:12px/1.4 monospace;max-height:350px;overflow:auto}
footer{border-top:1px solid #bfcdbf;padding-top:18px;margin-top:30px}a{color:inherit}
@media(max-width:680px){main{padding:12px}header{padding:22px}h1{font-size:33px}.stats{grid-template-columns:1fr 1fr}.case>summary{padding:15px 13px;gap:8px;flex-wrap:wrap}.question{min-width:76%}.pill{margin-left:24px}.case>summary:after{margin-left:auto}.inside{padding:0 14px 15px}li{grid-template-columns:28px 1fr;gap:9px}.step{grid-column:2;border:0;padding:0}.quote p{font-size:17px}}
@media print{body{background:white}header{border:1px solid #275345}header,header small,.eyebrow{color:#153e35;background:white}li,.incident,.case>summary{break-inside:avoid}.raw{display:none}}
`
console.log(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Margin | Decision audit</title><style>${css}</style></head><body><main>
<header><div class="eyebrow">MARGIN &nbsp; / &nbsp; DECISION AUDIT &nbsp; / &nbsp; LOCAL SQLITE</div>
<h1>Why did Orchard miss the pilot?</h1>
<p>Operations removed Orchard from its list. A second team wanted Orchard alone. The planner paused until the owner confirmed which teams had training. The first decision shows which two claims the owner settled.</p>
<div class="stats">${stats.map(([n,s])=>`<div class="stat"><b>${n}</b><small>${s}</small></div>`).join('')}</div></header>
<h2>Follow the evidence</h2>
<p class="legend">Choose a question. Each row shows the source, its proposed list and the planner’s answer at that revision. A correction retires one named source. An independent source remains active until someone explicitly replaces it.</p>
${cases.map(body).join('')}
<h2>What needs an owner?</h2><p>${held.map(c=>`<b>${num(c.number)} · ${escape(c.label)}</b>`).join(', ')}. In each case active sources still disagree. The planner issued no recommendation.</p>
<footer><p><b>Scope.</b> ${cases.length} fictional retail decisions. Of ${revisions.length} accepted entries, ${corrections.length} were corrections and ${rulings.length} were owner rulings. A later source can reopen a settled question. See decision 11.</p>
<p><b>Method.</b> Researchers record supplied evidence. The planner compares active lists, and the owner decides conflicts. This report recomputed every stored revision with the same planner and checked the recorded outcome and replacement links. The input, outcome and replay must all agree or generation stops.</p>
<p><b>Measurement.</b> ${allEvents.length} local HTTP requests, including one rejected stale write. Median ${p50.toFixed(2)} ms and 95th percentile ${p95.toFixed(2)} ms, measured on one computer from request start through response body. These are individual run measurements. No hosted model calls, model tokens or Meko Cloud requests were used. The raw sections contain the per-decision responses with unrelated case lists omitted.</p>
<p><a href="https://github.com/crx13827551666-web/margin-decisions">Margin source and instructions</a></p></footer></main></body></html>`)
