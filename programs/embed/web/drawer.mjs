// One of the threads that draw a map together when there is no graphics card; see `crew.mjs`.
import { load } from './map.mjs'

let drawer

// Nobody else hears of what goes wrong in what is waited for.
addEventListener('unhandledrejection', ({ reason }) => postMessage({ broken: reason?.message ?? String(reason) }))

onmessage = async ({ data }) => {
  if (data.module) {
    drawer = load(data.module).then(core => core.drawer(data.part, data.of))
    await drawer
    postMessage({})
    return
  }
  const d = await drawer
  const start = performance.now()
  const part = d.draw(data.words, data.width, data.height, data.piece)
  postMessage({ part, memory: d.memory, took: performance.now() - start }, [part.buffer])
}
