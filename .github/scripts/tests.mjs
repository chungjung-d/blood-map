// Takes what `bloodmap.conform` lists with `--limit -1` and writes it to site/tests.json, which the start page shows: the share
// of pixels that are off, in percent, for every test. With `card` these are of pictures that the programs for graphics cards
// drew, which come after the others.
import fs from 'node:fs'

const file = new URL('../../site/tests.json', import.meta.url)
const card = process.argv[2] === 'card'
const was = new Map(JSON.parse(fs.readFileSync(file, 'utf8')).tests.map(([name, ...off]) => [name, off]))
const tests = []
for (const line of fs.readFileSync(0, 'utf8').split('\n')) {
  const [, off, name] = line.match(/^([\d.]+)%  (\S.*)$/) ?? []
  if (!name) continue
  const [mine = 100, its = 100] = was.get(name) ?? []
  tests.push(card ? [name, mine, +off] : [name, +off, its])
}
if (tests.length < 1000) throw new Error(`only ${tests.length} tests: was that all of them, with --limit -1?`)
fs.writeFileSync(file, JSON.stringify({ tests }) + '\n')
console.log(`${tests.length} tests, ${tests.filter(t => !t[card ? 2 : 1]).length} without a difference`)
