import {Mat3Arg, mat3, vec3, Vec3} from "wgpu-matrix";

export class ThunderSound {
    private n; // number of points in the positions, pressures, time buffer
    private positions: Float32Array; // size 3 * n. array of 3d positions world space
    private pressures: Float32Array;  // size n. how loud the lightning should sound
    private time: Int32Array; //size n. time at which said point goes off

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
    constructor(worldpos_arr:Float32Array, pressures_arr: Float32Array, times_arr: Int32Array) {

        // make sure to populate worldpos_arr, however you'd like, but it would probably be good to dump as much as the construction as you can in here. 
        // for now, you can set times_arr to being all 0s, and pressures_arr to all 100
        // be sure to also set bboxmin, bboxmax, and n
       // idk what to do about recording yet, so dw about touching that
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