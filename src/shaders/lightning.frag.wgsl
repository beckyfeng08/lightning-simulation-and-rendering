struct FragmentInput {
    @builtin(position) position: vec4f,
    @location(0) color: vec4f,
    @location(1) lightningPos: vec3f, 
};

struct FragmentOutput
{
    @location(0) color: vec4f
}

@fragment
fn main(in: FragmentInput) -> FragmentOutput {
    var out: FragmentOutput;
    out.color = vec4f(in.lightningPos, in.color.r);
    return out;
}

@fragment
fn boltColor(in: FragmentInput) -> @location(0) vec4f {
    return vec4f(in.color.rgb * vec3f(1.0, 0.8, 1.0), 1.0);
}
