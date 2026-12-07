struct FragmentInput {
    @builtin(position) position: vec4f,
    @location(0) worldPos: vec4f,
    @location(1) normal: vec4f,
};

struct FragmentOutput
{
    @location(0) position: vec4<f32>,
    @location(1) color: vec4<f32>
}

struct CloudTextureSet {
    numElements: u32,
    rowSize: u32,
    rowSizeY: u32,
    cloudTexture: array<f32>
}

@group(${bindGroup_uniforms}) @binding(1) var<storage, read>  landTextureSet: CloudTextureSet;
@group(${bindGroup_uniforms}) @binding(2) var<storage, read>  cloudTextureSet: CloudTextureSet;

fn random3( p : vec3f) -> vec3f {
    return fract(
                sin(
                    vec3(
                        dot(p, vec3(127.1, 311.7, 382.1)),
                        dot(p, vec3(269.5,183.3f, 472.2)),
                        dot(p, vec3(129.5,122.3f, 264.1))
                    ))
                 * 43758.5453f);
}

fn convertVec3ToCloudTexIndex(pos: vec3f) -> i32 {
  return i32(floor(pos.x) + floor(pos.y)*f32(cloudTextureSet.rowSize) + (floor(pos.z)*f32(cloudTextureSet.rowSize*cloudTextureSet.rowSizeY) % f32(cloudTextureSet.rowSize*cloudTextureSet.rowSizeY*cloudTextureSet.rowSize)));
}

fn trilinearInterpolatePosToTexture(pos: vec3f) -> f32 {
  var halfRow = 0.5*f32(cloudTextureSet.rowSize);
  var halfRowY = 0.5*f32(cloudTextureSet.rowSizeY);
  var factoredPos = pos*12.0;
  var flooredPos = vec3(floor(factoredPos.x+halfRow), floor(factoredPos.y+halfRowY), floor(factoredPos.z+halfRow));

  // Prevent Tiling
  if(flooredPos.x > f32(cloudTextureSet.rowSize) || flooredPos.y > f32(cloudTextureSet.rowSizeY) || flooredPos.z > f32(cloudTextureSet.rowSize) ||
  flooredPos.x < 0.0 || flooredPos.y < 0.0 || flooredPos.z < 0.0) {
    return 0.0;
  }

  var corner_000 = convertVec3ToCloudTexIndex(vec3(flooredPos.x, flooredPos.y, flooredPos.z));
  var corner_100 = convertVec3ToCloudTexIndex(vec3(flooredPos.x+1, flooredPos.y, flooredPos.z));

  var corner_001 = convertVec3ToCloudTexIndex(vec3(flooredPos.x, flooredPos.y, flooredPos.z+1));
  var corner_101 = convertVec3ToCloudTexIndex(vec3(flooredPos.x+1, flooredPos.y, flooredPos.z+1));

  var corner_010 = convertVec3ToCloudTexIndex(vec3(flooredPos.x, flooredPos.y+1, flooredPos.z));
  var corner_110 = convertVec3ToCloudTexIndex(vec3(flooredPos.x+1, flooredPos.y+1, flooredPos.z));

  var corner_011 = convertVec3ToCloudTexIndex(vec3(flooredPos.x, flooredPos.y+1, flooredPos.z+1));
  var corner_111 = convertVec3ToCloudTexIndex(vec3(flooredPos.x+1, flooredPos.y+1, flooredPos.z+1));

  var x_lerp = factoredPos.x- floor(factoredPos.x);
  var interp_100 = mix(cloudTextureSet.cloudTexture[corner_000], cloudTextureSet.cloudTexture[corner_100], x_lerp);
  var interp_101 = mix(cloudTextureSet.cloudTexture[corner_001], cloudTextureSet.cloudTexture[corner_101], x_lerp);

  var interp_110 = mix(cloudTextureSet.cloudTexture[corner_010], cloudTextureSet.cloudTexture[corner_110], x_lerp);
  var interp_111 = mix(cloudTextureSet.cloudTexture[corner_011], cloudTextureSet.cloudTexture[corner_111], x_lerp);

  var y_lerp = factoredPos.y- floor(factoredPos.y);
  var interp_020 = mix(interp_100, interp_110, y_lerp);
  var interp_022 = mix(interp_101, interp_111, y_lerp);

  var z_lerp = factoredPos.z- floor(factoredPos.z);
  var final_interp = mix(interp_020, interp_022, z_lerp);


  return final_interp;
}

