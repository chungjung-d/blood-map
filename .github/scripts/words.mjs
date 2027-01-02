// Makes src/script/lists.blood, the words of Thai, Lao, Khmer and Burmese, from the dictionaries of ICU. The tag is that of the
// release they are taken from.
//
//     node .github/scripts/words.mjs release-79.1
import fs from 'node:fs'
import { brotliCompressSync, constants } from 'node:zlib'

const tag = process.argv[2] ?? 'release-79.1'
const from = `https://raw.githubusercontent.com/unicode-org/icu/${tag}/icu4c/source/data/brkitr/dictionaries`
const lists = [['THAI', 'thaidict', 0xe00], ['LAO', 'laodict', 0xe80], ['BURMESE', 'burmesedict', 0x1000], ['KHMER', 'khmerdict', 0x1780]]
let out = `/// The words of scripts that do not put spaces between them, from the dictionaries of ICU, ${tag}. See THIRD-PARTY.md.
/// Made by .github/scripts/words.mjs.
///
/// Each list is in the order of its characters, every word as how many characters it shares with the one before, plus 128, and
/// then the rest of its characters, as how far they are into the block of the script. That is packed with Brotli.
namespace bloodmap.script
`
for (const [name, file, first] of lists) {
  const answer = await fetch(`${from}/${file}.txt`)
  if (!answer.ok) throw new Error(`${answer.status} for ${file}`)
  const words = new Set()
  for (const line of (await answer.text()).split('\n')) {
    const word = Array.from(line.split('#')[0].trim().split('\t')[0], c => c.codePointAt(0) - first)
    // Some have joiners in them, or a hyphen: no text has these in a stretch of letters.
    if (word.length && word.length < 128 && word.every(c => c >= 0 && c < 128)) words.add(String.fromCharCode(...word))
  }
  const bytes = []
  let last = ''
  for (const word of [...words].sort((a, b) => (a < b ? -1 : 1))) {
    let same = 0
    while (same < Math.min(word.length, last.length) && word[same] === last[same]) same++
    bytes.push(same + 128, ...Array.from(word.slice(same), c => c.charCodeAt(0)))
    last = word
  }
  const packed = brotliCompressSync(Uint8Array.from(bytes), { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
  console.log(name, words.size, 'words', bytes.length, 'bytes, packed', packed.length)
  out += `\n/// ${words.size} words, ${bytes.length} bytes.\nconst ${name}: str = r"\n${packed.toString('base64').replace(/.{1,120}/g, '$&\n')}"\n`
}
fs.writeFileSync(new URL('../../src/script/lists.blood', import.meta.url), out)
