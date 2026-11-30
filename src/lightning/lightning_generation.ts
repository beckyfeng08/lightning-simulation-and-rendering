import * as renderer from '../renderer';
import lightningShader from '../shaders/lightning.wgsl';
import type { Stage } from '../stage/stage';
import { ThunderSound } from '../sound/thunder_sound';

export const lightningLayout = {
    primaryNodes: 1024,
    secondaryChannels: 128,
    secondaryNodes: 128,
    tertiaryChannels: 512,
    tertiaryNodes: 64,
    primaryAttractors: 2049,
    secondaryAttractors: 257,
    tertiaryAttractors: 129,
};
const maxNodes = lightningLayout.primaryNodes;
const totalNodes = maxNodes + lightningLayout.secondaryChannels * lightningLayout.secondaryNodes + lightningLayout.tertiaryChannels * lightningLayout.tertiaryNodes;
const totalChannels = 1 + lightningLayout.secondaryChannels + lightningLayout.tertiaryChannels;
const totalAttractors = lightningLayout.primaryAttractors + lightningLayout.secondaryChannels * lightningLayout.secondaryAttractors + lightningLayout.tertiaryChannels * lightningLayout.tertiaryAttractors;
const resultBytes = 32;
const stepsPerDispatch = 32;

export function createSeededRandom(seed: number) {
    let value = seed >>> 0;
    return () => {
        value = (value + 0x6D2B79F5) >>> 0;
        let mixed = Math.imul(value ^ (value >>> 15), value | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

// First we create the attractors

// Attractor struct
export interface Attractor {
    position: [number, number, number];
    active: boolean;
}

/* 
    Creation of the attractors:
    - startPoint: where we begin our bolt
    - endPoint: where we end our bolt
    - pointCount: how many attractors we want
    - radius: radius of our attractor cloud (we do a cylinder for the volume)
    - seed: seed for our generation so that it is deterministic
*/
export function generateAttractors(
    startPoint: [number, number, number],
    endPoint: [number, number, number],
    pointCount: number,
    radius: number,
    seed = 12345
): Attractor[] {
    const attractors: Attractor[] = [];
    const random = createSeededRandom(seed);
    const dx = endPoint[0] - startPoint[0];
    const dy = endPoint[1] - startPoint[1];
    const dz = endPoint[2] - startPoint[2];

    const delta = [dx, dy, dz];
    const distance = Math.hypot(dx, dy, dz);
    const forward = [dx / distance, dy / distance, dz / distance];
    const sideLength = Math.hypot(forward[0], forward[1]);
    const side = sideLength > 0.0001 ? [-forward[1] / sideLength, forward[0] / sideLength, 0] : [1, 0, 0];
    const up = [
        forward[1] * side[2] - forward[2] * side[1],
        forward[2] * side[0] - forward[0] * side[2],
        forward[0] * side[1] - forward[1] * side[0],
    ];

    for (let i = 0; i < pointCount; i++) {
        const t = random();
        const angle = random() * Math.PI * 2;
        const r = radius * Math.sqrt(random());

        const sideOffset = r * Math.cos(angle);
        const a = r * Math.sin(angle);

        const offset = [
            side[0] * sideOffset + up[0] * a, 
            side[1] * sideOffset + up[1] * a, 
            side[2] * sideOffset + up[2] * a, 
        ];

        const x = startPoint[0] + delta[0] * t + offset[0];
        const y = startPoint[1] + delta[1] * t + offset[1];
        const z = startPoint[2] + delta[2] * t + offset[2];

        attractors.push({position: [x, y, z], active: true,});
  }

  return attractors;
}

// Creating the buffer for the attractors
export function createAttractorBuffer(
  device: GPUDevice,
  attractors: Attractor[],
  capacity = attractors.length
): GPUBuffer {
    const data = packAttractors(attractors);

    const buffer = device.createBuffer({
        label: "Attractors",
        size: capacity * 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
}

function packAttractors(attractors: Attractor[]) {
    const data = new Float32Array(attractors.length * 4);

    for (let i = 0; i < attractors.length; i++) {
        const offset = i * 4;

        data[offset] = attractors[i].position[0];
        data[offset + 1] = attractors[i].position[1];
        data[offset + 2] = attractors[i].position[2];
        data[offset + 3] = attractors[i].active ? 1 : 0;
    }

    return data;
}

// Creating da pipeline
export function createLightningPipeline(
  device: GPUDevice,
  entryPoint = 'main',
  layout: GPUPipelineLayout | 'auto' = 'auto',
  module?: GPUShaderModule
): GPUComputePipeline {

    const shaderModule = module ?? device.createShaderModule({
        label: 'Lightning Growth Shader',
        code: lightningShader,
    });

    const pipeline = device.createComputePipeline({
        label: 'Lightning Growth Pipeline',
        layout,
        compute: {
        module: shaderModule,
        entryPoint,
        constants: ['main', 'growSecondary', 'growTertiary'].includes(entryPoint) ? { stepsPerDispatch } : {},
        },
    });

    return pipeline;
}

// we can pass these in rn. lmk if yall want others added
export interface LightningParameters {
    influenceRadius: number;
    deletionRadius: number;
    stepLength: number;
    directionWeight: number;
    seed: number;
    secondaryMinLengthPercent: number;
    secondaryMaxLengthPercent: number;
    secondaryProbabilityPercent: number;
    tertiaryMinLengthPercent: number;
    tertiaryMaxLengthPercent: number;
    tertiaryProbabilityPercent: number;
}

export const defaultLightningParameters: LightningParameters = {
    influenceRadius: 0.75,
    deletionRadius: 0.15,
    stepLength: 0.1,
    directionWeight: 0.6,
    seed: 12345,
    secondaryMinLengthPercent: 10,
    secondaryMaxLengthPercent: 20,
    secondaryProbabilityPercent: 18,
    tertiaryMinLengthPercent: 20,
    tertiaryMaxLengthPercent: 30,
    tertiaryProbabilityPercent: 6,
};

export class LightningGeneration {
    private generatedThunderSound?: ThunderSound;
    private thunderTiming = { appearAt: 0, duration: 0 };

    get thunderSound() { return this.generatedThunderSound; }

    params = { ...defaultLightningParameters };
    startPoint = { x: 0, y: 2, z: 0 };
    endPoint = { x: 0, y: -15, z: 0 };

    private pointTuple(point: { x: number; y: number; z: number }): [number, number, number] {
        return [point.x, point.y, point.z];
    }

    private endpointDistance() {
        return Math.hypot(this.endPoint.x - this.startPoint.x,
            this.endPoint.y - this.startPoint.y, this.endPoint.z - this.startPoint.z);
    }
    reveal = { appearAt: 0 };
    debugInfo = {
        status: 'Waiting to generate',
        nodeCount: 1,
        endpointDistance: 10,
        generationMs: 0,
        secondaryCount: 0,
        tertiaryCount: 0,
        failedBranches: 0,
    };
    revealDepth = 0;
    readonly nodeCapacity = totalNodes;
    lightningRevealBuffer: GPUBuffer;
    private channelBuffer: GPUBuffer;
    private branchPipelines: Record<string, GPUComputePipeline>;
    private revealElapsed = 0;
    private maximumDepth = 0;
    private generationId = 0;
    get generationVersion() { return this.generationId; }
    private needsGeneration = true;
    private readback?: { buffer: GPUBuffer; generationId: number; startTime: number; started: boolean };
    private parameterBuffer: GPUBuffer;
    attractorBuffer: GPUBuffer;
    lightningPipeline: GPUComputePipeline;
    lightningBindGroup: GPUBindGroup;
    lightningNodeBuffer: GPUBuffer;

    // we have a cap on the how many nodes can be made for the lightning bolt. just setting that here
    readonly primaryPointCapacity = maxNodes;

    // REBECCA AND ROSE LOOK: this is where the positions for the main bolts nodes will be
    // layout is u32 count for the number of nodes that make up the main bolt + 12 bytes padding, then positions for the nodes. 
    lightningBoltPointBuffer: GPUBuffer;
    
    // current nodes for the lightning bolt
    lightningStateBuffer: GPUBuffer;

    constructor() {
      // default start and end point, number of attractors, and radius
        const attractors = generateAttractors(
            this.pointTuple(this.startPoint),
            this.pointTuple(this.endPoint),
            2048,
            2.0,
            this.params.seed
        );

        //adding last pt in attractor list
        attractors.push({
            position: this.pointTuple(this.endPoint),
            active: true,
        });

        this.attractorBuffer = createAttractorBuffer(renderer.device, attractors, totalAttractors);
        const bindGroupLayout = renderer.device.createBindGroupLayout({
            label: 'Lightning Generation Layout',
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
            ],
        });
        const layout = renderer.device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
        const module = renderer.device.createShaderModule({ label: 'Lightning Growth Shader', code: lightningShader });
        this.lightningPipeline = createLightningPipeline(renderer.device, 'main', layout, module);
        this.branchPipelines = {};
        for (const entryPoint of ['prepareSecondary', 'growSecondary', 'prepareTertiary', 'growTertiary', 'summarize']) {
            this.branchPipelines[entryPoint] = createLightningPipeline(renderer.device, entryPoint, layout, module);
        }
        this.channelBuffer = renderer.device.createBuffer({
            label: 'Lightning Channels', size: totalChannels * 64,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        this.lightningRevealBuffer = renderer.device.createBuffer({
            label: 'Lightning Debug Reveal', size: 16,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        renderer.device.queue.writeBuffer(this.lightningRevealBuffer, 0, new Float32Array(4));
        this.parameterBuffer = renderer.device.createBuffer({
            label: 'Lightning Parameters',
            size: 64,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        this.uploadParameters(defaultLightningParameters);

        this.lightningBoltPointBuffer = renderer.device.createBuffer({
            label: 'Main Lightning Points and Count', size: 16 + maxNodes * 16,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        });
        
        this.lightningNodeBuffer = renderer.device.createBuffer({
            label: 'Lightning Nodes',
            size: totalNodes * 32,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });

        const startPoint = this.initialNode();
        renderer.device.queue.writeBuffer(
          this.lightningNodeBuffer,
          0,
          startPoint
        );

        this.lightningStateBuffer = renderer.device.createBuffer({
          label: 'Lightning State',
          size: resultBytes,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
        });

        renderer.device.queue.writeBuffer(
          this.lightningStateBuffer,
          0,
          this.initialState()
        );

        this.lightningBindGroup = renderer.device.createBindGroup({
          label: 'Lightning Growth Bind Group',
          layout: bindGroupLayout,
          entries: [
              {
                  binding: 0,
                  resource: { buffer: this.attractorBuffer },
              },
              {
                  binding: 1,
                  resource: { buffer: this.lightningNodeBuffer },
              },
              {
                  binding: 2,
                  resource: { buffer: this.lightningStateBuffer },
              },
              {
                  binding: 3,
                  resource: { buffer: this.parameterBuffer },
              },
              {
                  binding: 4,
                  resource: { buffer: this.channelBuffer },
              },
              { binding: 5, resource: { buffer: this.lightningBoltPointBuffer } },
          ],
        });

    }

    private uploadParameters(params: LightningParameters) {
        const data = new ArrayBuffer(64);
        new Float32Array(data).set([
            params.influenceRadius, params.deletionRadius,
            params.stepLength, params.directionWeight,
        ]);

        new Uint32Array(data)[4] = params.seed;

        new Float32Array(data).set([
            params.secondaryMinLengthPercent / 100,
            params.secondaryMaxLengthPercent / 100,
            params.secondaryProbabilityPercent / 100,
            params.tertiaryMinLengthPercent / 100,
            params.tertiaryMaxLengthPercent / 100,
            params.tertiaryProbabilityPercent / 100,
        ], 8);
        renderer.device.queue.writeBuffer(this.parameterBuffer, 0, data);
    }

    private initialNode() {
        const data = new ArrayBuffer(32);
        new Float32Array(data).set([...this.pointTuple(this.startPoint), 1]);
        new Uint32Array(data)[7] = 1; // parent, channel, depth, valid
        return data;
    }

    private initialState() {
        // nodeCount, primary status, endpoint distance, maximum depth, branch counts and failures
        const data = new ArrayBuffer(resultBytes);
        new Uint32Array(data)[0] = 1;
        new Float32Array(data)[2] = this.endpointDistance();
        return data;
    }

    // called when we reset the sim with the new bolt params
    regenerate(params: LightningParameters) {
        this.generatedThunderSound = undefined;
        this.uploadParameters(params);
        renderer.device.queue.writeBuffer(this.lightningBoltPointBuffer, 0, new Uint8Array(16 + maxNodes * 16));
        const attractors = generateAttractors(this.pointTuple(this.startPoint), this.pointTuple(this.endPoint), 2048, 2.0, params.seed);
        attractors.push({ position: this.pointTuple(this.endPoint), active: true });
        renderer.device.queue.writeBuffer(this.attractorBuffer, 0, packAttractors(attractors));
        renderer.device.queue.writeBuffer(this.lightningNodeBuffer, 0, new Uint8Array(totalNodes * 32));
        renderer.device.queue.writeBuffer(this.lightningNodeBuffer, 0, this.initialNode());
        renderer.device.queue.writeBuffer(this.channelBuffer, 0, new Uint8Array(totalChannels * 64));
        renderer.device.queue.writeBuffer(this.lightningRevealBuffer, 0, new Float32Array(4));
        renderer.device.queue.writeBuffer(this.lightningStateBuffer, 0, this.initialState());
        this.generationId++;
        this.needsGeneration = true;
        this.revealDepth = 0;
        this.revealElapsed = 0;
        Object.assign(this.debugInfo, {
            status: 'Waiting to generate', nodeCount: 1, endpointDistance: this.endpointDistance(), generationMs: 0,
            secondaryCount: 0, tertiaryCount: 0, failedBranches: 0,
        });
    }

    destroy() {
        this.generatedThunderSound = undefined;
        this.generationId++;
        this.needsGeneration = false;
        this.attractorBuffer.destroy();
        this.lightningNodeBuffer.destroy();
        this.lightningBoltPointBuffer.destroy();
        this.lightningStateBuffer.destroy();
        this.parameterBuffer.destroy();
        this.channelBuffer.destroy();
        this.lightningRevealBuffer.destroy();
    }

    compute(encoder: GPUCommandEncoder, summarize?: () => void) {
        if (!this.needsGeneration) {
            return false;
        }
        this.needsGeneration = false;
        this.debugInfo.status = 'Generating';
        const startTime = performance.now();
        // Preparation and growth are separate, so another scheduler can interleave them later.
        this.encodePass(encoder, this.lightningPipeline, Math.ceil((maxNodes - 1) / stepsPerDispatch));
        this.encodePass(encoder, this.branchPipelines.prepareSecondary, 1);
        this.encodePass(encoder, this.branchPipelines.growSecondary, Math.ceil((lightningLayout.secondaryNodes - 1) / stepsPerDispatch), lightningLayout.secondaryChannels);
        this.encodePass(encoder, this.branchPipelines.prepareTertiary, 1);
        this.encodePass(encoder, this.branchPipelines.growTertiary, Math.ceil((lightningLayout.tertiaryNodes - 1) / stepsPerDispatch), lightningLayout.tertiaryChannels);
        if (summarize) {
            summarize();
        } else {
            this.encodePass(encoder, this.branchPipelines.summarize, 1);
        }

        const buffer = renderer.device.createBuffer({
            label: 'Lightning Generation Result',
            size: resultBytes + this.lightningBoltPointBuffer.size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        encoder.copyBufferToBuffer(this.lightningStateBuffer, 0, buffer, 0, resultBytes);
        encoder.copyBufferToBuffer(this.lightningBoltPointBuffer, 0, buffer, resultBytes,
            this.lightningBoltPointBuffer.size);
        this.readback = { buffer, generationId: this.generationId, startTime, started: false };
        return true;
    }

    encodeCloudSummary(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, outputBindings: GPUBindGroupEntry[]) {
        const bindGroup = renderer.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 1, resource: { buffer: this.lightningNodeBuffer } },
                { binding: 2, resource: { buffer: this.lightningStateBuffer } },
                { binding: 4, resource: { buffer: this.channelBuffer } },
                { binding: 5, resource: { buffer: this.lightningBoltPointBuffer } },
                ...outputBindings,
            ],
        });
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(1);
        pass.end();
    }

    private encodePass(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, batches: number, channels = 1) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, this.lightningBindGroup);
        // Each dispatch grows at most 32 nodes. Later dispatches see earlier writes.
        for (let batch = 0; batch < batches; batch++) {
            pass.dispatchWorkgroups(channels);
        }
        pass.end();
    }

    // call after submitting the encoder containing generation and the result copy
    afterSubmit() {
        const readback = this.readback;
        if (!readback || readback.started) {
            return;
        }
        readback.started = true;
        void this.readResult(readback);
    }

    private async readResult(readback: NonNullable<LightningGeneration['readback']>) {
        try {
            await readback.buffer.mapAsync(GPUMapMode.READ);
            if (readback.generationId !== this.generationId) {
                return;
            }
            const data = readback.buffer.getMappedRange();
            const integers = new Uint32Array(data);
            const values = new Float32Array(data);
            const status = integers[1];
            this.maximumDepth = integers[3];
            this.generatedThunderSound = ThunderSound.fromPointBuffer(data, resultBytes, this.reveal.appearAt,
                this.thunderTiming.duration, this.maximumDepth);
            Object.assign(this.debugInfo, {
                nodeCount: integers[0],
                status: status === 1 ? 'Endpoint reached' : status === 2 ? 'Node capacity reached' : 'Generation stopped',
                endpointDistance: values[2],
                secondaryCount: integers[4],
                tertiaryCount: integers[5],
                failedBranches: integers[6],
                // Includes queue/readback latency, rather than GPU-only execution time.
                generationMs: performance.now() - readback.startTime,
            });
        } catch (error) {
            if (readback.generationId === this.generationId) {
                this.debugInfo.status = 'Generation readback failed';
                console.error('Lightning generation result could not be read', error);
            }
        } finally {
            readback.buffer.unmap();
            readback.buffer.destroy();
            if (this.readback === readback) {
                this.readback = undefined;
            }
        }
    }

    get revealReady() {
        return !this.needsGeneration && this.debugInfo.status !== 'Generating' &&
            this.debugInfo.status !== 'Generation readback failed';
    }

    updateReveal(deltaTime: number, duration: number, revealTime?: number, brightness = 1) {
        const appearAt = this.reveal.appearAt;
        if (appearAt !== this.thunderTiming.appearAt || duration !== this.thunderTiming.duration) {
            this.thunderTiming = { appearAt, duration };
            this.generatedThunderSound?.updateTimes(appearAt, duration, this.maximumDepth);
        }
        if (!this.revealReady) {
            return;
        }
        if (revealTime === undefined) {
            this.revealElapsed += Math.max(0, deltaTime) / 1000;
        } else {
            this.revealElapsed = Math.max(0, revealTime);
        }

        let progress = 1;

        if (duration > 0) {
            progress = Math.min(1, this.revealElapsed / duration);
        }
        this.revealDepth = Math.floor(this.maximumDepth * progress + 0.000001);
        renderer.device.queue.writeBuffer(this.lightningRevealBuffer, 0, new Float32Array([this.revealDepth, brightness, 0, 0]));
    }
}

const boltRecordBytes = 16;
const pointsPerBolt = maxNodes;

export function lightningBrightness(elapsed: number, timing: Stage['lightningTiming']) {
    const fadeDuration = Math.min(timing.fadeDuration, timing.disappearAfter);
    if (timing.stayVisible || fadeDuration <= 0) return 1;
    const timeLeft = timing.revealDuration + timing.disappearAfter - elapsed;
    return Math.max(0, Math.min(1, timeLeft / fadeDuration));
}

export interface SharedLightningBuffers {
    positions: GPUBuffer;
    timing: GPUBuffer;
    boltList: GPUBuffer;
    playback: GPUBuffer;
    slotParameters: GPUBuffer;
    slotStride: number;
    capacity: number;
}

interface CloudBoltRecord {
    bolt: LightningGeneration;
    generation: number;
    appearAt: number;
    duration: number;
    ready: boolean;
}

export class LightningSceneBuffers {
    private cloudLightningBuffers?: SharedLightningBuffers;
    private cloudSummaryPipeline?: GPUComputePipeline;
    private cloudBoltRecords: CloudBoltRecord[] = [];

    constructor(private readonly device: GPUDevice) {}

    getBuffers(capacity: number) {
        const device = this.device;
        const previous = this.cloudLightningBuffers;
        if (previous && previous.capacity >= capacity) return previous;

        const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
        const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
        const slotStride = Math.max(boltRecordBytes, device.limits.minUniformBufferOffsetAlignment);
        const buffers = {
            positions: device.createBuffer({ size: capacity * pointsPerBolt * boltRecordBytes, usage: storage }),
            timing: device.createBuffer({ size: capacity * boltRecordBytes, usage: storage }),
            boltList: device.createBuffer({ size: capacity * boltRecordBytes, usage: storage }),
            playback: previous?.playback ?? device.createBuffer({ size: boltRecordBytes, usage: uniform }),
            slotParameters: device.createBuffer({ size: capacity * slotStride, usage: uniform }),
            slotStride,
            capacity,
        };
        previous?.positions.destroy();
        previous?.timing.destroy();
        previous?.boltList.destroy();
        previous?.slotParameters.destroy();
        this.cloudBoltRecords = [];
        this.cloudLightningBuffers = buffers;
        return buffers;
    }

    update(encoder: GPUCommandEncoder, bolts: readonly LightningGeneration[], deltaTime: number,
        playbackTime: number, timing: Stage['lightningTiming']) {
        const { revealDuration: duration, disappearAfter, stayVisible, fadeDuration } = timing;
        const device = this.device;
        const buffers = this.getBuffers(bolts.length);
        const summary = this.cloudSummaryPipeline ??= createLightningPipeline(device, 'summarizeCloudBolt');

        for (const [index, bolt] of bolts.entries()) {
            const previous = this.cloudBoltRecords[index];
            const { appearAt } = bolt.reveal;
            const recordOffset = index * boltRecordBytes;
            const summarize = () => {
                const offset = index * buffers.slotStride;
                const parameters = new ArrayBuffer(boltRecordBytes);
                new Uint32Array(parameters).set([index, pointsPerBolt]);
                new Float32Array(parameters).set([appearAt, duration], 2);
                device.queue.writeBuffer(buffers.slotParameters, offset, parameters);
                bolt.encodeCloudSummary(encoder, summary, [
                    { 
                        binding: 6, 
                        resource: { buffer: buffers.positions } 
                    },
                    { 
                        binding: 7, 
                        resource: { 
                            buffer: buffers.boltList } },
                    { binding: 8, resource: { buffer: buffers.slotParameters, offset, size: boltRecordBytes } },
                    { binding: 9, resource: { buffer: buffers.timing } },
                ]);
            };

            const generated = bolt.compute(encoder, summarize);
            if (!generated) {
                if (previous?.bolt !== bolt || previous.generation !== bolt.generationVersion) {
                    summarize();
                } else if (previous.appearAt !== appearAt || previous.duration !== duration) {
                    device.queue.writeBuffer(buffers.timing, recordOffset, new Float32Array([appearAt, duration]));
                }
            }
            const elapsed = playbackTime - appearAt;
            bolt.updateReveal(deltaTime, duration, elapsed, lightningBrightness(elapsed, timing));
            const ready = bolt.revealReady;
            if (previous?.ready !== ready) {
                device.queue.writeBuffer(buffers.timing, recordOffset + 12, new Float32Array([Number(ready)]));
            }
            this.cloudBoltRecords[index] = { bolt, generation: bolt.generationVersion, appearAt, duration, ready };
        }
        const boltCount = bolts.length;
        if (this.cloudBoltRecords.length > boltCount) {
            encoder.clearBuffer(buffers.boltList, boltCount * boltRecordBytes,
                (this.cloudBoltRecords.length - boltCount) * boltRecordBytes);
            this.cloudBoltRecords.length = boltCount;
        }
        device.queue.writeBuffer(buffers.playback, 0,
            new Float32Array([playbackTime, disappearAfter, Number(stayVisible), fadeDuration]));
        return buffers;
    }
}

export function addLightningBolt(stage: Stage, source = stage.lightningBolts[0]) {
    const bolt = new LightningGeneration();
    bolt.params = { ...source.params, seed: (source.params.seed + 1) >>> 0 };
    bolt.startPoint = { ...source.startPoint, x: source.startPoint.x + 1 };
    bolt.endPoint = { ...source.endPoint, x: source.endPoint.x + 1 };
    try {
        bolt.regenerate(bolt.params);
    } catch (error) {
        bolt.destroy();
        throw error;
    }
    stage.lightningBolts.push(bolt);
    return bolt;
}

export function removeLightningBolt(stage: Stage, bolt: LightningGeneration) {
    const index = stage.lightningBolts.indexOf(bolt);
    if (index < 0 || stage.lightningBolts.length === 1) {
        return;
    }
    stage.lightningBolts.splice(index, 1);
    bolt.destroy();
}
