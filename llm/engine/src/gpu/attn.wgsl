// Attention for one (head, row) per workgroup, over the row's session cache in the session
// buffer's layout: forward.rs's attend_head. Each thread takes four positions of every key word
// it reads, and four dimensions of every value word. Integer sums, so the order the threads add
// them in can't change a result.
override NH: u32;
override NKV: u32;
override HS: u32;
override QD: u32;

const T: u32 = 128u;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<uniform> lu: Layer;
@group(0) @binding(2) var<storage, read> rows: array<Row>;
@group(0) @binding(3) var<storage, read> q: array<i32>;
@group(0) @binding(4) var<storage, read> cache: array<u32>;
@group(0) @binding(5) var<storage, read_write> att: array<i32>;

var<workgroup> qs: array<i32, 128>;
var<workgroup> red: array<i64, 128>;
var<workgroup> sc: array<i32, 2048>;
var<workgroup> wt: array<i64, 2048>;

@compute @workgroup_size(128)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let h = wg.x;
    let r = wg.y;
    let row = rows[r];
    let ms = row.ms;
    let t_len = row.pos + 1u;
    let b = row.base + lu.l * row.kv_stride;
    let slots = NKV * ms;
    let kvh = h / (NH / NKV);
    let qo = r * QD + h * HS;

    var am = 0li;
    for (var d = li; d < HS; d += T) {
        am = max(am, iabs(i64(q[qo + d])));
    }
    red[li] = am;
    workgroupBarrier();
    for (var s = 64u; s > 0u; s >>= 1u) {
        if (li < s) {
            red[li] = max(red[li], red[li + s]);
        }
        workgroupBarrier();
    }
    let aqa = red[0];
    for (var d = li; d < HS; d += T) {
        var v = 0i;
        if (aqa != 0li) {
            v = quant1(q[qo + d], aqa);
        }
        qs[d] = v;
    }
    let aq = i64(sat32(aqa));
    workgroupBarrier();

    // Scores, four positions a thread: the keys are stored turned (a dimension's bytes for
    // every position side by side), so one word holds four positions' bytes of dimension d. The
    // cache's regions start on whole words (HS is a multiple of four); a dimension's row does
    // too when ms is, and otherwise a word is put together from two.
    let kt0 = b + kvh * ms * HS;
    let kam0 = (b + 2u * slots * HS) / 4u + slots + kvh * ms;
    let al = (ms & 3u) == 0u;
    let groups = (t_len + 3u) / 4u;
    var mx = I32_MIN;
    for (var g = li; g < groups; g += T) {
        let t0 = g * 4u;
        var dot = vec4<i32>(0i);
        for (var d = 0u; d < HS; d++) {
            let a = kt0 + d * ms + t0;
            var kw = cache[a >> 2u];
            if (!al) {
                let sh = (a & 3u) * 8u;
                if (sh != 0u) {
                    kw = (kw >> sh) | (cache[(a >> 2u) + 1u] << (32u - sh));
                }
            }
            dot += qs[d] * unpack4xI8(kw);
        }
        for (var c = 0u; c < 4u; c++) {
            let t = t0 + c;
            if (t < t_len) {
                let s = sat32((((i64(dot[c]) * aq) >> 16u) * i64(bitcast<i32>(cache[kam0 + t]))) >> 16u);
                sc[t] = s;
                mx = max(mx, i64(s));
            }
        }
    }
    red[li] = mx;
    workgroupBarrier();
    for (var s = 64u; s > 0u; s >>= 1u) {
        if (li < s) {
            red[li] = max(red[li], red[li + s]);
        }
        workgroupBarrier();
    }
    let m = red[0];
    workgroupBarrier();

    let va0 = (b + 2u * slots * HS) / 4u + 2u * slots + kvh * ms;
    var tot = 0li;
    for (var t = li; t < t_len; t += T) {
        let e = exp2_neg_q16(m - i64(sc[t]));
        tot += e;
        wt[t] = (e * i64(bitcast<i32>(cache[va0 + t]))) >> 16u;
    }
    red[li] = tot;
    workgroupBarrier();
    for (var s = 64u; s > 0u; s >>= 1u) {
        if (li < s) {
            red[li] = red[li] + red[li + s];
        }
        workgroupBarrier();
    }
    let total = red[0];

    // The weighted values: a position's values are one row of HS bytes, so a thread takes one
    // word (four dimensions) of every SL-th position, and the SL partial sums of a dimension are
    // added after.
    let nw = HS / 4u;
    let sl = T / nw;
    let dw = li % nw;
    let s0 = li / nw;
    let vw0 = (b + slots * HS + kvh * ms * HS) / 4u;
    var acc = array<i64, 4>(0li, 0li, 0li, 0li);
    if (s0 < sl) {
        for (var t = s0; t < t_len; t += sl) {
            let v = unpack4xI8(cache[vw0 + t * nw + dw]);
            let wv = wt[t];
            acc[0] += wv * i64(v.x);
            acc[1] += wv * i64(v.y);
            acc[2] += wv * i64(v.z);
            acc[3] += wv * i64(v.w);
        }
    }
    workgroupBarrier();
    for (var c = 0u; c < 4u; c++) {
        wt[li * 4u + c] = acc[c];
    }
    workgroupBarrier();
    for (var d = li; d < HS; d += T) {
        var sum = 0li;
        for (var s = 0u; s < sl; s++) {
            sum += wt[(s * nw + d / 4u) * 4u + d % 4u];
        }
        att[qo + d] = sat32(mul_div_q16(sum, 127lu * u64(total)));
    }
}
