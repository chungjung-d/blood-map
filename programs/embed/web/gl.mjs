// Carries out the orders of a map (src/card/orders.blood) with WebGL 2. It knows shapes, tables, pictures and programs,
// and nothing of maps.

const CLEAR = 1, USE = 2, STATE = 3, SET = 4, DRAW = 5, DROP = 6, PART = 7, BOX = 8, BIND = 9, BEGIN = 10, END = 11, ASIDE = 12, BACK = 13, STRIP = 14, PLAIN = 15, ADD = 16, SUM = 17
const BLEND = 1, NEAREST = 2, DEEP = 4, UNSEEN = 8, ONCE = 16, FRONT = 32, COUNT = 64, COUNTED = 128, BEHIND = 256, LIGHT = 512
const TABLE = 3, PICTURE = 8, LETTERS = 9
const TABLE_WIDTH = 1024, SHEET = 2048, OWN = 24, NOTHING = 0xffffffff
/** A picture drawn aside and smaller copies of it, each half as large as the one before. */
const COPIES = 5
/** What was not drawn on for this many pictures is given back. */
const IDLE = 60
/** A picture drawn aside that has more pixels than this is for a fine screen, where two samples a pixel do. */
const FINE = 4e6
/** Groups within such a picture have targets of their own, from this one on. */
const WITHIN = 16
/** What programs take for the strip that they draw on where nothing is squeezed. */
const ALL = [1, 0, 1, 1]
/** Programs that most maps need, in the order they do. */
const COMMON = [0, 24, 25, 2, 3, 11, 7, 1]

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
  13: { stride: 12, each: true, parts: [[2, gl.INT, 0], [1, gl.UNSIGNED_INT, 8]] },
  14: { stride: 40, each: true, parts: [[4, gl.INT, 0], [1, gl.UNSIGNED_INT, 16], [3, gl.FLOAT, 20], [2, gl.FLOAT, 32]] },
  15: { stride: 24, parts: [[2, gl.INT, 0], [1, gl.UNSIGNED_INT, 8], [3, gl.FLOAT, 12]] },
})

export class Card {
  /** `gl` is a WebGL 2 context, `programs` pairs of shaders. With `samples` to a pixel, which may be changed between
   * pictures, the context needs no buffers but the one it shows. Without, the picture is drawn on that directly. */
  constructor(gl, programs, samples) {
    this.gl = gl
    this.sources = programs
    this.programs = []
    this.layouts = layouts(gl)
    this.things = new Map()
    /** Bytes that the shapes, tables and pictures take. */
    this.bytes = 0
    this.bare = samples === undefined
    this.samples = samples ?? gl.getParameter(gl.SAMPLES)
    this.most = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA8, gl.SAMPLES)?.[0] ?? 0
    this.sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    this.targets = []
    /** Pictures drawn aside by their numbers, and the surface that they are drawn on before. */
    this.asides = new Map()
    this.easel = undefined
    /** How many pictures there were. */
    this.turns = 0
    /** What says that the card is done, for every picture that it may still be at. */
    this.pending = []
    this.empty = gl.createVertexArray()
    for (const i of COMMON) this.#compile(i)
    gl.disable(gl.DITHER)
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
    it.strip = gl.getUniformLocation(it.p, 'squeeze')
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

