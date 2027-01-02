// Makes src/style/rules.blood from the style specification of MapLibre as it is written down for machines. The tag is that of the
// release it is taken from.
//
//     node .github/scripts/rules.mjs v27.7.0
import fs from 'node:fs'

const tag = process.argv[2] ?? 'v27.7.0'
const answer = await fetch(`https://raw.githubusercontent.com/maplibre/maplibre-style-spec/${tag}/src/reference/v8.json`)
if (!answer.ok) throw new Error(`${answer.status} for ${tag}`)
const all = await answer.json()
/** What one entry says about the values that it takes, in as few letters as will do. */
const brief = e => {
  const values = Array.isArray(e.values) ? e.values : e.values && Object.keys(e.values)
  const params = e.expression?.parameters
  return {
    t: e.type, v: values, e: typeof e.value === 'string' ? e.value : undefined, n: e.length, lo: e.minimum, hi: e.maximum,
    r: e.required || undefined, glide: e.transition || undefined,
    // Whether there may be something between two values, and what expressions may look at.
    mix: e.expression?.interpolated || undefined, sees: params && params.join(' '), data: e['property-type']?.includes('data-driven') || undefined,
    ramp: e['property-type'] === 'color-ramp' || undefined,
  }
}
const groups = Object.entries(all).filter(([name, g]) => /^(\$root|source_|layer$|layout_|paint_|light|sky|terrain|projection|transition)/.test(name) && !Array.isArray(g))
// One line for each group, which no line of the repository should be too long for.
const lines = groups.map(([name, g]) => `"${name.replace('$root', 'root')}":{\n${Object.entries(g).map(([key, e]) => ` "${key}":${JSON.stringify(brief(e))}`).join(',\n')}}`)
const out = `/// What the style specification of MapLibre says about the values of every key, ${tag}. Made by .github/scripts/rules.mjs.
///
/// \`t\` is the type, \`v\` what an enum may be, \`e\` the type of what is in an array and \`n\` its length, \`lo\` and \`hi\` the least
/// and the largest number, \`r\` whether it has to be there, \`glide\` whether it has a \`-transition\`. \`mix\` says that there is
/// something in between two values, \`sees\` what an expression may depend on, \`data\` that this may be the data, and \`ramp\` that it
/// is a ramp of colours.
namespace bloodmap.style

const RULES: str = r#"{
${lines.join(',\n')}
}"#
`
fs.writeFileSync(new URL('../../src/style/rules.blood', import.meta.url), out)
console.log(groups.length, 'groups', out.length, 'bytes')
