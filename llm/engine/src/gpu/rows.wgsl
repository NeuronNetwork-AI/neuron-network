// Each row of `src` (LEN values, rows SS apart), normed first when NORM (rmsnorm with the
// weights mw[NW..], epsilon EPS), then rounded to int8 four to a word into `qa` (rows QW words
// apart), its scale into `amax`: the engine's norm_round, or quantize alone. One workgroup a row.
override LEN: u32;
override SS: u32;
override NORM: bool;
override NW: u32;
override EPS: u32;
override QW: u32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read> src: array<i32>;
@group(0) @binding(2) var<storage, read> mw: array<i32>;
@group(0) @binding(3) var<storage, read_write> qa: array<u32>;
@group(0) @binding(4) var<storage, read_write> amax: array<i32>;

var<workgroup> red: array<i64, 256>;

fn value(r: u32, i: u32, den: i64) -> i32 {
    let v = src[r * SS + i];
    if (NORM) {
        return sat32(div0(i64(v) * i64(mw[NW + i]), den));
    }
    return v;
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let r = wg.x;
    var den = 1li;
    if (NORM) {
        var ss = 0li;
        for (var i = li; i < LEN; i += 256u) {
            let v = i64(src[r * SS + i]);
            ss = sat_add(ss, v * v);
        }
        red[li] = ss;
        workgroupBarrier();
        for (var s = 128u; s > 0u; s >>= 1u) {
            if (li < s) {
                red[li] = sat_add(red[li], red[li + s]);
            }
            workgroupBarrier();
        }
        let mean = u64(red[0]) / u64(LEN);
        den = i64(isqrt(sat_addu(mean, max(u64(EPS), 1lu))));
        workgroupBarrier();
    }
    var am = 0li;
    for (var i = li; i < LEN; i += 256u) {
        am = max(am, iabs(i64(value(r, i, den))));
    }
    red[li] = am;
    workgroupBarrier();
    for (var s = 128u; s > 0u; s >>= 1u) {
        if (li < s) {
            red[li] = max(red[li], red[li + s]);
        }
        workgroupBarrier();
    }
    let a = red[0];
    let words = (LEN + 3u) / 4u;
    for (var w = li; w < words; w += 256u) {
        var word = 0u;
        if (a != 0li) {
            for (var b = 0u; b < 4u; b++) {
                let i = 4u * w + b;
                if (i < LEN) {
                    word |= (u32(quant1(value(r, i, den), a)) & 255u) << (8u * b);
                }
            }
        }
        qa[r * QW + w] = word;
    }
    if (li == 0u) {
        amax[r] = sat32(a);
    }
}
