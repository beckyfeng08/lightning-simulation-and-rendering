import { Land_Precomputation } from "../stage/land_precomputation";
import {FDTD} from "./fdtd"
import {FDTD_2D} from "./fdtd_2d"

import { Vec3, vec3, Vec2, vec2, Mat3Arg, mat3 } from "wgpu-matrix";
import { ThunderSound } from "./sound";


const FLT_ERR = 1e-3;
export class ThunderSoundSolver2D
{
    // wrapper for the fdtd 2d solver, that creates the grid based on the camera position and the position of the thunder
    fdtd: FDTD_2D;

    mCamPos: Vec3;
    mLand: Land_Precomputation;

    dt : number;
    // mThunder!: ThunderSound;

    private world2gridmat!: Mat3Arg; // maps a point in world space in meters to cellx and celly positions. third point is how far point sits from slice plane. Defined in define_2D_slice
    private gridoriginworld!: Vec3; // world position of bottom left corner cell (0,0)

    // terrain height map lookup (the land texture is a square array centered on the world origin)
    private readonly landCellSize: number = 0.1;  // meters per texel, this is arbitrarily set currently TODO: set based on land buffer size
    private landRowLength: number;

    // extra room in the slice, in meters
    private readonly groundDepth: number = 1; // solid ground kept below the lowest terrain point / mic / source
    private readonly headroom: number = 1; // air kept above the highest terrain point / mic / source


    // TODO: change thunder to a thundersound object at some point
    constructor(camW: Vec3, thunder: Vec3, land: Land_Precomputation, cellSize: number = 0.1, numiters: number = 1024)
    {
        this.mLand = land;
        this.mCamPos = camW;
        this.landRowLength = Math.floor(Math.sqrt(land.landTextureArray.length)); 
        // this.mThunder = thunder; // eventually when thunder becomes thundersound object

        const padding: number = 8;
        // determine dimx and dim y

        // const dims = define_2D_slice(camW, thunder.bbox, cellWidth);
        const dims = this.define_2D_slice(camW, thunder, cellSize, padding);

        this.fdtd = new FDTD_2D(dims[0], dims[1], cellSize, 0.00204, numiters, padding);
        console.log("dims", dims[0], dims[1]);

        this.dt = this.fdtd.dtime;
    
        this.set_solid(dims, padding); // also writes into fdtd

        const m = this.world_to_grid(camW);
        const source = this.world_to_grid(thunder);

        console.log("micpos in grid", m[0], m[1]);
        console.log("sourcepos in grid", source[0], source[1]);

    
        this.fdtd.set_mic_at(m[0] + FLT_ERR, m[1] + FLT_ERR);

        // TODO: when thundersound object is here, then inject sound at accroding to thundersound's data. Right now is hardcoded
        this.fdtd.inject_sound_at(new Int32Array([Math.floor(source[0] + FLT_ERR), Math.floor(source[1] + FLT_ERR)]), new Float32Array([1000.0]), new Int32Array([1]));


        // TODO: determine dynamic number of iterations based on how far thunder is and speed of sound
        // const dist = vec3.dist(camW, thunder);
        // const secondsToListen = Math.ceil(FDTD.c * dist);
        // numiters = Math.max(numiters, Math.ceil(secondsToListen / this.fdtd.dtime * 1.5)); // give it a bit to dissipate

    }

    // height of the terrain at world position (wx, wz), or -Infinity outside the height map
    private terrain_height(wx: number, wz: number): number {
        const halfRow = Math.floor(this.landRowLength * 0.5);

        const landX = Math.floor(wx / this.landCellSize) + halfRow;
        const landZ = Math.floor(wz / this.landCellSize) + halfRow;

        if (landX < 0 || landX >= this.landRowLength || landZ < 0 || landZ >= this.landRowLength) { return -Infinity; }
        return this.mLand.landTextureArray[landZ * this.landRowLength + landX];
    }

    // Takes the cross section defined by define_2D_slice, makes a buffer for solids, then calls populate_solid_buffer in FDTD_2D.ts
    private set_solid(dims: Vec2, padding: number): void {

        // grid -> world is the inverse of world2gridmat. A world position is linear in the cell index, so get the world
        // position of the center of cell (0, 0) and the world step per cell in x and y once, then walk the grid with plain arithmetic.
        const grid2worldmat = mat3.inverse(this.world2gridmat);
        const firstCell = vec3.add(this.gridoriginworld, vec3.transformMat3(vec3.create(0.5, 0.5, 0.0), grid2worldmat));
        const stepX = vec3.transformMat3(vec3.create(1.0, 0.0, 0.0), grid2worldmat);  // world step for +1 cell in x
        const stepY = vec3.transformMat3(vec3.create(0.0, 1.0, 0.0), grid2worldmat);  // world step for +1 cell in y

        // fill solids
        var mask = new Float32Array(dims[0] * dims[1]);

        var oneCounter = 0;
        for(var y = 0; y < dims[1]; y++) {
            for(var x = 0; x < dims[0]; x++) {
                const currIndex = y * dims[0] + x;

                // set padding rows and cols to 0
                if(y < padding || dims[1] - y <= padding ||
                x < padding || dims[0] - x <= padding ) {
                    mask[currIndex] = 0.0;
                }
                else {
                    // world position of the center of this cell
                    const wx = firstCell[0] + x * stepX[0] + y * stepY[0];
                    const wy = firstCell[1] + x * stepX[1] + y * stepY[1];
                    const wz = firstCell[2] + x * stepX[2] + y * stepY[2];

                    // solid if this cell is at or below the terrain surface
                    if (this.terrain_height(wx, wz) >= wy) {
                        mask[currIndex] = 1.0;
                        oneCounter++
                    }
                    else {
                        mask[currIndex] = 0.0;
                    }
                }
            }
        }
        console.log("solid cells:", oneCounter, "/", mask.length);

        // populate on fdtd_2d side
        const Y = FDTD.admittanceFromR(this.mLand.reflection);
        this.fdtd.populate_solid_buffer(mask, Y);
    }

