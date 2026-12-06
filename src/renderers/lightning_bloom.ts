import bloomShader from '../shaders/lightning_bloom.wgsl';

export class LightningBloom {
    private readonly composite: GPURenderPipeline;
    private readonly sampler: GPUSampler;
    private readonly settings: GPUBuffer;
    private source?: {
        texture: GPUTexture;
        view: GPUTextureView;
        bindGroup: GPUBindGroup;
    };

    constructor(private readonly device: GPUDevice, canvasFormat: GPUTextureFormat, private readonly additive = false) {
        const module = device.createShaderModule({ label: 'Lightning bloom', code: bloomShader });
        const blend: GPUBlendState | undefined = additive ? {
            color: { srcFactor: 'one', dstFactor: 'one' },
            alpha: { srcFactor: 'zero', dstFactor: 'one' },
        } : undefined;
        this.composite = device.createRenderPipeline({
            label: 'Lightning bloom composite',
            layout: 'auto',
            vertex: { module, entryPoint: 'fullscreen' },
            fragment: { module, entryPoint: additive ? 'addHalo' : 'composite', targets: [{ format: canvasFormat, blend }] },
        });
        this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
        this.settings = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    }

    getBoltTarget(width: number, height: number) {
        if (this.source && this.source.texture.width === width && this.source.texture.height === height) {
            return this.source.view;
        }

        this.source?.texture.destroy();
        const texture = this.device.createTexture({
            label: 'Sharp lightning',
            size: [width, height],
            format: "rgba16float",
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        });
        const view = texture.createView();
        const bindGroup = this.device.createBindGroup({
            layout: this.composite.getBindGroupLayout(0),
            entries: [
                { 
                    binding: 0, resource: this.sampler 
                },
                { 
                    binding: 1, 
                    resource: view 
                },
                { 
                    binding: 2, 
                    resource: { buffer: this.settings } 
                },
            ],
        });
        this.source = { texture, view, bindGroup };
        return view;
    }

    render(encoder: GPUCommandEncoder, canvasTarget: GPUTextureView, strength: number, querySet : GPUQuerySet = null) {
        if (this.additive && strength <= 0) return;
        const source = this.source;
        if (!source) throw new Error('Prepare the lightning target before rendering bloom');

        this.device.queue.writeBuffer(this.settings, 0, new Float32Array([strength, 0, 0, 0]));
        const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: canvasTarget, loadOp: this.additive ? 'load' : 'clear', storeOp: 'store' }],
            ...(querySet !== null && {timestampWrites: {
                querySet: querySet,
                beginningOfPassWriteIndex: 2,
                endOfPassWriteIndex: 3 }})
        });
        pass.setPipeline(this.composite);
        pass.setBindGroup(0, source.bindGroup);
        pass.draw(3);
        pass.end();
    }

    destroy() {
        this.source?.texture.destroy();
        this.settings.destroy();
    }
}
