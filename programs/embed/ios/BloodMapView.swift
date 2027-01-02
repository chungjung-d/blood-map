// A map in an app for iPhones and iPads.
//
//     let map = BloodMapView(style: URL(string: "https://tiles.openfreemap.org/styles/liberty")!)
//     map.start = .init(center: (126.978, 37.5665), zoom: 14)
//
// The map is drawn on a queue of its own. Until a new picture is there, the view moves, turns and tilts the last one.
import AVFoundation
import CoreVideo
import IOSurface
import OpenGLES
import OSLog
import UIKit

private let journal = Logger(subsystem: "org.bloodmap", category: "map")

/// Calls into the library, with Swift's types.
enum Core {
    static func grip(_ cam: [Double], _ round: Double, _ p: CGPoint) -> (Double, Double)? {
        var out = [0.0, 0.0]
        return view_grip(cam, cam.count, round, p.x, p.y, &out, 2) == 1 ? (out[0], out[1]) : nil
    }

    static func drag(_ cam: [Double], _ round: Double, _ place: (Double, Double), _ p: CGPoint) -> [Double] {
        var cam = cam
        view_drag(&cam, cam.count, round, place.0, place.1, p.x, p.y)
        return cam
    }

    static func zoom(_ cam: [Double], _ round: Double, _ by: Double, _ p: CGPoint) -> [Double] {
        var cam = cam
        view_zoom(&cam, cam.count, round, by, p.x, p.y)
        return cam
    }

    /// The view after `part`, from 0 to 1, of the way from one to another, and how long all of it is.
    static func fly(_ from: [Double], _ to: [Double], _ part: Double) -> (cam: [Double], length: Double) {
        var cam = from
        let length = view_fly(from, from.count, to, to.count, part, &cam, cam.count)
        return (cam, length)
    }

    static func fit(_ cam: [Double], _ round: Double, _ a: BloodMapView.Area, _ room: Double) -> [Double] {
        var cam = cam
        view_fit(&cam, cam.count, round, a.west, a.south, a.east, a.north, room)
        return cam
    }

    /// `limits` are the lowest and the highest zoom level and pitch, and maybe the west, south, east and north of an area.
    static func limit(_ cam: [Double], _ round: Double, _ limits: [Double]) -> [Double] {
        var cam = cam
        view_limit(&cam, cam.count, round, limits, limits.count)
        return cam
    }

    static func place(_ cam: [Double], _ round: Double, _ p: CGPoint) -> (longitude: Double, latitude: Double)? {
        var out = [0.0, 0.0]
        return view_place(cam, cam.count, round, p.x, p.y, &out, 2) == 1 ? (out[0], out[1]) : nil
    }

    static func spot(_ cam: [Double], _ round: Double, _ place: (longitude: Double, latitude: Double)) -> CGPoint? {
        var out = [0.0, 0.0]
        return view_spot(cam, cam.count, round, place.longitude, place.latitude, &out, 2) == 1 ? CGPoint(x: out[0], y: out[1]) : nil
    }

    /// Lays the picture of `seen`, drawn `margin` points larger all around, into `cam`.
    static func over(_ cam: [Double], _ seen: [Double], _ margin: Double, _ round: Double) -> CATransform3D {
        var m = [1, 0, -margin, 0, 1, -margin, 0, 0, 1]
        _ = view_over(cam, cam.count, seen, seen.count, margin, round, &m, 9)
        var t = CATransform3DIdentity
        (t.m11, t.m12, t.m14) = (m[0] / m[8], m[3] / m[8], m[6] / m[8])
        (t.m21, t.m22, t.m24) = (m[1] / m[8], m[4] / m[8], m[7] / m[8])
        (t.m41, t.m42, t.m44) = (m[2] / m[8], m[5] / m[8], 1)
        return t
    }
}

private struct Trouble: Error { var what: String }

/// What the library said last, `n` bytes.
private func said(_ map: UInt64, _ n: UInt32) -> String {
    var bytes = [UInt8](repeating: 0, count: Int(n))
    map_answer(map, &bytes, bytes.count)
    return String(decoding: bytes, as: UTF8.self)
}

/// Draws with the graphics card, on surfaces that the system shows without a copy. Only one queue may use it.
private final class Card {
    private struct Pane {
        var surface: IOSurface
        /// Keeps what the card knows of the surface.
        var texture: CVOpenGLESTexture?
        var name: GLuint = 0
        var frame: GLuint = 0
    }

    private static let waste = UInt64(UInt(bitPattern: unsafeBitCast(glInvalidateFramebuffer as @convention(c) (GLenum, GLsizei, UnsafePointer<GLenum>?) -> Void, to: UnsafeRawPointer.self)))
    private let context: EAGLContext
    private let cache: CVOpenGLESTextureCache
    private var panes: [Pane] = []

    init?() {
        var cache: CVOpenGLESTextureCache?
        guard let context = EAGLContext(api: .openGLES3), CVOpenGLESTextureCacheCreate(nil, nil, context, nil, &cache) == kCVReturnSuccess, let cache else { return nil }
        (self.context, self.cache) = (context, cache)
    }

    /// A picture of `map` that is in use until whoever shows it says otherwise.
    func draw(_ map: UInt64, _ now: Double, _ margin: Double, _ w: Int, _ h: Int) throws -> IOSurface {
        // The app may have a context of its own.
        let before = EAGLContext.current()
        guard EAGLContext.setCurrent(context) else { throw Trouble(what: "the context cannot be used") }
        defer { EAGLContext.setCurrent(before) }
        let pane = try pane(w, h)
        let n = map_paint(map, now, UInt32(margin), pane.frame, Self.waste)
        if n > 0 { throw Trouble(what: said(map, n)) }
        // Whoever shows the picture does not know when the card is done with it.
        glFinish()
        #if targetEnvironment(simulator)
        copy(pane)
        #endif
        let error = glGetError()
        if error != GL_NO_ERROR { throw Trouble(what: "OpenGL says \(error)") }
        pane.surface.incrementUseCount()
        return pane.surface
    }

