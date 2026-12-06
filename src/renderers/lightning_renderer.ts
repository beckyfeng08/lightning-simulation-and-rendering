import * as renderer from '../renderer';
import { Stage } from '../stage/stage';
import { LightningGeneration, addLightningBolt, lightningBrightness, removeLightningBolt, splitLightningBolt } from '../lightning/lightning_generation';
import { Pane } from 'tweakpane';
import { FolderApi } from '@tweakpane/core';
import lightningVertexShader from '../shaders/lightning.vert.wgsl';
import lightningFragmentShader from '../shaders/lightning.frag.wgsl';
import { LightningBloom } from './lightning_bloom';

export class lightningRenderer extends renderer.Renderer {

    private stage: Stage;
    private bloom: LightningBloom;
    private bloomSettings = { strength: 2 };
    lightningDrawing: LightningDrawing;

    constructor(stage: Stage) {
        super(stage);

        this.stage = stage;
        this.lightningDrawing = new LightningDrawing(stage, stage.lightningBolts[0], true);
        this.bloom = new LightningBloom(renderer.device, renderer.canvasFormat);
        this.pane = renderer.createPane('Lightning Bolt');
        this.pane.addInput(this.bloomSettings, 'strength', { label: 'Bloom strength', min: 0, max: 5, step: 0.1 });
        this.lightningDrawing.addControls(this.pane, true);
    }

    // draw is called in renderer.ts, is overriden depending on which renderer is toggled
    override draw() {

        const encoder = renderer.device.createCommandEncoder();
        const canvasTextureView = renderer.context.getCurrentTexture().createView();

        const renderPassDescriptor: GPURenderPassDescriptor = {
            colorAttachments: [
                {
                view: this.bloom.getBoltTarget(renderer.canvas.width, renderer.canvas.height),
                clearValue: { r: 0.0, g: 0.0, b: 0.0, a: 0.0 },
                loadOp: 'clear',
                storeOp: 'store',
                },
            ],
        };

        const timing = this.stage.lightningTiming;
        for (const bolt of this.stage.lightningBolts) {
            bolt.compute(encoder);
            const { appearAt, duration, fadeAt } = bolt.playbackTiming(timing.revealDuration);
            const playbackTime = this.stage.lightningPlaybackTime;
            bolt.updateReveal(this.dt, duration, playbackTime - appearAt, lightningBrightness(playbackTime - fadeAt, timing));
        }

        const renderPass = encoder.beginRenderPass(renderPassDescriptor);
        this.lightningDrawing.render(renderPass, this.stage.lightningPlaybackTime);
        renderPass.end();

        this.bloom.render(encoder, canvasTextureView, this.bloomSettings.strength);

        renderer.device.queue.submit([encoder.finish()]);
        for (const bolt of this.stage.lightningBolts) bolt.afterSubmit();
        this.stage.lightningPlaybackTime += Math.max(0, this.dt) / 1000;
    }

    override stop() {
        super.stop();
        this.bloom.destroy();
    }
}

// Shared drawing setup for the lightning only and combined renderers
export class LightningDrawing {
    sceneUniformsBindGroupLayout: GPUBindGroupLayout;
    sceneUniformsBindGroup: GPUBindGroup;
    boltPipeline: GPURenderPipeline;
    lightningDrawBindGroup: GPUBindGroup;
    private generation: LightningGeneration;
    private stage: Stage;
    private lightningDrawLayout: GPUBindGroupLayout;
    private boltBindGroups = new Map<LightningGeneration, GPUBindGroup>();

    get selectedBolt() { return this.generation; }

    regenerateBolt(bolt = this.generation) {
        try {
            bolt.regenerate(bolt.params);
        } catch (error) {
            console.error('Could not regenerate lightning bolt', error);
        }
    }

