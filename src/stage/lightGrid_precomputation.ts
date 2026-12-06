import { vec3 } from "wgpu-matrix";
import { device, canvas } from "../renderer";
import type { SharedLightningBuffers } from '../lightning/lightning_generation';
import * as shaders from '../shaders/shaders';
import { Camera } from "./camera";
import { Cloud_Precomputation } from './cloud_precomputation';
import {resolveTiming, getTimeResult, convertNanoSecondsToMilliseconds, makeQuerySet, makeResolveBuffer, makeResultBuffer, getAverageTime} from '../utils/util'

export class LightGrid_Precomputation {
    private camera: Camera;
    private cloud_precomputation: Cloud_Precomputation;

    static readonly textureRowSize = 280;
    static readonly textureRowSizeY = 100; // y row length
    static readonly totalTextureElements = LightGrid_Precomputation.textureRowSize*LightGrid_Precomputation.textureRowSizeY*LightGrid_Precomputation.textureRowSize;

    params = {  
                lightComputeTime: 0.0, lightComputeAvg: 0.0, lightComputeNumPasses: 0,
            };

    lightGridTextureArray = new Float32Array(LightGrid_Precomputation.totalTextureElements);
    lightGridTextureStorageBuffer: GPUBuffer;

    timeUniformBuffer: GPUBuffer;

    createLightGridTextureComputeBindGroupLayout: GPUBindGroupLayout;
    createLightGridTextureComputeBindGroup: GPUBindGroup;
    createLightGridTextureComputePipeline: GPUComputePipeline;

    placeholderStorageBuffer: GPUBuffer;
    placeholderUniformBuffer: GPUBuffer;


    constructor(camera: Camera, cloud_precomputation: Cloud_Precomputation) {
        this.camera = camera;
        this.cloud_precomputation = cloud_precomputation;

        this.lightGridTextureStorageBuffer = device.createBuffer({
            label: "lightGrid texture",
            size: 16 + this.lightGridTextureArray.byteLength + this.lightGridTextureArray.byteLength*20, 
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });
        this.updateLightGridTextureSetUniformNumElements();

        this.timeUniformBuffer = device.createBuffer({
            label: "time uniform",
            size: 4,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        this.placeholderStorageBuffer = device.createBuffer({
            label: "placeholder storage texture",
            size: 4, 
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });

        this.placeholderUniformBuffer = device.createBuffer({
            label: "placeholder uniform",
            size: 4,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });

        this.createLightGridTextureComputeBindGroupLayout = device.createBindGroupLayout({
            label: "lightGrid texture compute bind group layout",
            entries: [
                { // lightGrid texture
                    binding: 0,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "storage" }
                },
                { // time
                    binding: 1,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "uniform" }
                },
                { // cloud texture set
                    binding: 2,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
                { // indices for each bolt
                    binding: 3,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
                { // reveal timing settings for each bolt
                    binding: 4,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
                { // playback clock and shared disappearance settings
                    binding: 5,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "uniform" }
                },
                { // lighting node array
                    binding: 6,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
            ]
        });

        this.createLightGridTextureComputeBindGroup = device.createBindGroup({
            label: "lightGrid texture compute bind group",
            layout: this.createLightGridTextureComputeBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.lightGridTextureStorageBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.timeUniformBuffer }
                },
                {
                    binding: 2,
                    resource: { buffer: this.cloud_precomputation.cloudTextureStorageBuffer }
                },
                {
                    binding: 3,
                    resource: { buffer: this.placeholderStorageBuffer }
                },
                { 
                    binding: 4,
                    resource: { buffer: this.placeholderStorageBuffer }
                },
                {
                    binding: 5,
                    resource: { buffer: this.placeholderUniformBuffer }
                },
                {
                    binding: 6,
                    resource: { buffer: this.placeholderStorageBuffer }
                },
            ]
        });

        this.createLightGridTextureComputePipeline = device.createComputePipeline({
            label: "lightGrid texture compute pipeline",
            layout: device.createPipelineLayout({
                label: "lightGrid texture compute pipeline layout",
                bindGroupLayouts: [ this.createLightGridTextureComputeBindGroupLayout ]
            }),
            compute: {
                module: device.createShaderModule({
                    label: "lightGrid texture compute shader",
                    code: shaders.lightGridComputeSrc
                }),
                entryPoint: "main"
            }
        });

        
    }

