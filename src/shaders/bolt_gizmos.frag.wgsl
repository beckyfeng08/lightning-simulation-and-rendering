struct GizmoFragmentInput {
    @location(0) color: vec3f,
    @location(1) @interpolate(linear) edge: f32,
};

@fragment
fn main(in: GizmoFragmentInput) -> @location(0) vec4f {
    let color = select(in.color, vec3f(0.04, 0.06, 0.11), abs(in.edge) > 0.65);
    return vec4f(color, 1.0);
}