    /// One that is not on the screen.
    private func pane(_ w: Int, _ h: Int) throws -> Pane {
        panes.removeAll { p in
            if p.surface.isInUse || (p.surface.width == w && p.surface.height == h) { return false }
            drop(p)
            return true
        }
        CVOpenGLESTextureCacheFlush(cache, 0)
        if let free = panes.first(where: { !$0.surface.isInUse && $0.surface.width == w && $0.surface.height == h }) { return free }
        var buffer: CVPixelBuffer?
        let wishes = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary, kCVPixelBufferOpenGLESCompatibilityKey: true] as CFDictionary
        let made = CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_32BGRA, wishes, &buffer)
        guard let buffer, let surface = CVPixelBufferGetIOSurface(buffer)?.takeUnretainedValue() else { throw Trouble(what: "no surface (\(made))") }
        var new = Pane(surface: surface as IOSurface)
        #if targetEnvironment(simulator)
        // There the card cannot draw on what the system shows.
        glGenTextures(1, &new.name)
        glActiveTexture(GLenum(GL_TEXTURE0))
        glBindTexture(GLenum(GL_TEXTURE_2D), new.name)
        glTexStorage2D(GLenum(GL_TEXTURE_2D), 1, GLenum(GL_RGBA8), GLsizei(w), GLsizei(h))
        #else
        let status = CVOpenGLESTextureCacheCreateTextureFromImage(nil, cache, buffer, nil, GLenum(GL_TEXTURE_2D), GL_RGBA, GLsizei(w), GLsizei(h), GLenum(GL_BGRA_EXT), GLenum(GL_UNSIGNED_BYTE), 0, &new.texture)
        guard let texture = new.texture else { throw Trouble(what: "the surface cannot be drawn on (\(status))") }
        new.name = CVOpenGLESTextureGetName(texture)
        #endif
        // The buffer counts as a use as long as it is there. Only those who show it shall count.
        new.surface.decrementUseCount()
        glGenFramebuffers(1, &new.frame)
        glBindFramebuffer(GLenum(GL_FRAMEBUFFER), new.frame)
        glFramebufferTexture2D(GLenum(GL_FRAMEBUFFER), GLenum(GL_COLOR_ATTACHMENT0), GLenum(GL_TEXTURE_2D), new.name, 0)
        guard glCheckFramebufferStatus(GLenum(GL_FRAMEBUFFER)) == GLenum(GL_FRAMEBUFFER_COMPLETE) else {
            drop(new)
            throw Trouble(what: "the surface is not complete")
        }
        panes.append(new)
        return new
    }

    private func drop(_ pane: Pane) {
        var pane = pane
        pane.surface.incrementUseCount()
        glDeleteFramebuffers(1, &pane.frame)
        if pane.texture == nil { glDeleteTextures(1, &pane.name) }
    }

    #if targetEnvironment(simulator)
    private func copy(_ pane: Pane) {
        let to = pane.surface
        to.lock(options: [], seed: nil)
        glBindFramebuffer(GLenum(GL_READ_FRAMEBUFFER), pane.frame)
        glPixelStorei(GLenum(GL_PACK_ROW_LENGTH), GLint(to.bytesPerRow / 4))
        glReadPixels(0, 0, GLsizei(to.width), GLsizei(to.height), GLenum(GL_BGRA_EXT), GLenum(GL_UNSIGNED_BYTE), to.baseAddress)
        glPixelStorei(GLenum(GL_PACK_ROW_LENGTH), 0)
        to.unlock(options: [], seed: nil)
    }
    #endif
}

/// A picture of the map, and what it shows.
private struct Shot {
    /// A `CGImage`, or the `IOSurface` that the graphics card drew on.
    var image: Any
    var cam: [Double]
    var margin: Double
    var round: Double
    /// Whether it is shown as it is, and when the view was there.
    var plain: Bool
    var when: Double
    var credit: String
    var waiting: Int
    /// Where the pins are in it, by number, without the margin. Those that cannot be seen are missing.
    var spots: [Int: CGPoint]
}

/// The half that owns the map. Everything happens on `queue`.
private final class Painter {
    let queue = DispatchQueue(label: "blood-map", qos: .userInteractive)
    var opened: (([Double]) -> Void)?
    /// Has a last look at what is fetched, on `queue`.
    var prepare: ((inout URLRequest) -> Void)?
    var drew: ((Shot) -> Void)?
    var failed: ((String) -> Void)?
    /// Hears where the pins are in the last picture after they have changed.
    var pinned: (([Int: CGPoint]) -> Void)?

    private var map: UInt64 = 0
    /// Whether its style is there, and how many maps there were before it.
    private var open = false
    /// Why it is not, as others were last told.
    private var told = ""
    private var past = 0
    private var options: [String: Any] = [:]
    private var size = (width: 1.0, height: 1.0, scale: 1.0)
    private var cam: [Double]?
    /// When it was there.
    private var when = 0.0
    private var moving = false
    private var dirty = true
    /// Something arrived since the last picture, and when that was done.
    private var news = false
    private var drawn = 0.0
    /// When the last picture was begun.
    private var begun = 0.0
    private var seen: (cam: [Double], scale: Double, margin: Double)?
    private var cost = 0.0
    /// The same for the last few pictures, and whether that is less than `brief`.
    private var costs: [Double] = []
    private var quick = false
    private var waiting: [String] = []
    private var flying = 0
    private var card: Card?
    /// In the background nothing may use the graphics card, and nobody would see it.
    private var asleep = false
    /// The videos that played when that began, on the main queue.
    private var paused: [Reel] = []
    private let pen = Pen()
    /// Those that are not drawn yet.
    private var letters: [String] = []
    /// What moves on the map, by source, with the address that a first picture is the answer to. Without a video it is a
    /// canvas, which the app has.
    private var moves: [String: (reel: Reel?, asked: String?)] = [:]
    /// What plays the videos, on the main queue.
    private(set) var players: [String: Reel] = [:]
    /// What stands on the map: numbers, and longitudes and latitudes.
    private var pins: (names: [Int], places: [Double]) = ([], [])
    private var queued = false
    private var later: DispatchWorkItem?
    private let started = CACurrentMediaTime()

    /// In the simulator the processor plays the graphics card, and takes far longer than all cores do without.
    #if targetEnvironment(simulator)
    private static let hasCard = false
    #else
    private static let hasCard = true
    #endif
    private static let margin = 64.0
    private static let atOnce = 16
    private static let slow = 0.045
    /// If pictures of a map that is not flat take less than this, they are shown as they are instead of moving them to
    /// where the view has come to: that would bend buildings.
    private static let brief = 0.03
    /// Seconds of work on what came in, and as long again on letters, before anything else gets a turn; and how many while
    /// the graphics card draws a map that moves, of which some screens show 120 pictures a second.
    private static let turn = 0.012
    private static let glance = 0.002
    /// While a map loads, this many times as long as a picture takes goes by before the next: what arrives counts
    /// for more than pictures of half a map.
    private static let patience = 3.0
    /// What changes by itself is drawn anew after this many seconds, as long as most screens show a picture.
    private static let frame = 1.0 / 60

