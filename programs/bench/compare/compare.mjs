// Draws the same maps with blood-map, MapLibre GL JS and MapLibre Native, and says how long each takes.
//
//   node compare.mjs --bench PATH --maps DIR [--maps DIR] [--only NAME,NAME] [--cpus 1,4] [--runs 5] [--frames 30] [--gpu WEB] [--out DIR]
//
// With `--gpu`, the folder of the built web package, blood-map and GL JS draw on the GPU as well, in Chrome.
// What is measured and why it is done this way is in docs/benchmarks.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { differ } from './differ.mjs'

const { values: o } = parseArgs({
  options: {
    bench: { type: 'string' },
    maps: { type: 'string', multiple: true, default: [] },
    only: { type: 'string', default: '' },
    cpus: { type: 'string', default: '' },
    runs: { type: 'string', default: '5' },
    frames: { type: 'string', default: '30' },
    gpu: { type: 'string', default: '' },
    out: { type: 'string', default: 'results' },
  },
})
const runs = +o.runs
const here = import.meta.dirname
const linux = process.platform === 'linux'
// Held to the first CPUs of the machine, children included. Only Linux can do that.
const widths = linux && o.cpus ? o.cpus.split(',').map(Number) : [os.availableParallelism()]
const only = o.only ? o.only.split(',') : null
const maps = o.maps.flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.json') && !f.startsWith('sprite') && (!only || only.includes(path.basename(f, '.json')))).sort().map((f) => path.join(d, f)))
fs.mkdirSync(o.out, { recursive: true })

const hasNative = linux && fs.existsSync(path.join(here, 'node_modules/@maplibre/maplibre-gl-native'))
const engines = {
  'blood-map': (map, png, n) => [o.bench, ['--style', map, '--frames', o.frames, '--out', png], { BLOOD_THREADS: String(n) }],
  'GL JS, no GPU': (map, png) => ['node', [path.join(here, 'gljs.mjs'), map, o.frames, png, 'swiftshader']],
  ...(o.gpu && { 'blood-map, GPU': (map, png) => ['node', [path.join(here, 'web.mjs'), map, o.frames, png, o.gpu]], 'GL JS, GPU': (map, png) => ['node', [path.join(here, 'gljs.mjs'), map, o.frames, png, 'gpu']] }),
  ...(hasNative && { 'Native, no GPU': (map, png) => ['xvfb-run', ['-a', 'node', path.join(here, 'native.mjs'), map, o.frames, png], { LIBGL_ALWAYS_SOFTWARE: '1' }] }),
}

// The same order every time, and a different one in every round.
let seed = 20270101
const roll = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
const shuffled = (list) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
const middle = (list) => { const a = [...list].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2 }
const nameOf = (map) => path.basename(map, '.json')

const plan = maps.flatMap((map) => widths.flatMap((cpus) => Object.keys(engines).map((engine) => ({ map, cpus, engine }))))
const raw = []
for (let round = 0; round < runs; round++) {
  for (const { map, cpus, engine } of shuffled(plan)) {
    const png = path.join(o.out, `${nameOf(map)}.${engine.replace(/\W+/g, '-')}.png`)
    let [cmd, args, env] = engines[engine](map, png, cpus)
    if (linux && o.cpus) [cmd, args] = ['taskset', ['-c', `0-${cpus - 1}`, cmd, ...args]]
    const text = execFileSync(cmd, args, { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'inherit'] })
    const got = JSON.parse(text.trim().split('\n').pop())
    // A frame that lacks something is quicker than it should be.
    const wrong = (got.missing ?? 0) + (got.notes ?? 0) + (got.errors?.length ?? 0)
    if (wrong) throw new Error(`${engine}, ${nameOf(map)}: incomplete: ${JSON.stringify({ missing: got.missing, notes: got.notes, errors: got.errors?.slice(0, 3) })}`)
    raw.push({ ...got, map: nameOf(map), cpus, engine, round })
    console.error(`${round + 1}/${runs} ${nameOf(map)} ${cpus} CPU ${engine}: ${middle(got.frames).toFixed(1)} ms`)
  }
}

