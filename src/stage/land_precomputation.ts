import { vec3 } from "wgpu-matrix";
import { device, canvas } from "../renderer";

import * as shaders from '../shaders/shaders';
import { Camera } from "./camera";
import {resolveTiming, getTimeResult, convertNanoSecondsToMilliseconds, makeQuerySet, makeResolveBuffer, makeResultBuffer, getAverageTime} from '../utils/util'

export class Land_Precomputation {
    private camera: Camera;
    params = {
                landComputeTime: 0.0,
            };

    static readonly textureRowSize = 2000;

    static readonly sceneUnitsPerTexel = 1.0;
    static readonly heightScale = 1.0;
    
    public reflection: number = 0.5; // used for sound sim, R = 0.5 is soft ground


    static readonly totalTextureElements = Land_Precomputation.textureRowSize*Land_Precomputation.textureRowSize;

    landTextureArray = new Float32Array(Land_Precomputation.totalTextureElements);
    landTextureStorageBuffer: GPUBuffer;
    landTextureStagingBuffer: GPUBuffer;

    timeUniformBuffer: GPUBuffer;

    createLandTextureComputeBindGroupLayout: GPUBindGroupLayout;
    createLandTextureComputeBindGroup: GPUBindGroup;
    createLandTextureComputePipeline: GPUComputePipeline;


    constructor(camera: Camera) {
        this.camera = camera;

        this.landTextureStorageBuffer = device.createBuffer({
            label: "land texture",
            size: 16 + this.landTextureArray.byteLength, 
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
        });
        this.updateLandTextureSetUniformNumElements();

        this.landTextureStagingBuffer = device.createBuffer({
            label: "land staging buffer",
            size: this.landTextureArray.byteLength, 
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
        });

        this.timeUniformBuffer = device.createBuffer({
            label: "time uniform",
            size: 4,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        this.createLandTextureComputeBindGroupLayout = device.createBindGroupLayout({
            label: "land texture compute bind group layout",
            entries: [
                { // land texture
                    binding: 0,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "storage" }
                },
                { // time
                    binding: 1,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "uniform" }
                }
            ]
        });

        this.createLandTextureComputeBindGroup = device.createBindGroup({
            label: "land texture compute bind group",
            layout: this.createLandTextureComputeBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.landTextureStorageBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.timeUniformBuffer }
                }
            ]
        });

        this.createLandTextureComputePipeline = device.createComputePipeline({
            label: "land texture compute pipeline",
            layout: device.createPipelineLayout({
                label: "land texture compute pipeline layout",
                bindGroupLayouts: [ this.createLandTextureComputeBindGroupLayout ]
            }),
            compute: {
                module: device.createShaderModule({
                    label: "land texture compute shader",
                    code: shaders.landComputeSrc
                }),
                entryPoint: "main"
            }
        });

        
    }

    updateLandTextureSetUniformNumElements() {
        device.queue.writeBuffer(this.landTextureStorageBuffer, 0, new Uint32Array([Land_Precomputation.totalTextureElements]));
        device.queue.writeBuffer(this.landTextureStorageBuffer, 4, new Uint32Array([Land_Precomputation.textureRowSize]));
    }

    private pendingLand?: { time: number; ready: Promise<void> };

    calculateLandBuffer(time: number): Promise<void> {
        const pending = this.pendingLand;
        if (pending) {
            if (pending.time === time) return pending.ready;

            const calculate = () => this.calculateLandBuffer(time);
            return pending.ready.then(calculate, calculate);
        }

        const ready = this.generateLandBuffer(time).finally(() => {
            this.pendingLand = undefined;
        });
        this.pendingLand = { time, ready };
        return ready;
    }

    private async generateLandBuffer(time: number) {
        console.log("Running calculateLandBuffer");
        const querySetLandCompute = makeQuerySet(device);
        const resolveBufferLandCompute = makeResolveBuffer(device);
        const resultBufferLandCompute = makeResultBuffer(device);

        device.queue.writeBuffer(this.timeUniformBuffer, 0, new Float32Array([time]));

        const encoder = device.createCommandEncoder();

        const computePass = encoder.beginComputePass(
            {timestampWrites: {
                querySet: querySetLandCompute,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1
            }}
        );
        computePass.setPipeline(this.createLandTextureComputePipeline);

        computePass.setBindGroup(0, this.createLandTextureComputeBindGroup);

        const workgroupCount = Math.ceil(Land_Precomputation.totalTextureElements / shaders.constants.workgroupSize);
        computePass.dispatchWorkgroups(workgroupCount);

        computePass.end();
        resolveTiming(encoder, querySetLandCompute, resolveBufferLandCompute, resultBufferLandCompute);
        encoder.copyBufferToBuffer(this.landTextureStorageBuffer, 16, this.landTextureStagingBuffer, 0, this.landTextureArray.byteLength);

        device.queue.submit([encoder.finish()]);
        getTimeResult(resultBufferLandCompute).then(gpuTime => {
            this.params.landComputeTime = convertNanoSecondsToMilliseconds(gpuTime.valueOf());
        })
        // Save land buffer data to CPU
        await this.landTextureStagingBuffer.mapAsync(GPUMapMode.READ);
        try {
            this.landTextureArray = new Float32Array(new Float32Array(this.landTextureStagingBuffer.getMappedRange()));
        } finally {
            this.landTextureStagingBuffer.unmap();
        }
    }
}
