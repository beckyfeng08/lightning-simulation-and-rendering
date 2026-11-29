import {Mat3Arg, mat3, vec3, Vec3} from "wgpu-matrix";

export class ThunderSound {
    private n; // number of points in the positions, pressures, time buffer
    private positions: Float32Array; // size 3 * n. array of 3d positions world space
    private pressures: Float32Array;  // size n. how loud the lightning should sound
    private time: Float32Array; //size n. time at which said point goes off

    private bboxmin: Vec3; // bbox min of lightning in world coords
    private bboxmax: Vec3; // bbox max

    // FOR PLAYBACK
    private recording!: Float32Array; // IDK if we need this, but keep around just in case

  // READ: When a lightning bolt gets instantiated, the following two objects will get instanitated as well:
  // ThunderSound
  // ThunderSoundSolver2D
  // The ThunderSoundSolver2D class requires a ThunderSound object to pass in, and will project the 3d world positions of the lightning (this.positions) onto its 2d slice. (You don't have to touch this, but just to give you context of what it does)
  // We also need the bbox min and bbox max in order to determine how large to make the 2d grid slice.
  // I'm also thinking after the ThunderSoundSolver2D gets done simulating, it writes the recording into this.recording, and we can therefore keep all the thundersound objects, then play it back during the caching real-time lightning/cloud sim, but haven't fully thought the details out for this. (You also don't have to touch this part either/worry about it either.)
    constructor(worldpos_arr:Float32Array, pressures_arr: Float32Array, times_arr: Float32Array) {

        // make sure to populate worldpos_arr, however you'd like, but it would probably be good to dump as much as the construction as you can in here. 
        // for now, you can set times_arr to being all 0s, and pressures_arr to all 100
        // be sure to also set bboxmin, bboxmax, and n
       // idk what to do about recording yet, so dw about touching that
        this.n = worldpos_arr.length / 3;

        // list of the positions in 3d space, so like [0, 0,0, , .2, .1, .8, ,4., 1.2, 9.] this has 3 nodes for the bolt
        this.positions = worldpos_arr;
        this.pressures = pressures_arr;
        this.time = times_arr;
        this.bboxmin = vec3.create(worldpos_arr[0], worldpos_arr[1], worldpos_arr[2]);
        this.bboxmax = vec3.create(worldpos_arr[0], worldpos_arr[1], worldpos_arr[2]);

        for (let offset = 3; offset < worldpos_arr.length; offset += 3) {
            for (let axis = 0; axis < 3; axis++) {
                const coordinate = worldpos_arr[offset + axis];
                this.bboxmin[axis] = Math.min(this.bboxmin[axis], coordinate);
                this.bboxmax[axis] = Math.max(this.bboxmax[axis], coordinate);
            }
        }
    }

    static fromPointBuffer(data: ArrayBuffer, byteOffset: number, appearAt: number,
        revealDuration: number, maximumDepth: number): ThunderSound {
        // the GPU export stores a count, padding, then one vec4 per main channel point
        const pointCount = new Uint32Array(data, byteOffset, 1)[0];
        const gpuPoints = new Float32Array(data, byteOffset + 16, pointCount * 4);
        const worldPositions = new Float32Array(pointCount * 3);

        for (let point = 0; point < pointCount; point++) {
            const source = point * 4;
            const destination = point * 3;
            worldPositions[destination] = gpuPoints[source];
            worldPositions[destination + 1] = gpuPoints[source + 1];
            worldPositions[destination + 2] = gpuPoints[source + 2];
        }

        const pressures = new Float32Array(pointCount).fill(100);
        const thunder = new ThunderSound(worldPositions, pressures, new Float32Array(pointCount));

        // bottom 10% will have 10x pressure
        const minY = thunder.boundsMin[1];
        const height = thunder.boundsMax[1] - minY;
        if (height > 0) {
            const bottomLimit = minY + height * 0.1;
            for (let point = 0; point < pointCount; point++) {
                if (worldPositions[point * 3 + 1] <= bottomLimit) {
                    pressures[point] *= 10;
                }
            }
        }

        thunder.updateTimes(appearAt, revealDuration, maximumDepth);
        return thunder;
    }

    // READ REBECCA HEREE!!! times are SCENE SECONDS where each point emits when it is revealed
    // for ur solver running one bolt at a time, subtract the bolt's start time and convert the resulting seconds to solver steps before injecting sound
    updateTimes(appearAt: number, revealDuration: number, maximumDepth: number) {
        const secondsPerDepth = maximumDepth > 0 ? Math.max(0, revealDuration) / maximumDepth : 0;
        for (let point = 0; point < this.time.length; point++) {
            this.time[point] = appearAt + point * secondsPerDepth;
        }
    }

    get pointCount() { 
        return this.n; 
    }
    get worldPositions() { 
        return this.positions; 
    }
    get pointPressures() { 
        return this.pressures; 
    }
    get boundsMin() { 
        return this.bboxmin; 
    }
    get boundsMax() { 
        return this.bboxmax; 
    }
    get times() {
        return this.time;
    }

    // ignore below, probably deprecated

    // frame(dt: number)
    // {
    //     if (this.finished) return;

    //     this.time_until_play -= dt;
    //     if (this.time_until_play  <= 0.)
    //     {
    //         const buffer: AudioBuffer = bufferFromSamples(this.channels);
    //         play(buffer, this.gainValue);
    //         this.finished = true; // tells renderer to remove this object
    //     }
    // }
}
