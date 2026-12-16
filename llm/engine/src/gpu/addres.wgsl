// x += rescale(acc): the residual add after a product. A thread per value; rows along y.
override DIM: u32;
override MO: u32;
override AS: u32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read> acc: array<i32>;
@group(0) @binding(2) var<storage, read> mw: array<i32>;
@group(0) @binding(3) var<storage, read> amax: array<i32>;
@group(0) @binding(4) var<storage, read_write> x: array<i32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
    let i = g.x;
    let r = g.y;
    if (i >= DIM || r >= rd.n) {
        return;
    }
    let o = r * DIM + i;
    x[o] = sat32(i64(x[o]) + i64(rescale(acc[r * AS + i], mw[MO + i], amax[r])));
}
