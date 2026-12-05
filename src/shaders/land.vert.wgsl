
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
    @location(1) normal: vec4f,
};

fn positionToIndex(pos: vec3f, originIndex: u32, landbufferRowLength: u32, landbufferCellSize : f32) ->u32 {
  var currPosToIndex = u32(floor((pos[0]/f32(landbufferCellSize)) + (pos[2]/f32(landbufferCellSize))*f32(landbufferRowLength) + f32(originIndex)));
  return currPosToIndex;
}

fn baseVertPosToCurrentVertPos(baseVertPos: vec3f, posXFactor: u32, posZFactor: u32) -> vec3f {
  var vertPos = baseVertPos + f32(posXFactor) * vec3(1.0, 0.0, 0.0)  + f32(posZFactor) * vec3(0.0, 0.0, 1.0) - vec3(35.0, 0.0, 35.0);
  const landbufferCellSize = 1.0; 
  let landbufferRowLength = landTextureSet.rowSize; 
  let originIndex = (landbufferRowLength / 2)*landbufferRowLength + (landbufferRowLength / 2);
  var currPosToIndex = positionToIndex(vertPos, originIndex, landbufferRowLength, landbufferCellSize);

  vertPos[1] = landTextureSet.cloudTexture[currPosToIndex];
  return vertPos;
}

@vertex
fn main(
  @builtin(vertex_index) VertexIndex : u32
) -> VertexOutput {
  var output: VertexOutput;
  // render world space triangle in x = 0 plane

  var pos = array<vec3<f32>, 6>(
    vec3(0.0, 0.0, 1.0),
    vec3(0.0, 0.0, 0.0),
    vec3(1.0, 0.0, 1.0),

    vec3(1.0, 0.0, 1.0),
    vec3(0.0, 0.0, 0.0),
    vec3(1.0, 0.0, 0.0)
  );
  const rowLength = 100;
  var triIndex = VertexIndex %6;
  var posXFactor = (VertexIndex/6)%rowLength;
  var posZFactor = VertexIndex/(rowLength*6);

  var vertPos = pos[triIndex] + f32(posXFactor) * vec3(1.0, 0.0, 0.0)  + f32(posZFactor) * vec3(0.0, 0.0, 1.0) - vec3(35.0, 0.0, 35.0);

  const landbufferCellSize = 1.0; 
  let landbufferRowLength = landTextureSet.rowSize; 
  let originIndex = (landbufferRowLength / 2)*landbufferRowLength + (landbufferRowLength / 2);
  var currPosToIndex = positionToIndex(vertPos, originIndex, landbufferRowLength, landbufferCellSize);

  vertPos[1] = landTextureSet.cloudTexture[currPosToIndex];

  output.color = vec4<f32>(vertPos, 1.0);
  output.position = cameraUniforms.viewProjMat * vec4<f32>(vertPos, 1.0);

  // calculate normal by crossing two slopes
  let dist = 0.5;
  var xplusIndex = positionToIndex(vec3(vertPos[0]+dist, vertPos[1], vertPos[2]), originIndex, landbufferRowLength, landbufferCellSize);
  var xminusIndex = positionToIndex(vec3(vertPos[0]-dist, vertPos[1], vertPos[2]), originIndex, landbufferRowLength, landbufferCellSize);
  var zplusIndex = positionToIndex(vec3(vertPos[0], vertPos[1], vertPos[2]+dist), originIndex, landbufferRowLength, landbufferCellSize);
  var zminusIndex = positionToIndex(vec3(vertPos[0], vertPos[1], vertPos[2]-dist), originIndex, landbufferRowLength, landbufferCellSize);

  let xSlope = vec3(vertPos[0]+dist, landTextureSet.cloudTexture[xplusIndex], vertPos[2]) - vec3(vertPos[0]-dist, landTextureSet.cloudTexture[xminusIndex], vertPos[2]);
  let zSlope = vec3(vertPos[0], landTextureSet.cloudTexture[zplusIndex], vertPos[2]+dist) - vec3(vertPos[0], landTextureSet.cloudTexture[zminusIndex], vertPos[2]-dist);

  let ySlope = abs((landTextureSet.cloudTexture[zplusIndex] - landTextureSet.cloudTexture[zminusIndex]) + (landTextureSet.cloudTexture[xplusIndex] - landTextureSet.cloudTexture[xminusIndex]));

  var secondTriIndex = (triIndex + 1) %3 + (triIndex/3)*3;
  var thirdTriIndex = (triIndex + 2) %3 + (triIndex/3)*3;
  //output.normal = vec4f(normalize(cross(normalize(zSlope), normalize(xSlope))), 1.0);
  
  output.normal = vec4f(normalize(cross(normalize(pos[thirdTriIndex] - pos[secondTriIndex]), normalize(pos[secondTriIndex] - pos[triIndex]))), 1.0);
  //output.normal = vec4f(normalize(cross(normalize(baseVertPosToCurrentVertPos(pos[thirdTriIndex], posXFactor, posZFactor) - baseVertPosToCurrentVertPos(pos[secondTriIndex], posXFactor, posZFactor)), normalize(baseVertPosToCurrentVertPos(pos[secondTriIndex], posXFactor, posZFactor) - vertPos))), 1.0);

  // if(ySlope > 0.3) {
  //   output.normal = vec4f(0.3, 0.3, 0.3, 1.0);
  // }
  // else {
  //   output.normal = vec4f(0.8, 0.8, 0.8, 1.0);
  // }

  return output;
}