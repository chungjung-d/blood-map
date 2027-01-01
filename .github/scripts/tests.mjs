// Takes what `bloodmap.conform` lists with `--limit -1` and writes site/tests.json, which the start page shows: the share of
// pixels that are off, in percent, for every test.
import fs from 'node:fs'

const tests = []
for (const line of fs.readFileSync(0, 'utf8').split('\n')) {
  const [, off, name] = line.match(/^([\d.]+)%  (\S.*)$/) ?? []
  if (name) tests.push([name, +off])
}
if (tests.length < 1000) throw new Error(`only ${tests.length} tests: was that all of them, with --limit -1?`)
fs.writeFileSync(new URL('../../site/tests.json', import.meta.url), JSON.stringify({ tests }) + '\n')
console.log(`${tests.length} tests, ${tests.filter(([, off]) => !off).length} without a difference`)
