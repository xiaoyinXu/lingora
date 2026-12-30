import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { ask, codexServer, runCodex } from '../build/ai.js'
import { generateDaily } from '../build/daily.js'
import { askVision } from '../build/vision.js'
import { Store } from '../build/store.js'

const profile = { model: 'test', effort: 'low', fast: true }

// The SDK and app-server start the same test executable in an isolated HOME.
// No network, user config, or real Codex session is needed.
function setup(t, mode = 'normal') {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-test-server-'))
  const previous = process.env.HOME
  process.env.HOME = dir
  const bin = join(dir, '.local', 'bin')
  mkdirSync(bin, { recursive: true })
  const fake = join(bin, 'codex')
  writeFileSync(
    fake,
    `#!/usr/bin/env node
const fs = require('node:fs')
const log = value => fs.appendFileSync(process.env.HOME+'/calls', JSON.stringify({...value,pid:process.pid})+'\\n')
const send = value => console.log(JSON.stringify(value))
const mode = ${JSON.stringify(mode)}
if(process.argv[2]==='exec'){
  process.stdin.resume()
  log({method:'exec'})
  send({type:'item.completed',item:{type:'agent_message',text:'SDK'}})
  if(mode !== 'truncated') send({type:'turn.completed',usage:{}})
  if(mode==='incompatible'){
    // Wait for the consumer to acknowledge the answer before we exit.
    const timer = setInterval(()=>{
      if(fs.existsSync(process.env.HOME+'/ack')){clearInterval(timer);log({method:'exit'})}
    },10)
    setTimeout(()=>{process.exit(1)},3000).unref()
  }
} else {
  let count=0
  require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
    const {id,method,params} = JSON.parse(line)
    log({method,params})
    if(!id)return
    const result = result=>send({id,result})
    if(method==='thread/start') return result({
      model:params.model, modelProvider:'openai', serviceTier:params.serviceTier,
      reasoningEffort:params.config.model_reasoning_effort,
      sandbox:{type:'readOnly',networkAccess:false},approvalPolicy:'never',
      thread:{ephemeral:mode==='normal',id:'t'+(++count)}
    })
    if(method!=='turn/start')return result({})
    const {threadId}=params
    const input = JSON.parse(params.input[0].text.split('\\n').at(-1)).input
    if(input==='disconnect')process.exit(1)
    const notify=(method,data)=>send({method,params:{threadId,...data}})
    const turn={id:'turn'+threadId}
    result({turn})
    notify('turn/started',{turn})
    const item=(text,phase)=>notify('item/completed',{item:{type:'agentMessage',text,phase}})
    const image=params.input[1]
    if(image && !fs.existsSync(image.path))process.exit(2)
    if(params.outputSchema){
      const obj=image?{source:'Hello',answer:'你好',target:'zh'}:{sentence:'Live well.',translation:'好好生活。'}
      item(JSON.stringify(obj),'final_answer')
    } else if(input!=='empty')item('translated '+input,'final_answer')
    item('not the answer','commentary')
    setTimeout(()=>notify('turn/completed',{turn:{...turn,status:input==='fail'?'failed':'completed'}}), input==='slow'?100:0)
  })
}
`,
    { mode: 0o700 },
  )
  codexServer.start()
  const calls = () =>
    !existsSync(join(dir, 'calls'))
      ? []
      : readFileSync(join(dir, 'calls'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
  t.after(() => {
    codexServer.stop()
    process.env.HOME = previous
    rmSync(dir, { recursive: true, force: true })
  })
  return { calls, dir, ask: (input, p = profile) => ask('zh', input, [], p), provider: ask }
}

test('reuse a process, isolate overlapping threads, preserve Fast Mode and stay alive across idle and resume', async (t) => {
  const { ask, calls } = setup(t)
  await codexServer.resume()
  assert.deepEqual(
    calls().map((x) => x.method),
    ['initialize', 'initialized', 'thread/loaded/list'],
  )
  assert.deepEqual(await Promise.all([ask('slow'), ask('other', { ...profile, fast: false })]), [
    'translated slow',
    'translated other',
  ])
  for (
    let i = 0;
    i < 60 && calls().filter((c) => c.method === 'thread/unsubscribe').length !== 2;
    i++
  )
    await sleep(10)
  assert.equal(calls().filter((c) => c.method === 'initialize').length, 1)
  const starts = calls().filter((c) => c.method === 'thread/start')
  assert.deepEqual(
    starts.map((c) => c.params.serviceTier),
    ['priority', null],
  )
  assert.ok(
    starts.every(
      (c) =>
        c.params.ephemeral &&
        c.params.sandbox === 'read-only' &&
        c.params.approvalPolicy === 'never',
    ),
  )
  const ids = (method) =>
    calls()
      .filter((c) => c.method === method)
      .map((c) => c.params.threadId)
      .sort()
  assert.deepEqual(ids('turn/start'), ['t1', 't2'])
  assert.deepEqual(ids('thread/unsubscribe'), ['t1', 't2'])
  await sleep(180)
  await codexServer.resume()
  await ask('new')
  assert.equal(calls().filter((c) => c.method === 'initialize').length, 1)
})

test('incompatible server never receives source, SDK delivers completed turn before CLI exit', async (t) => {
  const { ask, calls, dir } = setup(t, 'incompatible')
  assert.equal(await ask('hello'), 'SDK')
  assert.equal(
    calls().some((c) => c.method === 'turn/start' || c.method === 'exit'),
    false,
  )
  writeFileSync(join(dir, 'ack'), '')
  for (let i = 0; i < 100 && !calls().some((c) => c.method === 'exit'); i++) await sleep(10)
  assert.ok(calls().some((c) => c.method === 'exit'))
})

test('reject truncated SDK stream even if an item was received', async (t) => {
  const { ask } = setup(t, 'truncated')
  await assert.rejects(ask('hello'))
})

test('failed, empty or disconnected turns are not retried, logged or cached', async (t) => {
  const { provider, calls } = setup(t)
  const db = new Store(':memory:', 'resources/dictionary.db', provider)
  t.after(() => db.close())
  const run = (text) => db.run({ op: 'ai', task: 'zh', text })
  for (const text of ['fail', 'fail', 'empty', 'disconnect']) await assert.rejects(run(text))
  assert.equal(db.state().events.length, 0)
  assert.equal(calls().filter((c) => c.method === 'exec').length, 0)
  assert.equal(calls().filter((c) => c.method === 'turn/start').length, 4)
  for (let i = 0; i < 150 && calls().filter((c) => c.method === 'initialize').length < 2; i++)
    await sleep(20)
  const pids = calls()
    .filter((c) => c.method === 'initialize')
    .map((c) => c.pid)
  assert.equal(new Set(pids).size, 2)
  assert.equal((await run('recovered')).answer, 'translated recovered')
  assert.equal((await run('recovered')).cached, true)
  assert.equal(calls().filter((c) => c.method === 'turn/start').length, 5)
})

test('daily, images, study and chat share a process and release their temporary files', async (t) => {
  const { calls, provider } = setup(t)
  const jpeg = Uint8Array.from([255, 216, 255, 217])
  const controller = new AbortController()
  const [day, image, ...answers] = await Promise.all([
    generateDaily('2026-12-30', [], profile, controller.signal, 'sentence'),
    askVision({ op: 'vision', scope: 'translate', jpeg }, profile),
    ...['chat', 'summary', 'explain', 'discuss', 'grammar'].map((task) =>
      provider(task, task, [], profile),
    ),
  ])
  assert.equal(JSON.parse(day).sentence, 'Live well.')
  assert.equal(image.answer, '你好')
  assert.deepEqual(
    answers,
    ['chat', 'summary', 'explain', 'discuss', 'grammar'].map((t) => 'translated ' + t),
  )
  const turns = calls().filter((c) => c.method === 'turn/start')
  assert.equal(turns.length, 7)
  assert.equal(new Set(turns.map((c) => c.pid)).size, 1)
  assert.equal(new Set(turns.map((c) => c.params.threadId)).size, 7)
  const photo = turns.find((c) => c.params.input[1]).params
  assert.equal(photo.input[1].type, 'localImage')
  assert.equal(existsSync(photo.input[1].path), false)
  assert.deepEqual(photo.outputSchema.required, ['source', 'target', 'answer'])
  assert.ok(turns.some((c) => c.params.outputSchema?.required.includes('sentence')))
})

test('cancellation interrupts only its own turn, and shutdown does not respawn', async (t) => {
  const { calls, ask } = setup(t)
  const cancel = new AbortController()
  const result = runCodex(JSON.stringify({ input: 'slow' }), profile, { cancel: cancel.signal })
  const check = assert.rejects(result)
  for (let i = 0; i < 150 && !calls().some((c) => c.method === 'turn/start'); i++) await sleep(10)
  await sleep(15)
  cancel.abort()
  await check
  assert.equal(await ask('ok'), 'translated ok')
  assert.deepEqual(
    calls()
      .filter((c) => c.method === 'turn/interrupt')
      .map((c) => c.params.threadId),
    ['t1'],
  )
  codexServer.stop()
  await codexServer.resume()
  await assert.rejects(ask('after quit'))
  assert.equal(calls().filter((c) => c.method === 'initialize').length, 1)
})