const machine = { cpu: os.cpus()[0].model, cpus: os.availableParallelism(), memory: `${Math.round(os.totalmem() / 2 ** 30)} GB`, system: `${os.type()} ${os.release()} ${os.arch()}`, gpu: linux ? (fs.existsSync('/dev/dri') && fs.readdirSync('/dev/dri').some((f) => f.startsWith('render')) ? 'there is one' : 'none that can draw (no /dev/dri/render*)') : 'there is one' }
fs.writeFileSync(path.join(o.out, 'results.json'), JSON.stringify({ machine, at: new Date().toISOString(), runs, frames: +o.frames, raw }, null, 1))

// Every run gives one number, its median frame. Of those: the middle one, and the lowest and highest.
const of = (map, cpus, engine, pick = (r) => middle(r.frames)) => raw.filter((r) => r.map === map && r.cpus === cpus && r.engine === engine).map(pick)
const ms = (x) => (x < 100 ? x.toFixed(1) : Math.round(x).toLocaleString('en'))
const cell = (v) => `${ms(middle(v))} (${ms(Math.min(...v))}–${ms(Math.max(...v))})`
const names = Object.keys(engines), others = names.slice(1)
const out = []
out.push(`${machine.cpu}, ${machine.cpus} CPUs, ${machine.memory}, ${machine.system}. GPU: ${machine.gpu}.`, '')
for (const e of others) { const g = raw.find((r) => r.engine === e && r.gl)?.gl; if (g) out.push(`- ${e}: ${g}`) }
out.push('', `Milliseconds per frame, 2400x1600 pixels: the middle of ${runs} runs (lowest–highest), each the median of ${o.frames} frames.`)
for (const cpus of widths) {
  out.push('', `### ${cpus} CPU${cpus > 1 ? 's' : ''}`, '', `| map | ${names.join(' | ')} | ${others.map((e) => `÷ ${e}`).join(' | ')} |`, `|---|${'--:|'.repeat(names.length + others.length)}`)
  for (const map of maps.map(nameOf)) {
    const mine = middle(of(map, cpus, names[0]))
    out.push(`| ${map} | ${names.map((e) => cell(of(map, cpus, e))).join(' | ')} | ${others.map((e) => `${(middle(of(map, cpus, e)) / mine).toFixed(1)}x`).join(' | ')} |`)
  }
}
// A frame that waits for something else says little about drawing.
const uneven = raw.filter((r) => [...r.frames].sort((x, y) => x - y)[Math.floor(r.frames.length * 0.9)] > middle(r.frames) * 1.5)
out.push('', uneven.length ? `Uneven, with a tenth of the frames over one and a half times the median: ${uneven.map((r) => `${r.map}, ${r.cpus} CPUs, ${r.engine}, round ${r.round + 1}`).join('; ')}.` : `Every one of the ${raw.length} runs was even: nine of ten frames took less than one and a half times the median.`)
out.push('', '### First picture', '', `Milliseconds from reading the style to the first finished picture, with ${widths.at(-1)} CPUs; starting the program or browser is left out.`, '', `| map | ${names.join(' | ')} |`, `|---|${'--:|'.repeat(names.length)}`)
for (const map of maps.map(nameOf)) out.push(`| ${map} | ${names.map((e) => cell(of(map, widths.at(-1), e, (r) => r.first))).join(' | ')} |`)
out.push('', '### Is it the same picture?', '', 'Pixels whose colour is not found at or next to the same place in the picture of blood-map.', '', `| map | ${others.join(' | ')} |`, `|---|${'--:|'.repeat(others.length)}`)
const shot = (map, e) => path.join(o.out, `${map}.${e.replace(/\W+/g, '-')}.png`)
for (const map of maps.map(nameOf)) out.push(`| ${map} | ${others.map((e) => `${(differ(shot(map, names[0]), shot(map, e)) * 100).toFixed(2)}%`).join(' | ')} |`)
fs.writeFileSync(path.join(o.out, 'results.md'), out.join('\n') + '\n')
console.log(out.join('\n'))
