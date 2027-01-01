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

export interface BloodMapOptions extends Partial<View> {
  /** The address of a MapLibre style. Where the map starts is up to it unless the other options say. */
  style: string
  /** Whether a graphics card may draw the map. Without one, or with `false`, several threads draw it. `true` by default. */
  gpu?: boolean
  /** CSS font families for Chinese, Japanese and Korean after those of the style, or `false` to load the letters from
   * the server instead. `'sans-serif'` by default. */
  localIdeographFontFamily?: string | false
}

export interface Feature {
  layer: string
  source: string
  sourceLayer: string
  id: number | null
  /** Numbers and truth values as text, too. */
  properties: Record<string, string>
}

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
  | { do: 'set_feature_state'; source: string; source_layer?: string; id: string; value: object }
  | { do: 'remove_feature_state'; source: string; source_layer?: string; id: string }
  | { do: 'set_global_state'; key: string; value: unknown }
  | { do: 'set_light'; value: object }
  | { do: 'set_sky'; value: object }
  | { do: 'set_terrain'; value: { source: string; exaggeration?: number } | null }
  | { do: 'set_projection'; value: { type: 'mercator' | 'globe' } }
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
  /** Why there is no map, or none any more. */
  trouble: CustomEvent<string>
  used: CustomEvent<Used>
}

/** An element that stands on the map. */
export interface Pin {
  moveTo(place: [number, number]): void
  remove(): void
}

export class BloodMap extends EventTarget {
  constructor(container: Element, options: BloodMapOptions)
  /** Resolves when the style is there. */
  readonly ready: Promise<this>
  /** Until the map is open, where it was told to be. */
  readonly view: View
  /** Goes to a place at once. What is left out stays. A map that is not open yet will open there. */
  jumpTo(target: Partial<View>): void
  /** Goes there in `ms` milliseconds, 400 by default, or at once if the map is not open yet. */
  easeTo(target: Partial<View>, ms?: number): void
  /** Does nothing until the map is open. */
  zoomBy(levels: number): void
  /** The features at a point of the view, topmost first. */
  featuresAt(x: number, y: number): Promise<Feature[]>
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
  remove(): void
  addEventListener<K extends keyof BloodMapEvents>(type: K, listener: (event: BloodMapEvents[K]) => void, options?: boolean | AddEventListenerOptions): void
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void
  removeEventListener<K extends keyof BloodMapEvents>(type: K, listener: (event: BloodMapEvents[K]) => void, options?: boolean | EventListenerOptions): void
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions): void
}
