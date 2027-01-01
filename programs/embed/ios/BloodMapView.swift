// A map in an app for iPhones and iPads.
//
//     let map = BloodMapView(style: URL(string: "https://tiles.openfreemap.org/styles/liberty")!)
//     map.start = .init(center: (126.978, 37.5665), zoom: 14)
//
// The map is drawn on a queue of its own. Until a new picture is there, the view moves, turns and tilts the last one.
import UIKit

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

/// A picture of the map, and what it shows.
private struct Shot {
    var image: CGImage
    var cam: [Double]
    var margin: Double
    var round: Double
    /// Whether it is shown as it is, and when the view was there.
    var plain: Bool
    var when: Double
    var credit: String
    var waiting: Int
}

/// The half that owns the map. Everything happens on `queue`.
private final class Painter {
    let queue = DispatchQueue(label: "blood-map", qos: .userInteractive)
    var opened: (([Double]) -> Void)?
    var drew: ((Shot) -> Void)?
    var failed: ((String) -> Void)?

    private var map: UInt64 = 0
    private var size = (width: 1.0, height: 1.0, scale: 1.0)
    private var cam: [Double]?
    /// When it was there.
    private var when = 0.0
    private var moving = false
    private var dirty = true
    /// Something arrived since the last picture, and when that was done.
    private var news = false
    private var drawn = 0.0
    private var seen: (cam: [Double], scale: Double, margin: Double)?
    private var cost = 0.0
    /// The same for the last few pictures, and whether that is less than `brief`.
    private var costs: [Double] = []
    private var quick = false
    private var waiting: [String] = []
    private var flying = 0
    private let pen = Pen()
    /// Those that are not drawn yet.
    private var letters: [String] = []
    private var queued = false
    private let started = CACurrentMediaTime()

    private static let margin = 64.0
    private static let atOnce = 16
    private static let slow = 0.045
    /// If pictures of a map that is not flat take less than this, they are shown as they are instead of moving them to
    /// where the view has come to: that would bend buildings.
    private static let brief = 0.03
    /// Seconds of work on what came in, and as long again on letters, before anything else gets a turn.
    private static let turn = 0.012
    /// While a map loads, this many times as long as a picture takes goes by before the next: what arrives counts
    /// for more than pictures of half a map.
    private static let patience = 3.0

    deinit { map_free(map) }

    func open(_ style: URL, _ start: BloodMapView.Start, _ eastern: Bool, _ size: (Double, Double, Double)) {
        queue.async { [self] in
            self.size = size
            var options: [String: Any] = ["scale": size.2, "letters": true, "eastern": eastern]
            if let c = start.center { options["center"] = [c.longitude, c.latitude] }
            if let z = start.zoom { options["zoom"] = z }
            if let b = start.bearing { options["bearing"] = b }
            if let p = start.pitch { options["pitch"] = p }
            let json = Array((try? JSONSerialization.data(withJSONObject: options)) ?? Data("{}".utf8))
            let url = Array(style.absoluteString.utf8)
            map = map_new(url, url.count, json, json.count)
            resize()
            soon()
        }
    }

