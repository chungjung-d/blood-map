// Takes what `bloodmap.conform` lists with `--limit -1` and holds it against site/tests.json. Ends with an error when a test
// is further from its picture than it is there. What is nearer only needs the file made anew, by tests.mjs. With `card` the
// pictures are those that the programs for graphics cards drew.
import fs from 'node:fs'

const was = new Map(JSON.parse(fs.readFileSync(new URL('../../site/tests.json', import.meta.url), 'utf8')).tests.map(([name, mine, card]) => [name, process.argv[2] === 'card' ? card : mine]))
// Here letters come from the fonts of the system, which are not the same everywhere.
const OWN = /^(icon-text-fit\/image-in-text$|is-supported-script\/|regressions\/mapbox-gl-native#11729$|text-local-)/
const text = fs.readFileSync(0, 'utf8')
const [worse, better] = [[], []]
let count = 0
for (const line of text.split('\n')) {
  const [, off, name] = line.match(/^([\d.]+)%  (\S.*)$/) ?? []
  if (!name) continue
  count += 1
  const before = was.get(name)
  // Another system rounds the last digits differently: a few pixels are no change.
  const by = before === undefined ? 0 : +off - before
  was.delete(name)
  if (Math.abs(by) > 0.02 && !OWN.test(name)) (by > 0 ? worse : better).push(`${name}: ${before}% → ${+off}%`)
}
const list = (title, names) => names.length ? `\n${title}:\n${names.map(n => `- ${n}`).join('\n')}\n` : ''
console.log(text.trim().split('\n').slice(-5).join('\n'))
console.log(list('Further from the reference than before', worse) + list('Nearer than before', better) + list('Not drawn any more', [...was.keys()]))
if (worse.length || was.size || !count) process.exit(1)
