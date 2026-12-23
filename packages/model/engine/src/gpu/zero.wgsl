// out[r·OS + j] = 0 for the round's rows and j < N: before a product whose slices add up.
override N: u32;
override OS: u32;

@group(0) @binding(0) var<uniform> rd: Round;
@group(0) @binding(1) var<storage, read_write> out: array<i32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
    if (g.x < N && g.y < rd.n) {
        out[g.y * OS + g.x] = 0i;
    }
}
