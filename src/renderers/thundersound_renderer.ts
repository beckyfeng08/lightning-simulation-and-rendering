import * as renderer from '../renderer';
import { Stage } from '../stage/stage';
import { ThunderSoundSolver2D } from '../sound/thunder_sound_solver_2d';
import { ThunderSound } from '../sound/thunder_sound';
import sounddebug from '../shaders/sound/sound_debug_visualizer.wgsl';
import { audioContext } from '../sound/sound';

export class sound2Renderer extends renderer.Renderer {

    pipeline: GPURenderPipeline;
    sceneUniformsBindGroupLayout: GPUBindGroupLayout;
    sceneUniformsBindGroup: GPUBindGroup;
    vertexBuffer: GPUBuffer;

    dev_pressureBuffer: GPUBuffer;

    params = {
        ground_reflection: 0.5,
        camera_position: {x: 0, y: 50, z: 0}, 
        sound_source_position:  {x: 0, y: 50, z: 0}, 
        number_of_iterations: 1024,
    };

    solver: ThunderSoundSolver2D;


    constructor(stage: Stage) {
        super(stage);

        // 1. set up dx - the voxel spacing, and specify numiters (how many pieces of recording data)
        const dx =  0.3;
        const numiters = 10000; // 2 seconds

        // EXPERIMENT: dummy positions, pressures, times
        const n = 119;
        const  boltPoints = new Float32Array([
            0, 500, 0,
        0.4604376, 495.047, -0.5055377,
        1.024, 490.1271, -1.196491,
        1.368559, 485.198, -1.961499,
        1.20049, 480.2831, -2.864519,
        2.146754, 475.5212, -4.059733,
        2.43987, 470.5439, -4.434558,
        3.046581, 465.5817, -4.341886,
        3.64568, 460.7169, -3.354387,
        4.444347, 455.851, -2.526703,
        5.989432, 451.159, -1.753871,
        8.355758, 446.7549, -1.821747,
        5.324008, 443.0028, -3.137238,
        3.325972, 438.4196, -3.100822,
        0.7603908, 434.1306, -2.950446,
        -2.084645, 430.0469, -3.429266,
        -4.508943, 426.0791, -5.267481,
        -6.257767, 422.2675, -7.990308,
        -7.964345, 418.378, -10.62835,
        -9.393894, 414.3646, -13.24544,
        -11.15201, 410.2578, -15.49115,
        -12.56771, 405.8709, -17.42782,
        -14.01331, 401.6254, -19.6383,
        -15.21506, 397.1489, -21.51349,
        -16.06576, 392.4359, -22.94997,
        -17.98426, 387.8641, -23.59716,
        -19.59264, 383.1432, -23.95286,
        -20.34064, 378.2047, -24.17806,
        -21.93105, 373.5916, -23.08685,
        -23.27219, 368.8001, -22.59431,
        -24.93105, 364.1378, -21.87926,
        -27.5787, 359.9545, -21.17972,
        -30.50733, 355.9321, -20.68645,
        -33.21615, 351.8691, -21.76112,
        -35.42448, 347.7078, -23.43631,
        -37.16384, 343.6131, -25.71844,
        -38.13822, 339.5435, -28.45513,
        -37.92438, 335.4764, -31.35564,
        -39.02391, 331.2581, -33.80445,
        -40.93428, 326.99, -35.57478,
        -43.10244, 322.7156, -36.99907,
        -45.10004, 318.3695, -38.45523,
        -47.69894, 314.137, -39.03149,
        -49.96412, 309.815, -40.12183,
        -51.73951, 305.4501, -41.79385,
        -53.46876, 301.1015, -43.55453,
        -55.35283, 296.7241, -45.06733,
        -57.06054, 292.1944, -46.31843,
        -59.45578, 287.8184, -46.65466,
        -61.51554, 283.3714, -45.66376,
        -62.50862, 279.5985, -42.53664,
        -63.18649, 275.4695, -39.79944,
        -63.0445, 271.127, -37.32507,
        -62.27281, 266.7162, -35.10045,
        -61.84766, 262.435, -32.55276,
        -61.52876, 258.3728, -29.65505,
        -60.5043, 254.5042, -26.65759,
        -58.91637, 251.0125, -23.45036,
        -58.84906, 247.3432, -20.05451,
        -59.9184, 243.4873, -17.05648,
        -55.86513, 240.6438, -16.35956,
        -52.44716, 237.0045, -16.08955,
        -49.61257, 233.1654, -17.58175,
        -47.44535, 228.9475, -19.16666,
        -45.19719, 224.4821, -19.24895,
        -41.6666, 221.2421, -17.8218,
        -38.74501, 217.5645, -16.10711,
        -35.27575, 213.9662, -16.23465,
        -32.35021, 210.2171, -14.69023,
        -29.2146, 206.3596, -14.15356,
        -26.4463, 202.197, -14.05821,
        -23.50784, 198.1601, -14.32132,
        -22.67912, 193.5067, -12.69086,
        -20.99198, 188.9886, -11.37147,
        -19.70839, 184.3273, -10.09674,
        -19.38567, 180.2598, -7.206905,
        -20.57038, 176.3013, -4.391424,
        -20.35826, 172.6501, -0.9820793,
        -22.10929, 168.5538, 1.28821,
        -24.51978, 164.1838, 1.591903,
        -27.18833, 160.0095, 0.917986,
        -29.76328, 155.7627, 1.496461,
        -32.2565, 151.466, 0.9289361,
        -33.7719, 147.2117, 3.074717,
        -35.34107, 142.74, 4.669035,
        -36.81531, 138.3708, 6.602061,
        -38.90178, 133.8513, 6.132478,
        -40.59203, 129.1504, 6.342696,
        -40.34492, 124.1685, 6.6892,
        -40.25035, 119.2112, 7.3342,
        -39.83895, 114.2284, 7.380257,
        -39.28698, 109.2605, 7.256538,
        -38.47173, 104.3377, 6.936915,
        -37.91964, 99.36838, 6.965291,
        -37.9315, 94.36976, 7.082203,
        -38.50184, 89.43153, 7.619496,
        -39.50531, 84.60234, 8.439222,
        -40.13632, 79.9945, 10.27485,
        -39.16549, 75.24775, 9.039569,
        -38.74471, 71.65536, 5.58736,
        -35.76586, 68.428, 7.977036,
        -33.94883, 63.77608, 8.217808,
        -31.28956, 59.60191, 8.92817,
        -28.43631, 55.91367, 10.73257,
        -25.02855, 52.6407, 12.36806,
        -20.60852, 50.44889, 11.55605,
        -16.21277, 48.34986, 10.42846,
        -12.98548, 44.80371, 11.846,
        -10.63422, 40.81562, 9.957435,
        -10.29339, 35.86011, 9.385776,
        -8.24854, 31.3, 9.23114,
        -6.131241, 26.84729, 10.06214,
        -4.172329, 22.42012, 11.3123,
        -3.79699, 20.2853, 6.806571,
        -0.2056569, 17.68751, 4.492733,
        -3.079474, 13.61139, 4.848306,
        -2.488905, 11.23989, 0.4862852,
        -4.523526, 6.886435, 1.867522,
        0.09599477, 5.768013, 0.3153776
    ]);
       

        const times = new Float32Array(n).fill(0);
        const pres = new Float32Array(n).fill(-100); // expansion of space causes acoustic thunder
         for (let i = 0; i < n; i++) {
            let idx = i * 3 + 1; // get second idx
            boltPoints[idx] *= 2.0; // scale up
            // vary pressures
            pres[i] -= Math.random() * 1000; // vary pressures
        }
        
        // 2. set up thundersound object

        const ts: ThunderSound = new ThunderSound(boltPoints, pres, times);

        // 3. set up solver
        this.solver = new ThunderSoundSolver2D(this.camera.cameraPos, ts,  this.land, dx, numiters);

        // 4. menu items
        this.pane = renderer.createPane('Sound Renderer');
        this.pane.addInput(this.params, 'ground_reflection', {min: 0, max: 1});
        this.pane.addInput(this.params, 'camera_position'); // 
        this.pane.addInput(this.params, 'sound_source_position'); 
        this.pane.addInput(this.params, 'number_of_iterations', {min: 1, max: 10000});
        // add more as necessary

        this.pane.addButton({title: 'simulate'}).on('click', () => this.simulate(true));

        // 5. IGNORE BELOW; NOT RELEVANT FOR ACTUAL SOUND SIMULATION: visualization for sound simulation. referenced code from https://github.com/GoogleChromeLabs/your-first-webgpu-app-codelab/blob/main/03-grid-of-squares.html
        const vertices = new Float32Array([
            -1, -1,
            1, -1,
            1,  1,

            -1, -1,
            1,  1,
            -1,  1,
        ]);

        this.vertexBuffer = renderer.device.createBuffer({
            label: "Cell vertices",
            size: vertices.byteLength,
            usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });

        renderer.device.queue.writeBuffer(this.vertexBuffer, 0, vertices);


        // Create a buffer that describes the grid.
        const uniformArray = new Float32Array([this.solver.fdtd.dims[0], this.solver.fdtd.dims[1], this.solver.fdtd.camposgrid[0], this.solver.fdtd.camposgrid[1]]);

        const uniformBuffer = renderer.device.createBuffer({
            label: "Grid Uniforms",
            size: uniformArray.byteLength,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        renderer.device.queue.writeBuffer(uniformBuffer, 0, uniformArray);

        // it might be good how to figure out how to use indirect buffers to put this for visualization or else we can copy over the pressure buffer from cpu then back to gpu
        this.dev_pressureBuffer = renderer.device.createBuffer({
            label: "pressure buffer",
            size:  this.solver.fdtd.pressurebuffer.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        }); // we need to upate this

        const dev_solids = renderer.device.createBuffer({
            label: "solid buffer",
            size:  this.solver.fdtd.solidbuffer.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        });
        renderer.device.queue.writeBuffer(dev_solids, 0,  this.solver.fdtd.solidbuffer);


        this.sceneUniformsBindGroupLayout = renderer.device.createBindGroupLayout({
            label: "cell renderer bind group layout",
            entries: [
                { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform" } },
                { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },  // pressure
                { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },  // solids
            ]
        });

        // Create a bind group to pass the grid uniforms into the pipeline
        this.sceneUniformsBindGroup = renderer.device.createBindGroup({
            label: "Cell renderer bind group",
            layout: this.sceneUniformsBindGroupLayout,
            entries: [
                {   
                    binding: 0,
                    resource: { buffer: uniformBuffer } 
                },
                 {   
                    binding: 1,
                    resource: { buffer: this.dev_pressureBuffer} 
                },
                 {   
                    binding: 2,
                    resource: { buffer: dev_solids } 
                }
        ],
        });

        const vertexBufferLayout: GPUVertexBufferLayout = {
            arrayStride: 8,
            attributes: [{
            format: "float32x2",
            offset: 0,
            shaderLocation: 0, // Position. Matches @location(0) in the @vertex shader.
            }],
        };

        const cellShaderModule = renderer.device.createShaderModule({
            label: "Cell shader",
            code: sounddebug,
        });

        this.pipeline = renderer.device.createRenderPipeline({
            label: "Cell pipeline",
            layout: renderer.device.createPipelineLayout({
                bindGroupLayouts: [this.sceneUniformsBindGroupLayout]
            }),
            vertex: { module: cellShaderModule, entryPoint: "vertexMain", buffers: [vertexBufferLayout] },
            fragment: { module: cellShaderModule, entryPoint: "fragmentMain", targets: [{ format: renderer.canvasFormat }] }
        });

    }

    // LOOK: USE THIS AS A SAMPLE FOR WHATEVER YOU NEED
    private async simulate(debug: boolean=false): Promise<void> {
        // if debug is turned on, then we can see the visual debugger
        await this.solver.simulate(debug); // simualte, write to internal mData
        this.solver.download_recording(true); // download recording now stored inside solver

        const recording: AudioBuffer = this.solver.get_recording();

        if (recording) {
            await audioContext.resume();  // browsers suspend the context until a user gesture
            const src = audioContext.createBufferSource();
            src.buffer = recording;
            src.connect(audioContext.destination);
            src.start();
        }
    }


    override stop() {
        super.stop();
    }

      // TODO: check https://pubs.aip.org/aip/jpr/article/54/4/043101/3373738/Speed-of-sound-in-humid-air-Accurate-thermodynamic for speed of sound with humidity, delays are ~ 0.01 seconds on oom

    // THIS IS ONLY FOR THE DEBUG VIEW, IRRELEVANT TO ACUTALLY SIMULATE
    override draw() {

         // Upload the updated data to the GPU buffer
            renderer.device.queue.writeBuffer(
                this.dev_pressureBuffer,
                0,
                this.solver.fdtd.pressurebuffer  
            );

            const encoder = renderer.device.createCommandEncoder();
            const canvasTextureView = renderer.context.getCurrentTexture().createView();
    
            const renderPassDescriptor: GPURenderPassDescriptor = {
                colorAttachments: [
                    {
                    view: canvasTextureView,
                    clearValue: { r: 0.0, g: 0.0, b: 0.3, a: 1.0 },
                    loadOp: 'clear',
                    storeOp: 'store',
                    },
                ],
            };
    
            const renderPass = encoder.beginRenderPass(renderPassDescriptor);
    
            renderPass.setPipeline(this.pipeline); 
            renderPass.setBindGroup(0, this.sceneUniformsBindGroup); // set ur own bind groups
            renderPass.setVertexBuffer(0, this.vertexBuffer);

    
            renderPass.draw(6, this.solver.fdtd.dims[0] * this.solver.fdtd.dims[1]);
    
            renderPass.end();
    
            renderer.device.queue.submit([encoder.finish()]); // tell it to render on screen
        }
}