    constructor(stage: Stage, generation: LightningGeneration, drawColor = false) {
        this.generation = generation;
        this.stage = stage;

        // 1) create the bind group layout
        this.sceneUniformsBindGroupLayout = renderer.device.createBindGroupLayout({
            label: "scene uniforms bind group layout",
            entries: [
                { // camera uniforms
                    binding: 0,
                    visibility: GPUShaderStage.VERTEX,
                    buffer: { type: "uniform" }
                }
            ]
        });

        // 2) create the bind group
        this.sceneUniformsBindGroup = renderer.device.createBindGroup({
            label: "scene uniforms bind group",
            layout: this.sceneUniformsBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: stage.camera.uniformsBuffer }
                }
            ]
        });

        // 3) create the pipeline
        const lightningDrawLayout = this.lightningDrawLayout = renderer.device.createBindGroupLayout({
            label: 'Lightning Drawing Data Layout',
            entries: [
                {
                    binding: 1,
                    visibility: GPUShaderStage.VERTEX,
                    buffer: { type: 'read-only-storage' },
                },
                {
                    binding: 2,
                    visibility: GPUShaderStage.VERTEX,
                    buffer: { type: 'read-only-storage' },
                },
                {
                    binding: 3,
                    visibility: GPUShaderStage.VERTEX,
                    buffer: { type: 'uniform' },
                },
            ],
        });

        this.lightningDrawBindGroup = this.createBoltBindGroup(generation);
        this.boltBindGroups.set(generation, this.lightningDrawBindGroup);

        const drawPipelineLayout = renderer.device.createPipelineLayout({
            bindGroupLayouts: [
                this.sceneUniformsBindGroupLayout,
                lightningDrawLayout,
            ],
        });

        const vertexModule = renderer.device.createShaderModule({
            label: 'Lightning Vertex Shader',
            code: lightningVertexShader,
        });
        const fragmentModule = renderer.device.createShaderModule({
            label: 'Lightning Fragment Shader',
            code: lightningFragmentShader,
        });

        this.boltPipeline = renderer.device.createRenderPipeline({
            label: 'Bolt Drawing Pipeline',
            layout: drawPipelineLayout,
            vertex: {
                module: vertexModule,
                entryPoint: 'main',
            },
            fragment: {
                module: fragmentModule,
                entryPoint: drawColor ? 'boltColor' : 'main',
                targets: [{ format: drawColor ? "rgba16float" : renderer.canvasFormat }],
            },
            primitive: {
                topology: 'triangle-list',
            },
        });
    }

    private createBoltBindGroup(generation: LightningGeneration) {
        return renderer.device.createBindGroup({
            label: 'Lightning Drawing Data',
            layout: this.lightningDrawLayout,
            entries: [
                {
                    binding: 1,
                    resource: { buffer: generation.lightningNodeBuffer },
                },
                {
                    binding: 2,
                    resource: { buffer: generation.lightningStateBuffer },
                },
                {
                    binding: 3,
                    resource: { buffer: generation.lightningRevealBuffer },
                },
            ],
        });
    }

    addControls(pane: Pane | FolderApi, showAppearControl = false, showReplay = true) {
        const timing = this.stage.lightningTiming;
        const timingControls = pane.addFolder({ title: 'Animation timing (all bolts)' });
        timingControls.addInput(timing, 'revealDuration', {
            label: 'Reveal duration (s)', min: 0, max: 10, step: 0.1,
        });
        if (showAppearControl) {
            if (showReplay) {
                pane.addButton({ title: 'Replay' }).on('click', () => {
                    this.stage.lightningPlaybackTime = 0;
                });
            }
            const stayVisible = timingControls.addInput(timing, 'stayVisible', { label: 'Stay visible' });
            const disappearAfter = timingControls.addInput(timing, 'disappearAfter', {
                label: 'Disappear after reveal (s)', min: 0, step: 0.1,
            });
            disappearAfter.disabled = timing.stayVisible;
            stayVisible.on('change', ({ value }) => {
                disappearAfter.disabled = value;
            });
        }
        const selection = { bolt: this.stage.lightningBolts.indexOf(this.generation) };
        let selector: ReturnType<typeof pane.addInput>;
        let controls: FolderApi;
        const showControls = () => {
            controls?.dispose();
            this.generation = this.stage.lightningBolts[selection.bolt];
            splitButton.disabled = this.generation.segments !== undefined;
            controls = pane.addFolder({ title: 'Selected bolt', expanded: true });
            this.addBoltControls(controls, showAppearControl);
        };
        const rebuild = () => {
            selector?.dispose();
            const options: Record<string, number> = {};
            let number = 1;
            for (const [index, bolt] of this.stage.lightningBolts.entries()) {
                if (!bolt.segments || bolt.segments[0] === bolt) options[`Bolt ${number++}`] = index;
            }
            selector = pane.addInput(selection, 'bolt', { label: 'Edit bolt', options });
            selector.on('change', showControls);
            showControls();
        };
        pane.addButton({ title: 'Add bolt' }).on('click', () => {
            try {
                addLightningBolt(this.stage, this.generation);
                selection.bolt = this.stage.lightningBolts.length - 1;
                rebuild();
            } catch (error) {
                console.error('Could not add lightning bolt', error);
            }
        });
        pane.addButton({ title: 'Remove selected bolt (keep at least one)' }).on('click', () => {
            for (const bolt of this.generation.segments ?? [this.generation]) this.boltBindGroups.delete(bolt);
            removeLightningBolt(this.stage, this.generation);
            const next = this.stage.lightningBolts[Math.min(selection.bolt, this.stage.lightningBolts.length - 1)];
            selection.bolt = this.stage.lightningBolts.indexOf(next.segments?.[0] ?? next);
            rebuild();
        });
        const splitButton = pane.addButton({ title: 'Split into 4 segments' }).on('click', () => {
            try {
                const original = this.generation;
                // splitLightningBolt tries to split our lighting bolt into multiple parts, if it can't it'll just return
                if (!splitLightningBolt(this.stage, original)) return;
                //removes the original bolt
                this.boltBindGroups.delete(original);
                rebuild();
            } catch (error) {
                console.error('Could not split lightning bolt', error);
            }
        });
        pane.addButton({ title: 'Regenerate all bolts' }).on('click', () => {
            for (const bolt of this.stage.lightningBolts) {
                try {
                    bolt.regenerate(bolt.params);
                } catch (error) {
                    console.error('Could not regenerate lightning bolt', error);
                }
            }
        });
        rebuild();
        return (bolt: LightningGeneration) => {
            bolt = bolt.segments?.[0] ?? bolt;
            const index = this.stage.lightningBolts.indexOf(bolt);
            if (index < 0 || selection.bolt === index) return;
            selection.bolt = index;
            selector.refresh();
            if (this.generation !== bolt) showControls();
        };
    }

    private addBoltControls(pane: Pane | FolderApi, showAppearControl: boolean) {

        pane.addButton({ title: 'Set start and end points' }).on('click', () => {
            placement.expanded = !placement.expanded;
        });
        const placement = pane.addFolder({ title: 'World positions', expanded: false });
        const segments = this.generation.segments ?? [this.generation];
        const positionStep = { step: 0.1 };
        for (const [index, segment] of segments.entries()) {
            placement.addInput(segment, 'startPoint', {
                label: index === 0 ? 'Start' : `Control point ${index}`,
                x: positionStep, y: positionStep, z: positionStep,
            });
        }
        placement.addInput(segments[segments.length - 1], 'endPoint', {
            label: 'End', x: positionStep, y: positionStep, z: positionStep,
        });
        const regenerate = () => {
            for (const segment of segments) this.regenerateBolt(segment);
        };
        const seedInput = pane.addInput(this.generation.params, 'seed', {
            label: 'Seed', min: 0, max: 4294967295, step: 1,
        });
        pane.addInput(this.generation.params, 'influenceRadius', {
            label: 'Influence radius', min: 0.1, max: 3, step: 0.05,
        });
        pane.addInput(this.generation.params, 'deletionRadius', {
            label: 'Deletion radius', min: 0.01, max: 1, step: 0.01,
        });
        pane.addInput(this.generation.params, 'stepLength', {
            label: 'Step length', min: 0.01, max: 0.5, step: 0.01,
        });
        pane.addInput(this.generation.params, 'directionWeight', {
            label: 'Endpoint weight', min: 0, max: 1, step: 0.01,
        });
        const params = this.generation.params;
        const secondary = pane.addFolder({ title: 'Secondary branches', expanded: false });
        const secondaryMinimum = secondary.addInput(params, 'secondaryMinLengthPercent', {
            label: 'Min length %', min: 1, max: 100, step: 1,
        });
        const secondaryMaximum = secondary.addInput(params, 'secondaryMaxLengthPercent', {
            label: 'Max length %', min: 1, max: 100, step: 1,
        });
        secondary.addInput(params, 'secondaryProbabilityPercent', {
            label: 'Probability %', min: 0, max: 100, step: 1,
        });
        secondaryMinimum.on('change', () => {
            if (params.secondaryMinLengthPercent > params.secondaryMaxLengthPercent) {
                params.secondaryMaxLengthPercent = params.secondaryMinLengthPercent;
                secondaryMaximum.refresh();
            }
        });
        secondaryMaximum.on('change', () => {
            if (params.secondaryMaxLengthPercent < params.secondaryMinLengthPercent) {
                params.secondaryMinLengthPercent = params.secondaryMaxLengthPercent;
                secondaryMinimum.refresh();
            }
        });

        const tertiary = pane.addFolder({ title: 'Tertiary branches', expanded: false });
        const tertiaryMinimum = tertiary.addInput(params, 'tertiaryMinLengthPercent', {
            label: 'Min length %', min: 1, max: 100, step: 1,
        });
        const tertiaryMaximum = tertiary.addInput(params, 'tertiaryMaxLengthPercent', {
            label: 'Max length %', min: 1, max: 100, step: 1,
        });
        tertiary.addInput(params, 'tertiaryProbabilityPercent', {
            label: 'Probability %', min: 0, max: 100, step: 1,
        });
        tertiaryMinimum.on('change', () => {
            if (params.tertiaryMinLengthPercent > params.tertiaryMaxLengthPercent) {
                params.tertiaryMaxLengthPercent = params.tertiaryMinLengthPercent;
                tertiaryMaximum.refresh();
            }
        });
        tertiaryMaximum.on('change', () => {
            if (params.tertiaryMaxLengthPercent < params.tertiaryMinLengthPercent) {
                params.tertiaryMinLengthPercent = params.tertiaryMaxLengthPercent;
                tertiaryMinimum.refresh();
            }
        });
        pane.addButton({ title: 'Generate bolt' })
            .on('click', regenerate);
        pane.addButton({ title: 'New random seed + regenerate' }).on('click', () => {
            this.generation.params.seed = crypto.getRandomValues(new Uint32Array(1))[0];
            regenerate();
            seedInput.refresh();
        });
        if (showAppearControl) {
            pane.addInput(this.generation.reveal, 'appearAt', { label: 'Appear at (s)', min: 0, step: 0.1 });
        }
    }

    render(renderPass: GPURenderPassEncoder, playbackTime?: number) {
        renderPass.setBindGroup(0, this.sceneUniformsBindGroup);
        renderPass.setPipeline(this.boltPipeline);
        for (const bolt of this.stage.lightningBolts) {
            if (playbackTime !== undefined) {
                const { appearAt, fadeAt } = bolt.playbackTiming(this.stage.lightningTiming.revealDuration);
                if (!this.stage.isLightningVisible(playbackTime - appearAt, playbackTime - fadeAt)) continue;
            }
            let bindGroup = this.boltBindGroups.get(bolt);
            if (!bindGroup) {
                bindGroup = this.createBoltBindGroup(bolt);
                this.boltBindGroups.set(bolt, bindGroup);
            }
            renderPass.setBindGroup(1, bindGroup);
            renderPass.draw(bolt.nodeCapacity * 6);
        }
    }
}
