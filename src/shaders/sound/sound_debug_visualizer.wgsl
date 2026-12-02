struct VertexOutput {
            @builtin(position) position: vec4f,
            @location(0) cell: vec2f,
};

struct Uniforms
{
    grid: vec2f,
    camerapos: vec2f,
}
struct Source {
    pos: vec2<i32>,
    pressure: f32,
    time: i32,
};


@group(0) @binding(0) var<uniform> uniforms: Uniforms;

// pass in fdtd bindings here
@group(0) @binding(1) var<storage, read> pressures: array<vec4f>;
@group(0) @binding(2) var<storage, read> solid: array<vec2f>;

@vertex
fn vertexMain(@location(0) position: vec2f,
            @builtin(instance_index) instance: u32) -> VertexOutput {
    let i = f32(instance);
    let cell = vec2f(i % uniforms.grid.x, floor(i / uniforms.grid.x));

    let cellOffset = cell / uniforms.grid * 2;
    let gridPos = (position+1) / uniforms.grid - 1 + cellOffset;

    var output: VertexOutput;
    output.position = vec4f(gridPos, 0, 1);
    output.cell = cell;
    return output;
}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {

    // render camera
    let coat = 2.f; // adjust as needed
    let xbool = input.cell.x <= uniforms.camerapos.x + coat &&  input.cell.x >= uniforms.camerapos.x - coat;
    let ybool = input.cell.y <= uniforms.camerapos.y + coat &&  input.cell.y >= uniforms.camerapos.y - coat;
    if (xbool && ybool) { return vec4f(1,0,0, 1);} // camera is red

    // render solid landscape
    let idx = u32(input.cell.x + input.cell.y * uniforms.grid.x);
    let r = (1.f - solid[idx].y * 343.2 * 1.204) / (1.f + solid[idx].y * 343.2 * 1.204);
    if (solid[idx].x != 0) {return vec4f(r,r,r, 1); } // color of landscape is what R is set to

    let p = sqrt(abs(pressures[idx].z) / 100);

    // Adjust this depending on the pressure range.

    // Signed pressure mapped to [0, 1].
    let v = p;

    // Blue = negative pressure, red = positive pressure.
    let color = vec3f(v, v, 0);

    return vec4f(color, 1.0);
}