import './style.css'
import { Pane } from 'tweakpane';
import { initWebGPU, Renderer, createPane, device } from './renderer';
import { initWebAudio } from './sound/sound';
import { allRenderer } from './renderers/alltogether_renderer'; // TODO: add more renderers as we see git
import { cloudRenderer } from './renderers/cloud_renderer'; 
import { lightningRenderer } from './renderers/lightning_renderer';
import { soundRenderer } from './renderers/sound_renderer'; 
import { sound2Renderer } from './renderers/thundersound_renderer'; 

import { Camera } from './stage/camera';
import { Cloud_Precomputation } from './stage/cloud_precomputation';
import { Land_Precomputation } from './stage/land_precomputation';
import { LightGrid_Precomputation } from './stage/lightGrid_precomputation';
import { addLightningBolt, LightningGeneration, LightningSceneBuffers } from './lightning/lightning_generation';
import { Stage } from './stage/stage';


await initWebGPU(); // in renderer.ts
await initWebAudio(); // sound fx, gpu based sound

const camera = new Camera();
const cloud_precomputation = new Cloud_Precomputation(camera);
const land = new Land_Precomputation(camera);
const lightning = new LightningGeneration();
const lightGrid_precomputation = new LightGrid_Precomputation(camera, cloud_precomputation);
//where we will store the buffers for position, animation, and indexing
const lightningSceneBuffers = new LightningSceneBuffers(device);
const stage = new Stage(camera, cloud_precomputation, lightGrid_precomputation, lightning, land, lightningSceneBuffers);
const secondBolt = addLightningBolt(stage, lightning);
secondBolt.startPoint.z = -4;
secondBolt.endPoint.z = -6;
secondBolt.startPoint.y = 0;
secondBolt.endPoint.y = -10;
secondBolt.reveal.appearAt = 1;
secondBolt.regenerate(secondBolt.params);
const thirdBolt = addLightningBolt(stage, secondBolt);
thirdBolt.startPoint.z = 4;
thirdBolt.endPoint.z = 7;
thirdBolt.endPoint.y = -17;
thirdBolt.reveal.appearAt = 2;
thirdBolt.regenerate(thirdBolt.params);

var renderer: Renderer | undefined;
const cloudSettings = { cloudDensity: 0.7, bloomStrength: 2 };

const renderModes = {
    all: 'all',
    Animation: 'animation',
    Editing: 'editing',
    'Lightning Only': 'lightning-only',
    sound: 'sound',
    sound2: 'sound2',
};

function setRenderer(mode: string, startPlayback = false) {
    renderer?.stop();

    switch (mode) {
        // temporary for now. 2nd param is there because the editing and animation buttons are in cloud_renderers ui. will take that out today
        case renderModes.Editing:
            renderer = new cloudRenderer(stage, () => {
                stage.lightningPlaybackTime = 0;
                setRenderer(renderModes.Animation, true);
            }, { mode: 'editing' }, cloudSettings);
            break;
        case renderModes.Animation:
            renderer = new cloudRenderer(stage, () => {
                stage.lightningPlaybackTime = 0;
                setRenderer(renderModes.Editing);
            }, { mode: 'animation', waitForBolts: startPlayback }, cloudSettings);
            break;
        case renderModes['Lightning Only']:
            stage.lightningPlaybackTime = 0;
            renderer = new lightningRenderer(stage);
            break;
        case renderModes.sound:
            renderer = new soundRenderer(stage);
            break;
        case renderModes.sound2:
            renderer = new sound2Renderer(stage);
            break;
        case renderModes.all:
            renderer = new allRenderer(stage);
    }
    //keeps the renderer drop down in sync, will change this later once i rework the UI. shouldn't effect the meat for ur code
    renderParams.mode = mode;
    rendererModeInput.refresh();
}

// Tweakpane: easily adding tweak control for parameters.
const PARAMS = {
    mode: renderModes.Animation,
    level: 0,
    name: 'Test',
    active: true,
    };

    const pane = new Pane({
    title: 'Debug',
    expanded: false,
    });

// Tweakpane: easily adding tweak control for parameters.

// see alltogether_renderer for what to do to add your own ui controls
const renderParams = {mode: renderModes.Editing};
const selectorPane = createPane('Renderer');
const rendererModeInput = selectorPane.addInput(renderParams, 'mode', {options: renderModes});
rendererModeInput.on('change', (ev) => setRenderer(ev.value));

setRenderer(renderParams.mode);
