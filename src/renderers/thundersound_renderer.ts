import * as renderer from '../renderer';
import { Stage } from '../stage/stage';
import { AudioHandler} from '../sound/sound'
import { ThunderSoundSolver2D } from '../sound/thunder_sound_solver_2d';
import { vec3 } from 'wgpu-matrix';


export class sound2Renderer extends renderer.Renderer {

    params = {
        camera_position: {x: 0, y: 50, z: 0}, 
        sound_source_position:  {x: 0, y: 50, z: 0}, 
        number_of_iterations: 1024 
    };

    solver: ThunderSoundSolver2D;
    audiohandler: AudioHandler;

    constructor(stage: Stage) {
        super(stage);

        const dt =  0.1;
        const numiters = 1024;
        this.solver = new ThunderSoundSolver2D(this.camera.cameraPos, vec3.create(0, 50, 0), this.land, dt, 1024);

        this.audiohandler = new AudioHandler(dt, numiters);

        this.pane = renderer.createPane('Sound Renderer');
        this.pane.addInput(this.params, 'camera_position'); // 
        this.pane.addInput(this.params, 'sound_source_position'); 
        this.pane.addInput(this.params, 'number_of_iterations', {min: 1, max: 10000});
        // add more as necessary


        this.pane.addButton({title: 'simulate'}).on('click', () => this.simulate()); 
    }

    private async simulate() {

        let data: Float32Array = await this.solver.simulate();
        this.audiohandler.record(data);
        this.audiohandler.save_recording("test");
    }

    override stop() {
        super.stop();
    }

    // draw is called in renderer.ts, is overriden depending on which renderer is toggled
    override draw() {
        // eventually we probably wanna have some debug view
    }
}
