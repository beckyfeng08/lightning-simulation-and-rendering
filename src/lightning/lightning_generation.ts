import * as renderer from '../renderer';
import lightningShader from '../shaders/lightning.wgsl';
import type { Stage } from '../stage/stage';
import { ThunderSound } from '../sound/thunder_sound';
import { SIM_TO_METERS } from '../sound/units';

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
const resultBytes = 16;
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

    get thunderSound() { return this.generatedThunderSound; }

    params = { ...defaultLightningParameters };
    startPoint = { x: 0, y: 0, z: 0 };
    endPoint = { x: 0, y: -16, z: 0 };

    private pointTuple(point: { x: number; y: number; z: number }): [number, number, number] {
        return [point.x, point.y, point.z];
    }

    reveal = { appearAt: 0 };
    segments?: readonly LightningGeneration[];
    originalBoltLength = 0;
    private readbackFailed = false;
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
    private readback?: { buffer: GPUBuffer; generationId: number; started: boolean };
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
          new Uint32Array(resultBytes / Uint32Array.BYTES_PER_ELEMENT)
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

        new Uint32Array(data)[4] = this.segmentSeed(params.seed);
        new Uint32Array(data)[5] = Number(this.segments !== undefined);
        new Float32Array(data)[6] = this.originalBoltLength;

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
        new Uint32Array(data)[7] = 1; // Trunk attachment depth plus one. Zero marks unused nodes.
        return data;
    }

    private segmentSeed(seed: number) {
        return (seed + (this.segments?.indexOf(this) ?? 0)) >>> 0;
    }

    playbackTiming(revealDuration: number) {
        const start = this.reveal.appearAt;
        const segments = this.segments;
        if (!segments) return { appearAt: start, duration: revealDuration, fadeAt: start + revealDuration };

        let totalLength = 0;
        let precedingLength = 0;
        let segmentLength = 0;
        for (const segment of segments) {
            const length = pointDistance(segment.startPoint, segment.endPoint);
            if (segment === this) {
                precedingLength = totalLength;
                segmentLength = length;
            }
            totalLength += length;
        }
        //for segments, this is how we set appear and duration times
        const secondsPerUnit = totalLength > 0 ? revealDuration / totalLength : 0;
        return {
            appearAt: start + precedingLength * secondsPerUnit,
            duration: segmentLength * secondsPerUnit,
            fadeAt: start + revealDuration,
        };
    }

    // called when we reset the sim with the new bolt params
    regenerate(params: LightningParameters) {
        this.uploadParameters(params);
        this.generatedThunderSound = undefined;
        this.readbackFailed = false;
        renderer.device.queue.writeBuffer(this.lightningBoltPointBuffer, 0, new Uint8Array(16 + maxNodes * 16));
        const attractors = generateAttractors(this.pointTuple(this.startPoint), this.pointTuple(this.endPoint), 2048, 2.0, this.segmentSeed(params.seed));
        attractors.push({ position: this.pointTuple(this.endPoint), active: true });
        renderer.device.queue.writeBuffer(this.attractorBuffer, 0, packAttractors(attractors));
        renderer.device.queue.writeBuffer(this.lightningNodeBuffer, 0, new Uint8Array(totalNodes * 32));
        renderer.device.queue.writeBuffer(this.lightningNodeBuffer, 0, this.initialNode());
        renderer.device.queue.writeBuffer(this.channelBuffer, 0, new Uint8Array(totalChannels * 64));
        renderer.device.queue.writeBuffer(this.lightningRevealBuffer, 0, new Float32Array(4));
        renderer.device.queue.writeBuffer(this.lightningStateBuffer, 0, new Uint32Array(resultBytes / Uint32Array.BYTES_PER_ELEMENT));
        this.generationId++;
        this.needsGeneration = true;
        this.revealDepth = 0;
        this.revealElapsed = 0;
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
        this.readback = { buffer, generationId: this.generationId, started: false };
        return true;
    }

    encodeCloudSummary(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, outputBindings: GPUBindGroupEntry[], querySet : GPUQuerySet) {
        const bindGroup = renderer.device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 1, resource: { buffer: this.lightningNodeBuffer } },
                { binding: 2, resource: { buffer: this.lightningStateBuffer } },
                { binding: 3, resource: { buffer: this.parameterBuffer } },
                { binding: 4, resource: { buffer: this.channelBuffer } },
                { binding: 5, resource: { buffer: this.lightningBoltPointBuffer } },
                ...outputBindings,
            ],
        });
        const pass = encoder.beginComputePass(
            {timestampWrites: {
                querySet: querySet,
                beginningOfPassWriteIndex: 2,
                endOfPassWriteIndex: 3
            }}
        );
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
            this.maximumDepth = new Uint32Array(data)[1];
            this.generatedThunderSound = ThunderSound.fromPointBuffer(data, resultBytes);
        } catch (error) {
            if (readback.generationId === this.generationId) {
                this.readbackFailed = true;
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

    get generationFinished() {
        return this.revealReady || this.readbackFailed;
    }

    get revealReady() {
        return this.generatedThunderSound !== undefined;
    }

    updateReveal(deltaTime: number, duration: number, revealTime?: number, brightness = 1) {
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
        const trunkDepth = this.segments && this.thunderSound
            ? this.thunderSound.pointCount - 1
            : this.maximumDepth;
        const exactDepth = trunkDepth * progress;
        this.revealDepth = Math.floor(exactDepth + 0.000001);
        const splitTrunkDepth = this.segments ? trunkDepth : 0;
        const drawDepth = splitTrunkDepth > 0 ? exactDepth : this.revealDepth;
        renderer.device.queue.writeBuffer(this.lightningRevealBuffer, 0,
            new Float32Array([drawDepth, brightness, splitTrunkDepth, 0]));
    }
}

const boltRecordBytes = 16;
const pointsPerBolt = maxNodes;

export function lightningBrightness(timeSinceFade: number, timing: Stage['lightningTiming']) {
    if (timing.stayVisible || timing.disappearAfter <= 0) return 1;
    const timeLeft = timing.disappearAfter - timeSinceFade;
    return Math.max(0, Math.min(1, timeLeft / timing.disappearAfter));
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
    fadeAt: number;
    ready: boolean;
    pointOffset: number;
    segmentGenerations?: number[];
    visibleTip?: number;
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
        playbackTime: number, timing: Stage['lightningTiming'], querySet: GPUQuerySet) {
        const { revealDuration: duration, disappearAfter, stayVisible } = timing;
        const device = this.device;
        const buffers = this.getBuffers(bolts.length);
        const summary = this.cloudSummaryPipeline ??= createLightningPipeline(device, 'summarizeCloudBolt');

        let strikeCount = 0;

        //here bolt index is the bolt we are looking at (may be a segment of a main bolt but might be just alone)
        for (const [boltIndex, bolt] of bolts.entries()) {
            if (bolt.segments && bolt.segments[0] !== bolt) continue;
            // only main bolts (no strike)
            const index = strikeCount++;
            const pointOffset = boltIndex * pointsPerBolt;

            // a segmented lighting bolt is handled in update split strike
            if (bolt.segments) {
                this.updateSplitStrike(encoder, buffers, index, pointOffset, bolt.segments, deltaTime, playbackTime, timing);
                continue;
            }
            const previous = this.cloudBoltRecords[index];
            const { appearAt, duration: segmentDuration, fadeAt } = bolt.playbackTiming(duration);
            const recordOffset = index * boltRecordBytes;
            const summarize = () => {
                const offset = index * buffers.slotStride;
                const parameters = new ArrayBuffer(boltRecordBytes);
                new Uint32Array(parameters).set([index, pointOffset]);
                new Float32Array(parameters).set([appearAt, segmentDuration], 2);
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
                ], querySet);
            };

            const generated = bolt.compute(encoder, summarize);
            if (!generated) {
                if (previous?.bolt !== bolt || previous.generation !== bolt.generationVersion || previous.pointOffset !== pointOffset) {
                    summarize();
                } else if (previous.appearAt !== appearAt || previous.duration !== segmentDuration) {
                    device.queue.writeBuffer(buffers.timing, recordOffset, new Float32Array([appearAt, segmentDuration]));
                }
            }
            const elapsed = playbackTime - appearAt;
            bolt.updateReveal(deltaTime, segmentDuration, elapsed, lightningBrightness(playbackTime - fadeAt, timing));
            const ready = bolt.revealReady;
            if (previous?.ready !== ready || previous.fadeAt !== fadeAt) {
                device.queue.writeBuffer(buffers.timing, recordOffset + 12, new Float32Array([ready ? fadeAt + 1 : 0]));
            }
            this.cloudBoltRecords[index] = { bolt, generation: bolt.generationVersion, appearAt, duration: segmentDuration, fadeAt, ready, pointOffset };
        }
        if (this.cloudBoltRecords.length > strikeCount) {
            encoder.clearBuffer(buffers.boltList, strikeCount * boltRecordBytes,
                (this.cloudBoltRecords.length - strikeCount) * boltRecordBytes);
            this.cloudBoltRecords.length = strikeCount;
        }
        device.queue.writeBuffer(buffers.playback, 0,
            new Float32Array([playbackTime, disappearAfter, Number(stayVisible), 0]));
        return buffers;
    }

    private updateSplitStrike(
        encoder: GPUCommandEncoder,
        buffers: SharedLightningBuffers,
        cloudIndex: number,
        pointOffset: number,
        segments: readonly LightningGeneration[],
        deltaTime: number,
        playbackTime: number,
        timing: Stage['lightningTiming'],
    ) {
        const firstSegment = segments[0];
        const appearAt = firstSegment.reveal.appearAt;
        const duration = timing.revealDuration;
        const fadeAt = appearAt + duration;
        const brightness = lightningBrightness(playbackTime - fadeAt, timing);
        const previous = this.cloudBoltRecords[cloudIndex];

        let allSegmentsReady = true;
        let joinedPointCount = 0;
        let visibleTip = 0;
        let needsPointCopy = previous?.bolt !== firstSegment ||
            previous.pointOffset !== pointOffset || !previous.ready;

        // update the segment reveals and find the tip in the joined path
        for (const [segmentIndex, segment] of segments.entries()) {
            segment.compute(encoder);
            const segmentTiming = segment.playbackTiming(duration);
            const elapsed = playbackTime - segmentTiming.appearAt;
            segment.updateReveal(deltaTime, segmentTiming.duration, elapsed, brightness);

            const segmentPointCount = segment.thunderSound?.pointCount ?? 0;
            if (segmentPointCount === 0) {
                allSegmentsReady = false;
            }
            if (previous?.segmentGenerations?.[segmentIndex] !== segment.generationVersion) {
                needsPointCopy = true;
            }

            const sharedPointCount = segmentIndex === 0 ? 0 : 1;
            if (elapsed >= 0 && segmentPointCount > 0) {
                // A later segment starts at the last point already counted.
                const segmentStart = joinedPointCount - sharedPointCount;
                const segmentTip = Math.min(segment.revealDepth, segmentPointCount - 1);
                visibleTip = segmentStart + segmentTip;
            }
            joinedPointCount += Math.max(0, segmentPointCount - sharedPointCount);
        }

        // cecopy the joined path after regeneration or a change in its buffer location
        if (allSegmentsReady && needsPointCopy) {
            let destinationPoint = pointOffset;
            for (const [segmentIndex, segment] of segments.entries()) {
                const sharedPointCount = segmentIndex === 0 ? 0 : 1;
                const pointsToCopy = segment.thunderSound!.pointCount - sharedPointCount;
                if (pointsToCopy === 0) continue;
                const sourceOffsetBytes = 16 + sharedPointCount * boltRecordBytes;
                encoder.copyBufferToBuffer(
                    segment.lightningBoltPointBuffer, sourceOffsetBytes,
                    buffers.positions, destinationPoint * boltRecordBytes,
                    pointsToCopy * boltRecordBytes,
                );
                destinationPoint += pointsToCopy;
            }
        }

        const recordOffset = cloudIndex * boltRecordBytes;
        const readinessChanged = previous?.ready !== allSegmentsReady;
        if (needsPointCopy || readinessChanged || previous.visibleTip !== visibleTip) {
            const activePointCount = allSegmentsReady ? joinedPointCount : 0;
            // zero tip field is reserved for regular bolts so we store the split tip plus one
            const visibleTipPlusOne = visibleTip + 1;
            this.device.queue.writeBuffer(buffers.boltList, recordOffset,
                new Uint32Array([pointOffset, activePointCount, cloudIndex, visibleTipPlusOne]));
        }
        if (needsPointCopy || readinessChanged || previous.fadeAt !== fadeAt || previous.appearAt !== appearAt) {
            // the shader reads the explicit tip, so it does not need a maximum depth
            const fadeAtPlusOne = allSegmentsReady ? fadeAt + 1 : 0;
            this.device.queue.writeBuffer(buffers.timing, recordOffset,
                new Float32Array([appearAt, duration, 0, fadeAtPlusOne]));
        }

        // saving the values that let the next frame skip redundant copies and writes
        const segmentGenerations = needsPointCopy
            ? segments.map(segment => segment.generationVersion)
            : previous.segmentGenerations;
        this.cloudBoltRecords[cloudIndex] = {
            bolt: firstSegment,
            generation: firstSegment.generationVersion,
            appearAt,
            duration,
            fadeAt,
            ready: allSegmentsReady,
            pointOffset,
            segmentGenerations,
            visibleTip,
        };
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
    const segments = bolt.segments ?? [bolt];
    const index = stage.lightningBolts.indexOf(segments[0]);
    if (index < 0 || stage.lightningBolts.length === segments.length) {
        return;
    }
    stage.lightningBolts.splice(index, segments.length);
    for (const segment of segments) segment.destroy();
}

