import './style.css'
import { initWebGPU, Renderer, createPane, device } from './renderer';
import { initWebAudio, resumeAudio } from './sound/sound';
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
const cloudSettings = { cloudDensity: 0.7, cloudSeed: 0, bloomStrength: 2 };

const renderModes = {
    all: 'all',
    Editing: 'editing',
    'Lightning Only': 'lightning-only',
    Sound: 'Sound Only',
};

function setRenderer(mode: string) {
    renderer?.stop();
    animate.hidden = mode !== renderModes.Editing;
    animateWithoutSound.hidden = animate.hidden;

    switch (mode) {
        case renderModes.Editing:
            renderer = new cloudRenderer(stage, 'editing', cloudSettings);
            break;
        case renderModes['Lightning Only']:
            stage.lightningPlaybackTime = 0;
            renderer = new lightningRenderer(stage);
            break;
        // case renderModes.sound:
        //     renderer = new soundRenderer(stage);
        //     break;
        case renderModes.Sound:
            renderer = new sound2Renderer(stage);
            break;
        case renderModes.all:
            renderer = new allRenderer(stage);
    }
    //keeps the renderer drop down in sync, will change this later once i rework the UI. shouldn't effect the meat for ur code
    renderParams.mode = mode;
    rendererModeInput.refresh();
}

// see alltogether_renderer for what to do to add your own ui controls
const renderParams = {mode: renderModes.Editing};
const selectorPane = createPane('Renderer');
const rendererModeInput = selectorPane.addInput(renderParams, 'mode', {options: renderModes});
rendererModeInput.on('change', (ev) => setRenderer(ev.value));

const editor = document.querySelector<HTMLElement>('#editor')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const loadingStatus = document.querySelector<HTMLElement>('#loading-status')!;
const loadingProgress = document.querySelector<HTMLProgressElement>('#loading-progress')!;
const playback = document.querySelector<HTMLElement>('#playback')!;
const animate = document.querySelector<HTMLButtonElement>('#animate')!;
const animateWithoutSound = document.querySelector<HTMLButtonElement>('#animate-without-sound')!;
const replay = document.querySelector<HTMLButtonElement>('#replay')!;
const back = document.querySelector<HTMLButtonElement>('#back-to-editor')!;
const errorMessage = document.querySelector<HTMLElement>('#editor-error')!;

function showEditor() {
    loading.hidden = true;
    playback.hidden = true;
    editor.hidden = false;
    selectorPane.hidden = false;
    setRenderer(renderModes.Editing);
    animate.focus();
}

async function startAnimation(withSound: boolean) {
    errorMessage.textContent = '';
    editor.hidden = true;
    selectorPane.hidden = true;
    renderer?.stop();
    renderer = undefined;

    if (withSound) {
        void resumeAudio().catch(error => console.error('Could not enable thunder audio', error));
        let strikeCount = 0;
        for (const bolt of stage.lightningBolts) {
            if (!bolt.segments || bolt.segments[0] === bolt) {
                strikeCount++;
            }
        }
        loadingStatus.textContent = 'Preparing terrain…';
        loadingProgress.max = 1 + stage.lightningBolts.length + strikeCount;
        loadingProgress.value = 0;
        loading.hidden = false;
        loading.focus();

        // Give the loading screen a paint before preparing the scene.
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }
    try {
        for (const bolt of stage.lightningBolts) {
            bolt.regenerate(bolt.params);
        }
        const mode = withSound ? 'animation' : 'animation-silent';
        const animation = new cloudRenderer(stage, mode, cloudSettings, withSound ? (completed, status) => {
            loadingProgress.value = completed;
            loadingStatus.textContent = status;
        } : undefined);
        renderer = animation;
        await animation.ready;
        if (withSound) loadingProgress.value = loadingProgress.max;
        animation.replay();
        playback.hidden = false;
        loading.hidden = true;
        replay.focus();
    } catch (error) {
        showEditor();
        errorMessage.textContent = error instanceof Error ? error.message : 'Could not prepare animation.';
    }
}

animate.addEventListener('click', () => void startAnimation(true));
animateWithoutSound.addEventListener('click', () => void startAnimation(false));

replay.addEventListener('click', () => {
    if (renderer instanceof cloudRenderer) renderer.replay();
});
back.addEventListener('click', showEditor);
showEditor();
