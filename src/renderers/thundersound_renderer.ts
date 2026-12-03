import * as renderer from '../renderer';
import { Stage } from '../stage/stage';
import { AudioHandler} from '../sound/sound'
import { ThunderSoundSolver2D } from '../sound/thunder_sound_solver_2d';
import { ThunderSound } from '../sound/thunder_sound';
import sounddebug from '../shaders/sound/sound_debug_visualizer.wgsl';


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
    audiohandler: AudioHandler;


    constructor(stage: Stage) {
        super(stage);

        // 1. set up dx - the voxel spacing, and specify numiters (how many pieces of recording data)
        const dx =  0.1;
        const numiters = 10; // 2 seconds

        // EXPERIMENT: dummy positions, pressures, times
        const n = 119;


// bolt path: (x, y, z) per point. x and z scaled by 50, y remapped linearly to 0..100
    const boltPoints = new Float32Array([
        0, 100, 0,
        0.4604376, 98.99783, -0.5055377,
        1.024, 98.00238, -1.196491,
        1.368559, 97.00505, -1.961499,
        1.20049, 96.0106, -2.864519,
        2.146754, 95.0471, -4.059733,
        2.43987, 94.04002, -4.434558,
        3.046581, 93.036, -4.341886,
        3.64568, 92.0517, -3.354387,
        4.444347, 91.06715, -2.526703,
        5.989432, 90.11779, -1.753871,
        8.355758, 89.2267, -1.821747,
        5.324008, 88.46753, -3.137238,
        3.325972, 87.54017, -3.100822,
        0.7603908, 86.67237, -2.950446,
        -2.084645, 85.8461, -3.429266,
        -4.508943, 85.04327, -5.267481,
        -6.257767, 84.27206, -7.990308,
        -7.964345, 83.48508, -10.62835,
        -9.393894, 82.67304, -13.24544,
        -11.15201, 81.84209, -15.49115,
        -12.56771, 80.95447, -17.42782,
        -14.01331, 80.09547, -19.6383,
        -15.21506, 79.1897, -21.51349,
        -16.06576, 78.2361, -22.94997,
        -17.98426, 77.31109, -23.59716,
        -19.59264, 76.3559, -23.95286,
        -20.34064, 75.35664, -24.17806,
        -21.93105, 74.42328, -23.08685,
        -23.27219, 73.45379, -22.59431,
        -24.93105, 72.51044, -21.87926,
        -27.5787, 71.66401, -21.17972,
        -30.50733, 70.85014, -20.68645,
        -33.21615, 70.02807, -21.76112,
        -35.42448, 69.18608, -23.43631,
        -37.16384, 68.35758, -25.71844,
        -38.13822, 67.53418, -28.45513,
        -37.92438, 66.71127, -31.35564,
        -39.02391, 65.85775, -33.80445,
        -40.93428, 64.99418, -35.57478,
        -43.10244, 64.12932, -36.99907,
        -45.10004, 63.24994, -38.45523,
        -47.69894, 62.39357, -39.03149,
        -49.96412, 61.51907, -40.12183,
        -51.73951, 60.63591, -41.79385,
        -53.46876, 59.75605, -43.55453,
        -55.35283, 58.87035, -45.06733,
        -57.06054, 57.95383, -46.31843,
        -59.45578, 57.06841, -46.65466,
        -61.51554, 56.16864, -45.66376,
        -62.50862, 55.40525, -42.53664,
        -63.18649, 54.56982, -39.79944,
        -63.0445, 53.69118, -37.32507,
        -62.27281, 52.79872, -35.10045,
        -61.84766, 51.93249, -32.55276,
        -61.52876, 51.11057, -29.65505,
        -60.5043, 50.32783, -26.65759,
        -58.91637, 49.62133, -23.45036,
        -58.84906, 48.87891, -20.05451,
        -59.9184, 48.09872, -17.05648,
        -55.86513, 47.52339, -16.35956,
        -52.44716, 46.78703, -16.08955,
        -49.61257, 46.01026, -17.58175,
        -47.44535, 45.15682, -19.16666,
        -45.19719, 44.25333, -19.24895,
        -41.6666, 43.59776, -17.8218,
        -38.74501, 42.85366, -16.10711,
        -35.27575, 42.1256, -16.23465,
        -32.35021, 41.36702, -14.69023,
        -29.2146, 40.58653, -14.15356,
        -26.4463, 39.74429, -14.05821,
        -23.50784, 38.92749, -14.32132,
        -22.67912, 37.98594, -12.69086,
        -20.99198, 37.07178, -11.37147,
        -19.70839, 36.12865, -10.09674,
        -19.38567, 35.30565, -7.206905,
        -20.57038, 34.50471, -4.391424,
        -20.35826, 33.76595, -0.9820793,
        -22.10929, 32.93713, 1.28821,
        -24.51978, 32.05292, 1.591903,
        -27.18833, 31.20832, 0.917986,
        -29.76328, 30.34905, 1.496461,
        -32.2565, 29.47968, 0.9289361,
        -33.7719, 28.61889, 3.074717,
        -35.34107, 27.71412, 4.669035,
        -36.81531, 26.83007, 6.602061,
        -38.90178, 25.91562, 6.132478,
        -40.59203, 24.96446, 6.342696,
        -40.34492, 23.95646, 6.6892,
        -40.25035, 22.95343, 7.3342,
        -39.83895, 21.94523, 7.380257,
        -39.28698, 20.94005, 7.256538,
        -38.47173, 19.94402, 6.936915,
        -37.91964, 18.93855, 6.965291,
        -37.9315, 17.92716, 7.082203,
        -38.50184, 16.92799, 7.619496,
        -39.50531, 15.95088, 8.439222,
        -40.13632, 15.01855, 10.27485,
        -39.16549, 14.05812, 9.039569,
        -38.74471, 13.33126, 5.58736,
        -35.76586, 12.67826, 7.977036,
        -33.94883, 11.73701, 8.217808,
        -31.28956, 10.89244, 8.92817,
        -28.43631, 10.14618, 10.73257,
        -25.02855, 9.483945, 12.36806,
        -20.60852, 9.040467, 11.55605,
        -16.21277, 8.615761, 10.42846,
        -12.98548, 7.898255, 11.846,
        -10.63422, 7.091326, 9.957435,
        -10.29339, 6.088658, 9.385776,
        -8.24854, 5.165992, 9.23114,
        -6.131241, 4.265058, 10.06214,
        -4.172329, 3.36929, 11.3123,
        -3.79699, 2.937342, 6.806571,
        -0.2056569, 2.411721, 4.492733,
        -3.079474, 1.586982, 4.848306,
        -2.488905, 1.107147, 0.4862852,
        -4.523526, 0.2262949, 1.867522,
        0.09599477, 0, 0.3153776
    ]);

      
        const times = new Float32Array(n).fill(0);
        const pres = new Float32Array(n).fill(100);
      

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

        this.pane.addButton({title: 'simulate'}).on('click', () => this.simulate(true));

        // 6. IGNORE BELOW; NOT RELEVANT FOR ACTUAL SOUND SIMULATION: visualization for sound simulation. referenced code from https://github.com/GoogleChromeLabs/your-first-webgpu-app-codelab/blob/main/03-grid-of-squares.html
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

    private async simulate(debug: boolean =true): Promise<void> {

        let data: Float32Array = await this.solver.simulate(debug);

        this.audiohandler.record(data);
        this.audiohandler.save_recording("test");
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
    
            const renderPass  = encoder.beginRenderPass(renderPassDescriptor);
    
            renderPass.setPipeline(this.pipeline); 
            renderPass.setBindGroup(0, this.sceneUniformsBindGroup); // set ur own bind groups
            renderPass.setVertexBuffer(0, this.vertexBuffer);

    
            renderPass.draw(6, this.solver.fdtd.dims[0] * this.solver.fdtd.dims[1]);
    
            renderPass.end();
    
            renderer.device.queue.submit([encoder.finish()]); // tell it to render on screen
        }
}
