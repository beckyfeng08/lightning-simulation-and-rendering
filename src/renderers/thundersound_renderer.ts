import * as renderer from '../renderer';
import { Stage } from '../stage/stage';
import { AudioHandler} from '../sound/sound'
import { ThunderSoundSolver2D } from '../sound/thunder_sound_solver_2d';
import { ThunderSound } from '../sound/thunder_sound';
import { vec3 } from 'wgpu-matrix';


export class sound2Renderer extends renderer.Renderer {

    params = {
        ground_reflection: 0.5,
        camera_position: {x: 0, y: 50, z: 0}, 
        sound_source_position:  {x: 0, y: 50, z: 0}, 
        number_of_iterations: 1024,
    };

    solver: ThunderSoundSolver2D;
    audiohandler: AudioHandler;

    constructor(stage: Stage) {
        super(stage);

        // 1. set up dx - the voxel spacing, and specify numiters (how many pieces of recording data)
        const dx =  0.1;
        const numiters = 10000; // 2 seconds

        // EXPERIMENT: dummy positions, pressures, times
        const n = 119;
        const  boltPoints = new Float32Array([
            0, 1000, 0,
            0.9208752, 990.0939, -1.011075,
            2.048001, 980.2542, -2.392981,
            2.737119, 970.3961, -3.922997,
            2.400981, 960.5662, -5.729037,
            4.293509, 951.0424, -8.119466,
            4.879739, 941.0878, -8.869116,
            6.093161, 931.1634, -8.683772,
            7.29136, 921.4339, -6.708775,
            8.888694, 911.7021, -5.053406,
            11.97886, 902.3179, -3.507742,
            16.71152, 893.5098, -3.643493,
            10.64802, 886.0057, -6.274477,
            6.651944, 876.8391, -6.201643,
            1.520782, 868.2612, -5.900891,
            -4.16929, 860.0938, -6.858532,
            -9.017885, 852.1581, -10.53496,
            -12.51553, 844.535, -15.98062,
            -15.92869, 836.756, -21.2567,
            -18.78779, 828.7292, -26.49087,
            -22.30402, 820.5157, -30.98231,
            -25.13542, 811.7418, -34.85564,
            -28.02662, 803.2509, -39.27659,
            -30.43011, 794.2978, -43.02699,
            -32.13152, 784.8717, -45.89993,
            -35.96852, 775.7283, -47.19432,
            -39.18529, 766.2865, -47.90572,
            -40.68127, 756.4093, -48.35613,
            -43.86209, 747.1833, -46.1737,
            -46.54439, 737.6003, -45.18862,
            -49.8621, 728.2757, -43.75852,
            -55.15741, 719.9089, -42.35944,
            -61.01466, 711.8641, -41.3729,
            -66.4323, 703.7383, -43.52224,
            -70.84897, 695.4155, -46.87263,
            -74.32767, 687.2261, -51.43688,
            -76.27644, 679.087, -56.91026,
            -75.84875, 670.9529, -62.71127,
            -78.04782, 662.5162, -67.60889,
            -81.86856, 653.98, -71.14957,
            -86.20489, 645.4313, -73.99813,
            -90.20009, 636.739, -76.91047,
            -95.39788, 628.274, -78.06298,
            -99.92823, 619.6299, -80.24367,
            -103.479, 610.9001, -83.58771,
            -106.9375, 602.2031, -87.10906,
            -110.7057, 593.4482, -90.13466,
            -114.1211, 584.3888, -92.63686,
            -118.9116, 575.6367, -93.30932,
            -123.0311, 566.7428, -91.32753,
            -125.0172, 559.197, -85.07327,
            -126.373, 550.939, -79.59888,
            -126.089, 542.254, -74.65013,
            -124.5456, 533.4324, -70.2009,
            -123.6953, 524.87, -65.10553,
            -123.0575, 516.7455, -59.31011,
            -121.0086, 509.0085, -53.31517,
            -117.8327, 502.025, -46.90072,
            -117.6981, 494.6864, -40.10901,
            -119.8368, 486.9745, -34.11296,
            -111.7303, 481.2876, -32.71912,
            -104.8943, 474.009, -32.17909,
            -99.22514, 466.3308, -35.1635,
            -94.8907, 457.8949, -38.33332,
            -90.39439, 448.9643, -38.49789,
            -83.33319, 442.4841, -35.6436,
            -77.49003, 435.1291, -32.21423,
            -70.55151, 427.9324, -32.46929,
            -64.70042, 420.4341, -29.38046,
            -58.42919, 412.7193, -28.30712,
            -52.89261, 404.394, -28.11643,
            -47.01568, 396.3203, -28.64264,
            -45.35825, 387.0133, -25.38172,
            -41.98395, 377.9772, -22.74295,
            -39.41678, 368.6547, -20.19347,
            -38.77134, 360.5197, -14.41381,
            -41.14077, 352.6027, -8.782848,
            -40.71652, 345.3003, -1.964159,
            -44.21858, 337.1077, 2.576421,
            -49.03956, 328.3676, 3.183806,
            -54.37666, 320.019, 1.835972,
            -59.52656, 311.5255, 2.992922,
            -64.513, 302.932, 1.857872,
            -67.54379, 294.4234, 6.149435,
            -70.68214, 285.4801, 9.338071,
            -73.63062, 276.7416, 13.20412,
            -77.80356, 267.7026, 12.26496,
            -81.18406, 258.3007, 12.68539,
            -80.68985, 248.337, 13.3784,
            -80.5007, 238.4224, 14.6684,
            -79.67789, 228.4567, 14.76051,
            -78.57395, 218.5209, 14.51308,
            -76.94347, 208.6755, 13.87383,
            -75.83928, 198.7368, 13.93058,
            -75.86301, 188.7395, 14.16441,
            -77.00368, 178.8631, 15.23899,
            -79.01061, 169.2047, 16.87844,
            -80.27264, 159.989, 20.54971,
            -78.33099, 150.4955, 18.07914,
            -77.48942, 143.3107, 11.17472,
            -71.53172, 136.856, 15.95407,
            -67.89766, 127.5522, 16.43562,
            -62.57911, 119.2038, 17.85634,
            -56.87262, 111.8273, 21.46515,
            -50.05709, 105.2814, 24.73612,
            -41.21703, 100.8978, 23.1121,
            -32.42554, 96.69971, 20.85692,
            -25.97097, 89.60743, 23.692,
            -21.26845, 81.63123, 19.91487,
            -20.58677, 71.72021, 18.77155,
            -16.49708, 62.59999, 18.46228,
            -12.26248, 53.69458, 20.12427,
            -8.344658, 44.84024, 22.62461,
            -7.59398, 40.57059, 13.61314,
            -0.4113138, 35.37502, 8.985467,
            -6.158949, 27.22278, 9.696611,
            -4.977811, 22.47977, 0.9725705,
            -9.047051, 13.77287, 3.735044,
            0.1919895, 11.53603, 0.6307552
        ]);

        // hardcode so times all set off at 0, and pressures are random from 100 to 200
        const times = new Float32Array(n).fill(1);
        const pres = new Float32Array(n);

        // put in random pressures for the sake of it yeah
        for (let i = 0; i < pres.length; i++) {
            pres[i] = Math.random() * 5000;
        }

        // 2. set up thundersound object

        const ts: ThunderSound = new ThunderSound(boltPoints, pres, times);

        // 3. set up solver
        this.solver = new ThunderSoundSolver2D(this.camera.cameraPos, ts,  this.land, dx, numiters);


        // 4. set up audiohandler. this is for saving the recording, and perhaps playing it too (later)
        this.audiohandler = new AudioHandler(this.solver.dt, numiters);

        // 5. menu items
        this.pane = renderer.createPane('Sound Renderer');
        this.pane.addInput(this.params, 'ground_reflection', {min: 0, max: 1});
        this.pane.addInput(this.params, 'camera_position'); // 
        this.pane.addInput(this.params, 'sound_source_position'); 
        this.pane.addInput(this.params, 'number_of_iterations', {min: 1, max: 10000});
        // add more as necessary

        this.pane.addButton({title: 'simulate'}).on('click', () => this.simulate()); 
    }

    private async simulate(): Promise<void> {

        let data: Float32Array = await this.solver.simulate();
        console.log(data.length);
        console.log(data.buffer);
        this.audiohandler.record(data);
        this.audiohandler.save_recording("test");
    }

    override stop() {
        super.stop();
    }

      // TODO: check https://pubs.aip.org/aip/jpr/article/54/4/043101/3373738/Speed-of-sound-in-humid-air-Accurate-thermodynamic for speed of sound with humidity, delays are ~ 0.01 seconds on oom

    // draw is called in renderer.ts, is overriden depending on which renderer is toggled
    override draw() {
        // eventually we probably wanna have some debug view
    }
}
