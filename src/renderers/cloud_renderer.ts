import * as renderer from '../renderer';
import * as shaders from '../shaders/shaders';
import { Stage } from '../stage/stage';
import type { SharedLightningBuffers } from '../lightning/lightning_generation';
import { LightningDrawing } from './lightning_renderer';
import {createPane} from '../renderer';


export class cloudRenderer extends renderer.Renderer {
    private stage: Stage;
    sceneUniformsBindGroupLayout: GPUBindGroupLayout;
    sceneUniformsBindGroup: GPUBindGroup;

    gbufferMatBindGroupLayout: GPUBindGroupLayout;
    gbufferMatBindGroup: GPUBindGroup;

    positionTexture: GPUTexture;
    positionTextureView: GPUTextureView;
    positionTextureSampler: GPUSampler;

    lightningList: SharedLightningBuffers;
    lightningDrawing: LightningDrawing;

    params = { clearBlue: 0.3 };

    pipeline: GPURenderPipeline;

    constructor(stage: Stage) {
        super(stage);
        // needed to add this here so we can access the global time clock in stage
        this.stage = stage;

        this.pane = createPane('Cloud Renderer');
        this.pane.addInput(this.params, 'clearBlue', {min: 0, max: 1});

        this.lightningDrawing = new LightningDrawing(stage, stage.lightningBolts[0]);
        // ui for lightning
        const lightningControls = this.pane.addFolder({title: 'Lightning Bolt'});
        this.lightningDrawing.addControls(lightningControls, true);

        // LIGHTNING TEXTURE SETUP
        this.positionTexture = renderer.device.createTexture({
            size: [renderer.canvas.width, renderer.canvas.height],
            format: renderer.canvasFormat,
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.positionTextureView = this.positionTexture.createView();
        this.positionTextureSampler = renderer.device.createSampler({
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
            magFilter: "linear",
            minFilter:"linear",
            mipmapFilter: "linear"
        });

        this.gbufferMatBindGroupLayout = renderer.device.createBindGroupLayout({
            label: "gbuffer material bind group layout",
            entries: [
                { // position 
                    binding: 0,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: {}
                },
                { // position sampler
                    binding: 1,
                    visibility: GPUShaderStage.FRAGMENT,
                    sampler: {}
                }
            ]
        });

        this.gbufferMatBindGroup = renderer.device.createBindGroup({
            label: "material bind group",
            layout: this.gbufferMatBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: this.positionTextureView
                },
                {
                    binding: 1,
                    resource: this.positionTextureSampler
                }
            ]
        });

        // 1) create the bind group layout
        this.sceneUniformsBindGroupLayout = renderer.device.createBindGroupLayout({
            label: "scene uniforms bind group layout",
            entries: [
                { // camera uniforms
                    binding: 0,
                    visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                    buffer: { type: "uniform" }
                },
                { // cloud texture set
                    binding: 1,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                },
                { // lighting texture set
                    binding: 2,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                },
                { // lighting node array
                    binding: 3,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                },
                { // reveal timing settings for each bolt
                    binding: 4,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                },
                { // indices for each bolt
                    binding: 5,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                },
                { // playback clock and shared disappearance settings
                    binding: 6,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "uniform" }
                }
            ]
        });

        this.lightningList = stage.lightningSceneBuffers.getBuffers(stage.lightningBolts.length);
        this.sceneUniformsBindGroup = renderer.device.createBindGroup({
            label: "scene uniforms bind group",
            layout: this.sceneUniformsBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.camera.uniformsBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.cloud_precomputation.cloudTextureStorageBuffer }
                },
                {
                    binding: 2,
                    resource: { buffer: this.lightGrid_precomputation.lightGridTextureStorageBuffer }
                },
                {
                    binding: 3,
                    resource: { buffer: this.lightningList.positions }
                },
                {
                    binding: 4,
                    resource: { buffer: this.lightningList.timing }
                },
                {
                    binding: 5,
                    resource: { buffer: this.lightningList.boltList }
                },
                {
                    binding: 6,
                    resource: { buffer: this.lightningList.playback }
                },
            ],
        });

        this.pipeline = renderer.device.createRenderPipeline({
            layout: renderer.device.createPipelineLayout({
                label: "cloud pipeline layout",
                bindGroupLayouts: [
                    this.sceneUniformsBindGroupLayout, this.gbufferMatBindGroupLayout
                ]
            }),
            vertex: {
                module: renderer.device.createShaderModule({
                    label: "vert shader",
                    code: shaders.volumetricVertWGSL
                }),
                entryPoint: 'main',
            },
            fragment: {
                module: renderer.device.createShaderModule({
                    label: "frag shader",
                    code: shaders.volumetricFragWGSL,
                }),
                entryPoint: 'main',
                targets: [
                    {
                        format: renderer.canvasFormat,
                    }
                ]
            },
            primitive: {
                topology: 'triangle-list',
            },
        });
    }

    // draw is called in renderer.ts, is overriden depending on which renderer is toggled
    override draw() {

        const encoderLightning = renderer.device.createCommandEncoder();

        const renderPassDescriptorLightning: GPURenderPassDescriptor = {
            colorAttachments: [
                {
                view: this.positionTextureView,
                clearValue: { r: 0.0, g: 0.0, b: 1.0, a: 0.0 },
                loadOp: 'clear',
                storeOp: 'store',
                },
            ],
        };

        //adding in timing
        const playbackTime = this.stage.lightningPlaybackTime;
        const buffers = this.stage.lightningSceneBuffers.update(encoderLightning, this.stage.lightningBolts, this.dt, playbackTime, this.stage.lightningTiming);
        // if we add more bolts, the buffer sizes change so we need to reallocate.
        if (this.lightningList !== buffers) {
            this.lightningList = buffers;
            this.sceneUniformsBindGroup = renderer.device.createBindGroup({
            label: "scene uniforms bind group",
            layout: this.sceneUniformsBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.camera.uniformsBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.cloud_precomputation.cloudTextureStorageBuffer }
                },
                {
                    binding: 2,
                    resource: { buffer: this.lightGrid_precomputation.lightGridTextureStorageBuffer }
                },
                {
                    binding: 3,
                    resource: { buffer: this.lightningList.positions }
                },
                {
                    binding: 4,
                    resource: { buffer: this.lightningList.timing }
                },
                {
                    binding: 5,
                    resource: { buffer: this.lightningList.boltList }
                },
                {
                    binding: 6,
                    resource: { buffer: this.lightningList.playback }
                },
            ],
        });
        }
        const renderPassLightning  = encoderLightning.beginRenderPass(renderPassDescriptorLightning);
        //I need to pass in the timing here
        this.lightningDrawing.render(renderPassLightning, playbackTime);

        renderPassLightning.end();

        renderer.device.queue.submit([encoderLightning.finish()]); // tell it to render on screen
        //again over all active bolts
        for (const bolt of this.stage.lightningBolts)
            bolt.afterSubmit();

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
        renderPass.setBindGroup(shaders.constants.bindGroup_uniforms, this.sceneUniformsBindGroup); // set ur own bind groups
        renderPass.setBindGroup(1, this.gbufferMatBindGroup);

        renderPass.draw(3, 1, 0, 0); // num vertices of the triangle, other data. Will change depending on the data u pass in

        renderPass.end();

        renderer.device.queue.submit([encoder.finish()]); // tell it to render on screen
        this.stage.lightningPlaybackTime += Math.max(0, this.dt) / 1000; //time update
    }
}
