/** Where a map is looked at from. */
export interface View {
  /** `[longitude, latitude]` */
  center: [number, number]
  zoom: number
  /** Degrees clockwise from north. */
  bearing: number
  /** Tilt in degrees, 0 to 85. */
  pitch: number
}

/** How far one can go. */
export interface Limits {
  /** -2 by default. */
  minZoom?: number
  /** 22 by default. */
  maxZoom?: number
  /** 85 by default. */
  maxPitch?: number
  /** Nothing outside of this can be looked at, unless the map is a globe: then its middle stays in there. */
  maxBounds?: Bounds
}

/** `[[west, south], [east, north]]`. Across the 180th meridian if east is less than west. */
export type Bounds = [[number, number], [number, number]]

export interface BloodMapOptions extends Partial<View>, Limits {
  /** A MapLibre style, or its address. Where the map starts is up to it unless the other options say. */
  style: string | object
  /** Whether a graphics card may draw the map. Without one, or with `false`, several threads draw it. `true` by default. */
  gpu?: boolean
  /** With `false` nobody can move the map by hand, only the page can. It still says where it is clicked. `true` by default. */
  interactive?: boolean
  /** CSS font families for Chinese, Japanese and Korean after those of the style, or `false` to load the letters from
   * the server instead. `'sans-serif'` by default. */
  localIdeographFontFamily?: string | false
  /** With `false`, labels and icons only make room for those of the same source. `true` by default. */
  crossSourceCollisions?: boolean
  /** With `true` a style with any mistake is not shown: `ready` is rejected with an error whose `mistakes` are `Mistake[]`.
   * That loads 210 KB more, and is for while one works on a style. `false` by default. */
  strict?: boolean
  /** Called with the address of everything that the map fetches, which is the style, sources, tiles, icons and letters.
   * Gives back what to fetch instead. */
  request?: (url: string) => Address | Promise<Address>
}

/** Something that is wrong with a style, and where, such as `layers[3].paint.line-width`. */
export interface Mistake {
  at: string
  what: string
}

/** An address, or one with headers of its own, such as a key. Without `url` it stays what it was. */
export type Address = string | { url?: string; headers?: Record<string, string>; credentials?: RequestCredentials }

/** A GeoJSON feature, and which layer shows it. */
export interface Feature {
  type: 'Feature'
  /** Its id, or the property that `promoteId` of the source names. */
  id?: number | string
  /** Empty for the points of a group. */
  layer: string
  source: string
  sourceLayer: string
  /** What `set_feature_state` said about it. */
  state: Record<string, any>
  properties: Record<string, any>
  /** What of it is in the tile that it comes from. */
  geometry: Geometry
}

export type Geometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'MultiPoint' | 'LineString'; coordinates: [number, number][] }
  | { type: 'MultiLineString' | 'Polygon'; coordinates: [number, number][][] }
  | { type: 'MultiPolygon'; coordinates: [number, number][][][] }

/** What a map has taken so far. */
export interface Used {
  /** Milliseconds of its threads together. */
  busy: number
  threads: number
  /** Bytes, on all threads. */
  memory: number
  /** Whether a graphics card draws it, and the bytes that it has of it there. */
  gpu: boolean
  gpuMemory: number
  files: number
  /** Of data, unpacked. */
  bytes: number
}

/** One change to the style. `value` is as in the MapLibre style specification. */
export type Change =
  | { do: 'add_source'; source: string; value: object }
  | { do: 'remove_source'; source: string }
  | { do: 'set_data'; source: string; value: object | string }
  | { do: 'add_layer'; value: object; before?: string }
  | { do: 'remove_layer'; layer: string }
  | { do: 'move_layer'; layer: string; before?: string }
  | { do: 'set_filter'; layer: string; value: unknown }
  | { do: 'set_property'; layer: string; key: string; value: unknown }
  | { do: 'set_zoom_range'; layer: string; least?: number; most?: number }
  | { do: 'set_feature_state'; source: string; source_layer?: string; id: number | string; value: object }
  /** Without a `key` everything about the feature, and without an `id` about all of them. */
  | { do: 'remove_feature_state'; source: string; source_layer?: string; id?: number | string; key?: string }
  | { do: 'set_global_state'; key: string; value: unknown }
  | { do: 'remove_image'; id: string }
  | { do: 'set_light'; value: object }
  | { do: 'set_sky'; value: object }
  | { do: 'set_terrain'; value: { source: string; exaggeration?: number } | null }
  | { do: 'set_projection'; value: { type: 'mercator' | 'globe' } }
  | { do: 'set_cross_source_collisions'; value: boolean }
  | { do: 'play' | 'pause'; source: string }

