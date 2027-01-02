// Looks at every file of the repository for what nobody would see while reading a change, and for what would run where it
// should not. Needs Node and git, and nothing else.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

const wrong = []
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0').filter(f => f && existsSync(f))

// Writes from right to left, takes no room, or is for tags: text that is read differently than it is run, or not seen at all.
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe00-\ufe0f\ufeff]|[\u{e0000}-\u{e0fff}]/u
const EMOJI = /\p{Extended_Pictographic}\ufe0f?(\u200d\p{Extended_Pictographic}\ufe0f?)*/gu // where two of them belong
// Linux, Windows, macOS in its three ways, WebAssembly, archives of objects, Java classes, and zip, which jars are too.
const PROGRAMS = ['7f454c46', '4d5a', 'cffaedfe', 'cefaedfe', 'cafebabe', '0061736d', '213c617263683e', '504b0304']
const PICTURES = /\.(png|jpe?g|webp|ico|gif|woff2)$/
// Each by what is in it, so that no other goes by its name.
const FILMS = {
  'site/intro.mp4': 'a628249162dbbb4b9ced55cfdb980124e30e0c575b1917d87fec4839c8fb6b49',
  'programs/embed/pond.mp4': '817a2b9df2cf85f9cce835fbcf19a99e58ab3435df19cdf577d66545667c2e6d',
}

for (const file of files) {
  const bytes = readFileSync(file)
  const head = bytes.subarray(0, 8).toString('hex')
  if (PROGRAMS.some(p => head.startsWith(p))) wrong.push(`${file}: a compiled program or an archive`)
  if (bytes.includes(0)) {
    if (!PICTURES.test(file) && FILMS[file] !== createHash('sha256').update(bytes).digest('hex')) wrong.push(`${file}: neither text nor a picture`)
    continue
  }
  bytes.toString('utf8').split('\n').forEach((line, i) => {
    const c = line.replace(/\r$/, '').replace(EMOJI, '').match(HIDDEN)?.[0]
    if (c) wrong.push(`${file}:${i + 1}: a character that is not seen, U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
  })
}

// Workflows run what is named by its commit, which nobody can change afterwards, and never with more rights for a stranger.
for (const file of files.filter(f => /^\.github\/.*\.ya?ml$/.test(f))) {
  const text = readFileSync(file, 'utf8')
  text.split('\n').forEach((line, i) => {
    for (const [, uses] of line.matchAll(/(?:^|[\s{,-])["']?uses["']?\s*:\s*["']?([^"'\s#,}]+)/g)) if (!uses.startsWith('./') && !/^actions\/[\w./-]+@[0-9a-f]{40}$/.test(uses)) wrong.push(`${file}:${i + 1}: ${uses} is not an action of GitHub named by its commit`)
    if (/^[^#]*\b(pull_request_target|workflow_run)\b/.test(line)) wrong.push(`${file}:${i + 1}: gives the changes of others the rights of this repository`)
  })
  if (file.startsWith('.github/workflows/') && !/^permissions:\n  contents: read$/m.test(text)) wrong.push(`${file}: does not begin with \`permissions: contents: read\``)
}

// Packages come from npm as their lock says, and none of ours runs anything when it is installed.
for (const file of files.filter(f => /(^|\/)package(-lock)?\.json$/.test(f))) {
  const { scripts = {}, packages = {}, dependencies = {}, optionalDependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(file, 'utf8'))
  if (file.endsWith('package-lock.json')) {
    for (const [name, p] of Object.entries(packages)) {
      if (name && !p.link && !(p.resolved?.startsWith('https://registry.npmjs.org/') && p.integrity?.startsWith('sha512-'))) wrong.push(`${file}: ${name} is not from npm, or without its sum`)
    }
    continue
  }
  for (const name of ['preinstall', 'install', 'postinstall', 'prepare']) if (scripts[name]) wrong.push(`${file}: runs \`${name}\` when it is installed`)
  for (const [name, version] of Object.entries({ ...dependencies, ...optionalDependencies, ...devDependencies })) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) wrong.push(`${file}: ${name} ${version} is not one version`)
  }
}

for (const what of wrong) console.log(process.env.GITHUB_ACTIONS ? `::error::${what}` : what)
console.log(wrong.length ? `${wrong.length} to look at` : `${files.length} files, and nothing hidden in them`)
process.exitCode = wrong.length ? 1 : 0
