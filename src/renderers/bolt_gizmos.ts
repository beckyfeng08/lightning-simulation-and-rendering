import { mat4, vec3, vec4 } from 'wgpu-matrix';
import gizmoVertexShader from '../shaders/bolt_gizmos.vert.wgsl';
import gizmoFragmentShader from '../shaders/bolt_gizmos.frag.wgsl';
import type { Camera } from '../stage/camera';
import type { LightningGeneration } from '../lightning/lightning_generation';
import { SIM_TO_METERS } from '../sound/units';

type Point = LightningGeneration['startPoint'];
type ScreenPoint = { x: number; y: number };

const axes = [
    { key: 'x', index: 0 },
    { key: 'y', index: 1 },
    { key: 'z', index: 2 },
] as const;
const handleLength = 0.7;

interface AxisHandle {
    bolt: LightningGeneration;
    point: Point;
    axis: typeof axes[number];
    start: ScreenPoint;
    end: ScreenPoint;
}

interface AxisDrag {
    pointerId: number;
    handle: AxisHandle;
    origin: Point;
    startDistance: number;
}

export class BoltGizmos {
    private pipeline: GPURenderPipeline;
    private bindGroup: GPUBindGroup;
    private gizmoUniforms: GPUBuffer;
    private events = new AbortController();
    private viewProjection: Float32Array;
    private handles: AxisHandle[] = [];
    private drag?: AxisDrag;

