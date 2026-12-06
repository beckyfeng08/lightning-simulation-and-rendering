import * as renderer from '../renderer';
import * as shaders from '../shaders/shaders';
import { Stage } from '../stage/stage';
import type { LightningGeneration, SharedLightningBuffers } from '../lightning/lightning_generation';
import { LightningDrawing } from './lightning_renderer';
import { BoltGizmos } from './bolt_gizmos';
import { LightningBloom } from './lightning_bloom';
import {createPane} from '../renderer';
import { vec3, type Vec3 } from 'wgpu-matrix';
import { ThunderSoundSolver2D } from '../sound/thunder_sound_solver_2d';
import { ThunderSound } from '../sound/thunder_sound';
import { SIM_TO_METERS } from '../sound/units';
import { audioContext, resumeAudio } from '../sound/sound';
import {resolveTiming, getTimeResult, convertNanoSecondsToMilliseconds, makeQuerySet, makeResolveBuffer, makeResultBuffer, getAverageTime, getTimeResult_twoGPUTimes} from '../utils/util'


export class cloudRenderer extends renderer.Renderer {
    private stage: Stage;
    sceneUniformsBindGroupLayout: GPUBindGroupLayout;
    sceneUniformsBindGroup: GPUBindGroup;
    landSceneUniformsBindGroupLayout: GPUBindGroupLayout;
    landSceneUniformsBindGroup: GPUBindGroup;

    gbufferMatBindGroupLayout: GPUBindGroupLayout;
    gbufferMatBindGroup: GPUBindGroup;

    lightningPositionTexture: GPUTexture;
    lightningPositionTextureView: GPUTextureView;
    lightningPositionTextureSampler: GPUSampler;

    landPositionTexture: GPUTexture;
    landPositionTextureView: GPUTextureView;
    landPositionTextureSampler: GPUSampler;

    landColorTexture: GPUTexture;
    landColorTextureView: GPUTextureView;
    landColorTextureSampler: GPUSampler;

    landDepthTexture: GPUTexture;
    landDepthTextureView: GPUTextureView;

    lightningList: SharedLightningBuffers;
    lightningDrawing: LightningDrawing;

    params = {
                landRenderTime: 0.0,landRenderAvg: 0.0, landRenderNumPasses: 0,
                cloudRenderTime: 0.0,cloudRenderAvg: 0.0, cloudRenderNumPasses: 0,
                lightningBloomRenderTime: 0.0, lightningBloomRenderAvg: 0.0, lightningBloomRenderNumPasses: 0,
                lightningRenderTime: 0.0,lightningRenderAvg: 0.0, lightningRenderNumPasses: 0,
                lightningEncodeCloudTime: 0.0,lightningEncodeCloudAvg: 0.0, lightningEncodeCloudNumPasses: 0,
                fdtd2ComputeTime: 0.0, fdtd2ComputeAvg: 0.0, fdtd2ComputeNumPasses: 0, fdtd2ComputeTotalTime: 0,
            };

    pipeline: GPURenderPipeline;
    landPipeline: GPURenderPipeline;

    bloom: LightningBloom;

    editing: boolean;
    waitingForBolts: boolean;
    readonly ready: Promise<void>;
    boltGizmos?: BoltGizmos;
    private readonly playedThunder = new Set<LightningGeneration>();
    private readonly activeThunder = new Set<AudioBufferSourceNode>();

    private readonly withSound: boolean;

