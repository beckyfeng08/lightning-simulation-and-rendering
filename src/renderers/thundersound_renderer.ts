import * as renderer from '../renderer';
import { Stage } from '../stage/stage';
import { AudioHandler} from '../sound/sound'
import { ThunderSoundSolver2D } from '../sound/thunder_sound_solver_2d';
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

        const dx =  0.1;
        const numiters = 10000;
        this.solver = new ThunderSoundSolver2D(this.camera.cameraPos, vec3.create(0, 60, 50),  this.land, dx, numiters);

        this.audiohandler = new AudioHandler(this.solver.dt, numiters);

        this.pane = renderer.createPane('Sound Renderer');
        this.pane.addInput(this.params, 'ground_reflection', {min: 0, max: 1});
        this.pane.addInput(this.params, 'camera_position'); // 
        this.pane.addInput(this.params, 'sound_source_position'); 
        this.pane.addInput(this.params, 'number_of_iterations', {min: 1, max: 10000});
        // add more as necessary


        this.pane.addButton({title: 'simulate'}).on('click', () => this.simulate()); 
    }

    private async simulate() {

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