    constructor(private device: GPUDevice, format: GPUTextureFormat, private canvas: HTMLCanvasElement,
        private camera: Camera, private onMove: () => void, private onRelease: (bolt: LightningGeneration, point: Point) => void,
        private bolts: readonly LightningGeneration[], private onSelect: (bolt: LightningGeneration) => void) {
        // The camera uniform starts with the same matrix used to render the bolt.
        this.viewProjection = new Float32Array(camera.uniforms.buffer, 0, 16);
        const vertexModule = device.createShaderModule({ label: 'Bolt gizmos vertex', code: gizmoVertexShader });
        const fragmentModule = device.createShaderModule({ label: 'Bolt gizmos fragment', code: gizmoFragmentShader });
        this.pipeline = device.createRenderPipeline({
            label: 'Bolt gizmos',
            layout: 'auto',
            vertex: { 
                module: vertexModule, 
                entryPoint: 'main' 
            },
            fragment: { 
                module: fragmentModule, 
                entryPoint: 'main', 
                targets: [{ format }] 
            },
            primitive: { topology: 'triangle-list' },
        });
        this.gizmoUniforms = device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.bindGroup = device.createBindGroup({
            layout: this.pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: camera.uniformsBuffer } },
                { binding: 1, resource: { buffer: this.gizmoUniforms } },
            ],
        });

        const options = { signal: this.events.signal };
        canvas.addEventListener('pointerdown', this.startDrag, options);
        canvas.addEventListener('pointermove', this.moveDrag, options);
        canvas.addEventListener('pointerup', this.endDrag, options);
        canvas.addEventListener('pointercancel', this.endDrag, options);
        canvas.addEventListener('lostpointercapture', this.endDrag, options);
    }

    draw(encoder: GPUCommandEncoder, target: GPUTextureView, bolt: LightningGeneration) {
        const rect = this.canvas.getBoundingClientRect();
        this.handles = [];
        if (rect.width === 0 || rect.height === 0) return;

        const segments = bolt.segments ?? [bolt];
        const points = segments.map(segment => segment.startPoint);
        points.push(segments[segments.length - 1].endPoint);
        const uniforms = new Float32Array(24);
        for (const [index, point] of points.entries()) {
            this.addHandles(bolt, point, rect);
            uniforms.set([point.x, point.y, point.z, handleLength], index * 4);
        }
        uniforms.set([this.canvas.width, this.canvas.height], 20);
        this.device.queue.writeBuffer(this.gizmoUniforms, 0, uniforms);
        const pass = encoder.beginRenderPass({
            colorAttachments: [{ view: target, loadOp: 'load', storeOp: 'store' }],
        });
        pass.setPipeline(this.pipeline);
        pass.setBindGroup(0, this.bindGroup);
        pass.draw(points.length * 18); // Three quads at each control point.
        pass.end();
    }

    destroy() {
        const pointerId = this.drag?.pointerId;
        if (pointerId !== undefined && this.canvas.hasPointerCapture(pointerId)) {
            this.canvas.releasePointerCapture(pointerId);
        }
        this.events.abort();
        this.gizmoUniforms.destroy();
    }

    private project(point: Point, rect: DOMRect) {
        const clip = vec4.transformMat4([point.x, point.y, point.z, 1], this.viewProjection);
        if (clip[3] <= 0 || clip[2] < 0) return undefined;
        return { x: (clip[0] / clip[3] + 1) * rect.width * 0.5, y: (1 - clip[1] / clip[3]) * rect.height * 0.5 };
    }

    private addHandles(bolt: LightningGeneration, point: Point, rect: DOMRect) {
        const start = this.project(point, rect);
        if (!start) return;
        for (const axis of axes) {
            const end = this.project({ ...point, [axis.key]: point[axis.key] + handleLength }, rect);
            if (!end || Math.hypot(end.x - start.x, end.y - start.y) < 4) continue;
            this.handles.push({ bolt, point, axis, start, end });
        }
    }

    private axisDistance(event: PointerEvent, origin: Point, axis: number): number | undefined {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return undefined;
        const ndcX = 2 * (event.clientX - rect.left) / rect.width - 1;
        const ndcY = 1 - 2 * (event.clientY - rect.top) / rect.height;
        const far = vec4.transformMat4([ndcX, ndcY, 1, 1], mat4.inverse(this.viewProjection));
        const farPoint = [far[0] / far[3], far[1] / far[3], far[2] / far[3]];
        const ray = vec3.normalize(vec3.sub(farPoint, this.camera.cameraPos));
        const alignment = ray[axis];
        const denominator = 1 - alignment * alignment;
        if (denominator < 0.0001) return undefined;

        // Find the closest point on the world axis to the pointer's view ray.
        const offset = vec3.sub(this.camera.cameraPos, [origin.x, origin.y, origin.z]);
        const rayOffset = vec3.dot(ray, offset);
        const distance = (offset[axis] - alignment * rayOffset) / denominator;
        if (alignment * distance - rayOffset <= 0) return undefined;
        return distance;
    }

    private pickBolt(x: number, y: number, rect: DOMRect) {
        let nearest: LightningGeneration | undefined;
        let bestDistance = 10;
        for (const bolt of this.bolts) {
            const points = bolt.thunderSound?.worldPositions;
            if (!points) continue;

            let previous: ScreenPoint | undefined;
            for (let i = 0; i < points.length; i += 3) {
                const point = this.project({
                    x: points[i] / SIM_TO_METERS,
                    y: points[i + 1] / SIM_TO_METERS,
                    z: points[i + 2] / SIM_TO_METERS,
                }, rect);
                if (previous && point) {
                    const dx = point.x - previous.x;
                    const dy = point.y - previous.y;
                    const lengthSquared = dx * dx + dy * dy;
                    const along = lengthSquared > 0
                        ? ((x - previous.x) * dx + (y - previous.y) * dy) / lengthSquared
                        : 0;
                    const fraction = Math.min(1, Math.max(0, along));
                    const distance = Math.hypot(x - previous.x - dx * fraction, y - previous.y - dy * fraction);
                    if (distance < bestDistance) {
                        nearest = bolt;
                        bestDistance = distance;
                    }
                }
                previous = point;
            }
        }
        return nearest;
    }

    private startDrag = (event: PointerEvent) => {
        if (event.button !== 0 || this.drag || document.pointerLockElement) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        let nearest: AxisHandle | undefined;
        let bestDistance = 8;
        for (const handle of this.handles) {
            const dx = handle.end.x - handle.start.x;
            const dy = handle.end.y - handle.start.y;
            const along = ((x - handle.start.x) * dx + (y - handle.start.y) * dy) / (dx * dx + dy * dy);
            const fraction = Math.min(1, Math.max(0.2, along));
            const distance = Math.hypot(x - handle.start.x - dx * fraction, y - handle.start.y - dy * fraction);
            if (distance < bestDistance) {
                nearest = handle;
                bestDistance = distance;
            }
        }
        if (!nearest) {
            const bolt = this.pickBolt(x, y, rect);
            if (bolt) {
                event.preventDefault();
                this.onSelect(bolt);
            }
            return;
        }

        const origin = { ...nearest.point };
        const startDistance = this.axisDistance(event, origin, nearest.axis.index);
        if (startDistance === undefined) return;
        // Suppress the mouse event that would normally lock the camera pointer.
        event.preventDefault();
        this.canvas.setPointerCapture(event.pointerId);
        this.drag = {
            pointerId: event.pointerId,
            handle: nearest,
            origin,
            startDistance,
        };
    };

    private moveDrag = (event: PointerEvent) => {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const { point, axis } = drag.handle;
        const distance = this.axisDistance(event, drag.origin, axis.index);
        if (distance === undefined || !Number.isFinite(distance)) return;
        point[axis.key] = drag.origin[axis.key] + distance - drag.startDistance;
        this.onMove();
    };

    private endDrag = (event: PointerEvent) => {
        const drag = this.drag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        this.drag = undefined;

        const { bolt, point, axis } = drag.handle;
        const originalValue = drag.origin[axis.key];
        if (point[axis.key] === originalValue) return;
        if (event.type === 'pointerup') {
            this.onRelease(bolt, point);
        } else {
            point[axis.key] = originalValue;
            this.onMove();
        }
    };
}
