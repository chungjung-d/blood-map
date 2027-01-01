package org.bloodmap;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.icu.text.BreakIterator;
import android.net.Uri;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.StringJoiner;
import java.util.regex.Pattern;

/** Draws letters with the fonts of the phone, for a map to keep. */
final class Pen {
    /** Pixels to the em, which is what the map expects. */
    private static final int EM = 72;
    /** No letter is larger than this, in pixels. */
    private static final int MOST = 1400;
    /** What fonts call how thick they are. Later names count for more: "extra bold" is also "bold". */
    private static final String[][] WEIGHTS = {
        {"100", "thin|hairline"}, {"300", "light"}, {"200", "(extra|ultra) ?light"}, {"500", "medium"}, {"700", "bold"},
        {"600", "(semi|demi) ?bold"}, {"800", "(extra|ultra) ?bold"}, {"900", "black|heavy"},
    };
    private static final byte[] NOTHING = new byte[0];

    private final Map<String, Typeface> faces = new HashMap<>();
    private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.LINEAR_TEXT_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final Rect box = new Rect();

    /** Whether the pen answers what the map asks for at `address`. */
    static boolean draws(String address) {
        return address.startsWith("letter:") || address.startsWith("words:");
    }

    /**
     * The letter that the map asks for at `address`, as it wants it, and nothing if the phone has none. Or where the words
     * end of a text that has no spaces between them.
     */
    byte[] draw(String address) {
        if (address.startsWith("words:")) return ends(Uri.decode(address.substring(6))).getBytes(StandardCharsets.US_ASCII);
        String[] parts = address.substring(address.indexOf(':') + 1).split("/", 2);
        if (parts.length < 2) return NOTHING;
        String text = Uri.decode(parts[1]);
        ink.setTextSize(EM);
        ink.setTypeface(faces.computeIfAbsent(Uri.decode(parts[0]), Pen::face));
        // One by one, as what belongs together need not be one letter to the font. What only joins or parts others is
        // not in every font.
        if (!text.codePoints().allMatch(c -> Character.getType(c) == Character.FORMAT || ink.hasGlyph(new String(Character.toChars(c))))) return NOTHING;
        ink.getTextBounds(text, 0, text.length(), box);
        // A little more than it says, since that is rounded.
        if (!box.isEmpty()) box.inset(-1, -1);
        int w = box.width();
        int h = box.height();
        if (w > MOST || h > MOST) return NOTHING;
        ByteBuffer out = ByteBuffer.allocate(20 + w * h).order(ByteOrder.LITTLE_ENDIAN);
        out.putFloat(ink.measureText(text)).putInt(box.left).putInt(-box.top).putInt(w).putInt(h);
        if (w == 0 || h == 0) return out.array();
        Bitmap picture = Bitmap.createBitmap(w, h, Bitmap.Config.ALPHA_8);
        new Canvas(picture).drawText(text, -box.left, -box.top, ink);
        int row = picture.getRowBytes();
        ByteBuffer all = ByteBuffer.allocate(row * h);
        picture.copyPixelsToBuffer(all);
        picture.recycle();
        for (int y = 0; y < h; y++) out.put(all.array(), y * row, w);
        return out.array();
    }

    private static String ends(String text) {
        BreakIterator lines = BreakIterator.getLineInstance(Locale.ROOT);
        lines.setText(text);
        StringJoiner out = new StringJoiner(",");
        lines.first();
        for (int at; (at = lines.next()) != BreakIterator.DONE && at < text.length(); ) out.add(Integer.toString(at));
        return out.toString();
    }

    /** The phone's own font, as thick and as slanted as `stack` says. It borrows letters that it does not have. */
    private static Typeface face(String stack) {
        String name = stack.split(",")[0];
        int weight = 400;
        for (String[] w : WEIGHTS) if (has(name, w[1])) weight = Integer.parseInt(w[0]);
        return Typeface.create(Typeface.SANS_SERIF, weight, has(name, "italic|oblique"));
    }

    private static boolean has(String name, String what) {
        return Pattern.compile("\\b(" + what + ")\\b", Pattern.CASE_INSENSITIVE).matcher(name).find();
    }
}
