// Each row's keys and values for this layer into its session's cache, which keeps the
// session buffer's own layout: a thread per (row, kv head). Keys are stored turned (a byte per
// position), so single bytes are written with atomics; two rows of one session can share a word.
override NKV: u32;
override HS: u32;
override KVD: u32;
override ATTN2: i32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<uniform> lu: Layer;
@group(0) @binding(2) var<storage, read> rows: array<Row>;
@group(0) @binding(3) var<storage, read> kv: array<i32>;
@group(0) @binding(4) var<storage, read_write> cache: array<atomic<u32>>;

fn put_byte(at: u32, v: i32) {
    let w = at >> 2u;
    let sh = (at & 3u) * 8u;
    atomicAnd(&cache[w], ~(255u << sh));
    atomicOr(&cache[w], (u32(v) & 255u) << sh);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
    let r = g.x / NKV;
    if (r >= rd.n) {
        return;
    }
    let h = g.x % NKV;
    let row = rows[r];
    let ms = row.ms;
    let pos = row.pos;
    let b = row.base + lu.l * row.kv_stride;
    let slots = NKV * ms;
    let ko = r * 2u * KVD + h * HS;
    let vo = ko + KVD;
    var ka = 0li;
    for (var d = 0u; d < HS; d++) {
        ka = max(ka, iabs(i64(kv[ko + d])));
    }
    var ksum = 0i;
    for (var d = 0u; d < HS; d++) {
        var qv = 0i;
        if (ka != 0li) {
            qv = quant1(kv[ko + d], ka);
        }
        ksum += qv;
        put_byte(b + h * ms * HS + d * ms + pos, qv);
    }
    let ks = (b + 2u * slots * HS) / 4u + h * ms + pos;
    atomicStore(&cache[ks], bitcast<u32>(ksum));
    atomicStore(&cache[ks + slots], bitcast<u32>(sat32((i64(sat32(ka)) * i64(ATTN2)) >> 16u)));
    var va = 0li;
    for (var d = 0u; d < HS; d++) {
        va = max(va, iabs(i64(kv[vo + d])));
    }
    let vb = (b + slots * HS + (h * ms + pos) * HS) / 4u;
    for (var w = 0u; w < HS / 4u; w++) {
        var word = 0u;
        if (va != 0li) {
            for (var c = 0u; c < 4u; c++) {
                word |= (u32(quant1(kv[vo + 4u * w + c], va)) & 255u) << (8u * c);
            }
        }
        atomicStore(&cache[vb + w], word);
    }
    atomicStore(&cache[ks + 2u * slots], bitcast<u32>(sat32(va)));
}
