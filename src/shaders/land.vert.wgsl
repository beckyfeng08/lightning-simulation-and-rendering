
struct CameraUniforms {
    viewProjMat: mat4x4f,
    viewMat: mat4x4f,
    invProjMat: mat4x4f,
    nClip: f32,
    fClip: f32,
    screenX: f32,
    screenY: f32
}

struct CloudTextureSet {
    numElements: u32,
    rowSize: u32,
    cloudTexture: array<f32>
}

@group(${bindGroup_uniforms}) @binding(0) var<uniform> cameraUniforms: CameraUniforms;
@group(${bindGroup_uniforms}) @binding(1) var<storage, read>  landTextureSet: CloudTextureSet;

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) color: vec4f,
};

@vertex
fn main(
  @builtin(vertex_index) VertexIndex : u32
) -> VertexOutput {
  var output: VertexOutput;
  // render world space triangle in x = 0 plane

  // var pos = array<vec3<f32>, 3>(
  //   vec3(0.0, 3.0, 0.0),
  //   vec3(0.0, 1.0, -1.5),
  //   vec3(0.0, 1.0, 1.5)
  // );
  var pos = array<vec3<f32>, 6>(
    vec3(0.0, 0.0, 0.0),
    vec3(1.0, 0.0, 0.0),
    vec3(0.0, 0.0, 1.0),

    vec3(1.0, 0.0, 1.0),
    vec3(1.0, 0.0, 0.0),
    vec3(0.0, 0.0, 1.0)
  );
  const rowLength = 30;
  var triIndex = VertexIndex %6;
  var posXFactor = (VertexIndex/6)%rowLength;
  var posZFactor = VertexIndex/(rowLength*6);

  var vertPos = pos[triIndex] + f32(posXFactor) * vec3(1.0, 0.0, 0.0)  + f32(posZFactor) * vec3(0.0, 0.0, 1.0) - vec3(15.0, 0.0, 15.0);

  const landbufferCellSize = 1.0; 
  let landbufferRowLength = landTextureSet.rowSize; 
  let originIndex = (landbufferRowLength / 2)*landbufferRowLength + (landbufferRowLength / 2);
  var currPosToIndex = u32(floor((vertPos[0]/f32(landbufferCellSize)) + (vertPos[2]/f32(landbufferCellSize))*f32(landbufferRowLength) + f32(originIndex)));

  vertPos[1] = landTextureSet.cloudTexture[currPosToIndex];
  //vertPos[1] = vertPos[0] + vertPos[2];

  output.color = vec4<f32>(vertPos, 1.0);
  output.position = cameraUniforms.viewProjMat * vec4<f32>(vertPos, 1.0);
  return output;
}