    func resize(_ new: (Double, Double, Double)) {
        queue.async { [self] in
            size = new
            dirty = true
            resize()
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

    /// Changes the style as `map_change` says. The answer comes on the main queue, empty if all went well.
    func change(_ what: [String: Any], _ done: @escaping (String) -> Void) {
        queue.async { [self] in
            let json = Array((try? JSONSerialization.data(withJSONObject: what)) ?? Data())
            let wrong = answer(map_change(map, json, json.count))
            dirty = true
            soon()
            DispatchQueue.main.async { done(wrong) }
        }
    }

    func find(_ x: Double, _ y: Double, _ done: @escaping ([[String: Any]]) -> Void) {
        queue.async { [self] in
            let found = (try? JSONSerialization.jsonObject(with: Data(answer(map_find(map, x, y)).utf8))) as? [[String: Any]] ?? []
            DispatchQueue.main.async { done(found) }
        }
    }

    private func resize(_ scale: Double? = nil) { map_size(map, UInt32(size.width), UInt32(size.height), scale ?? size.scale) }

    private func answer(_ n: UInt32) -> String {
        var bytes = [UInt8](repeating: 0, count: Int(n))
        map_answer(map, &bytes, bytes.count)
        return String(decoding: bytes, as: UTF8.self)
    }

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

    private func fetch() {
        while !waiting.isEmpty, flying < Self.atOnce {
            let text = waiting.removeFirst()
            // The view may have moved on.
            let name = Array(text.utf8)
            guard map_wants(map, name, name.count) == 1 else { continue }
            guard let url = URL(string: text) else { give(text, Data(), 404); continue }
            flying += 1
            URLSession.shared.dataTask(with: url) { [weak self] data, response, _ in
                self?.queue.async {
                    guard let self else { return }
                    self.flying -= 1
                    self.give(text, data ?? Data(), UInt32((response as? HTTPURLResponse)?.statusCode ?? 0))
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
        if let cam { map_look(map, cam[0], cam[1], cam[2], cam[3], cam[4], cam[5]) }
        // Work what came into the map, but let others be heard now and then.
        let start = CACurrentMediaTime()
        var more = false
        while map_take(map) == 1 {
            news = true
            if CACurrentMediaTime() - start > Self.turn { more = true; break }
        }
        let asks = answer(map_asks(map, now)).split(separator: "\n").map(String.init)
        // What the newest view needs comes first.
        waiting = asks.filter { !$0.hasPrefix("letter:") } + waiting
        fetch()
        letters += asks.filter { $0.hasPrefix("letter:") }
        while !letters.isEmpty, CACurrentMediaTime() - start < Self.turn * 2 {
            let letter = letters.removeFirst()
            give(letter, pen.draw(letter), 200)
            more = true
        }
        more = more || !letters.isEmpty
        let state = (try? JSONSerialization.jsonObject(with: Data(answer(map_state(map)).utf8))) as? [String: Any] ?? [:]
        if cam == nil {
            guard state["open"] as? Bool == true else {
                if let what = state["trouble"] as? String, !what.isEmpty { DispatchQueue.main.async { [failed] in failed?(what) } }
                return
            }
            let first = ["lng", "lat", "zoom", "bearing", "pitch", "roll"].map { state[$0] as? Double ?? 0 } + [size.width, size.height]
            cam = first
            dirty = true
            DispatchQueue.main.async { [opened] in opened?(first) }
        }
        guard let cam else { return }
        let view = Array(cam[0..<6]) + [size.width, size.height]
        let still = !moving && !more
        let animated = state["moving"] as? Bool ?? false
        let full = seen.map { $0.cam == view && $0.scale == size.scale && $0.margin == 0 } ?? false
        let lacking = state["waiting"] as? Int ?? 0
        let rest = more || lacking > 0 ? drawn + cost * Self.patience - CACurrentMediaTime() : 0
        if dirty || animated || seen?.cam != view || (still && !full) || (news && rest <= 0) { draw(view, still, state) }
        if more || animated { soon() } else if news {
            queue.asyncAfter(deadline: .now() + rest) { [weak self] in self?.soon() }
        } else if lacking > 0, flying == 0 {
            // The network failed; the map knows when to ask again.
            queue.asyncAfter(deadline: .now() + 1) { [weak self] in self?.soon() }
        }
    }

    private func draw(_ view: [Double], _ still: Bool, _ state: [String: Any]) {
        let margin = still ? 0 : Self.margin
        // A picture that takes long is drawn with fewer pixels while the map turns or changes its size.
        let pans = seen.map { $0.cam[2..<6] == view[2..<6] } ?? true
        let scale = still || pans || cost < Self.slow ? size.scale : max(1, size.scale / 2)
        resize(scale)
        let (w, h) = (Int(((size.width + margin * 2) * scale).rounded()), Int(((size.height + margin * 2) * scale).rounded()))
        let start = CACurrentMediaTime()
        var pixels = Data(count: w * h * 4)
        pixels.withUnsafeMutableBytes { map_draw(map, now, UInt32(margin), $0.bindMemory(to: UInt8.self).baseAddress!, w * h * 4) }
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
        guard let from = CGDataProvider(data: pixels as CFData),
              let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: from, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { return }
        let shot = Shot(image: image, cam: view, margin: margin, round: state["round"] as? Double ?? 0, plain: quick && state["deep"] as? Bool ?? false, when: when, credit: state["credit"] as? String ?? "", waiting: state["waiting"] as? Int ?? 0)
        DispatchQueue.main.async { [drew] in drew?(shot) }
    }
}

public final class BloodMapView: UIView, UIGestureRecognizerDelegate {
    /// Where the map begins. What is left out is as the style says.
    public struct Start {
        public var center: (longitude: Double, latitude: Double)?
        public var zoom: Double?
        public var bearing: Double?
        public var pitch: Double?
        public init(center: (Double, Double)? = nil, zoom: Double? = nil, bearing: Double? = nil, pitch: Double? = nil) {
            (self.center, self.zoom, self.bearing, self.pitch) = (center.map { ($0.0, $0.1) }, zoom, bearing, pitch)
        }
    }

    public var start = Start()
    /// Whether the phone's fonts draw what China, Japan and Korea write, which is a lot to load. Before the view is on
    /// screen. Scripts whose letters a font has to put together are always drawn with them.
    public var drawsIdeographs = true
    /// Somebody tapped: the point, and the features there, topmost first.
    public var onTap: ((CGPoint, [[String: Any]]) -> Void)?
    /// The style cannot be used.
    public var onTrouble: ((String) -> Void)?

    private let style: URL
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
    private var opened = false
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
        layer.addSublayer(picture)
        credit.font = .systemFont(ofSize: 10)
        credit.textColor = .darkGray
        credit.backgroundColor = UIColor.white.withAlphaComponent(0.8)
        addSubview(credit)
        painter.opened = { [weak self] in self?.cam = $0 }
        painter.drew = { [weak self] in self?.show($0) }
        painter.failed = { [weak self] in
            self?.credit.text = $0
            self?.setNeedsLayout()
            self?.onTrouble?($0)
        }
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

    override public func layoutSubviews() {
        super.layoutSubviews()
        let fits = credit.sizeThatFits(bounds.size)
        credit.frame = CGRect(x: bounds.maxX - fits.width - safeAreaInsets.right - 4, y: bounds.maxY - fits.height - safeAreaInsets.bottom - 2, width: fits.width, height: fits.height)
        guard bounds.width > 0, bounds.height > 0 else { return }
        // Whole numbers, as the map counts; what goes beyond the edge does not show.
        let size = (Double(bounds.width.rounded(.up)), Double(bounds.height.rounded(.up)), Double(window?.screen.scale ?? UIScreen.main.scale))
        if !opened {
            opened = true
            painter.open(style, start, drawsIdeographs, size)
        } else if let c = cam, c[6] != size.0 || c[7] != size.1 {
            painter.resize(size)
            aim(Array(c[0..<6]) + [size.0, size.1])
        }
    }

    private func show(_ shot: Shot) {
        seen = shot
        behind = shot.cam == cam ? nil : shot.when
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        picture.contents = shot.image
        picture.transform = CATransform3DIdentity
        picture.frame = CGRect(x: 0, y: 0, width: shot.cam[6] + shot.margin * 2, height: shot.cam[7] + shot.margin * 2)
        place()
        CATransaction.commit()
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
        picture.transform = waits ? CATransform3DMakeTranslation(-seen.margin, -seen.margin, 0) : Core.over(cam, seen.cam, seen.margin, seen.round)
    }

    /// Shows `new`. The map counts as moving until nothing has come for a moment.
    private func aim(_ new: [Double]) {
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
        aim(Core.zoom(cam, round, log2(g.scale), g.location(in: self)))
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
        painter.find(p.x, p.y) { onTap(p, $0) }
    }

    /// Glides `by` levels closer, with what is at `p`, or in the middle, staying there.
    public func zoom(by: Double, at p: CGPoint? = nil) {
        let p = p ?? CGPoint(x: bounds.midX, y: bounds.midY)
        var done = 0.0
        run { [weak self] t in
            guard let self, let cam = self.cam else { return false }
            let k = min(t / 0.2, 1)
            let s = by * k * (2 - k)
            self.aim(Core.zoom(cam, self.round, s - done, p))
            done = s
            return k < 1
        }
    }

    /// Turns and tilts the view.
    public func turn(bearing: Double, pitch: Double) {
        guard let from = cam else { return }
        let by = (bearing - from[3] + 540).truncatingRemainder(dividingBy: 360) - 180
        run { [weak self] t in
            guard let self, var cam = self.cam else { return false }
            let k = min(t / 0.4, 1)
            let s = k * k * (3 - 2 * k)
            cam[3] = (from[3] + by * s + 360).truncatingRemainder(dividingBy: 360)
            cam[4] = from[4] + (pitch - from[4]) * s
            self.aim(cam)
            return k < 1
        }
    }

    public var pitch: Double { cam?[4] ?? 0 }

    /// Changes the style: `["do": "set_property", "layer": "water", "key": "fill-color", "value": "#48c"]`.
    public func change(_ what: [String: Any], done: @escaping (String) -> Void = { _ in }) { painter.change(what, done) }
}
