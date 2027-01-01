// Starts threads. A browser takes the script of one only from the server that the page is from. From any other, such as
// one that hands out packages, it comes by way of a line of script that is the page's own.

const here = import.meta.url

/** A thread that runs `name`, a file next to this one. `start` does that where nothing is in the way; tools that bundle
 * pages look for the whole of `new Worker(new URL('./…', import.meta.url), { type: 'module' })`, so it is spelled out there. */
export function thread(name, start) {
  const from = new URL(name, here)
  if (!/^https?:$/.test(from.protocol) || from.origin === self.origin) return start()
  const line = URL.createObjectURL(new Blob([`import ${JSON.stringify(from.href)}`], { type: 'text/javascript' }))
  return new Worker(line, { type: 'module' })
}
