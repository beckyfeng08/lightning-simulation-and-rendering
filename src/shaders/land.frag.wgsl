@fragment
fn main(@location(0) color: vec4f) -> @location(0) vec4<f32> {
  return vec4f(color.xyz, 1.0);
}