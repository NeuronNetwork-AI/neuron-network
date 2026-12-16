// The feed-forward's middle for one row (a workgroup): g and u back to Q16, silu(g)·u, then
// rounded to int8 into `qa` with the row's new scale in `amax`. Each thread rounds only words
// whose values it computes itself, so no other thread's results are read.
override HID: u32;
override MO: u32;
override AS: u32;
override QW: u32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read> acc: array<i32>;
@group(0) @binding(2) var<storage, read> mw: array<i32>;
@group(0) @binding(3) var<storage, read_write> amax: array<i32>;
@group(0) @binding(4) var<storage, read_write> qa: array<u32>;

var<workgroup> red: array<i64, 256>;

fn hval(r: u32, i: u32, a: i32) -> i32 {
    let g = rescale(acc[r * AS + i], mw[MO + i], a);
    let u = rescale(acc[r * AS + HID + i], mw[MO + HID + i], a);
    return sat32((i64(silu(g)) * i64(u)) >> 16u);
}

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
    let r = wg.x;
    let a = amax[r];
    let words = (HID + 3u) / 4u;
    var am = 0li;
    for (var w = li; w < words; w += 256u) {
        for (var c = 0u; c < 4u; c++) {
            let i = 4u * w + c;
            if (i < HID) {
                am = max(am, iabs(i64(hval(r, i, a))));
            }
        }
    }
    red[li] = am;
    workgroupBarrier();
    for (var s = 128u; s > 0u; s >>= 1u) {
        if (li < s) {
            red[li] = max(red[li], red[li + s]);
        }
        workgroupBarrier();
    }
    let top = red[0];
    for (var w = li; w < words; w += 256u) {
        var word = 0u;
        if (top != 0li) {
            for (var c = 0u; c < 4u; c++) {
                let i = 4u * w + c;
                if (i < HID) {
                    word |= (u32(quant1(hval(r, i, a), top)) & 255u) << (8u * c);
                }
            }
        }
        qa[r * QW + w] = word;
    }
    workgroupBarrier();
    if (li == 0u) {
        amax[r] = sat32(top);
    }
}
