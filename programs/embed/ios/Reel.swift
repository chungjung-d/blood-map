// The videos of a style. The system plays them: it knows more kinds of them than any map could.
import Accelerate
import AVFoundation
import QuartzCore

/// What a map asks for at an address that begins with `live:`, which is for videos and canvases.
struct Live {
    static let prefix = "live:"
    var source: String
    /// Where the video is, in every kind that there is of it. Nil for a canvas.
    var video: [URL]?

    init?(_ address: String) {
        guard let what = try? JSONSerialization.jsonObject(with: Data(address.dropFirst(Self.prefix.count).utf8)) as? [String: Any], let source = what["source"] as? String else { return nil }
        self.source = source
        video = (what["video"] as? [String])?.compactMap(URL.init(string:))
    }
}

/// A video that a style names, over and over, and without a sound until somebody turns that on. It is made and played on the
/// main queue, and may be looked at on any other.
final class Reel {
    let player = AVPlayer()
    private let output = AVPlayerItemVideoOutput(pixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    private var others: ArraySlice<URL>
    private var status: NSKeyValueObservation?
    private var end: NSObjectProtocol?
    /// Hears that the system can play none of them.
    private let none: () -> Void
    private var over = false

    init(_ kinds: [URL], none: @escaping () -> Void) {
        (others, self.none) = (kinds[...], none)
        player.isMuted = true
        player.actionAtItemEnd = .none
        next()
    }

    /// Plays the first one that can be.
    private func next() {
        guard let url = others.popFirst() else { return none() }
        let item = AVPlayerItem(url: url)
        status = item.observe(\.status) { [weak self] item, _ in
            guard item.status == .failed else { return }
            DispatchQueue.main.async { if let self, !self.over, self.player.currentItem === item { self.next() } }
        }
        end.map(NotificationCenter.default.removeObserver)
        end = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak player] _ in player?.seek(to: .zero) }
        item.add(output)
        player.replaceCurrentItem(with: item)
        player.play()
        // What a phone has filmed lies on its side, and says so.
        Task { @MainActor [weak item] in
            guard let item, let track = try? await item.asset.loadTracks(withMediaType: .video).first, let turned = try? await track.load(.preferredTransform), !turned.isIdentity else { return }
            item.videoComposition = try? await AVMutableVideoComposition.videoComposition(withPropertiesOf: item.asset)
        }
    }

    /// What is to be seen now, unless that is what it was the last time: red, green, blue and alpha.
    func picture() -> (pixels: [UInt8], width: Int, height: Int)? {
        let now = output.itemTime(forHostTime: CACurrentMediaTime())
        guard output.hasNewPixelBuffer(forItemTime: now), let buffer = output.copyPixelBuffer(forItemTime: now, itemTimeForDisplay: nil) else { return nil }
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        let (w, h) = (CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer))
        var pixels = [UInt8](repeating: 0, count: w * h * 4)
        var from = vImage_Buffer(data: CVPixelBufferGetBaseAddress(buffer), height: UInt(h), width: UInt(w), rowBytes: CVPixelBufferGetBytesPerRow(buffer))
        pixels.withUnsafeMutableBytes {
            var to = vImage_Buffer(data: $0.baseAddress, height: UInt(h), width: UInt(w), rowBytes: w * 4)
            vImagePermuteChannels_ARGB8888(&from, &to, [2, 1, 0, 3], vImage_Flags(kvImageNoFlags))
        }
        return (pixels, w, h)
    }

    func stop() {
        over = true
        player.replaceCurrentItem(with: nil)
    }

    deinit { end.map(NotificationCenter.default.removeObserver) }
}