    constructor(
        stage: Stage,
        mode: 'editing' | 'animation' | 'animation-silent',
        private settings: { cloudDensity: number; cloudSeed: number; bloomStrength: number },
        onProgress?: (completed: number, status: string) => void,
    ) {
        super(stage, settings.cloudDensity, settings.cloudSeed);
        // needed to add this here so we can access the global time clock in stage
        this.stage = stage;
        const editing = mode === 'editing';
        this.editing = editing;
        this.withSound = mode === 'animation';
        this.waitingForBolts = !editing;
        this.usesLightGrid = !editing;

        this.lightningDrawing = new LightningDrawing(stage, stage.lightningBolts[0]);
        this.bloom = new LightningBloom(renderer.device, renderer.canvasFormat, true);

        this.ready = editing ? Promise.resolve() : this.prepareAnimation(onProgress);
        this.pane = createPane('Scene editor');
        if (!this.withSound) {
            const cloudControls = this.pane.addFolder({ title: 'Clouds' });
            cloudControls.addInput(settings, 'cloudDensity', { label: 'Cloud density', min: 0, max: 1 });
            cloudControls.addButton({ title: 'Regenerate clouds' }).on('click', () => {
                settings.cloudSeed = this.prevTime;
                this.cloud_precomputation.computeClouds(settings.cloudSeed, settings.cloudDensity);
            });
            const lightningControls = this.pane.addFolder({ title: 'Lightning', expanded: editing });
            lightningControls.addInput(settings, 'bloomStrength', { label: 'Bloom strength', min: 0, max: 5, step: 0.1 });
            const selectBolt = this.lightningDrawing.addControls(lightningControls, true, false);
            if (editing) {
                this.boltGizmos = new BoltGizmos(renderer.device, renderer.canvasFormat, renderer.canvas,
                    this.camera, () => this.pane?.refresh(), (bolt, point) => {
                        for (const segment of bolt.segments ?? [bolt]) {
                            if (stage.lightningBolts.includes(segment) && (segment.startPoint === point || segment.endPoint === point)) {
                                this.lightningDrawing.regenerateBolt(segment);
                            }
                        }
                    }, stage.lightningBolts, selectBolt);
            }
        }
        const profileData = this.pane.addFolder({title: 'Profiling Information [unit: ms]', expanded: !editing});
        profileData.addMonitor(this.cloud_precomputation.params, 'cloudComputeTime', {readonly: true, label: 'Cloud Compute'});

        profileData.addMonitor(this.land.params, 'landComputeTime', {readonly: true, label: 'Land Compute'});

        // commenting this out to make space on the profile tab (also this is pretty much constant)
        // profileData.addMonitor(this.params, 'lightningRenderTime', {readonly: true, label: 'Lightning Rendering'});
        // profileData.addMonitor(this.params, 'lightningRenderTime', {readonly: true, view: 'graph', min: 0, max: +0.5, label: ''});
        profileData.addMonitor(this.params, 'lightningRenderAvg', {readonly: true, label: 'Lightning Rendering Avg'});

        profileData.addMonitor(this.params, 'landRenderTime', {readonly: true, label: 'Land Rendering'});
        profileData.addMonitor(this.params, 'landRenderTime', {readonly: true, view: 'graph', min: 0, max: +2, label: ''});
        profileData.addMonitor(this.params, 'landRenderAvg', {readonly: true, label: 'Land Rendering Avg'});

        profileData.addMonitor(this.params, 'cloudRenderTime', {readonly: true, label: 'Cloud Rendering'});
        profileData.addMonitor(this.params, 'cloudRenderTime', {readonly: true, view: 'graph', min: 0, max: +100, label: ''});
        profileData.addMonitor(this.params, 'cloudRenderAvg', {readonly: true, label: 'Cloud Rendering Avg'});

        profileData.addMonitor(this.params, 'lightningBloomRenderTime', {readonly: true, label: 'Lightning Bloom'});
        profileData.addMonitor(this.params, 'lightningBloomRenderTime', {readonly: true, view: 'graph', min: 0, max: +1, label: ''});
        profileData.addMonitor(this.params, 'lightningBloomRenderAvg', {readonly: true, label: 'Lightning Bloom Avg'});


        if (!editing) {
            profileData.addMonitor(this.params, 'lightningEncodeCloudAvg', {readonly: true, label: 'Lightning Encode Cloud'});

            profileData.addMonitor(this.lightGrid_precomputation.params, 'lightComputeTime', {readonly: true, label: 'Light Grid Compute'});
            profileData.addMonitor(this.lightGrid_precomputation.params, 'lightComputeTime', {readonly: true, view: 'graph', min: 0, max: +50, label: ''});
            profileData.addMonitor(this.lightGrid_precomputation.params, 'lightComputeAvg', {readonly: true, label: 'Light Grid Compute Avg'});

            profileData.addMonitor(this.params, 'fdtd2ComputeAvg', {readonly: true, label: 'FDTD 2D Compute Pass Avg'});
            profileData.addMonitor(this.params, 'fdtd2ComputeTotalTime', {readonly: true, label: 'FDTD 2D Compute Total'});
        }

        // LIGHTNING TEXTURE SETUP
        this.lightningPositionTexture = renderer.device.createTexture({
            size: [renderer.canvas.width, renderer.canvas.height],
            format: renderer.canvasFormat,
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.lightningPositionTextureView = this.lightningPositionTexture.createView();
        this.lightningPositionTextureSampler = renderer.device.createSampler({
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
            magFilter: "linear",
            minFilter:"linear",
            mipmapFilter: "linear"
        });

        // LAND TEXTURE SETUP
        this.landPositionTexture = renderer.device.createTexture({
            size: [renderer.canvas.width, renderer.canvas.height],
            format: "rgba16float",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.landPositionTextureView = this.landPositionTexture.createView();
        this.landPositionTextureSampler = renderer.device.createSampler({
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
            magFilter: "linear",
            minFilter:"linear",
            mipmapFilter: "linear"
        });

        this.landColorTexture = renderer.device.createTexture({
            size: [renderer.canvas.width, renderer.canvas.height],
            format: "rgba16float",
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.landColorTextureView = this.landColorTexture.createView();
        this.landColorTextureSampler = renderer.device.createSampler({
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
            magFilter: "linear",
            minFilter:"linear",
            mipmapFilter: "linear"
        });

        this.landDepthTexture = renderer.device.createTexture({
            size: [renderer.canvas.width, renderer.canvas.height],
            format: "depth24plus",
            usage: GPUTextureUsage.RENDER_ATTACHMENT
        });
        this.landDepthTextureView = this.landDepthTexture.createView();

        this.gbufferMatBindGroupLayout = renderer.device.createBindGroupLayout({
            label: "gbuffer material bind group layout",
            entries: [
                { // lightning position 
                    binding: 0,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: {}
                },
                { // lightning position sampler
                    binding: 1,
                    visibility: GPUShaderStage.FRAGMENT,
                    sampler: {}
                },
                { // land position 
                    binding: 2,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: {}
                },
                { // land position sampler
                    binding: 3,
                    visibility: GPUShaderStage.FRAGMENT,
                    sampler: {}
                },
                { // land color 
                    binding: 4,
                    visibility: GPUShaderStage.FRAGMENT,
                    texture: {}
                },
                { // land color sampler
                    binding: 5,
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
                    resource: this.lightningPositionTextureView
                },
                {
                    binding: 1,
                    resource: this.lightningPositionTextureSampler
                },
                {
                    binding: 2,
                    resource: this.landPositionTextureView
                },
                {
                    binding: 3,
                    resource: this.landPositionTextureSampler
                },
                {
                    binding: 4,
                    resource: this.landColorTextureView
                },
                {
                    binding: 5,
                    resource: this.landColorTextureSampler
                }
            ]
        });

        // SETUP FOR CLOUDS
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
                constants: { editingPreview: Number(editing) },
                targets: [
                    {
                        format: renderer.canvasFormat,
                    },
                    { 
                        format: "rgba16float"  // visible bolt color to the bloom texture
                    },
                ]
            },
            primitive: {
                topology: 'triangle-list',
            },
        });

        // SETUP FOR LAND
        // 1) create the bind group layout
        this.landSceneUniformsBindGroupLayout = renderer.device.createBindGroupLayout({
            label: "land scene uniforms bind group layout",
            entries: [
                { // camera uniforms
                    binding: 0,
                    visibility: GPUShaderStage.VERTEX,
                    buffer: { type: "uniform" }
                },
                { // land texture set
                    binding: 1,
                    visibility: GPUShaderStage.VERTEX || GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                },
                { // cloud texture set
                    binding: 2,
                    visibility: GPUShaderStage.FRAGMENT,
                    buffer: { type: "read-only-storage" }
                }
            ]
        });
        // 2) create the bind group (actually pass in buffer here)
        this.landSceneUniformsBindGroup = renderer.device.createBindGroup({
            label: "land scene uniforms bind group",
            layout: this.landSceneUniformsBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.camera.uniformsBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.land.landTextureStorageBuffer }
                },
                {
                    binding: 2,
                    resource: { buffer: this.cloud_precomputation.cloudTextureStorageBuffer }
                }
            ]
        });
        // 3) create the pipeline. We may need multiple pipeliens like a compute shader one
        this.landPipeline = renderer.device.createRenderPipeline({
            layout: renderer.device.createPipelineLayout({
                label: "all pipeline layout",
                bindGroupLayouts: [
                    this.landSceneUniformsBindGroupLayout
                ]
            }),
            depthStencil: {
                depthWriteEnabled: true,
                depthCompare: "less",
                format: "depth24plus"
            },
            vertex: {
                module: renderer.device.createShaderModule({
                    label: "vert shader",
                    code: shaders.landVertWGSL
                }),
                entryPoint: 'main',
            },
            fragment: {
                module: renderer.device.createShaderModule({
                    label: "frag shader",
                    code: shaders.landFragWGSL,
                }),
                entryPoint: 'main',
                targets: [
                    {
                        format: "rgba16float",
                    },
                    {
                        format: "rgba16float",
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

        const querySetLightningRender = makeQuerySet(renderer.device, 4);
        const resolveBufferLightningRender = makeResolveBuffer(renderer.device, 4);
        const resultBufferLightningRender = makeResultBuffer(renderer.device, 4);

        const querySetLandRender = makeQuerySet(renderer.device);
        const resolveBufferLandRender = makeResolveBuffer(renderer.device);
        const resultBufferLandRender = makeResultBuffer(renderer.device);

        const querySetCloudRender = makeQuerySet(renderer.device, 4);
        const resolveBufferCloudRender = makeResolveBuffer(renderer.device, 4);
        const resultBufferCloudRender = makeResultBuffer(renderer.device, 4);

        const encoderLightning = renderer.device.createCommandEncoder();
        if (this.waitingForBolts) {
            for (const bolt of this.stage.lightningBolts) bolt.compute(encoderLightning);
            renderer.device.queue.submit([encoderLightning.finish()]);
            for (const bolt of this.stage.lightningBolts) bolt.afterSubmit();
            return;
        }

        // Lightning Pass
        const renderPassDescriptorLightning: GPURenderPassDescriptor = {
            colorAttachments: [
                {
                view: this.lightningPositionTextureView,
                clearValue: { r: 0.0, g: 0.0, b: 1.0, a: 0.0 },
                loadOp: 'clear',
                storeOp: 'store',
                },
            ],
            timestampWrites: {
                querySet: querySetLightningRender,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1
            }
        };

        const playbackTime = this.stage.lightningPlaybackTime;
        let buffers = this.lightningList;
        if (this.editing) {
            const duration = this.stage.lightningTiming.revealDuration;
            for (const bolt of this.stage.lightningBolts) {
                bolt.compute(encoderLightning);
                bolt.updateReveal(this.dt, duration, duration);
            }
        } else {
            buffers = this.stage.lightningSceneBuffers.update(encoderLightning, this.stage.lightningBolts, this.dt, playbackTime, this.stage.lightningTiming, querySetLightningRender);
        }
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
        this.lightningDrawing.render(renderPassLightning, this.editing ? undefined : playbackTime);

        renderPassLightning.end();
        resolveTiming(encoderLightning, querySetLightningRender, resolveBufferLightningRender, resultBufferLightningRender);
        renderer.device.queue.submit([encoderLightning.finish()]); // tell it to render on screen
        getTimeResult_twoGPUTimes(resultBufferLightningRender).then(bothGpuTimes => {
            this.params.lightningRenderTime = convertNanoSecondsToMilliseconds(bothGpuTimes[0].valueOf());
            if(bothGpuTimes[0].valueOf() > 0) {
                this.params.lightningRenderAvg = getAverageTime(this.params.lightningRenderAvg, this.params.lightningRenderNumPasses, bothGpuTimes[0].valueOf());
                this.params.lightningRenderNumPasses = this.params.lightningRenderNumPasses + 1;
            }
            this.params.lightningEncodeCloudTime = convertNanoSecondsToMilliseconds(bothGpuTimes[1].valueOf());
            if(bothGpuTimes[1].valueOf() > 0) {
                this.params.lightningEncodeCloudAvg = getAverageTime(this.params.lightningEncodeCloudAvg, this.params.lightningEncodeCloudNumPasses, bothGpuTimes[1].valueOf());
                this.params.lightningEncodeCloudNumPasses = this.params.lightningEncodeCloudNumPasses + 1;
            }
        })
        
        //again over all active bolts
        for (const bolt of this.stage.lightningBolts)
            bolt.afterSubmit();

        if (this.usesLightGrid) this.lightGrid_precomputation.onFrame(0.0, this.lightningList);

        // Land Pass
        const landEncoder = renderer.device.createCommandEncoder();
        const landCanvasTextureView = renderer.context.getCurrentTexture().createView();

        const landRenderPassDescriptor: GPURenderPassDescriptor = {
            colorAttachments: [
                {
                    view: this.landPositionTextureView,
                    clearValue: { r: 0.0, g: 0.0, b: 1.0, a: 0.0 },
                    loadOp: 'clear',
                    storeOp: 'store',
                },
                {
                    view: this.landColorTexture,
                    clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 0.0 },
                    loadOp: 'clear',
                    storeOp: 'store',
                },
            ],
            depthStencilAttachment: {
                view: this.landDepthTextureView,
                depthClearValue: 1.0,
                depthLoadOp: "clear",
                depthStoreOp: "store"
            },
            timestampWrites: {
                querySet: querySetLandRender,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1
            }
        };
        const landRenderPass  = landEncoder.beginRenderPass(landRenderPassDescriptor);

        landRenderPass.setPipeline(this.landPipeline); // we have only one render pipelin but there may be more pipelines u wanna put in
        landRenderPass.setBindGroup(shaders.constants.bindGroup_uniforms, this.landSceneUniformsBindGroup); // set ur own bind groups

        landRenderPass.draw(48000, 1, 0, 0); // num vertices of the triangle, other data. Will change depending on the data u pass in

        landRenderPass.end();
        resolveTiming(landEncoder, querySetLandRender, resolveBufferLandRender, resultBufferLandRender);
        renderer.device.queue.submit([landEncoder.finish()]); // tell it to render on screen
        getTimeResult(resultBufferLandRender).then(gpuTime => {
            this.params.landRenderTime = convertNanoSecondsToMilliseconds(gpuTime.valueOf());
            if(gpuTime.valueOf() > 0) {
                this.params.landRenderAvg = getAverageTime(this.params.landRenderAvg, this.params.landRenderNumPasses, gpuTime.valueOf());
                this.params.landRenderNumPasses = this.params.landRenderNumPasses + 1;
            }
        })

        // Combine pass (including clouds)
        const encoder = renderer.device.createCommandEncoder();
        const canvasTextureView = renderer.context.getCurrentTexture().createView();
        // another canvas sized texture containing only visible light from the bolts. we will blur and then add it to our original canvas 
        const bloomTarget = this.bloom.getBoltTarget(renderer.canvas.width, renderer.canvas.height);


        const renderPassDescriptor: GPURenderPassDescriptor = {
            colorAttachments: [
                {
                view: canvasTextureView,
                clearValue: { r: 0.0, g: 0.0, b: 0.3, a: 1.0 },
                loadOp: 'clear',
                storeOp: 'store',
                },
                { 
                    view: bloomTarget, 
                    loadOp: 'clear', 
                    storeOp: 'store' 
                },
            ],
            timestampWrites: {
                querySet: querySetCloudRender,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1
            }
        };

        const renderPass  = encoder.beginRenderPass(renderPassDescriptor);

        renderPass.setPipeline(this.pipeline); 
        renderPass.setBindGroup(shaders.constants.bindGroup_uniforms, this.sceneUniformsBindGroup); // set ur own bind groups
        renderPass.setBindGroup(1, this.gbufferMatBindGroup);

        renderPass.draw(3, 1, 0, 0); // num vertices of the triangle, other data. Will change depending on the data u pass in

        renderPass.end();
        // we bloom after the cloud pass and add it back to our original img
        this.bloom.render(encoder, canvasTextureView, this.settings.bloomStrength, querySetCloudRender);
        this.boltGizmos?.draw(encoder, canvasTextureView, this.lightningDrawing.selectedBolt);
        resolveTiming(encoder, querySetCloudRender, resolveBufferCloudRender, resultBufferCloudRender);
        renderer.device.queue.submit([encoder.finish()]); // tell it to render on screen
        getTimeResult_twoGPUTimes(resultBufferCloudRender).then(bothGpuTimes => {
            this.params.cloudRenderTime = convertNanoSecondsToMilliseconds(bothGpuTimes[0].valueOf());
            if(bothGpuTimes[0].valueOf() > 0) {
                this.params.cloudRenderAvg = getAverageTime(this.params.cloudRenderAvg, this.params.cloudRenderNumPasses, bothGpuTimes[0].valueOf());
                this.params.cloudRenderNumPasses = this.params.cloudRenderNumPasses + 1;
            }
            this.params.lightningBloomRenderTime = convertNanoSecondsToMilliseconds(bothGpuTimes[1].valueOf());
            if(bothGpuTimes[1].valueOf() > 0) {
                this.params.lightningBloomRenderAvg = getAverageTime(this.params.lightningBloomRenderAvg, this.params.lightningBloomRenderNumPasses, bothGpuTimes[1].valueOf());
                this.params.lightningBloomRenderNumPasses = this.params.lightningBloomRenderNumPasses + 1;
            }
        })
        if (!this.editing) {
            if (this.withSound) this.playThunder(playbackTime);
            this.stage.lightningPlaybackTime += Math.max(0, this.dt) / 1000; //time update
        }
    }

    replay() {
        this.stopThunder();
        this.stage.lightningPlaybackTime = 0;
        this.prevTime = 0;
        this.waitingForBolts = false;
        if (this.withSound) {
            void resumeAudio().catch(error => console.error('Could not enable thunder audio', error));
        }
    }

    private playThunder(playbackTime: number) {
        if (audioContext.state !== 'running') return;
        for (const bolt of this.stage.lightningBolts) {
            const buffer = this.stage.thunderRecordings.get(bolt);
            if (!buffer || this.playedThunder.has(bolt) || playbackTime < bolt.reveal.appearAt) continue;

            const source = audioContext.createBufferSource();
            source.buffer = buffer;
            source.connect(audioContext.destination);
            source.onended = () => {
                this.activeThunder.delete(source);
                source.disconnect();
            };
            source.start();
            this.activeThunder.add(source);
            this.playedThunder.add(bolt);
        }
    }

    private stopThunder() {
        for (const source of this.activeThunder) source.stop();
        this.activeThunder.clear();
        this.playedThunder.clear();
    }

    private async prepareAnimation(onProgress?: (completed: number, status: string) => void) {
        const bolts = [...this.stage.lightningBolts];
        this.stage.thunderRecordings.clear();
        const listener = this.withSound ? vec3.mulScalar(this.camera.cameraPos, SIM_TO_METERS) : undefined;

        try {
            await this.landReady;
            let generated = 0;
            onProgress?.(1, `Generating lightning (0 of ${bolts.length})`);
            while (generated < bolts.length) {
                const finished = bolts.filter(bolt => bolt.generationFinished).length;
                if (finished !== generated) {
                    generated = finished;
                    onProgress?.(1 + generated, `Generating lightning (${generated} of ${bolts.length})`);
                }
                if (generated === bolts.length) break;
                await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            }

            if (!listener) return;

            // Use the first segment as the strike's playback anchor.
            const strikes = bolts.filter(bolt => !bolt.segments || bolt.segments[0] === bolt);
            onProgress?.(1 + generated, `Simulating thunder (0 of ${strikes.length})`);
            for (const [index, bolt] of strikes.entries()) {

                try {
                    //if bolt has segments then combine it with the rest of them (we curr just store the first of the segments for strikes)
                    const thunder = bolt.segments ? this.combineThunder(bolt.segments) : bolt.thunderSound;
                    if (!thunder) throw new Error('Lightning path is unavailable');
                    const solver = new ThunderSoundSolver2D(listener, thunder, this.land, 0.15, 20_000);
                    try {
                        await solver.simulate(false);
                        const buffer = solver.get_recording();
                        this.stage.thunderRecordings.set(bolt, buffer);
                        this.params.fdtd2ComputeAvg = solver.fdtd.params.fdtd2ComputeAvg;
                        this.params.fdtd2ComputeTotalTime = solver.fdtd.params.fdtd2ComputeAvg * solver.fdtd.params.fdtd2ComputeNumPasses;
                    } finally {
                        solver.fdtd.destroy();
                    }
                } catch (error) {
                    console.error(`Could not simulate thunder for bolt ${index + 1}`, error);
                }
                onProgress?.(1 + generated + index + 1, `Simulating thunder sound (${index + 1} of ${strikes.length})`);
            }
        } catch (error) {
            console.error('Could not prepare animation', error);
        }
    }

    //combines multiple segments into one thunder for sound solver
    private combineThunder(segments: readonly LightningGeneration[]) {
        const positions: number[] = [];
        const pressures: number[] = [];
        const times: number[] = [];
        //for segments
        for (const [index, segment] of segments.entries()) {
            const sound = segment.thunderSound;
            if (!sound) return undefined;
            const { appearAt, duration } = segment.playbackTiming(this.stage.lightningTiming.revealDuration);
            //for points in segment
            for (let i = index === 0 ? 0 : 1; i < sound.pointCount; i++) {
                //x y z 
                positions.push(sound.worldPositions[i * 3], sound.worldPositions[i * 3 + 1], sound.worldPositions[i * 3 + 2]);
                pressures.push(sound.pointPressures[i]);
                times.push(appearAt - segment.reveal.appearAt + duration * i / Math.max(1, sound.pointCount - 1));
            }
        }
        const thunder = new ThunderSound(new Float32Array(positions), new Float32Array(pressures));
        thunder.times.set(times);
        return thunder;
    }

    override stop() {
        this.stopThunder();
        super.stop();
        this.boltGizmos?.destroy();
        this.bloom.destroy();
        this.lightningPositionTexture.destroy();
        this.landPositionTexture.destroy();
        this.landColorTexture.destroy();
        this.landDepthTexture.destroy();
    }
}