    deinit { map_free(map) }

    func open(_ style: URL, _ start: BloodMapView.Start, _ eastern: Bool, _ gpu: Bool?, _ size: (Double, Double, Double)) {
        queue.async { [self] in
            self.size = size
            card = gpu ?? Self.hasCard ? Card() : nil
            journal.notice("\(self.card == nil ? "all cores draw" : "the graphics card draws")")
            options = ["letters": true, "eastern": eastern, "plays": true]
            if let c = start.center { options["center"] = [c.longitude, c.latitude] }
            if let z = start.zoom { options["zoom"] = z }
            if let b = start.bearing { options["bearing"] = b }
            if let p = start.pitch { options["pitch"] = p }
            begin(style)
        }
    }

    /// Has another style where the map is by now.
    func restyle(_ style: URL) {
        queue.async { [self] in
            map_free(map)
            // What the card has is of the other map.
            if card != nil { card = Card() }
            (open, told, past, waiting, letters, moves) = (false, "", past + 1, [], [], [:])
            DispatchQueue.main.async { self.still() }
            if let cam { options.merge(["center": [cam[0], cam[1]], "zoom": cam[2], "bearing": cam[3], "pitch": cam[4], "roll": cam[5]]) { $1 } }
            begin(style)
        }
    }

    private func begin(_ style: URL) {
        options["scale"] = size.scale
        let json = Array((try? JSONSerialization.data(withJSONObject: options)) ?? Data("{}".utf8))
        let url = Array(style.absoluteString.utf8)
        map = map_new(url, url.count, json, json.count)
        resize()
        soon()
    }

    func resize(_ new: (Double, Double, Double)) {
        queue.async { [self] in
            size = new
            dirty = true
            resize()
            soon()
        }
    }

    /// Returns when nothing is drawn any more.
    func sleep() {
        paused = players.values.filter { $0.player.rate > 0 }
        for reel in paused { reel.player.pause() }
        queue.sync { asleep = true }
    }

    func wake() {
        for reel in paused { reel.player.play() }
        paused = []
        queue.async { [self] in
            asleep = false
            soon()
        }
    }

    func look(_ cam: [Double], moving: Bool) {
        let when = CACurrentMediaTime()
        queue.async { [self] in
            (self.cam, self.when) = (cam, when)
            self.moving = moving
            soon()
        }
    }

    func pin(_ names: [Int], _ places: [Double]) {
        queue.async { [self] in
            pins = (names, places)
            guard let seen else { return }
            let spots = spots(seen.cam)
            DispatchQueue.main.async { [pinned] in pinned?(spots) }
        }
    }

    private func spots(_ cam: [Double]) -> [Int: CGPoint] {
        let n = pins.names.count
        if n == 0 { return [:] }
        var out = [Double](repeating: 0, count: n * 3)
        map_spots(map, cam, cam.count, pins.places, pins.places.count, &out, out.count)
        var spots: [Int: CGPoint] = [:]
        for (i, name) in pins.names.enumerated() where out[i * 3 + 2] == 1 { spots[name] = CGPoint(x: out[i * 3], y: out[i * 3 + 1]) }
        return spots
    }

    /// Plays what the map has asked for, until it is not there any more.
    private func begin(_ live: Live, _ asked: String) {
        moves[live.source] = (nil, asked)
        guard let kinds = live.video?.map(prepared) else { return }
        DispatchQueue.main.async { [weak self, past] in
            guard let self else { return }
            let name = live.source
            self.players[name]?.stop()
            let reel = Reel(kinds) { [weak self] in
                self?.queue.async {
                    guard let self, past == self.past, self.moves.removeValue(forKey: name) != nil else { return }
                    journal.error("the system cannot play the video of \(name, privacy: .public)")
                    self.give(asked, Data(), 404)
                    self.soon()
                }
            }
            self.players[name] = reel
            self.queue.async {
                guard past == self.past, self.moves[name]?.asked == asked else { return DispatchQueue.main.async { reel.stop() } }
                self.moves[name]?.reel = reel
                self.soon()
            }
        }
    }

    private func prepared(_ url: URL) -> URL {
        var request = URLRequest(url: url)
        prepare?(&request)
        return request.url ?? url
    }

    /// Stops all videos. For the main queue.
    func still() {
        for reel in players.values { reel.stop() }
        (players, paused) = ([:], [])
    }

    /// Lays the newest pictures of the videos on the map.
    private func play() {
        for (name, it) in moves {
            guard let reel = it.reel, let (pixels, w, h) = reel.picture() else { continue }
            if !show(name, pixels, w, h) {
                moves[name] = nil
                DispatchQueue.main.async { [self] in
                    reel.stop()
                    if players[name] === reel { players[name] = nil }
                }
            } else if it.asked != nil { journal.notice("the video of \(name, privacy: .public) plays") }
        }
    }

    /// Has a picture of red, green, blue and alpha be what source `name` shows. Says no if there is no such source.
    private func show(_ name: String, _ pixels: [UInt8], _ w: Int, _ h: Int) -> Bool {
        let source = Array(name.utf8)
        if let asked = moves[name]?.asked {
            let url = Array(asked.utf8)
            map_picture(map, url, url.count, pixels, pixels.count, UInt32(w), UInt32(h))
            moves[name]?.asked = nil
        } else if map_show(map, source, source.count, pixels, pixels.count, UInt32(w), UInt32(h)) != 1 { return false }
        dirty = true
        return true
    }

