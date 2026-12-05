struct FullscreenVertex {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
};

@group(0) @binding(0) var imageSampler: sampler;
@group(0) @binding(1) var sourceTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> bloomSettings: vec4f;

@vertex
fn fullscreen(@builtin(vertex_index) index: u32) -> FullscreenVertex {
    let vertices = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
    let position = vertices[index];
    return FullscreenVertex(vec4f(position, 0.0, 1.0), position * vec2f(0.5, -0.5) + vec2f(0.5));
}

fn sampleHalo(uv: vec2f) -> vec3f {
    // Additive glow from James and O'Rorke, Real-Time Glow, GPU Gems, Ch. 21.
    // https://developer.nvidia.com/gpugems/gpugems/part-iv-image-processing/chapter-21-real-time-glow
    let spacing = vec2f(2.0) / vec2f(textureDimensions(sourceTexture));
    let weights = array(1.0, 9.0, 36.0, 84.0, 126.0, 126.0, 84.0, 36.0, 9.0, 1.0);
    var halo = vec3f(0.0);
    if (bloomSettings.x > 0.0) {
        for (var y = 0; y < 10; y++) {
            for (var x = 0; x < 10; x++) {
                let offset = (vec2f(f32(x), f32(y)) - vec2f(4.5)) * spacing;
                halo += textureSampleLevel(sourceTexture, imageSampler, uv + offset, 0.0).rgb
                    * weights[x] * weights[y];
            }
        }
    }
    return halo * (bloomSettings.x / 262144.0);
}

@fragment
fn composite(in: FullscreenVertex) -> @location(0) vec4f {
    let bolt = textureSampleLevel(sourceTexture, imageSampler, in.uv, 0.0).rgb;
    return vec4f(vec3f(0.0, 0.0, 0.3) + bolt + sampleHalo(in.uv), 1.0);
}

@fragment
fn addHalo(in: FullscreenVertex) -> @location(0) vec4f {
    return vec4f(sampleHalo(in.uv), 0.0);
}