    private define_2D_slice(micPos3D: Vec3, sourcePos3D: Vec3, cellWidth: number, padding: number): Vec2 {

        // TODO: change sourcePos3D to thunder's bounding box to account for height and length

        const mic_to_source = vec3.create(sourcePos3D[0] - micPos3D[0], 0.0, sourcePos3D[2] - micPos3D[2]);
        const distXZ = vec3.length(mic_to_source);  // horizontal distance, this is how far apart the mic and source are along grid x

        let hdir = vec3.normalize(mic_to_source);

        if (distXZ < 1e-6) { hdir = vec3.create(1.0, 0.0, 0.0); }
        const up = vec3.create(0.0, 1.0, 0.0);
        const side = vec3.cross(hdir, up);

        const s = 1.0 / cellWidth;

        this.world2gridmat = mat3.create(
            hdir[0] * s, up[0] * s, side[0] * s,
            hdir[1] * s, up[1] * s, side[1] * s,
            hdir[2] * s, up[2] * s, side[2] * s
        );

        // horizontal: the mic sits `margin` cells in from the left edge and the source `margin` cells in from the right edge,
        // so both are well clear of the PML border
        const margin = padding * 2;
        const dimx = Math.ceil(distXZ / cellWidth) + margin * 2; // mic and source will sit 16 cells from border if pml padding = 8

        // vertical: sample the terrain along the slice between the mic and the source to find how tall the slice must be
        let terrainMin = Infinity;
        let terrainMax = -Infinity;
        const samples = Math.max(2, Math.ceil(distXZ / this.landCellSize));
        for (let i = 0; i <= samples; i++) {
            const t = (i / samples) * distXZ;
            const h = this.terrain_height(micPos3D[0] + hdir[0] * t, micPos3D[2] + hdir[2] * t);
            if (h > -Infinity) {
                terrainMin = Math.min(terrainMin, h);
                terrainMax = Math.max(terrainMax, h);
            }
        }
        if (terrainMin === Infinity) {  // slice is outside the height map, so there is no terrain to fit
            terrainMin = Math.min(micPos3D[1], sourcePos3D[1]);
            terrainMax = terrainMin;
        }

        // world heights of the bottom and top of the grid, including the PML rows
        const yBottom = Math.min(terrainMin, micPos3D[1], sourcePos3D[1]) - this.groundDepth - padding * cellWidth;
        const yTop    = Math.max(terrainMax, micPos3D[1], sourcePos3D[1]) + this.headroom + padding * cellWidth;
        const dimy = Math.ceil((yTop - yBottom) / cellWidth);

        // world position of the bottom left corner of cell (0, 0)
        this.gridoriginworld = vec3.create(
            micPos3D[0] - hdir[0] * margin * cellWidth,  // `margin` cells behind the mic along the slice
            yBottom,
            micPos3D[2] - hdir[2] * margin * cellWidth);

        const dims = vec2.create(dimx, dimy);

        // check the mic and source cells, and whether the matrix did what we expect
        const micCell = this.world_to_grid(micPos3D);
        const srcCell = this.world_to_grid(sourcePos3D);
        console.log("2D slice:", dimx, "x", dimy, "cells | mic cell", micCell[0], micCell[1], "| source cell", srcCell[0], srcCell[1]);
        if (Math.abs((srcCell[0] - micCell[0]) - distXZ / cellWidth) > 1e-2 || Math.abs(srcCell[2]) > 1e-2) {
            console.warn("define_2D_slice: world2gridmat looks wrong (transposed?), mic/source are not where expected");
        }

        return dims;
    }

    // worldpos to (cell x, cell y, offset)
    public world_to_grid(worldPos: Vec3): Vec3 {
        return vec3.transformMat3(vec3.subtract(worldPos, this.gridoriginworld), this.world2gridmat);
    }

    async simulate(): Promise<Float32Array> {
        // call fdtd to simulate
    return await this.fdtd.start_simulation();
   }

}