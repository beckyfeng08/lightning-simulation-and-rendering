@group(0) @binding(0) var<uniform> viewProjection: mat4x4f;

struct GizmoUniforms {
    endpoints: array<vec4f, 2>,
    screen: vec4f,
};

@group(0) @binding(1) var<uniform> gizmos: GizmoUniforms;

struct GizmoVertex {
    @builtin(position) position: vec4f,
    @location(0) color: vec3f,
    @location(1) @interpolate(linear) edge: f32,
};

@vertex
fn main(@builtin(vertex_index) index: u32) -> GizmoVertex {
    let axes = array(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0));
    let colors = array(vec3f(1.0, 0.27, 0.27), vec3f(0.29, 0.96, 0.51), vec3f(0.30, 0.64, 1.0));
    let segmentIndex = index / 6u;
    let axis = segmentIndex % 3u;
    let endpoint = gizmos.endpoints[segmentIndex / 3u];
    let startClip = viewProjection * vec4f(endpoint.xyz, 1.0);
    let endClip = viewProjection * vec4f(endpoint.xyz + axes[axis] * endpoint.w, 1.0);
    let hidden = GizmoVertex(vec4f(2.0, 2.0, 2.0, 1.0), colors[axis], 0.0);
    if (startClip.z < 0.0 || endClip.z < 0.0 || startClip.w <= 0.0 || endClip.w <= 0.0) {
        return hidden;
    }

    let screen = gizmos.screen.xy;
    let deltaPixels = (endClip.xy / endClip.w - startClip.xy / startClip.w) * screen * 0.5;
    let lengthPixels = length(deltaPixels);
    if (lengthPixels < 0.001) {
        return hidden;
    }

    let normal = vec2f(-deltaPixels.y, deltaPixels.x) / lengthPixels;
    let corner = index % 6u;
    let useEnd = corner == 2u || corner == 3u || corner == 5u;
    let useRight = corner == 1u || corner == 4u || corner == 5u;
    let edge = select(-1.0, 1.0, useRight);
    let clip = select(startClip, endClip, useEnd);
    let offset = normal * edge * 6.0 / screen;
    return GizmoVertex(vec4f(clip.xy + offset * clip.w, clip.zw), colors[axis], edge);
}