    /// The same with one of the app's own. The answer comes on the main queue, empty if all went well.
    func show(_ name: String, _ picture: CGImage, _ done: @escaping (String) -> Void) {
        queue.async { [self] in
            let (w, h) = (picture.width, picture.height)
            var pixels = [UInt8](repeating: 0, count: w * h * 4)
            pixels.withUnsafeMutableBytes {
                CGContext(data: $0.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?
                    .draw(picture, in: CGRect(x: 0, y: 0, width: w, height: h))
            }
            // The map wants colours that are not darkened by their alpha.
            for i in stride(from: 0, to: pixels.count, by: 4) where pixels[i + 3] > 0 && pixels[i + 3] < 255 {
                for k in i..<i + 3 { pixels[k] = UInt8(min(Int(pixels[k]) * 255 / Int(pixels[i + 3]), 255)) }
            }
            let there = show(name, pixels, w, h)
            soon()
            DispatchQueue.main.async { done(there ? "" : "there is no source `\(name)` in the view that shows pictures") }
        }
    }

    /// Changes the style as `map_change` says. The answer comes on the main queue, empty if all went well.
    func change(_ what: [String: Any], _ done: @escaping (String) -> Void) {
        if let name = what["source"] as? String, let reel = players[name], let does = what["do"] as? String, does == "play" || does == "pause" {
            if does == "play" { reel.player.play() } else { reel.player.pause() }
            return done("")
        }
        queue.async { [self] in
            let json = Array((try? JSONSerialization.data(withJSONObject: what)) ?? Data())
            let wrong = answer(map_change(map, json, json.count))
            dirty = true
            soon()
            DispatchQueue.main.async { done(wrong) }
        }
    }

    func image(_ name: String, _ picture: Data, _ ratio: Double, _ done: @escaping (String) -> Void) {
        queue.async { [self] in
            let (name, bytes, options) = (Array(name.utf8), [UInt8](picture), Array("{\"pixelRatio\": \(ratio)}".utf8))
            let wrong = answer(map_image(map, name, name.count, bytes, bytes.count, options, options.count))
            dirty = true
            soon()
            DispatchQueue.main.async { done(wrong) }
        }
    }

    func find(_ what: [String: Any], _ done: @escaping (Any?) -> Void) {
        queue.async { [self] in
            let json = Array((try? JSONSerialization.data(withJSONObject: what)) ?? Data())
            let found = try? JSONSerialization.jsonObject(with: Data(answer(map_find(map, json, json.count)).utf8))
            DispatchQueue.main.async { done(found) }
        }
    }

    private func resize(_ scale: Double? = nil) { map_size(map, UInt32(size.width), UInt32(size.height), scale ?? size.scale) }

    private func answer(_ n: UInt32) -> String { said(map, n) }

    private var now: Double { (CACurrentMediaTime() - started) * 1000 }

    /// Takes a turn once everything that is waiting was heard.
    private func soon() {
        if queued { return }
        queued = true
        queue.async { [self] in
            queued = false
            turn()
        }
    }

    /// The same in so many seconds, and not when it was last asked for.
    private func soon(in rest: Double) {
        later?.cancel()
        let turn = DispatchWorkItem { [weak self] in self?.soon() }
        later = turn
        queue.asyncAfter(deadline: .now() + max(rest, 0), execute: turn)
    }

    private func fetch() {
        while !waiting.isEmpty, flying < Self.atOnce {
            let text = waiting.removeFirst()
            // The view may have moved on.
            let name = Array(text.utf8)
            guard map_wants(map, name, name.count) == 1 else { continue }
            if let live = text.hasPrefix(Live.prefix) ? Live(text) : nil { begin(live, text); continue }
            guard let url = URL(string: text) else { give(text, Data(), 404); continue }
            flying += 1
            var request = URLRequest(url: url)
            prepare?(&request)
            URLSession.shared.dataTask(with: request) { [weak self, past] data, response, _ in
                // A file, for instance of the app, has no status.
                let status = (response as? HTTPURLResponse)?.statusCode ?? (url.isFileURL && data != nil ? 200 : 0)
                self?.queue.async {
                    guard let self else { return }
                    self.flying -= 1
                    if past == self.past { self.give(text, data ?? Data(), UInt32(status)) }
                    self.fetch()
                    self.soon()
                }
            }.resume()
        }
    }

    private func give(_ url: String, _ data: Data, _ status: UInt32) {
        let (name, bytes) = (Array(url.utf8), [UInt8](data))
        map_give(map, name, name.count, bytes, bytes.count, status)
    }

    private func turn() {
        if asleep { return }
        if let cam { map_look(map, cam[0], cam[1], cam[2], cam[3], cam[4], cam[5]) }
        // Work what came into the map, but let others be heard now and then.
        let start = CACurrentMediaTime()
        let most = moving && card != nil ? Self.glance : Self.turn
        var more = false
        while map_take(map) == 1 {
            news = true
            if CACurrentMediaTime() - start > most { more = true; break }
        }
        play()
        let asks = answer(map_asks(map, now)).split(separator: "\n").map(String.init)
        // What the newest view needs comes first.
        waiting = asks.filter { !Pen.draws($0) } + waiting
        fetch()
        letters += asks.filter(Pen.draws)
        while !letters.isEmpty, CACurrentMediaTime() - start < most * 2 {
            let letter = letters.removeFirst()
            give(letter, pen.draw(letter), 200)
            more = true
        }
        more = more || !letters.isEmpty
        let state = self.state()
        if !open {
            guard state["open"] as? Bool == true else {
                if let what = state["trouble"] as? String, !what.isEmpty, what != told {
                    told = what
                    DispatchQueue.main.async { [failed] in failed?(what) }
                }
                if flying == 0, state["waiting"] as? Int ?? 0 > 0 { soon(in: 1) }
                return
            }
            open = true
            let first = cam ?? ["lng", "lat", "zoom", "bearing", "pitch", "roll"].map { state[$0] as? Double ?? 0 } + [size.width, size.height]
            cam = first
            dirty = true
            DispatchQueue.main.async { [opened] in opened?(first) }
        }
        guard let cam else { return }
        let view = Array(cam[0..<6]) + [size.width, size.height]
        let still = !moving && !more
        let animated = state["moving"] as? Bool ?? false
        let full = seen.map { $0.cam == view && $0.scale == size.scale && (card != nil || $0.margin == 0) } ?? false
        let lacking = state["waiting"] as? Int ?? 0
        let rest = more || lacking > 0 ? drawn + cost * Self.patience - CACurrentMediaTime() : 0
        // What changes by itself does so no more often than one can see. Who moves the map is not kept waiting.
        let due = dirty || animated || (news && rest <= 0)
        let draws = seen?.cam != view || (still && !full) || (due && CACurrentMediaTime() >= begun + Self.frame)
        if draws, draw(view, still, state) > 0 { more = true }
        if more { return soon() }
        // Once the map rests there should be a better picture than those of the way there.
        var next = Double.infinity
        if let better = state["due"] as? Double, better > 0 { next = better / 1000 }
        if animated || (due && !draws) {
            next = min(next, begun + Self.frame - CACurrentMediaTime())
        } else if news {
            next = min(next, rest)
        } else if lacking > 0, flying == 0 {
            // The network failed; the map knows when to ask again.
            next = min(next, 1)
        }
        // A video that stands still may be wound to another moment.
        for case let reel? in moves.values.map(\.reel) { next = min(next, reel.player.rate > 0 ? Self.frame : 0.1) }
        if next < .infinity { soon(in: next) }
    }

    /// How the map is doing.
    private func state() -> [String: Any] {
        (try? JSONSerialization.jsonObject(with: Data(answer(map_state(map)).utf8))) as? [String: Any] ?? [:]
    }

    /// Draws the map, and says how much the picture lacks. That may be here already, and only have taken too long.
    private func draw(_ view: [Double], _ still: Bool, _ state: [String: Any]) -> Int {
        // For a card, pictures of another size are more work than the pixels that nobody sees.
        let margin = still && card == nil ? 0 : Self.margin
        // A picture that takes long is drawn with fewer pixels while the map turns or changes its size.
        let pans = seen.map { $0.cam[2..<6] == view[2..<6] } ?? true
        let scale = still || pans || cost < Self.slow ? size.scale : max(1, size.scale / 2)
        resize(scale)
        let (w, h) = (Int(((size.width + margin * 2) * scale).rounded()), Int(((size.height + margin * 2) * scale).rounded()))
        let start = CACurrentMediaTime()
        begun = start
        var image: Any?
        do { image = try card?.draw(map, now, margin, w, h) } catch {
            journal.error("the graphics card failed; all cores draw: \((error as? Trouble)?.what ?? "", privacy: .public)")
            card = nil
            map_forget(map)
        }
        image = image ?? plain(margin, w, h)
        if scale == size.scale {
            cost = CACurrentMediaTime() - start
            costs = costs.suffix(4) + [cost]
            // One that took long by way of exception changes nothing.
            quick = costs.sorted()[costs.count / 2] < Self.brief * (quick ? 1.5 : 1)
        } else { resize() }
        dirty = false
        news = false
        drawn = CACurrentMediaTime()
        seen = (view, scale, margin)
        let lacking = self.state()["waiting"] as? Int ?? 0
        guard let image else { return lacking }
        let shot = Shot(image: image, cam: view, margin: margin, round: state["round"] as? Double ?? 0, plain: quick && state["deep"] as? Bool ?? false, when: when, credit: state["credit"] as? String ?? "", waiting: lacking, spots: spots(view))
        DispatchQueue.main.async { [drew] in drew?(shot) }
        return lacking
    }

    /// The map as all cores draw it.
    private func plain(_ margin: Double, _ w: Int, _ h: Int) -> CGImage? {
        var pixels = Data(count: w * h * 4)
        pixels.withUnsafeMutableBytes { map_draw(map, now, UInt32(margin), $0.bindMemory(to: UInt8.self).baseAddress!, w * h * 4) }
        guard let from = CGDataProvider(data: pixels as CFData) else { return nil }
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: from, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }
}

public final class BloodMapView: UIView, UIGestureRecognizerDelegate {
    /// A view that stands on the map, until it is removed.
    public final class Pin {
        fileprivate let view: UIView
        fileprivate let anchor: CGPoint
        fileprivate var place: (longitude: Double, latitude: Double)
        fileprivate var spot: CGPoint?
        fileprivate weak var map: BloodMapView?

