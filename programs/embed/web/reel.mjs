// What moves in the page and lies on the map: its videos and its canvases. Browsers play more kinds of videos than any map
// could, and only the page has the canvases. Each of their pictures goes to the thread that draws the map, and no more of them
// than it keeps up with.

const frame = f => requestAnimationFrame(f)

/** A video or a canvas that a style names. `what` is as in an address that the map asks for, and `send` hands a picture on,
 * or nothing if there will not be any. That is an `ImageBitmap`, or its pixels if it `reads` them itself. */
export class Reel {
  constructor({ video, canvas, animate }, reads, send) {
    this.send = send
    this.ink = reads && document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    if (video) return this.#film(video)
    this.element = document.getElementById(canvas) ?? undefined
    if (this.element) this.put(this.element)
    this.steady = !this.element || !animate
    if (!this.steady) this.#again()
  }

  /** Plays what is at the first of `urls` that the browser can read, over and over and without a sound until somebody turns
   * that on. */
  #film(urls) {
    const it = (this.element = document.createElement('video'))
    // Without these a phone shows nothing, or the video alone.
    Object.assign(it, { crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, preload: 'auto' })
    for (const src of urls) it.append(Object.assign(document.createElement('source'), { src }))
    if (urls.length) it.lastChild.onerror = () => this.send()
    else this.send()
    it.addEventListener('loadeddata', () => this.put(it))
    it.addEventListener('seeked', () => this.put(it))
    this.play()
    this.#again()
  }

  /** Sees to the next picture, if there is another one. */
  #again() {
    if (this.over) return
    const { element: it } = this
    const next = () => {
      this.put(it)
      this.#again()
    }
    // This comes with every new picture, also when somebody goes to another moment of a video that stands still.
    if (it.requestVideoFrameCallback) it.requestVideoFrameCallback(next)
    else frame(() => (it.paused || it.ended ? this.#again() : next()))
  }

  /** Has `picture`, anything that a canvas can draw, be what the map shows. */
  async put(picture) {
    // While the last one is on its way only the newest of the others counts.
    if (this.busy) return void (this.next = picture)
    this.busy = true
    this.next = undefined
    try {
      this.send(this.ink ? this.#read(picture) : await createImageBitmap(picture))
    } catch {
      // It has no size yet, or it is from elsewhere and nobody may read it.
      this.busy = false
    }
  }

  /** The pixels of `picture`. */
  #read(picture) {
    const [width, height] = [picture.videoWidth ?? picture.width, picture.videoHeight ?? picture.height]
    Object.assign(this.ink.canvas, { width, height })
    this.ink.drawImage(picture, 0, 0)
    return { width, height, data: this.ink.getImageData(0, 0, width, height).data }
  }

  /** The thread has the last picture. */
  framed() {
    this.busy = false
    if (this.next && !this.over) this.put(this.next)
  }

  play() {
    this.element?.play?.().catch(() => {})
  }

  pause() {
    this.element?.pause?.()
  }

  stop() {
    this.over = true
    this.next = undefined
    if (!(this.element instanceof HTMLVideoElement)) return
    this.element.pause()
    // Else it goes on loading.
    this.element.replaceChildren()
    this.element.load()
  }
}
