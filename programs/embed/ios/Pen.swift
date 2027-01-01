// Draws letters with the fonts of the phone, for a map to keep.
import CoreGraphics
import CoreText
import Foundation

final class Pen {
    /// Pixels to the em, which is what the map expects.
    private static let em = 72.0
    /// No letter is larger than this, in pixels.
    private static let most = 1400.0
    /// What fonts call how thick they are, and that as a part of the way from regular to the thickest. Later names
    /// count for more: "extra bold" is also "bold".
    private static let weights: [(String, Double)] = [
        ("thin|hairline", -0.6), ("light", -0.4), ("(extra|ultra) ?light", -0.8), ("medium", 0.23), ("bold", 0.4),
        ("(semi|demi) ?bold", 0.3), ("(extra|ultra) ?bold", 0.56), ("black|heavy", 0.62),
    ]
    private var fonts: [String: CTFont] = [:]

    /// What the pen answers.
    static func draws(_ address: String) -> Bool { address.hasPrefix("letter:") || address.hasPrefix("words:") }

    /// The letter that the map asks for at `address`, as it wants it, and nothing if the phone has none. Or where the words
    /// end of a text that has no spaces between them.
    func draw(_ address: String) -> Data {
        if address.hasPrefix("words:") { return Data(Self.ends(address.dropFirst("words:".count).removingPercentEncoding ?? "").map(String.init).joined(separator: ",").utf8) }
        let parts = address.dropFirst("letter:".count).split(separator: "/", omittingEmptySubsequences: false).map { String($0).removingPercentEncoding ?? "" }
        guard parts.count == 2 else { return Data() }
        let text = NSAttributedString(string: parts[1], attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): font(parts[0]),
            NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String): true,
        ])
        let line = CTLineCreateWithAttributedString(text)
        // What stands in for a letter that no font has.
        for run in CTLineGetGlyphRuns(line) as! [CTRun] {
            let of = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName as String] as! CTFont
            if (CTFontCopyPostScriptName(of) as String).hasSuffix("LastResort") { return Data() }
        }
        let advance = CTLineGetTypographicBounds(line, nil, nil, nil)
        let ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
        // A little more than the outline takes, in whole pixels.
        let box = ink.isEmpty ? .zero : ink.insetBy(dx: -1, dy: -1).integral
        guard box.width <= Self.most, box.height <= Self.most else { return Data() }
        let (w, h) = (Int(box.width), Int(box.height))
        var out = Data(count: 20 + w * h)
        out.withUnsafeMutableBytes { all in
            all.storeBytes(of: Float(advance).bitPattern.littleEndian, as: UInt32.self)
            for (i, n) in [Int(box.minX), Int(box.maxY), w, h].enumerated() { all.storeBytes(of: Int32(n).littleEndian, toByteOffset: 4 + i * 4, as: Int32.self) }
            guard w > 0, h > 0, let into = CGContext(data: all.baseAddress! + 20, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue) else { return }
            into.setShouldSmoothFonts(false)
            into.textPosition = CGPoint(x: -box.minX, y: -box.minY)
            CTLineDraw(line, into)
        }
        return out
    }

    private static func ends(_ text: String) -> [Int] {
        let all = CFRange(location: 0, length: CFStringGetLength(text as CFString))
        guard let cut = CFStringTokenizerCreate(nil, text as CFString, all, kCFStringTokenizerUnitLineBreak, nil) else { return [] }
        var ends: [Int] = []
        while !CFStringTokenizerAdvanceToNextToken(cut).isEmpty { ends.append(CFStringTokenizerGetCurrentTokenRange(cut).location) }
        return Array(ends.dropFirst())
    }

    /// The first font of `stack` that the app or the phone has, or else the phone's own. Either borrows the letters that
    /// it does not have from others.
    private func font(_ stack: String) -> CTFont {
        if let kept = fonts[stack] { return kept }
        let names = stack.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        let made = names.lazy.compactMap(Self.named).first ?? Self.plain(names.first ?? "")
        fonts[stack] = made
        return made
    }

    private static func named(_ name: String) -> CTFont? {
        let made = CTFontCreateWithName(name as CFString, em, nil)
        // Another one comes back if there is none of that name.
        let said = [CTFontCopyPostScriptName(made), CTFontCopyFullName(made)].map { ($0 as String).lowercased() }
        return said.contains(name.lowercased()) ? made : nil
    }

    private static func plain(_ name: String) -> CTFont {
        let has = { (what: String) in name.range(of: "\\b(\(what))\\b", options: [.regularExpression, .caseInsensitive]) != nil }
        let weight = weights.last { has($0.0) }?.1 ?? 0
        let base = CTFontCreateUIFontForLanguage(.system, em, nil) ?? CTFontCreateWithName("Helvetica" as CFString, em, nil)
        var traits: [CFString: Any] = [kCTFontWeightTrait: weight]
        if has("italic|oblique") { traits[kCTFontSymbolicTrait] = CTFontSymbolicTraits.traitItalic.rawValue }
        let wanted = CTFontDescriptorCreateCopyWithAttributes(CTFontCopyFontDescriptor(base), [kCTFontTraitsAttribute: traits] as CFDictionary)
        return CTFontCreateWithFontDescriptor(wanted, em, nil)
    }
}
