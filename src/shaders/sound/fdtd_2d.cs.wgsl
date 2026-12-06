struct Uniforms {
    // populate uniform data here
    micpos: vec2<i32>,
    dims: vec2<i32>,
    sourceDims: vec2<u32>,
    kv: f32,
    kp: f32,
    numiters: u32,
    numsources: u32,
    dx: f32, // grid spacing, meters
};

struct Source {
    pos: vec2<i32>,
    pressure: f32,
    time: i32,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read_write> sources: array<Source>;
@group(0) @binding(2) var<storage, read_write> pressures: array<vec4<f32>>; // px, py, p _
@group(0) @binding(3) var<storage, read_write> velocities: array<vec2<f32>>; // vx, vy
@group(0) @binding(4) var<storage, read_write> solids: array<vec2<f32>>; //  <solid (0 - air, 1 - solid), absorption (Y = (1-R)/((1+R)*rho*c)). R=1: rigid, R=0: fully absorbing>
@group(0) @binding(5) var<storage, read_write> recording: array<f32>;
@group(0) @binding(6) var<storage, read_write> stepcounter: vec4<u32>;
@group(0) @binding(7) var<storage, read_write> pml: array<f32>;

const PI: f32 = 3.14159265;

// PARAMETERS FOR AN N SHAPED PROFILE FOR THUNDER
const SHOCK_CELLS: f32 = 5.0; // shock front is smoothed over this many cells (limits ringing)

const END_CAPS: bool = false; // false = no end caps to the cylindrical source
const USE_GAUSSIAN: bool = true;

// get pml things
fn a_vx(x: i32) -> f32 { return pml[x]; }
fn b_vx(x: i32) -> f32 { return pml[uniforms.dims.x + x]; }
fn a_px(x: i32) -> f32 { return pml[2 * uniforms.dims.x + x]; }
fn b_px(x: i32) -> f32 { return pml[3 * uniforms.dims.x + x]; }
fn a_vy(y: i32) -> f32 { return pml[4 * uniforms.dims.x + y]; }
fn b_vy(y: i32) -> f32 { return pml[4 * uniforms.dims.x + uniforms.dims.y + y]; }
fn a_py(y: i32) -> f32 { return pml[4 * uniforms.dims.x + 2 * uniforms.dims.y + y]; }
fn b_py(y: i32) -> f32 { return pml[4 * uniforms.dims.x + 3 * uniforms.dims.y + y]; }

fn get_2d_idx(x:i32, y:i32)->u32
{
    return u32(x + y * uniforms.dims.x);
}

fn get_face_vb(idx1: u32, idx2: u32) -> f32 {
    let solid1 = solids[idx1];
    let solid2 = solids[idx2];

    if (solid1.x > 0.5 && solid2.x < 0.5) { return solid1.y * pressures[idx2].z; } // ground on the + side

    if (solid2.x > 0.5 && solid1.x < 0.5) { return -solid2.y * pressures[idx1].z; } // ground on the - side

    return 0.0; // air-air or solid-solid medium
}

// this yields a unit n shaped wave, where x is the distance behind the shock / wave length (0 - shock (right side), 1 - tail (left side))
// when x >= 1, the function = 0
fn nwave_shape(x: f32) -> f32 {
    // params to vary up shape
    const t_trough = 0.44;  // cutoff fraction when it becomes a trough vs the shape of the shock (0 - all trough, 1 - all spike)
    const neg_ratio = 0.55;  // |trough| / peak overpressure - how much of a dip we want our trough to have (0 - no dip, 1 - lots)

    if (x < 0.0 || x > 1.0) { return 0.0; }
    if (x < t_trough) { return 1.0 - (1.0 + neg_ratio) * x / t_trough; }
    let u = (x - t_trough) / (1.0 - t_trough);
    return -neg_ratio * 0.5 * (1.0 + cos(PI * u));
}

// Result of querying a point against a source segment.
struct SegQuery {
    rho: f32, // normalized distance to the segment (1.0 on the shock front)
    n: vec2<f32>, // outward unit normal (direction of propagation) in cell space
    t: f32, // 0 to 1 position of the closest point along the segment
};

// helper that gets the distance from point p to our cylindrical segment
// With END_CAPS the front is a capsule (round caps). Without it, points whose projection falls
// outside the segment (t < 0 or t >= 1) are pushed far away (rho = 1e6), so they get no wave and
// only the band perpendicular to the segment is filled.
fn seg_query(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>, h: vec2<f32>) -> SegQuery {
    let qa = a / h;
    let qb = b / h;
    let qp = p / h;
    let ab = qb - qa;
    let len2 = dot(ab, ab);
    var t_raw = 0.0;
    if (len2 > 1e-12) { t_raw = dot(qp - qa, ab) / len2; }
    let t = clamp(t_raw, 0.0, 1.0);
    let d = qp - (qa + ab * t);
    var rho = length(d);
    if (!END_CAPS && (t_raw < 0.0 || t_raw >= 1.0)) { rho = 1.0e6; }   // half-open: no double count at shared vertices
    var n = vec2<f32>(0.70710678, 0.70710678);
    if (rho > 1e-6 && rho < 1.0e5) {
        let gr = (d / length(d)) / h;  // gradient of rho in cell space
        n = gr / length(gr);
    }
    return SegQuery(rho, n, t);
}

// unit n shape wave as a function of the normalized distance rho from the segment.
// x_front = (shock radius) / R0.
fn nwave_profile(rho: f32, hx: f32, x_front: f32) -> f32 {
    let behind = 1.0 - rho;
    const nwav_len = 2.6; // ranges from 1.5 - 4.6 meters according to lightning: physics and effects chapter 11.3 (v)
    let x = behind * x_front / nwav_len;
    if (x > 1.0) { return 0.0; }
    let front = clamp(behind * hx / SHOCK_CELLS + 0.5, 0.0, 1.0); // smooth the shock edge
    return front * nwave_shape(max(x, 0.0));
}

// check to see that elements are sorted but no biggie if not, we may want to make an atomic counter in the gpu side at some point bc it currently checks the whole sound buffer
@compute @workgroup_size(256)
fn inject_sound_in_grid(@builtin(global_invocation_id) g: vec3<u32>)
{
    // each thread handles a single segment from source[i] to source[i+1]

    let i = g.x;
    if (i >= uniforms.numsources) {return;}
    if (uniforms.numsources > 1u && i + 1u >= uniforms.numsources) {return;} // no segment for the last vertex

    let s0 = sources[i];
    var s1 = s0;
    if (i + 1u < uniforms.numsources) { s1 = sources[i + 1u]; }

    // check the time, if the time is not rn, then return.
    if (u32(s0.time) != stepcounter[0]) {return;}

    if (USE_GAUSSIAN) {

        let widthcells = i32(uniforms.sourceDims.x / 2u);
        let heightcells = i32(uniforms.sourceDims.y / 2u);
        let sigma = vec2<f32>(max(f32(widthcells), 1.0), max(f32(heightcells), 1.0)) / 3.0;   // sigma in cells
        let s0vec2 = vec2<f32>(s0.pos);
        let s1vec2 = vec2<f32>(s1.pos);

        // bounding box of the segment grown by the footprint, clipped to the grid
        let xmin = max(min(s0.pos.x, s1.pos.x) - widthcells, 0);
        let xmax = min(max(s0.pos.x, s1.pos.x) + widthcells, uniforms.dims.x - 1);
        let ymin = max(min(s0.pos.y, s1.pos.y) - heightcells, 0);
        let ymax = min(max(s0.pos.y, s1.pos.y) + heightcells, uniforms.dims.y - 1);

        // pass 1: sum of the in-bounds weights for normalization
        var wsum = 0.0;
        for (var y = ymin; y <= ymax; y++) {
            for (var x = xmin; x <= xmax; x++) {
                let q = seg_query(vec2<f32>(f32(x), f32(y)), s0vec2, s1vec2, sigma);
                if (q.rho <= 3.0) { wsum += exp(-0.5 * q.rho * q.rho); }
            }
        }
        if (wsum <= 0.0) { return; }

        // pass 2: add the weighted pressure to each cell
        for (var y = ymin; y <= ymax; y++) {
            for (var x = xmin; x <= xmax; x++) {
                let q = seg_query(vec2<f32>(f32(x), f32(y)), s0vec2, s1vec2, sigma);
                if (q.rho > 3.0) { continue; }

                let w = exp(-0.5 * q.rho * q.rho) / wsum;
                let cellp = mix(s0.pressure, s1.pressure, q.t) * w;

                let p_idx = get_2d_idx(x, y);
                var pressure = pressures[p_idx];
                pressure.x += cellp * 0.5; // divide pressure up into 2 per axis
                pressure.y += cellp * 0.5;
                pressure.z += cellp;       // total pressure
                pressures[p_idx] = pressure;
            }
        }
    }
    else 
    {
        let a = vec2<f32>(s0.pos);
        let b = vec2<f32>(s1.pos);
        let h = vec2<f32>(max(f32(uniforms.sourceDims.x), 1.0), max(f32(uniforms.sourceDims.y), 1.0));

        const r0 = 1.8; // physical relaxation radius R0, this is 0.56 - 1.8 meters according to Few's theory
        let x_front = h.x * uniforms.dx / r0; // this is the shock radius

        // bbox of segment grown by the shock radius (+ smoothing margin), clipped to the grid
        let ex = i32(ceil(h.x + SHOCK_CELLS));
        let ey = i32(ceil(h.y + SHOCK_CELLS));
        let xmin = max(min(s0.pos.x, s1.pos.x) - ex, 0);
        let xmax = min(max(s0.pos.x, s1.pos.x) + ex, uniforms.dims.x - 1);
        let ymin = max(min(s0.pos.y, s1.pos.y) - ey, 0);
        let ymax = min(max(s0.pos.y, s1.pos.y) + ey, uniforms.dims.y - 1);

        for (var y = ymin; y <= ymax; y++) {
            for (var x = xmin; x <= xmax; x++) {
                let c = vec2<f32>(f32(x), f32(y));
                let p_idx = get_2d_idx(x, y);

                // pressure at the cell centre
                let qc = seg_query(c, a, b, h);
                let cellp = mix(s0.pressure, s1.pressure, qc.t) * nwave_profile(qc.rho, h.x, x_front);

                var pressure = pressures[p_idx];
                pressure.z += cellp; // total pressure
                pressures[p_idx] = pressure;
            }
        }
    }

}

@compute @workgroup_size(32, 32)
fn update_velocities(@builtin(global_invocation_id) g: vec3<u32>)
{
    let x = i32(g.x);
    let y = i32(g.y);
    // check to see if idx in bounds
    if ( x >= uniforms.dims.x || y >= uniforms.dims.y) {return;}

    // velocity update

    let xy = get_2d_idx(x, y);
    var v = velocities[xy];
    // todo: integrate with pml later
    if (x > 0) {
        let xm1y = get_2d_idx(x - 1, y);
        let dpdx = pressures[xy].z - pressures[xm1y].z;
        let bx = max(solids[xy].x, solids[xm1y].x);
        let vbx = get_face_vb(xy, xm1y);
        v.x = (1.0 - bx) * (a_vx(x) * v.x - b_vx(x) * dpdx * uniforms.kv) + bx * vbx;
    }

    if (y > 0)
    {
        let xym1 = get_2d_idx(x, y - 1);
        let dpdy = pressures[xy].z - pressures[xym1].z;
        let by = max(solids[xy].x, solids[xym1].x);
        let vby = get_face_vb(xy, xym1);
        v.y = (1.0 - by) * (a_vy(y) * v.y - b_vy(y) * dpdy * uniforms.kv) + by * vby;
    }

    // write
    velocities[xy] = v;
}

@compute @workgroup_size(32, 32)
fn update_pressures(@builtin(global_invocation_id) g: vec3<u32>)
{
    let x = i32(g.x);
    let y = i32(g.y);
    if (x >= uniforms.dims.x || y >= uniforms.dims.y) { return; }

    let xy = get_2d_idx(x, y);
    let v = velocities[xy];  // cell's left (x) and bottom (y) faces
    var p = pressures[xy];

    // right and top faces live in the next cell; the domain edge is a wall, so 0
    var vr = 0.0;
    var vu = 0.0;
    if (x + 1 < uniforms.dims.x) { vr = velocities[get_2d_idx(x + 1, y)].x; }
    if (y + 1 < uniforms.dims.y) { vu = velocities[get_2d_idx(x, y + 1)].y; }

    p.x = a_px(x) * p.x - b_px(x) * uniforms.kp * (vr - v.x);
    p.y = a_py(y) * p.y - b_py(y) * uniforms.kp * (vu - v.y);
    p.z = p.x + p.y;
    pressures[xy] = p;
}

@compute @workgroup_size(1)
fn record(@builtin(global_invocation_id) g: vec3<u32>)
{
    let step = stepcounter[0];
    var xy_idx = get_2d_idx(uniforms.micpos.x, uniforms.micpos.y);
    if (step < uniforms.numiters) {
        recording[step] = pressures[xy_idx].z;
    }
    stepcounter[0] += 1;
}