  /** A picture to copy to what was drawn, with `levels` of smaller copies. */
  #sheet(width, height, levels = 1, format = this.gl.RGBA8) {
    const { gl } = this
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, levels > 1 ? gl.LINEAR : gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (levels > 1 && this.sharp) gl.texParameterf(gl.TEXTURE_2D, this.sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, frame, width, height, last: this.turns }
  }

  /** Surfaces to draw on, with at most `most` samples a pixel, and the pictures named that what is drawn is copied to. */
  #surface(width, height, depth, point, names, most = this.most) {
    const { gl } = this
    const wanted = this.samples
    const samples = Math.min(wanted, this.most, most)
    const buffer = format => {
      const b = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, b)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height)
      return b
    }
    const it = { width, height, wanted, samples, names, last: this.turns, frame: gl.createFramebuffer(), color: buffer(gl.RGBA8), depth: buffer(depth) }
    gl.bindFramebuffer(gl.FRAMEBUFFER, it.frame)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, it.color)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, it.depth)
    for (const name of names) it[name] = this.#sheet(width, height)
    return it
  }

  /** Whether `it` is what would be made now. */
  #fits(it, width, height) { return it?.width === width && it.height === height && it.wanted === this.samples }

  /** The frame for what is going to be shown. */
  #screen(width, height) {
    if (this.bare) return null
    if (!this.#fits(this.screen, width, height)) {
      if (this.screen) this.#forget(this.screen)
      this.screen = this.#surface(width, height, this.gl.DEPTH24_STENCIL8, this.gl.DEPTH_STENCIL_ATTACHMENT, [])
    }
    return this.screen.frame
  }

  /** Somewhere to draw that is `deep` pictures away from the one on the screen: what was drawn, and what was there before. */
  #target(deep, width, height) {
    const have = this.targets[deep]
    if (have) have.last = this.turns
    if (this.#fits(have, width, height)) return have
    if (have) this.#forget(have)
    return (this.targets[deep] = this.#surface(width, height, this.gl.DEPTH24_STENCIL8, this.gl.DEPTH_STENCIL_ATTACHMENT, ['drawn', 'under']))
  }

  /** Somewhere to draw picture `id` in strips of up to `rows`, which has nothing that is nearer than anything else, and the
   * picture. */
  #aside(id, width, height, rows) {
    const { gl } = this
    const most = width * height > FINE ? 2 : this.most
    if (!this.#fits(this.easel, width, rows) || this.easel.samples !== Math.min(this.samples, this.most, most)) {
      if (this.easel) this.#forget(this.easel)
      this.easel = this.#surface(width, rows, gl.STENCIL_INDEX8, gl.STENCIL_ATTACHMENT, ['drawn'], most)
    }
    this.easel.last = this.turns
    let drawn = this.asides.get(id)
    if (drawn?.width !== width || drawn.height !== height) {
      if (drawn) this.#tear(drawn)
      this.asides.set(id, (drawn = this.#sheet(width, height, COPIES)))
    }
    drawn.last = this.turns
    return { easel: this.easel, frame: this.easel.frame, drawn }
  }

  /** A grid of numbers to add to. */
  #grid(width, height) {
    const { gl } = this
    if (this.grid) this.grid.last = this.turns
    if (this.grid?.width === width && this.grid.height === height) return this.grid
    if (this.grid) this.#tear(this.grid)
    // Cards that cannot draw numbers that are not whole do with 256 steps.
    const able = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')
    return (this.grid = this.#sheet(width, height, 1, able ? gl.RGBA16F : gl.RGBA8))
  }

  #tear({ texture, frame }) {
    this.gl.deleteTexture(texture)
    this.gl.deleteFramebuffer(frame)
  }

  #forget(it) {
    const { gl } = this
    gl.deleteFramebuffer(it.frame)
    gl.deleteRenderbuffer(it.color)
    gl.deleteRenderbuffer(it.depth)
    for (const name of it.names) this.#tear(it[name])
  }

  /** Draws a picture of `wide` by `high` pixels. */
  draw(words, floats, wide, high) {
    const { gl } = this
    let width = wide, height = high
    let aside // { it, mark, first, rows } while a picture is drawn that is not the one on the screen: where its strip goes
    let program, state = 0, mark = 0
    let strip = ALL // what programs are told about the rows that are drawn on
    const bound = [] // textures by slot
    const open = [] // marks of the pictures that wait for the one that is being drawn
    this.draws = 0
    this.turns++
    const bind = (slot, texture) => {
      if (bound[slot] === texture) return
      gl.activeTexture(gl.TEXTURE0 + slot)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      bound[slot] = texture
    }
    const settle = next => {
      if (next === state) return
      const turn = (bits, what) => { if (!(next & bits) !== !(state & bits)) next & bits ? gl.enable(what) : gl.disable(what) }
      turn(BLEND | LIGHT, gl.BLEND)
      turn(NEAREST | BEHIND, gl.DEPTH_TEST)
      if ((next ^ state) & LIGHT) gl.blendFunc(gl.ONE, next & LIGHT ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA)
      if ((next ^ state) & BEHIND) gl.depthFunc(next & BEHIND ? gl.GREATER : gl.LEQUAL)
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
    const use = i => {
      program = this.#program(i)
      if (!program.strip || program.on === strip) return
      gl.uniform4fv(program.strip, strip)
      program.on = strip
    }
    const putDown = () => {
      const { it, first, rows } = aside
      const from = height - rows
      gl.disable(gl.SCISSOR_TEST)
      settle(0)
      // Samples can only be put together at the place where they are.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, it.frame)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, it.easel.drawn.frame)
      gl.blitFramebuffer(0, from, width, height, 0, from, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.STENCIL_ATTACHMENT])
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, it.easel.drawn.frame)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, it.drawn.frame)
      gl.blitFramebuffer(0, from, width, height, 0, first, width, first + rows, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    }
    const own = at => { if (at !== NOTHING) gl.uniform4fv(program.own, floats, at, OWN) }
    const box = at => {
      gl.bindVertexArray(this.empty)
      own(at)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      this.draws++
    }
    /** Puts the samples of what is on the screen together. */
    const show = () => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, screen)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
      gl.blitFramebuffer(0, 0, wide, high, 0, 0, wide, high, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_STENCIL_ATTACHMENT])
      screen = null
    }
    let screen = words[0] === PLAIN ? null : this.#screen(width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, screen)
    gl.viewport(0, 0, width, height)
    for (const what of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST, gl.SCISSOR_TEST]) gl.disable(what)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthFunc(gl.LEQUAL)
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
          use(a)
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
        case BIND: {
          const drawn = this.asides.get(b)
          if (drawn) drawn.last = this.turns
          bind(a, (drawn ?? this.things.get(b)).texture)
          i += 3
          break
        }
        case BEGIN: {
          const target = this.#target(open.length + (aside ? WITHIN : 0), width, height)
          bound[0] = undefined
          open.push(mark)
          mark = 0
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame)
          wipe()
          i += 1
          break
        }
        case END: {
          const first = aside ? WITHIN : 0
          const target = this.targets[first + open.length - 1]
          const before = open.length > 1 ? this.targets[first + open.length - 2].frame : aside ? aside.it.frame : screen
          const copy = (from, to) => {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from)
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to)
            gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
          }
          copy(target.frame, target.drawn.frame)
          gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_STENCIL_ATTACHMENT])
          if (c) copy(before, target.under.frame)
          gl.bindFramebuffer(gl.FRAMEBUFFER, before)
          mark = open.pop()
          use(a)
          bind(1, target.drawn.texture)
          if (c) bind(3, target.under.texture)
          box(b)
          i += 4
          break
        }
        case ASIDE:
          aside = { it: this.#aside(a, b, c, words[i + 4]), mark, rows: 0 }
          width = b
          height = words[i + 4]
          bound[0] = undefined
          gl.viewport(0, 0, width, height)
          i += 5
          break
        case STRIP:
          if (aside.rows) putDown()
          strip = floats.slice(a, a + 4)
          aside.first = floats[a + 4]
          aside.rows = floats[a + 5]
          mark = 0
          gl.bindFramebuffer(gl.FRAMEBUFFER, aside.it.frame)
          gl.enable(gl.SCISSOR_TEST)
          gl.scissor(0, height - aside.rows, width, aside.rows)
          wipe()
          i += 2
          break
        case BACK: {
          const { it } = aside
          putDown()
          strip = ALL
          bound[0] = undefined
          bind(0, it.drawn.texture)
          gl.generateMipmap(gl.TEXTURE_2D)
          gl.bindFramebuffer(gl.FRAMEBUFFER, screen)
          width = wide
          height = high
          gl.viewport(0, 0, width, height)
          mark = aside.mark
          aside = undefined
          i += 1
          break
        }
        case ADD: {
          const { frame } = this.#grid(a, b)
          settle(0)
          // Nothing may be read and drawn on at once.
          bound[0] = undefined
          bind(0, null)
          gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
          gl.viewport(0, 0, a, b)
          gl.clearColor(0, 0, 0, 0)
          gl.clear(gl.COLOR_BUFFER_BIT)
          gl.enable(gl.BLEND)
          gl.blendFunc(gl.ONE, gl.ONE)
          i += 3
          break
        }
        case SUM:
          gl.disable(gl.BLEND)
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
          gl.bindFramebuffer(gl.FRAMEBUFFER, open.length ? this.targets[open.length - 1].frame : screen)
          gl.viewport(0, 0, width, height)
          bind(0, this.grid.texture)
          i += 1
          break
        case PLAIN:
          if (screen) {
            show()
            gl.bindFramebuffer(gl.FRAMEBUFFER, null)
          }
          i += 1
          break
        case DROP:
          this.drop(a)
          i += 2
          break
        default:
          throw new Error(`order ${words[i]}`)
      }
    }
    if (screen) show()
    const idle = it => this.turns - it.last > IDLE
    this.targets.forEach((t, i) => { if (idle(t)) { this.#forget(t); delete this.targets[i] } })
    for (const [id, t] of this.asides) if (idle(t)) { this.#tear(t); this.asides.delete(id) }
    if (this.easel && idle(this.easel)) { this.#forget(this.easel); this.easel = undefined }
    if (this.grid && idle(this.grid)) { this.#tear(this.grid); this.grid = undefined }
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
    // Every sample has a colour and how near it is, aside only a colour and a count, and then there is what came of them.
    const sheets = [...this.asides.values()].reduce((n, t) => n + t.width * t.height * 5.4, 0)
    const picture = (w, h, samples, each, more) => w * h * (Math.max(samples, 1) * each + more)
    const all = (of, each, more) => of.reduce((n, t) => n + picture(t.width, t.height, t.samples, each, more), 0)
    const grid = this.grid ? this.grid.width * this.grid.height * 8 : 0
    return this.bytes + grid + picture(w, h, this.bare ? this.samples : 0, this.bare ? 8 : 0, 4) + all(this.screen ? [this.screen] : [], 8, 0) + all(this.targets, 8, 8) + all(this.easel ? [this.easel] : [], 5, 4) + sheets
  }

  /** Gives everything back. */
  free() {
    for (const id of [...this.things.keys()]) this.drop(id)
    for (const t of [this.screen, this.easel, ...this.targets]) if (t) this.#forget(t)
    for (const t of [this.grid, ...this.asides.values()]) if (t) this.#tear(t)
    this.screen = this.easel = this.grid = undefined
    this.targets = []
    this.asides.clear()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