export interface BloodMapEvents {
  /** The style is there. Comes once more if the map broke down and started over, without the changes that were made. */
  open: Event
  move: Event
  /** A new picture is shown. `took` is milliseconds, `waiting` how many files it still lacks, `notes` what is wrong with the style. */
  picture: CustomEvent<{ took: number; waiting: number; notes: string[] }>
  /** `lngLat` is what is there on the ground, missing where there is sky. `place` is the same in widths of the world from
   * its north-west corner. */
  click: CustomEvent<{ x: number; y: number; lngLat?: [number, number]; place?: [number, number] }>
  /** Why there is no map yet, or none any more. What the network did not deliver is asked for again. */
  trouble: CustomEvent<string>
  used: CustomEvent<Used>
}

/** An element that stands on the map. */
export interface Pin {
  moveTo(place: [number, number]): void
  remove(): void
}

/** As in the index of a sprite. */
export interface ImageOptions {
  pixelRatio?: number
  sdf?: boolean
  stretchX?: [number, number][]
  stretchY?: [number, number][]
  content?: [number, number, number, number]
}

export class BloodMap extends EventTarget {
  constructor(container: Element, options: BloodMapOptions)
  /** Resolves when the style is there. Another one after `setStyle`. */
  readonly ready: Promise<this>
  /** Shows another style where the map is by now. Until there is a picture of it the last one stays. `open` comes again, for
   * the changes that it needs. */
  setStyle(style: string | object): Promise<this>
  /** Until the map is open, where it was told to be. */
  readonly view: View
  /** The view that is on the screen. While a map with something tall on it moves, that is a picture behind `view`, so this is
   * what something next to it or above it should go by. It changes with every `move` and every `picture`. */
  readonly shown: View
  /** Goes to a place at once. What is left out stays. A map that is not open yet will open there. */
  jumpTo(target: Partial<View>): void
  /** Goes there in `ms` milliseconds, 400 by default, or at once if the map is not open yet or whoever looks at it has asked
   * for less to move on the screen. */
  easeTo(target: Partial<View>, ms?: number): void
  /** The same for places that are far: it goes up first and then down again. Without `ms` it takes as long as is pleasant. */
  flyTo(target: Partial<View>, ms?: number): void
  /** Flies to where all of `bounds` is in view, turned and tilted as it is, with `padding` pixels left at every edge, 20 by
   * default, and no closer than `maxZoom`. At once with `ms: 0`, or if the map is not open yet. */
  fitBounds(bounds: Bounds, options?: { padding?: number; maxZoom?: number; ms?: number }): void
  /** Says anew how far one can go. What is left out has its default again. */
  setLimits(limits: Limits): void
  /** Does nothing until the map is open. */
  zoomBy(levels: number): void
  /** What is drawn at a point of the view, or within `reach` pixels of it, 3 by default, topmost first. With `layers`, only
   * what those draw. */
  featuresAt(x: number, y: number, options?: { layers?: string[]; reach?: number }): Promise<Feature[]>
  /** The same for all that is in `[[left, top], [right, bottom]]`, or in the whole view. A feature that is in several tiles
   * comes several times, each time as what of it is in one. */
  featuresIn(area?: [[number, number], [number, number]], options?: { layers?: string[] }): Promise<Feature[]>
  /** The `<video>` that plays a source, once the map has asked for it. It is muted at first. */
  video(source: string): HTMLVideoElement | undefined
  /** Has the map show what is on `picture`, or on the canvas that a canvas source names, as it is now. */
  show(source: string, picture?: ImageBitmapSource): Promise<void>
  /** Of a group of points, by the `cluster_id` among its properties: from which zoom level on it is shown as several, and
   * the points in it, at most `limit`, 10 by default, after the first `offset`. `null` if there is no such group any more. */
  cluster(source: string, id: number, options?: { limit?: number; offset?: number }): Promise<{ zoom: number; points: Feature[] } | null>
  /** Has `element` stand on the map at `[longitude, latitude]`, with its `side` there, `'bottom'` by default. It keeps its
   * size, and is hidden while the place cannot be seen, behind the globe or a hill. */
  pin(element: HTMLElement | SVGElement, place: [number, number], side?: 'bottom' | 'middle' | 'top' | 'left' | 'right'): Pin
  /** Where the ground at `[longitude, latitude]` is in the view, `[x, y]`. Undefined if that is behind the globe or the
   * camera, or the map is not open yet. Hills are not taken into account: what should stand on them is for `pin`. */
  project(place: [number, number]): [number, number] | undefined
  /** What is at a point of the view, `[longitude, latitude]`. Hills are not taken into account here either. */
  unproject(point: [number, number]): [number, number] | undefined
  /** Changes the style, as soon as the map is open. */
  change(what: Change): Promise<void>
  /** Has a PNG, JPEG or WebP, its address or its bytes, be the icon `name` for the symbols and patterns of the style. */
  addImage(name: string, picture: string | Blob | ArrayBuffer | ArrayBufferView, options?: ImageOptions): Promise<void>
  remove(): void
  addEventListener<K extends keyof BloodMapEvents>(type: K, listener: (event: BloodMapEvents[K]) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void
  removeEventListener<K extends keyof BloodMapEvents>(type: K, listener: (event: BloodMapEvents[K]) => void, options?: boolean | EventListenerOptions): void
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions): void
}
