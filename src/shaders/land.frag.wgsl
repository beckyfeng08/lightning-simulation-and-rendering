struct FragmentInput {
    @builtin(position) position: vec4f,
    @location(0) color: vec4f,
    @location(1) normal: vec4f,
};

struct FragmentOutput
{
    @location(0) position: vec4<f32>,
    @location(1) color: vec4<f32>
}

@fragment
fn main(in: FragmentInput) -> FragmentOutput {
  var out: FragmentOutput;
  out.position = vec4f(in.color.xyz, 1.0);
  out.color = in.normal;
  return out;
}