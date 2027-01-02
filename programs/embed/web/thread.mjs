// Starts threads. A browser takes the script of one only from the server that the page is from. From any other, such as
// one that hands out packages, it comes by way of a line of script that is the page's own.

const here = import.meta.url

/** A thread that runs `name`, a file next to this one. `start` does that where nothing is in the way; tools that bundle
 * pages look for the whole of `new Worker(new URL('./…', import.meta.url), { type: 'module' })`, so it is spelled out there. */
export function thread(name, start) {
  const from = new URL(name, here)
  if (!/^https?:$/.test(from.protocol) || from.origin === self.origin) return start()
  const script = JSON.stringify(from.href)
  const line = text => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))
  if (self.origin !== 'null') return new Worker(line(`import ${script}`), { type: 'module' })
  // A page that was opened as a file, for which Chrome starts no modules in this way. A plain script may fetch one, and
  // keeps what it is told until that is there.
  return new Worker(line(`const kept = []
onmessage = e => kept.push(e)
import(${script}).then(() => kept.forEach(e => onmessage(e)), e => setTimeout(() => { throw e }))`))
}
