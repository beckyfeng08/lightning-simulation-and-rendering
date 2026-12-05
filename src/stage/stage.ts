import { Camera } from "./camera";
import { Cloud_Precomputation } from './cloud_precomputation';
import { Land_Precomputation } from './land_precomputation';
import { LightGrid_Precomputation } from './lightGrid_precomputation';
import type { LightningGeneration, LightningSceneBuffers } from '../lightning/lightning_generation';

export class Stage {
    //TODO: add clouds lightning and sound here eventualy
    camera: Camera;
    cloud_precomputation: Cloud_Precomputation;
    lightGrid_precomputation: LightGrid_Precomputation;
    land: Land_Precomputation;

    // now have a list of lightning bolts instead of just one
    readonly lightningBolts: LightningGeneration[];
    readonly thunderRecordings = new Map<LightningGeneration, AudioBuffer>();

    // for animating lightning
    readonly lightningTiming = { revealDuration: 2, disappearAfter: 2, stayVisible: false };
    lightningPlaybackTime = 0;
    isLightningVisible(revealTime: number) {
        const { revealDuration, disappearAfter, stayVisible } = this.lightningTiming;
        return revealTime >= 0 &&
            (stayVisible || revealTime < revealDuration + disappearAfter);
    }

    constructor(camera: Camera, cloud_precomputation: Cloud_Precomputation, lightGrid_precomputation: LightGrid_Precomputation, lightning: LightningGeneration, land: Land_Precomputation, readonly lightningSceneBuffers: LightningSceneBuffers) {
        this.camera = camera;
        this.cloud_precomputation = cloud_precomputation;
        this.lightGrid_precomputation = lightGrid_precomputation;
        this.land = land;
        this.lightningBolts = [lightning];
    }
}
