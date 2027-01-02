// Pictures as numbers. Browsers decode them best, on threads of their own and every kind that they know. Only some answer
// with noise when what came of it is read, which heights do not bear. Then, or where there is no canvas out of sight, what
// comes along in `blood-map-files.wasm` does it.
import { reader } from './files.mjs'
import { noise } from './pen.mjs'

let ink // what pictures are drawn with, or null if that is no good

/** A way to draw pictures and read them, if the browser has an honest one. */
function paper() {
  try {
    const ink = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    Object.assign(ink.canvas, { width: 32, height: 32 })
    return typeof createImageBitmap !== 'undefined' && noise(ink) === 0 ? ink : null
  } catch {
    return null
  }
}

/** The parts of a PNG that make the picture. Others say how its colours are to be shown. */
const PARTS = /IHDR|PLTE|tRNS|IDAT|IEND/

/** The same PNG without the others, as not every browser leaves them alone when it is told to. Other files as they are. */
function bare(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 8 || view.getUint32(0) !== 0x89504e47) return [bytes]
  const kept = [bytes.subarray(0, 8)]
  for (let at = 8, end; at + 12 <= bytes.length; at = end) {
    end = at + 12 + view.getUint32(at)
    if (PARTS.test(String.fromCharCode(...bytes.subarray(at + 4, at + 8)))) kept.push(bytes.subarray(at, end))
  }
  return kept
}

/** What is in `drawn`, an `ImageBitmap`, in the same way, or nothing where the browser does not say. */
export function pixels(drawn) {
  if (ink === undefined) ink = paper()
  const { width, height } = drawn
  if (ink) {
    Object.assign(ink.canvas, { width, height })
    ink.drawImage(drawn, 0, 0)
  }
  drawn.close()
  return ink && width && height ? ink.getImageData(0, 0, width, height) : undefined
}

/**
 * The picture in a file, as `{ width, height, data }` with four bytes a pixel, or nothing if it is damaged. If it is `exact`
 * its colours are numbers, and stay as they are in the file instead of being made right for screens.
 */
export async function picture(bytes, exact) {
  if (ink === undefined) ink = paper()
  if (!ink) return (await reader()).picture(bytes)
  try {
    const drawn = await createImageBitmap(new Blob(exact ? bare(bytes) : [bytes]), { premultiplyAlpha: 'none', colorSpaceConversion: exact ? 'none' : 'default' })
    // Everybody has the same canvas, and nobody waits with something on it.
    return pixels(drawn)
  } catch {}
}