fn isInsideCloud(currPos: vec3f) -> f32 {
    let index = convertVec3ToCloudTexIndex(currPos);
    let noiseVal = trilinearInterpolatePosToTexture(currPos);
    let maxY = 4.0;
    let maxX = 13.0;
    let noiseLimitAugmentY = 0.4 * (abs(currPos.y)/maxY)*(abs(currPos.y)/maxY);
    let noiseLimitAugmentX = 0.4 * (abs(currPos.x)/maxX)*(abs(currPos.x)/maxX);
    let noiseLimitAugmentZ = 0.4 * (abs(currPos.z)/maxX)*(abs(currPos.z)/maxX);
    var totalAugment = max(noiseLimitAugmentY, noiseLimitAugmentX);
    totalAugment = max(totalAugment, noiseLimitAugmentZ);
    if (currPos.y > -maxY && currPos.y < maxY ) {
      if(noiseVal > 0.4+totalAugment) {
        return noiseVal;
      }

    }
    return 0.0;
}

fn surflet(p: vec3f, gridPoint: vec3f) -> f32
{
    
    var t2 = abs(p - gridPoint);


    var tX = 1 - 6 * pow(t2.x, 5.0) + 15 * pow(t2.x, 4.0) - 10 * pow(t2.x, 3.0);
    var tY = 1 - 6 * pow(t2.y, 5.0) + 15 * pow(t2.y, 4.0) - 10 * pow(t2.y, 3.0);
    var tZ = 1 - 6 * pow(t2.z, 5.0) + 15 * pow(t2.z, 4.0) - 10 * pow(t2.z, 3.0);

    var gradient = random3(gridPoint) * 2.f - vec3(1.f);
    
    var diff = p - gridPoint;

    var height = dot(diff, gradient);
    return height * tX * tY * tZ;
}

fn PerlinNoise(uvw: vec3f) -> f32 
{
    var surfletSum = 0.f;
    for(var dx = 0; dx <= 1; dx++) 
    {
      for(var dy = 0; dy <= 1; dy++) {
            for (var dz = 0; dz <= 1; dz++) {
                surfletSum += surflet(uvw, floor(uvw) + vec3f(f32(dx), f32(dy), f32(dz))); // we are checking for a point uvw
            }
      }
    }
    return surfletSum;
}

fn noise2D(pos: vec2f) -> f32 {
  return fract(sin( dot(pos, vec2f(127.1, 311.7)) )
    * 43758.5453);

}

fn noise3D(pos: vec3f) -> f32 {
  return fract(sin( dot(pos, vec3f(127.1, 311.7, 251.7)) )
    * 43758.5453);

}


fn WorleyNoise(uvInput: vec3f) -> f32 {
  let uv = uvInput * 10.0; 
  let uvInt = floor(uv);
  let uvFract = fract(uv);
  var minDist = 1.0;
  for(var z = -1; z <= 1; z++) {
    for(var y = -1; y <= 1; y++) {
      for(var x = -1; x <= 1; x++) {
        let neighbor = vec3f(f32(x), f32(y), f32(z));
        let point = random3(uvInt + neighbor);
        let diff = neighbor + point - uvFract; 
        let dist = length(diff);
        minDist = min(minDist, dist);
      }
    }
  }
  return 1.0;
}

fn interpNoise2D(x: f32, y: f32) ->f32 {
  var intX = floor(x);
  var fractX = fract(x);
  var intY = floor(y);
  var fractY = fract(y);
  var v1 = noise2D(vec2(intX, intY));
  var v2 = noise2D(vec2(intX + 1, intY));
  var v3 = noise2D(vec2(intX, intY + 1));
  var v4 = noise2D(vec2(intX + 1, intY + 1));
  var i1 = mix(v1, v2, fractX);
  var i2 = mix(v3, v4, fractX);
  return mix(i1, i2, fractY);
}