        fileprivate init(_ view: UIView, _ place: (longitude: Double, latitude: Double), _ anchor: CGPoint, _ map: BloodMapView) { (self.view, self.place, self.anchor, self.map) = (view, place, anchor, map) }

        public func move(to place: (longitude: Double, latitude: Double)) {
            self.place = place
            map?.tellPins()
        }

        public func remove() {
            guard let map, let n = map.pins.first(where: { $0.value === self })?.key else { return }
            map.pins[n] = nil
            view.removeFromSuperview()
            map.tellPins()
        }
    }

    /// Where the map begins, or goes to. What is left out is as the style says, or stays.
    public struct Start {
        public var center: (longitude: Double, latitude: Double)?
        public var zoom: Double?
        public var bearing: Double?
        public var pitch: Double?
        public init(center: (Double, Double)? = nil, zoom: Double? = nil, bearing: Double? = nil, pitch: Double? = nil) {
            (self.center, self.zoom, self.bearing, self.pitch) = (center.map { ($0.0, $0.1) }, zoom, bearing, pitch)
        }
    }

    /// Part of the world, in degrees. Across the 180th meridian if `east` is less than `west`.
    public struct Area {
        public var west, south, east, north: Double
        public init(west: Double, south: Double, east: Double, north: Double) { (self.west, self.south, self.east, self.north) = (west, south, east, north) }
    }

    public var start = Start()
    /// How close and how far one can go.
    public var zoomRange = -2.0...22.0 { didSet { limit() } }
    /// How far one can tilt the map, in degrees.
    public var maxPitch = 85.0 { didSet { limit() } }
    /// Nothing outside of this can be looked at, unless the map is a globe: then its middle stays in there.
    public var maxArea: Area? { didSet { limit() } }
    /// Whether the phone's fonts draw what China, Japan and Korea write, which is a lot to load. Before the view is on
    /// screen. Scripts whose letters a font has to put together are always drawn with them.
    public var drawsIdeographs = true
    /// Whether the graphics card draws, with OpenGL ES, or all cores do. Before the view is on screen. Without this the
    /// card does, but in the simulator.
    public var usesGPU: Bool?
    /// Somebody tapped: the point, and the features there, topmost first.
    public var onTap: ((CGPoint, [[String: Any]]) -> Void)?
    /// The style is there, the first or another one. Changes of it are for here.
    public var onOpen: (() -> Void)?
    /// The view has changed.
    public var onMove: (() -> Void)?
    /// The style cannot be used.
    public var onTrouble: ((String) -> Void)?
    /// Has a last look at every request before it goes out, for instance to add a key. Before the view is on screen. It is
    /// called on a queue of the map's.
    public var prepare: ((inout URLRequest) -> Void)?

