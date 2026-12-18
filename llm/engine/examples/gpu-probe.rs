//! What the GPU offers the engine: `cargo run --release -p neuron-llm-engine --features gpu --example gpu-probe`.
//! Prints the adapter, then runs one 64-bit integer shader (multiply, shift, unsigned divide)
//! and compares it with the processor.

use wgpu::util::DeviceExt;

fn main() {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .expect("no GPU adapter");
    let info = adapter.get_info();
    let f = adapter.features();
    let l = adapter.limits();
    println!(
        "adapter: {} ({:?}, {:?})",
        info.name, info.backend, info.device_type
    );
    println!("SHADER_INT64: {}", f.contains(wgpu::Features::SHADER_INT64));
    println!(
        "max_buffer_size: {} MiB, max_storage_buffer_binding_size: {} MiB",
        l.max_buffer_size >> 20,
        l.max_storage_buffer_binding_size >> 20
    );
    println!(
        "max_compute_workgroup_size_x: {}, invocations: {}, shared memory: {} KiB",
        l.max_compute_workgroup_size_x,
        l.max_compute_invocations_per_workgroup,
        l.max_compute_workgroup_storage_size >> 10
    );
    let langs = instance.wgsl_language_features();
    println!("WGSL language features: {:?}", langs);
    if !f.contains(wgpu::Features::SHADER_INT64) {
        return;
    }
    let mut limits = wgpu::Limits::default();
    limits.max_storage_buffer_binding_size = l.max_storage_buffer_binding_size;
    limits.max_buffer_size = l.max_buffer_size;
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_features: wgpu::Features::SHADER_INT64,
        required_limits: limits,
        ..Default::default()
    }))
    .expect("device");
    let src = r#"
@group(0) @binding(0) var<storage, read> a: array<i32>;
@group(0) @binding(1) var<storage, read_write> o: array<i32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3<u32>) {
    let i = g.x;
    if (i >= arrayLength(&a) / 2u) { return; }
    let x = i64(a[2u * i]);
    let y = i64(a[2u * i + 1u]);
    let p = (x * y) >> 16;                       // a signed 64-bit product, shifted
    let d = u64(abs(p)) / u64(abs(y) + 1);        // an unsigned 64-bit divide
    o[2u * i] = i32(p >> 16);
    o[2u * i + 1u] = i32(d & 0x7ffffffflu);
}
"#;
    let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: None,
        source: wgpu::ShaderSource::Wgsl(src.into()),
    });
    for m in pollster::block_on(module.get_compilation_info()).messages {
        println!("shader: {:?} {}", m.message_type, m.message);
    }
    if let Some(e) = pollster::block_on(scope.pop()) {
        println!("shader error: {e}");
        return;
    }
    let n = 1 << 16;
    let mut s: u64 = 0x9E3779B97F4A7C15;
    let a: Vec<i32> = (0..2 * n)
        .map(|_| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s as i32
        })
        .collect();
    let want: Vec<i32> = (0..n)
        .flat_map(|i| {
            let (x, y) = (a[2 * i] as i64, a[2 * i + 1] as i64);
            let p = (x * y) >> 16;
            let d = p.unsigned_abs() / (y.unsigned_abs() + 1);
            [(p >> 16) as i32, (d & 0x7fff_ffff) as i32]
        })
        .collect();
    let ab = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: None,
        contents: as_bytes(&a),
        usage: wgpu::BufferUsages::STORAGE,
    });
    let size = (want.len() * 4) as u64;
    let ob = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    });
    let rb = device.create_buffer(&wgpu::BufferDescriptor {
        label: None,
        size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let pipe = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: None,
        layout: None,
        module: &module,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout: &pipe.get_bind_group_layout(0),
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: ab.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: ob.as_entire_binding(),
            },
        ],
    });
    let mut enc = device.create_command_encoder(&Default::default());
    {
        let mut pass = enc.begin_compute_pass(&Default::default());
        pass.set_pipeline(&pipe);
        pass.set_bind_group(0, &bg, &[]);
        pass.dispatch_workgroups((n as u32).div_ceil(64), 1, 1);
    }
    enc.copy_buffer_to_buffer(&ob, 0, &rb, 0, size);
    queue.submit([enc.finish()]);
    rb.slice(..).map_async(wgpu::MapMode::Read, |r| r.unwrap());
    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
    let got: Vec<i32> = rb
        .slice(..)
        .get_mapped_range()
        .unwrap()
        .chunks(4)
        .map(|c| i32::from_le_bytes(c.try_into().unwrap()))
        .collect();
    let bad = got.iter().zip(&want).filter(|(g, w)| g != w).count();
    println!(
        "64-bit integer shader: {} of {} values differ from the processor",
        bad,
        want.len()
    );
}

fn as_bytes(v: &[i32]) -> &[u8] {
    // SAFETY: i32 has no padding and any byte pattern is a valid u8.
    unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 4) }
}