type BoltPoint = LightningGeneration['startPoint'];

function pointDistance(a: BoltPoint, b: BoltPoint) {
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function splitLightningBolt(stage: Stage, bolt: LightningGeneration) {
    const index = stage.lightningBolts.indexOf(bolt);

    // will not split a lightning bolt already split
    if (index < 0 || bolt.segments) return;

    const start = bolt.startPoint;
    const end = bolt.endPoint;
    const originalBoltLength = pointDistance(start, end);
    const path = [{ x: start.x, y: start.y, z: start.z }];
    const positions = bolt.thunderSound?.worldPositions;
    //converting to meters 
    if (positions) {
        for (let i = 3; i < positions.length; i += 3) {
            path.push({ x: positions[i] / SIM_TO_METERS, y: positions[i + 1] / SIM_TO_METERS, z: positions[i + 2] / SIM_TO_METERS });
        }
    }
    path.push({ x: end.x, y: end.y, z: end.z });
    // computing distance along the path
    const distances = [0];
    for (let i = 1; i < path.length; i++) {
        distances.push(distances[i - 1] + pointDistance(path[i - 1], path[i]));
    }

    const points = [path[0]];
    const total = distances[distances.length - 1];
    let edge = 1;
    // finding the dividing internal points
    for (let i = 1; i < 4; i++) {
        const distance = total * i / 4;
        while (distances[edge] < distance) edge++;
        const a = path[edge - 1];
        const b = path[edge];
        const length = distances[edge] - distances[edge - 1];
        const t = length > 0 ? (distance - distances[edge - 1]) / length : 0;
        points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
    points.push(path[path.length - 1]);

    // make our actual lightning
    const segments: LightningGeneration[] = [];
    try {
        for (let i = 0; i < 4; i++) {
            const segment = new LightningGeneration();
            segments.push(segment);
            segment.segments = segments;
            segment.originalBoltLength = originalBoltLength;
            segment.reveal = bolt.reveal;
            segment.startPoint = points[i];
            segment.endPoint = points[i + 1];
            segment.params = bolt.params;
            segment.regenerate(segment.params);
        }
    } catch (error) {
        for (const segment of segments) segment.destroy();
        throw error;
    }
    //replaces our original lighting bolt with now 4 segments 
    stage.lightningBolts.splice(index, 1, segments[0], segments[1], segments[2], segments[3]);
    bolt.destroy();
    return segments[0];
}
