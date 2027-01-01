// Carries out the orders of a map (src/card/orders.blood) with WebGL 2. It knows shapes, tables, pictures and programs,
// and nothing of maps.

const CLEAR = 1, USE = 2, STATE = 3, SET = 4, DRAW = 5, DROP = 6, PART = 7, BOX = 8, BIND = 9, BEGIN = 10, END = 11
const BLEND = 1, NEAREST = 2, DEEP = 4, UNSEEN = 8, ONCE = 16, FRONT = 32, COUNT = 64, COUNTED = 128
const TABLE = 3, PICTURE = 8, LETTERS = 9
const TABLE_WIDTH = 1024, SHEET = 2048, OWN = 24, NOTHING = 0xffffffff
/** Programs that most maps need, in the order they do. */
const COMMON = [0, 1, 2, 3, 11, 7]

/** What the words or numbers of each layout are: [numbers, type, where], and how many bytes there are to each. */
const layouts = gl => ({
  0: { stride: 8, parts: [[2, gl.SHORT, 0], [1, gl.UNSIGNED_INT, 4]] },
  1: { stride: 28, each: true, parts: [[4, gl.SHORT, 0], [4, gl.SHORT, 8], [3, gl.UNSIGNED_INT, 16]] },
  2: { stride: 12, each: true, parts: [[4, gl.SHORT, 0], [1, gl.UNSIGNED_INT, 8]] },
  4: { stride: 8, parts: [[2, gl.FLOAT, 0]] },
  5: { stride: 80, each: true, parts: [0, 16, 32, 48, 64].map(at => [4, gl.FLOAT, at]) },
  6: { stride: 36, each: true, parts: [[4, gl.FLOAT, 0], [4, gl.FLOAT, 16], [1, gl.FLOAT, 32]] },
  7: { stride: 20, parts: [[3, gl.FLOAT, 0], [2, gl.FLOAT, 12]] },
  10: { stride: 12, parts: [[2, gl.INT, 0], [1, gl.UNSIGNED_INT, 8]] },
  11: { stride: 44, each: true, parts: [[4, gl.INT, 0], [4, gl.INT, 16], [3, gl.UNSIGNED_INT, 32]] },
  12: { stride: 20, each: true, parts: [[4, gl.INT, 0], [1, gl.UNSIGNED_INT, 16]] },
})

export class Card {
  /** `gl` is a WebGL 2 context with a depth and a stencil buffer, `programs` pairs of shaders. */
  constructor(gl, programs) {
    this.gl = gl
    this.sources = programs
    this.programs = []
    this.layouts = layouts(gl)
    this.things = new Map()
    /** Bytes that the shapes, tables and pictures take. */
    this.bytes = 0
    this.samples = gl.getParameter(gl.SAMPLES)
    this.sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    this.targets = []
    /** What says that the card is done, for every picture that it may still be at. */
    this.pending = []
    this.empty = gl.createVertexArray()
    for (const i of COMMON) this.#compile(i)
    gl.disable(gl.DITHER)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthFunc(gl.LEQUAL)
    gl.cullFace(gl.BACK)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
  }

  /** Starts to compile program `i`; whether that worked is only asked when it is needed, as asking takes time. */
  #compile(i) {
    const { gl } = this
    const p = gl.createProgram()
    for (const [type, text] of [[gl.VERTEX_SHADER, this.sources[i][0]], [gl.FRAGMENT_SHADER, this.sources[i][1]]]) {
      const s = gl.createShader(type)
      gl.shaderSource(s, text)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    this.programs[i] = { p }
  }