fn interpNoise3D(x: f32, y: f32, z: f32) ->f32 {
  var intX = floor(x);
  var fractX = fract(x);
  var intY = floor(y);
  var fractY = fract(y);
  var intZ = floor(z);
  var fractZ = fract(z);

  var v1 = noise3D(vec3(intX, intY, intZ));
  var v2 = noise3D(vec3(intX + 1, intY, intZ));
  var v3 = noise3D(vec3(intX, intY + 1, intZ));
  var v4 = noise3D(vec3(intX + 1, intY + 1, intZ));

  var v5 = noise3D(vec3(intX, intY, intZ + 1));
  var v6 = noise3D(vec3(intX + 1, intY, intZ + 1));
  var v7 = noise3D(vec3(intX, intY + 1, intZ + 1));
  var v8 = noise3D(vec3(intX + 1, intY + 1, intZ + 1));

  var i1 = mix(v1, v2, fractX);
  var i2 = mix(v3, v4, fractX);

  var i3 = mix(v5, v6, fractX);
  var i4 = mix(v7, v8, fractX);
  
  var i5 = mix(i1, i2, fractY);
  var i6 = mix(i3, i4, fractY);

  return mix(i5, i6, fractZ);
}

fn fbm(x: f32, y: f32) ->f32 {
  var total = 0.0f;
  var persistence = 0.5f;
  var octaves = 8;
  var freq = 2.f;
  var amp = 0.5f;
  for(var i = 1; i <= octaves; i++) {
    total += interpNoise2D(x * freq,
    y * freq) * amp;

    freq *= 2.f;
    amp *= persistence;
  }
  return total;
}

fn fbm3D(x: f32, y: f32, z: f32) ->f32 {
  var total = 0.0f;
  var persistence = 0.5f;
  var octaves = 8;
  var freq = 0.5f;
  var amp = 0.5f;
  for(var i = 1; i <= octaves; i++) {
    total += interpNoise3D(x * freq,
    y * freq, z * freq) * amp;

    freq *= 2.f;
    amp *= persistence;
  }
  return total;
}

fn WorleyNoise3D( uvw : vec3f,  scale : f32) -> f32{
    var uv = uvw* scale; 
    var uvInt = floor(uv);
    var uvFract = fract(uv);
    var minDist = 2.0; 
    for(var z = -1; z <= 1; z++) {
      for(var y = -1; y <= 1; y++) {
          for(var x = -1; x <= 1; x++) {
              var neighbor = vec3(f32(x), f32(y), f32(z)); 
              var point = random3(uvInt + neighbor); 
              //point = 0.5 + 0.5*sin(u_Time * 0.02 + 6.283*point);
              var diff = neighbor + point - uvFract; 
              var dist = length(diff);
              minDist = min(minDist, dist);
          }
      }
    }
    return minDist;
}

@fragment
fn main(in: FragmentInput) -> FragmentOutput {
  var out: FragmentOutput;
  out.position = vec4f(in.worldPos.xyz, 1.0);

  var landColor = vec3f(0.3,0.3,0.38);
  var height = in.worldPos.y + 16;
  var heightShadow = min((height)/8.0, 1.0);
  // Height and noise based snow and rock texture
  var fbm_freq = 26.0;
  var grassfbm_freq = 10.0;
  var big_fbm_freq = 1.0;
  var snowfbmVal = fbm3D(in.worldPos.x*fbm_freq+200.0, in.worldPos.y*fbm_freq, in.worldPos.z*fbm_freq) * fbm3D(in.worldPos.x*big_fbm_freq, in.worldPos.y*big_fbm_freq, in.worldPos.z*big_fbm_freq);
  var rockfbmVal = fbm3D(in.worldPos.x*grassfbm_freq, in.worldPos.y*grassfbm_freq, in.worldPos.z*grassfbm_freq-400.0) * fbm3D(in.worldPos.x*big_fbm_freq-300, in.worldPos.y*big_fbm_freq, in.worldPos.z*big_fbm_freq);
  landColor = landColor*(rockfbmVal+0.7);
  if(height > 4.0 && snowfbmVal > 1.0*(1.0-heightShadow)) {
    landColor += vec3f(1.0)*snowfbmVal;
  }
  // Darken lower land
  landColor = landColor*(heightShadow*heightShadow*heightShadow+0.2);
  // cast "shadow" underneath of cloudss
  let insideCloudVal = isInsideCloud(vec3f(in.worldPos.x, 0.0,in.worldPos.z));
  if(insideCloudVal > 0.0) {
    landColor = landColor - vec3f(insideCloudVal)*0.05;
  }

  let lightPos = vec3(0.0, 25.0,0.0);
  let lambertian = abs(dot(in.normal.xyz, normalize(lightPos-in.worldPos.xyz)));
  landColor = landColor * (lambertian*lambertian*lambertian);
  out.color = vec4f(landColor, 1.0);;
  return out;
}