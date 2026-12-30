// Wordmark plugin: replaces the draft-page "opencode" wordmark with the user's picture.
// Runs as a content shader on `window-main`; geometry is computed in logical points from the
// element's own size, using the same layout arithmetic as the host's draft page.

const WM_RATIO: f32 = 42.0 / 234.0;

@fragment
fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> {
    // rune_sample_srgb returns straight-alpha sRGB; the layer wants premultiplied, so the
    // untouched pixels go back through rune_from_srgb (semi-transparent glass UI stays intact).
    let src = rune_sample_srgb(in.uv);
    let keep = rune_from_srgb(src);
    let size = max(u_rune.size, vec2<f32>(1.0));
    let W = size.x;
    let H = size.y;
    let mainX = clamp(rune_param(0u), 0.0, W);
    let chromeTop = clamp(rune_param(1u), 0.0, H);
    let insetX = clamp(rune_param(2u), 0.0, 64.0);
    let panelMb = clamp(rune_param(3u), 0.0, 64.0);
    let fit = i32(round(rune_param(4u)));
    let dbg = rune_param(5u);
    // Picture tuning (slots 6..10). Guarded: a host that only fills 0..5 reads 0 here,
    // which must mean the defaults (zoom 1, no shift, opaque, square corners).
    let zoomRaw = rune_param(6u);
    let zoomF = select(1.0, zoomRaw, zoomRaw > 0.01);
    let shift = vec2<f32>(rune_param(7u), rune_param(8u));
    let opRaw = rune_param(9u);
    let opacityF = select(1.0, clamp(opRaw, 0.0, 1.0), opRaw > 0.001);
    let rad = rune_param(10u);
    let panelW = W - mainX - 2.0 * insetX;
    let panelH = H - chromeTop - panelMb - dbg * 28.0;
    if (panelW < 200.0 || panelH < 120.0) {
        return keep;
    }
    // Draft page geometry (logical pt), as `features/egg` + `shell/view/draft.rs` lay it out.
    let inner = panelW - 48.0;
    let content = min(inner, 880.0);
    let span = 0.8 * min(inner, 720.0);
    let bw = span;
    let bh = span * WM_RATIO;
    let bx = mainX + insetX + 24.0 + (inner - content) * 0.5 + (content - span) * 0.5;
    let by = chromeTop + max(48.0, 0.25375 * panelH);
    let p = in.uv * size;
    if (p.x < bx || p.y < by || p.x >= bx + bw || p.y >= by + bh) {
        return keep;
    }
    // The panel surface is flat behind the wordmark: take its colour from just above the box,
    // which also drops the old letters (drawn at alpha 0.16 over it).
    let bgPt = vec2<f32>(clamp(p.x, bx + 2.0, bx + bw - 2.0), by - 6.0);
    let bg = rune_sample_srgb(bgPt / size);
    let tex = rune_tex0_size();
    var img = vec4<f32>(0.0);
    if (tex.x > 0.5 && tex.y > 0.5) {
        let q = (p - vec2<f32>(bx, by)) / vec2<f32>(bw, bh);
        let boxAspect = bw / max(bh, 1e-4);
        let texAspect = tex.x / max(tex.y, 1e-4);
        var scale = vec2<f32>(1.0, 1.0);
        if (fit != 2) {
            let wide = texAspect > boxAspect;
            let ratio = select(texAspect / boxAspect, boxAspect / texAspect, wide);
            if (fit == 0) {
                // cover: fill the box, crop the excess
                if (wide) { scale.x = ratio; } else { scale.y = ratio; }
            } else {
                // contain: fit the whole picture inside the box
                if (wide) { scale.y = ratio; } else { scale.x = ratio; }
            }
        }
        let t = (q - 0.5 - shift) / (scale * zoomF) + 0.5;
        if (t.x >= 0.0 && t.x <= 1.0 && t.y >= 0.0 && t.y <= 1.0) {
            img = rune_tex0_srgb(t);
        }
    }
    let ia = clamp(img.a, 0.0, 1.0) * opacityF;
    let ba = clamp(bg.a, 0.0, 1.0);
    let oa = ia + ba * (1.0 - ia);
    var orgb = vec3<f32>(0.0);
    if (oa > 0.0001) {
        orgb = (img.rgb * ia + bg.rgb * ba * (1.0 - ia)) / oa;
    }
    let composed = rune_from_srgb(vec4<f32>(orgb, oa));
    if (rad <= 0.5) {
        return composed;
    }
    // Rounded corners: blend back to the untouched pixels (`keep`, premultiplied like
    // `composed`) outside a rounded-box SDF around the wordmark box.
    let half = vec2<f32>(bw, bh) * 0.5;
    let r = min(rad, min(half.x, half.y));
    let c = p - (vec2<f32>(bx, by) + half);
    let qb = abs(c) - (half - vec2<f32>(r));
    let dist = length(max(qb, vec2<f32>(0.0))) + min(max(qb.x, qb.y), 0.0) - r;
    let m = 1.0 - smoothstep(-0.5, 0.5, dist);
    return mix(keep, composed, m);
}