  #program(i) {
    const { gl } = this
    if (!this.programs[i]) this.#compile(i)
    const it = this.programs[i]
    if (it.set !== undefined) {
      gl.useProgram(it.p)
      return it
    }
    if (!gl.getProgramParameter(it.p, gl.LINK_STATUS)) throw new Error(`program ${i}: ${gl.getProgramInfoLog(it.p) || ''} ${(gl.getAttachedShaders(it.p) ?? []).map(s => gl.getShaderInfoLog(s)).join('\n')}`)
    it.set = gl.getUniformLocation(it.p, 'S')
    it.own = gl.getUniformLocation(it.p, 'O')
    gl.useProgram(it.p)
    for (const [slot, name] of ['table', 'picture', 'letters', 'under'].entries()) {
      const at = gl.getUniformLocation(it.p, name)
      if (at) gl.uniform1i(at, slot)
    }
    return it
  }

  /** Keeps a shape, a table or a picture under the number `id`. */
  keep(load) {
    const { gl } = this
    if (load.layout === TABLE || load.layout === PICTURE || load.layout === LETTERS) return this.#keepTexture(load)
    const { id, layout, words, index, floats, brief } = load
    const { stride, each, parts } = this.layouts[layout]
    const data = floats.length ? floats : words
    const how = brief ? gl.STREAM_DRAW : gl.STATIC_DRAW
    let it = this.things.get(id)
    if (!it) {
      it = { array: gl.createVertexArray(), buffers: [gl.createBuffer()], each, stride, parts, first: 0, bytes: 0 }
      if (!each) it.buffers.push(gl.createBuffer())
      gl.bindVertexArray(it.array)
      gl.bindBuffer(gl.ARRAY_BUFFER, it.buffers[0])
      this.#point(it, 0)
      parts.forEach((_, i) => {
        gl.enableVertexAttribArray(i)
        if (each) gl.vertexAttribDivisor(i, 1)
      })
      if (!each) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, it.buffers[1])
      this.things.set(id, it)
    }
    gl.bindVertexArray(it.array)
    gl.bindBuffer(gl.ARRAY_BUFFER, it.buffers[0])
    gl.bufferData(gl.ARRAY_BUFFER, data, how)
    if (!each) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, how)
    it.count = each ? data.byteLength / stride : index.length
    const bytes = data.byteLength + index.byteLength
    this.bytes += bytes - it.bytes
    it.bytes = bytes
  }

  /** Has the shape that is bound start at its piece number `first`. */
  #point(it, first) {
    const { gl } = this
    it.parts.forEach(([n, type, at], i) => {
      if (type === gl.FLOAT) gl.vertexAttribPointer(i, n, type, false, it.stride, at + first * it.stride)
      else gl.vertexAttribIPointer(i, n, type, it.stride, at + first * it.stride)
    })
    it.first = first
  }

  #keepTexture({ id, layout, words, floats, x, y, w, h }) {
    const { gl } = this
    let it = this.things.get(id)
    const fresh = !it
    if (fresh) {
      it = { texture: gl.createTexture(), bytes: 0 }
      this.things.set(id, it)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, it.texture)
    const filter = (small, large) => {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, large)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    }
    let bytes
    if (layout === TABLE) {
      const n = floats.length / 4
      const rows = Math.ceil(n / TABLE_WIDTH)
      const width = Math.min(n, TABLE_WIDTH)
      let all = floats
      if (rows > 1 && n % TABLE_WIDTH) {
        all = new Float32Array(rows * TABLE_WIDTH * 4)
        all.set(floats)
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, rows, 0, gl.RGBA, gl.FLOAT, all)
      if (fresh) filter(gl.NEAREST, gl.NEAREST)
      bytes = width * rows * 16
    } else if (layout === PICTURE) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(words.buffer, words.byteOffset, words.byteLength))
      if (x) {
        gl.generateMipmap(gl.TEXTURE_2D)
        if (fresh && this.sharp) gl.texParameterf(gl.TEXTURE_2D, this.sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4)
      }
      if (fresh) x ? filter(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR) : filter(gl.NEAREST, gl.NEAREST)
      bytes = w * h * 4
    } else if (!words.length) {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, SHEET, SHEET)
      filter(gl.LINEAR, gl.LINEAR)
      bytes = SHEET * SHEET
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(words.buffer, words.byteOffset, words.byteLength))
      bytes = it.bytes
    }
    this.bytes += bytes - it.bytes
    it.bytes = bytes
  }

  drop(id) {
    const { gl } = this
    const it = this.things.get(id)
    if (!it) return
    if (it.texture) gl.deleteTexture(it.texture)
    else {
      gl.deleteVertexArray(it.array)
      it.buffers.forEach(b => gl.deleteBuffer(b))
    }
    this.bytes -= it.bytes
    this.things.delete(id)
  }

  /** Somewhere to draw that is `deep` pictures away from the one on the screen. */
  #target(deep, width, height) {
    const { gl } = this
    const have = this.targets[deep]
    if (have?.width === width && have.height === height) return have
    if (have) this.#forget(have)
    const surface = (format, samples) => {
      const b = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, b)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height)
      return b
    }
    const it = { width, height, frame: gl.createFramebuffer(), color: surface(gl.RGBA8, this.samples), depth: surface(gl.DEPTH24_STENCIL8, this.samples) }
    gl.bindFramebuffer(gl.FRAMEBUFFER, it.frame)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, it.color)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, it.depth)
    // What was drawn, and what was there before.
    for (const name of ['drawn', 'under']) {
      const texture = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      const frame = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      it[name] = { texture, frame }
    }
    this.targets[deep] = it
    return it
  }

  #forget(it) {
    const { gl } = this
    gl.deleteFramebuffer(it.frame)
    gl.deleteRenderbuffer(it.color)
    gl.deleteRenderbuffer(it.depth)
    for (const { texture, frame } of [it.drawn, it.under]) {
      gl.deleteTexture(texture)
      gl.deleteFramebuffer(frame)
    }
  }

  /** Draws a picture of `width` by `height` pixels. */
  draw(words, floats, width, height) {
    const { gl } = this
    let program, state = 0, mark = 0
    const bound = [] // textures by slot
    const open = [] // marks of the pictures that wait for the one that is being drawn
    this.draws = 0
    const bind = (slot, texture) => {
      if (bound[slot] === texture) return
      gl.activeTexture(gl.TEXTURE0 + slot)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      bound[slot] = texture
    }
    const settle = next => {
      if (next === state) return
      const turn = (bits, what) => { if (!(next & bits) !== !(state & bits)) next & bits ? gl.enable(what) : gl.disable(what) }
      turn(BLEND, gl.BLEND)
      turn(NEAREST, gl.DEPTH_TEST)
      turn(FRONT, gl.CULL_FACE)
      turn(ONCE | COUNT | COUNTED, gl.STENCIL_TEST)
      if ((next ^ state) & DEEP) gl.depthMask(!!(next & DEEP))
      if ((next ^ state) & UNSEEN) { const on = !(next & UNSEEN); gl.colorMask(on, on, on, on) }
      if (next & ~state & ONCE) {
        if (++mark > 255) { gl.clear(gl.STENCIL_BUFFER_BIT); mark = 1 }
        gl.stencilFunc(gl.NOTEQUAL, mark, 255)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE)
      } else if (next & ~state & COUNT) {
        if (mark) { gl.clear(gl.STENCIL_BUFFER_BIT); mark = 0 }
        gl.stencilFunc(gl.ALWAYS, 0, 255)
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP)
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP)
      } else if (next & ~state & COUNTED) {
        gl.stencilFunc(gl.NOTEQUAL, 0, 255)
        gl.stencilOp(gl.KEEP, gl.ZERO, gl.ZERO)
      }
      state = next
    }
    const wipe = () => {
      settle(DEEP)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
    }
    const own = at => { if (at !== NOTHING) gl.uniform4fv(program.own, floats, at, OWN) }
    const box = at => {
      gl.bindVertexArray(this.empty)
      own(at)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      this.draws++
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    for (const what of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(what)
    gl.depthMask(false)
    gl.colorMask(true, true, true, true)
    wipe()
    for (let i = 0; i < words.length; ) {
      const a = words[i + 1], b = words[i + 2], c = words[i + 3]
      switch (words[i]) {
        case CLEAR:
          settle(0)
          gl.clearColor(floats[a], floats[a + 1], floats[a + 2], floats[a + 3])
          gl.clear(gl.COLOR_BUFFER_BIT)
          i += 2
          break
        case USE:
          program = this.#program(a)
          i += 2
          break
        case STATE:
          settle(a)
          i += 2
          break
        case SET:
          gl.uniform4fv(program.set, floats, a, b * 4)
          i += 3
          break
        case DRAW: {
          const it = this.things.get(a)
          if (b) bind(0, this.things.get(b).texture)
          gl.bindVertexArray(it.array)
          own(c)
          if (it.each) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, it.count)
          else gl.drawElements(gl.TRIANGLES, it.count, gl.UNSIGNED_INT, 0)
          this.draws++
          i += 4
          break
        }
        case PART: {
          const it = this.things.get(a)
          gl.bindVertexArray(it.array)
          own(words[i + 4])
          if (it.each) {
            if (it.first !== b) {
              gl.bindBuffer(gl.ARRAY_BUFFER, it.buffers[0])
              this.#point(it, b)
            }
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, c)
          } else gl.drawElements(gl.TRIANGLES, c, gl.UNSIGNED_INT, b * 4)
          this.draws++
          i += 5
          break
        }
        case BOX:
          box(a)
          i += 2
          break
        case BIND:
          bind(a, this.things.get(b).texture)
          i += 3
          break
        case BEGIN: {
          const target = this.#target(open.length, width, height)
          bound[0] = undefined
          open.push(mark)
          mark = 0
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame)
          wipe()
          i += 1
          break
        }
        case END: {
          const target = this.targets[open.length - 1]
          const before = open.length > 1 ? this.targets[open.length - 2].frame : null
          const copy = (from, to) => {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from)
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to)
            gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
          }
          copy(target.frame, target.drawn.frame)
          if (c) copy(before, target.under.frame)
          gl.bindFramebuffer(gl.FRAMEBUFFER, before)
          mark = open.pop()
          program = this.#program(a)
          bind(1, target.drawn.texture)
          if (c) bind(3, target.under.texture)
          box(b)
          i += 4
          break
        }
        case DROP:
          this.drop(a)
          i += 2
          break
        default:
          throw new Error(`order ${words[i]}`)
      }
    }
    this.pending.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0))
    gl.flush()
  }

  /** Whether the card has not come around to the pictures before the last one yet. */
  get busy() {
    const { gl } = this
    while (this.pending.length && gl.getSyncParameter(this.pending[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(this.pending.shift())
    return this.pending.length > 1
  }

  /** Bytes that everything on the card takes, about. */
  get memory() {
    const { drawingBufferWidth: w, drawingBufferHeight: h } = this.gl
    // A colour, and how near it is, for every sample, and a picture or two of what came of them.
    const picture = (w, h, more) => w * h * (Math.max(this.samples, 1) * 8 + more)
    return this.bytes + picture(w, h, 4) + this.targets.reduce((n, t) => n + picture(t.width, t.height, 8), 0)
  }

  /** Gives everything back. */
  free() {
    for (const id of [...this.things.keys()]) this.drop(id)
    this.targets.forEach(t => this.#forget(t))
    this.targets = []
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