    updateLightGridTextureSetUniformNumElements() {
        device.queue.writeBuffer(this.lightGridTextureStorageBuffer, 0, new Uint32Array([LightGrid_Precomputation.totalTextureElements]));
        device.queue.writeBuffer(this.lightGridTextureStorageBuffer, 4, new Uint32Array([LightGrid_Precomputation.textureRowSize]));
        device.queue.writeBuffer(this.lightGridTextureStorageBuffer, 8, new Uint32Array([LightGrid_Precomputation.textureRowSizeY]));
    }

    onFrame(time: number, lightning: SharedLightningBuffers) {
         this.createLightGridTextureComputeBindGroupLayout = device.createBindGroupLayout({
            label: "lightGrid texture compute bind group layout",
            entries: [
                { // lightGrid texture
                    binding: 0,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "storage" }
                },
                { // time
                    binding: 1,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "uniform" }
                },
                { // cloud texture set
                    binding: 2,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
                { // indices for each bolt
                    binding: 3,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
                { // reveal timing settings for each bolt
                    binding: 4,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
                { // reveal timing settings for each bolt
                    binding: 5,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "uniform" }
                },
                { // lighting node array
                    binding: 6,
                    visibility: GPUShaderStage.COMPUTE,
                    buffer: { type: "read-only-storage" }
                },
            ]
        });

        this.createLightGridTextureComputeBindGroup = device.createBindGroup({
            label: "lightGrid texture compute bind group",
            layout: this.createLightGridTextureComputeBindGroupLayout,
            entries: [
                {
                    binding: 0,
                    resource: { buffer: this.lightGridTextureStorageBuffer }
                },
                {
                    binding: 1,
                    resource: { buffer: this.timeUniformBuffer }
                },
                {
                    binding: 2,
                    resource: { buffer: this.cloud_precomputation.cloudTextureStorageBuffer }
                },
                {
                    binding: 3,
                    resource: { buffer: lightning.boltList }
                },
                {
                    binding: 4,
                    resource: { buffer: lightning.timing }
                },
                {
                    binding: 5,
                    resource: { buffer: lightning.playback }
                },
                {
                    binding: 6,
                    resource: { buffer: lightning.positions }
                },
            ]
        });

        const querySetLightCompute = makeQuerySet(device);
        const resolveBufferLightCompute = makeResolveBuffer(device);
        const resultBufferLightCompute = makeResultBuffer(device);

        device.queue.writeBuffer(this.timeUniformBuffer, 0, new Float32Array([time]));

        const encoder = device.createCommandEncoder();

        const computePass = encoder.beginComputePass(
            {timestampWrites: {
                querySet: querySetLightCompute,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1
            }}
        );
        computePass.setPipeline(this.createLightGridTextureComputePipeline);

        computePass.setBindGroup(0, this.createLightGridTextureComputeBindGroup);

        const workgroupCount = Math.ceil(LightGrid_Precomputation.totalTextureElements / shaders.constants.workgroupSize);
        computePass.dispatchWorkgroups(workgroupCount);

        computePass.end();
        resolveTiming(encoder, querySetLightCompute, resolveBufferLightCompute, resultBufferLightCompute);
        device.queue.submit([encoder.finish()]);
        getTimeResult(resultBufferLightCompute).then(gpuTime => {
            this.params.lightComputeTime = convertNanoSecondsToMilliseconds(gpuTime.valueOf());
            if(gpuTime.valueOf() > 0) {
                this.params.lightComputeAvg = getAverageTime(this.params.lightComputeAvg, this.params.lightComputeNumPasses, gpuTime.valueOf());
                this.params.lightComputeNumPasses = this.params.lightComputeNumPasses + 1;
            }
        })
    }
}