    private var style: URL
    private let painter = Painter()
    private let picture = CALayer()
    private let credit = UILabel()
    /// Longitude, latitude, zoom, bearing, pitch, roll, width and height.
    private var cam: [Double]?
    private var seen: Shot?
    /// Since when the picture is behind the view, and how many seconds it may be before it is moved there, if it is not flat.
    private var behind: Double?
    private static let late = 0.1
    private var held: (Double, Double)?
    private var pins: [Int: Pin] = [:]
    private var lastPin = 0
    private var opened = false
    /// What was asked for before the map was open.
    private var early: (() -> Void)?
    private var rest: DispatchWorkItem?
    private var glide: CADisplayLink?
    private var step: ((Double) -> Bool)?
    private var began = 0.0

    public init(style: URL) {
        self.style = style
        super.init(frame: .zero)
        backgroundColor = UIColor(red: 0.92, green: 0.92, blue: 0.9, alpha: 1)
        clipsToBounds = true
        isMultipleTouchEnabled = true
        accessibilityLabel = "Map"
        picture.anchorPoint = .zero
        picture.isOpaque = true
        layer.addSublayer(picture)
        credit.font = .systemFont(ofSize: 10)
        credit.textColor = .darkGray
        credit.backgroundColor = UIColor.white.withAlphaComponent(0.8)
        addSubview(credit)
        painter.opened = { [weak self] in
            guard let self else { return }
            // Another style changes nothing about where the map is.
            if self.cam == nil { self.cam = $0 }
            self.limit()
            self.early?()
            self.early = nil
            self.onOpen?()
        }
        painter.drew = { [weak self] in self?.show($0) }
        painter.pinned = { [weak self] in
            self?.stand($0)
            self?.place()
        }
        painter.failed = { [weak self] in
            self?.credit.text = $0
            self?.setNeedsLayout()
            self?.onTrouble?($0)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(leaves), name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(returns), name: UIApplication.willEnterForegroundNotification, object: nil)
        if UIApplication.shared.applicationState == .background { painter.sleep() }
        for g in [UIPanGestureRecognizer(target: self, action: #selector(panned)), UIPinchGestureRecognizer(target: self, action: #selector(pinched)), UIRotationGestureRecognizer(target: self, action: #selector(turned))] {
            g.delegate = self
            addGestureRecognizer(g)
        }
        let tilt = UIPanGestureRecognizer(target: self, action: #selector(tilted))
        (tilt.minimumNumberOfTouches, tilt.maximumNumberOfTouches) = (2, 2)
        tilt.delegate = self
        addGestureRecognizer(tilt)
        let twice = UITapGestureRecognizer(target: self, action: #selector(tappedTwice))
        twice.numberOfTapsRequired = 2
        addGestureRecognizer(twice)
        let once = UITapGestureRecognizer(target: self, action: #selector(tapped))
        once.require(toFail: twice)
        addGestureRecognizer(once)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not there: make it with init(style:)") }

    @objc private func leaves() { painter.sleep() }

    @objc private func returns() { painter.wake() }

    override public func layoutSubviews() {
        super.layoutSubviews()
        let fits = credit.sizeThatFits(bounds.size)
        credit.frame = CGRect(x: bounds.maxX - fits.width - safeAreaInsets.right - 4, y: bounds.maxY - fits.height - safeAreaInsets.bottom - 2, width: fits.width, height: fits.height)
        guard bounds.width > 0, bounds.height > 0 else { return }
        // Whole numbers, as the map counts; what goes beyond the edge does not show.
        let size = (Double(bounds.width.rounded(.up)), Double(bounds.height.rounded(.up)), Double(window?.screen.scale ?? UIScreen.main.scale))
        if !opened {
            opened = true
            painter.prepare = prepare
            painter.open(style, start, drawsIdeographs, usesGPU, size)
        } else if let c = cam, c[6] != size.0 || c[7] != size.1 {
            painter.resize(size)
            aim(Array(c[0..<6]) + [size.0, size.1])
        }
    }

    private func show(_ shot: Shot) {
        let old = seen
        seen = shot
        behind = shot.cam == cam ? nil : shot.when
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        picture.contents = shot.image
        picture.transform = CATransform3DIdentity
        picture.frame = CGRect(x: 0, y: 0, width: shot.cam[6] + shot.margin * 2, height: shot.cam[7] + shot.margin * 2)
        stand(shot.spots)
        place()
        CATransaction.commit()
        // The system counts for itself as long as it shows a surface.
        (old?.image as? IOSurface)?.decrementUseCount()
        if credit.text != shot.credit {
            credit.text = shot.credit
            setNeedsLayout()
        }
    }

    /// Lays the last picture where it belongs in the view as it is now.
    private func place() {
        guard let cam, let seen else { return }
        // What stands on the ground would bend if the picture was moved with that. If the next is on its way, better wait.
        let waits = seen.plain && seen.cam[6...] == cam[6...] && behind.map { CACurrentMediaTime() - $0 < Self.late } ?? true
        let t = waits ? CATransform3DMakeTranslation(-seen.margin, -seen.margin, 0) : Core.over(cam, seen.cam, seen.margin, seen.round)
        picture.transform = t
        // What stands on the map goes along. At rest it does so on whole pixels, to be sharp.
        let fine: CGFloat = behind == nil ? window?.screen.scale ?? 1 : 0
        for pin in pins.values {
            guard let spot = pin.spot else { pin.view.isHidden = true; continue }
            let (x, y) = (spot.x + seen.margin, spot.y + seen.margin)
            let w = t.m14 * x + t.m24 * y + t.m44
            pin.view.isHidden = w <= 0
            if w <= 0 { continue }
            let size = pin.view.bounds.size
            var left: CGFloat = (t.m11 * x + t.m21 * y + t.m41) / w - pin.anchor.x * size.width
            var top: CGFloat = (t.m12 * x + t.m22 * y + t.m42) / w - pin.anchor.y * size.height
            if fine > 0 { (left, top) = ((left * fine).rounded() / fine, (top * fine).rounded() / fine) }
            pin.view.center = CGPoint(x: left + size.width / 2, y: top + size.height / 2)
        }
    }

    private func stand(_ spots: [Int: CGPoint]) { for (n, pin) in pins { pin.spot = spots[n] } }

    private func tellPins() {
        let all = pins.sorted { $0.key < $1.key }
        painter.pin(all.map(\.key), all.flatMap { [$0.value.place.longitude, $0.value.place.latitude] })
    }

    /// Has `view` stand on the map, with the point of it there that `anchor` says: by default the middle of its lower edge,
    /// of a width and height of 1. It is hidden while the place cannot be seen, behind the globe or a hill.
    @discardableResult
    public func pin(_ view: UIView, at place: (longitude: Double, latitude: Double), anchor: CGPoint = CGPoint(x: 0.5, y: 1)) -> Pin {
        let pin = Pin(view, place, anchor, self)
        if view.bounds.isEmpty { view.sizeToFit() }
        view.isHidden = true
        insertSubview(view, belowSubview: credit)
        lastPin += 1
        pins[lastPin] = pin
        tellPins()
        return pin
    }

    /// Where a place on the ground is in the view, or nil if that is behind the globe or the camera. Hills are not taken into
    /// account: what should stand on them is for `pin`.
    public func project(_ place: (longitude: Double, latitude: Double)) -> CGPoint? { cam.flatMap { Core.spot($0, round, place) } }

    /// What is at a point of the view. Hills are not taken into account here either.
    public func unproject(_ point: CGPoint) -> (longitude: Double, latitude: Double)? { cam.flatMap { Core.place($0, round, point) } }

    /// Shows `wish`, or what comes closest to it that the limits allow. The map counts as moving until nothing has come for a moment.
    private func aim(_ wish: [Double]) {
        let new = Core.limit(wish, round, limits)
        cam = new
        behind = behind ?? CACurrentMediaTime()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        place()
        CATransaction.commit()
        painter.look(new, moving: true)
        rest?.cancel()
        let stop = DispatchWorkItem { [weak self] in if let self, let cam = self.cam { self.painter.look(cam, moving: false) } }
        rest = stop
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.09, execute: stop)
        onMove?()
    }

    private var limits: [Double] { [zoomRange.lowerBound, zoomRange.upperBound, maxPitch] + (maxArea.map { [$0.west, $0.south, $0.east, $0.north] } ?? []) }

    /// Goes back to where one may be.
    private func limit() {
        guard let cam, Core.limit(cam, round, limits) != cam else { return }
        aim(cam)
    }

    /// `cam` closer by so many levels, as far as the limits allow, with what is at `p` staying there.
    private func closer(_ cam: [Double], _ by: Double, _ p: CGPoint) -> [Double] {
        var next = cam
        next[2] = min(max(cam[2] + by, -2), 22)
        return Core.zoom(cam, round, Core.limit(next, round, limits)[2] - cam[2], p)
    }

    /// Calls `step` with the seconds since now for every picture on screen, until it says no.
    private func run(_ step: @escaping (Double) -> Bool) {
        self.step = step
        began = CACurrentMediaTime()
        guard glide == nil else { return }
        glide = CADisplayLink(target: self, selector: #selector(tick))
        glide?.add(to: .main, forMode: .common)
    }

    private func halt() {
        glide?.invalidate()
        (glide, step) = (nil, nil)
    }

    @objc private func tick() { if step?(CACurrentMediaTime() - began) != true { halt() } }

    public func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { !(g is UITapGestureRecognizer || other is UITapGestureRecognizer) }

    private var round: Double { seen?.round ?? 0 }

    @objc private func panned(_ g: UIPanGestureRecognizer) {
        guard let cam, g.numberOfTouches < 2 else { held = nil; return }
        let p = g.location(in: self)
        switch g.state {
        case .began:
            halt()
            held = Core.grip(cam, round, p)
        case .changed:
            if held == nil { held = Core.grip(cam, round, p) }
            if let held { aim(Core.drag(cam, round, held, p)) }
        case .ended:
            // Let go in full swing, the map flies on for a while.
            let v = g.velocity(in: self)
            if let place = held, hypot(v.x, v.y) > 100 {
                let fade = 0.02
                run { [weak self] t in
                    guard let self, let cam = self.cam else { return false }
                    let s = (1 - pow(fade, t)) / -log(fade)
                    self.aim(Core.drag(cam, self.round, place, CGPoint(x: p.x + v.x * s, y: p.y + v.y * s)))
                    return hypot(v.x, v.y) * pow(fade, t) > 10
                }
            }
            held = nil
        default: held = nil
        }
    }

    @objc private func pinched(_ g: UIPinchGestureRecognizer) {
        guard let cam else { return }
        if g.state == .began { halt() }
        aim(closer(cam, log2(g.scale), g.location(in: self)))
        g.scale = 1
    }

    @objc private func turned(_ g: UIRotationGestureRecognizer) {
        guard var cam, let place = Core.grip(cam, round, g.location(in: self)) else { return }
        cam[3] = (cam[3] - g.rotation * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
        aim(Core.drag(cam, round, place, g.location(in: self)))
        g.rotation = 0
    }

    @objc private func tilted(_ g: UIPanGestureRecognizer) {
        guard var cam else { return }
        let d = g.translation(in: self)
        g.setTranslation(.zero, in: self)
        // Two fingers that go up or down side by side.
        if g.numberOfTouches == 2, abs(d.y) > abs(d.x), abs(g.location(ofTouch: 0, in: self).y - g.location(ofTouch: 1, in: self).y) < 60 {
            cam[4] = min(max(cam[4] - d.y * 0.4, 0), 85)
            aim(cam)
        }
    }

    @objc private func tappedTwice(_ g: UITapGestureRecognizer) { zoom(by: 1, at: g.location(in: self)) }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        guard let onTap else { return }
        let p = g.location(in: self)
        features(at: p) { onTap(p, $0) }
    }

    /// Glides `by` levels closer, with what is at `p`, or in the middle, staying there.
    public func zoom(by: Double, at p: CGPoint? = nil) {
        let p = p ?? CGPoint(x: bounds.midX, y: bounds.midY)
        var done = 0.0
        run { [weak self] t in
            guard let self, let cam = self.cam else { return false }
            let k = min(t / 0.2, 1)
            let s = by * k * (2 - k)
            self.aim(self.closer(cam, s - done, p))
            done = s
            return k < 1
        }
    }

    /// Turns and tilts the view.
    public func turn(bearing: Double, pitch: Double) { ease(to: Start(bearing: bearing, pitch: pitch)) }

    /// Goes there at once. A map that is not open yet will open there.
    public func jump(to: Start) {
        guard let cam else { return later { $0.jump(to: to) } }
        halt()
        aim(Self.far(to, cam) + cam[5...])
    }

    /// Has `does` wait for the map to be open.
    private func later(_ does: @escaping (BloodMapView) -> Void) {
        early = { [weak self, early] in
            early?()
            if let self { does(self) }
        }
    }

    /// Glides there in so many seconds, or goes at once if the map is not open yet or the phone should move less.
    public func ease(to: Start, seconds: Double = 0.4) {
        guard let from = cam, !UIAccessibility.isReduceMotionEnabled else { return jump(to: to) }
        var there = Self.far(to, from)
        there[3] = from[3] + (there[3] - from[3] + 540).truncatingRemainder(dividingBy: 360) - 180
        run { [weak self] t in
            guard let self, var cam = self.cam else { return false }
            let k = min(t / max(seconds, 0.001), 1)
            let s = k * k * (3 - 2 * k)
            for i in 0..<5 { cam[i] = from[i] + (there[i] - from[i]) * s }
            cam[3] = (cam[3] + 360).truncatingRemainder(dividingBy: 360)
            self.aim(cam)
            return k < 1
        }
    }

    /// The same for places that are far: it goes up first and then down again. Without `seconds` it takes as long as is
    /// pleasant.
    public func fly(to: Start, seconds: Double? = nil) {
        guard let from = cam, seconds != 0, !UIAccessibility.isReduceMotionEnabled else { return jump(to: to) }
        let there = Core.limit(Self.far(to, from) + from[5...], round, limits)
        let all = seconds ?? Core.fly(from, there, 0).length / 1.2
        run { [weak self] t in
            guard let self, let cam = self.cam else { return false }
            let k = min(t / max(all, 0.001), 1)
            // The view may have another size by now.
            self.aim(Array(Core.fly(from, there, k * k * (3 - 2 * k)).cam[0..<6]) + cam[6...])
            return k < 1
        }
    }

    /// Flies to where all of `area` is in view, turned and tilted as it is, with `padding` points left at every edge, and no
    /// closer than `maxZoom`.
    public func fit(_ area: Area, padding: Double = 20, maxZoom: Double = 22, seconds: Double? = nil) {
        guard let cam else { return later { $0.fit(area, padding: padding, maxZoom: maxZoom, seconds: 0) } }
        let c = Core.fit(cam, round, area, padding)
        fly(to: Start(center: (c[0], c[1]), zoom: min(c[2], maxZoom)), seconds: seconds)
    }

    /// Longitude, latitude, zoom, bearing and pitch of `to`, and of `cam` where it says nothing.
    private static func far(_ to: Start, _ cam: [Double]) -> [Double] {
        [to.center?.longitude ?? cam[0], to.center?.latitude ?? cam[1], to.zoom ?? cam[2], to.bearing ?? cam[3], to.pitch ?? cam[4]]
    }

    /// Where the map is, nil until it is open.
    public var camera: Start? { cam.map { Start(center: ($0[0], $0[1]), zoom: $0[2], bearing: $0[3], pitch: $0[4]) } }

    public var pitch: Double { cam?[4] ?? 0 }

    /// Shows another style where the map is by now. Until there is a picture of it the last one stays. It may be a file, too.
    public func setStyle(_ style: URL) {
        self.style = style
        if opened { painter.restyle(style) }
    }

    /// What is drawn at `p`, or within `reach` points of it, topmost first, as GeoJSON features that also say their `layer`,
    /// `source` and `sourceLayer`. With `layers`, only what those draw.
    public func features(at p: CGPoint, reach: Double = 3, layers: [String] = [], done: @escaping ([[String: Any]]) -> Void) {
        find(["x": Double(p.x), "y": Double(p.y), "reach": reach], layers, done)
    }

    /// The same for all that is in `area`, or in the whole view. A feature that is in several tiles comes several times, each
    /// time as what of it is in one.
    public func features(in area: CGRect? = nil, layers: [String] = [], done: @escaping ([[String: Any]]) -> Void) {
        let edges = (area ?? bounds).standardized
        find(["area": [edges.minX, edges.minY, edges.maxX, edges.maxY].map { Double($0) }], layers, done)
    }

    private func find(_ what: [String: Any], _ layers: [String], _ done: @escaping ([[String: Any]]) -> Void) {
        let only: [String: Any] = layers.isEmpty ? [:] : ["layers": layers]
        painter.find(what.merging(only) { $1 }) { done($0 as? [[String: Any]] ?? []) }
    }

    /// Of a group of points in `source`, by the `cluster_id` among its properties: from which zoom level on it is shown as
    /// several, and the points in it, at most `limit` after the first `offset`. Nil if there is no such group any more.
    public func cluster(_ id: Int, in source: String, limit: Int = 10, offset: Int = 0, done: @escaping ((zoom: Double, points: [[String: Any]])?) -> Void) {
        painter.find(["source": source, "cluster": id, "limit": limit, "offset": offset]) {
            guard let found = $0 as? [String: Any], let zoom = found["zoom"] as? Double else { return done(nil) }
            done((zoom, found["points"] as? [[String: Any]] ?? []))
        }
    }

    /// What plays the video of `source`, once the map has asked for it. It has no sound until that is turned on:
    /// `map.video("clip")?.isMuted = false`.
    public func video(_ source: String) -> AVPlayer? { painter.players[source]?.player }

    /// Has `picture` be what the canvas source `source` shows from now on, which the map has to have asked for: it is in view.
    /// `done` hears what is wrong, or an empty string.
    public func show(_ source: String, _ picture: CGImage, done: @escaping (String) -> Void = { _ in }) { painter.show(source, picture, done) }

    /// Changes the style, once it is there: `["do": "set_property", "layer": "water", "key": "fill-color", "value": "#48c"]`.
    /// `done` hears what is wrong, or an empty string.
    public func change(_ what: [String: Any], done: @escaping (String) -> Void = { _ in }) { painter.change(what, done) }

    /// Has `picture` be the icon `name` for the symbols and patterns of the style, as large as in the app. The style has to be
    /// there.
    public func addImage(_ name: String, _ picture: UIImage, done: @escaping (String) -> Void = { _ in }) {
        guard let data = picture.pngData() else { return done("there is nothing in the picture") }
        painter.image(name, data, picture.scale, done)
    }
}
