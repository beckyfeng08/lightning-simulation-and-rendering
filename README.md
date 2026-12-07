# Lightning Simulation and Rendering
#### Dec 2026

TODO: link to simulation

TODO: put a gif or video the application

## Authors:
- Rebecca Feng | [LinkedIn](https://www.linkedin.com/in/beckyfeng0803/) | [Website](https://beckyfeng08.github.io) | [Github](https://github.com/beckyfeng08)
- Rose Kelly | LinkedIn | Website | Github
- Thomas Lee | LinkedIn | Website | Github

### Tested on
- Google Chrome Version 155.0.8059.80 (Official Build) (arm64) on Apple M4 Max
## Contents
1. [Overview](#1-overview)
2. [How to Build and Run](#2-how-to-build-and-run)
   - 2.1 [Requirements](#21-requirements)
   - 2.2 [How to run](#22-how-to-run)
   - 2.3 [How to use](#23-how-to-use)
3. [Implementation details](#3-implementation-details)
   - 3.1 [Lightning](#31-lightning)
   - 3.2 [Clouds](#22-clouds)
   - 3.3 [Sound](#23-sound)
4. [Performance details](#4-performance-details)
   - 4.1 [Lightning](#41-lightning)
   - 4.2 [Clouds](#32-clouds)
   - 4.3 [Sound](#33-sound)
5. [References](#5-references)

## 1. Overview
TODO: put a description of our project here.

## 2. How to build and run

### 2.1 Requirements
This application is tested on the following GPU device limits. We expect your computer's GPU to have similar, if not better limits, to run this web app properly:
| Limit                          | default WebGPU | Minimum required
|--------------------------------|--------------|--------|
| Storage binding size           | 128 MiB      | 2048 MiB |
| Max buffer size                | 256 MiB     | 2048 MiB |
| Max storage buffers per stage  | 8        | 10 |
| Workgroup storage              | 16 KiB      | 32 KiB|
| Max invocations per workgroup  | 256      |  1024 |
| Max workgroup size (x y z)     | 256 256 64 |  256 256 64 |

You can check whether or not your computer's GPU meet these requirements by running the application, opening up the console, and reading off these values:
![specs](/images/README/specs.png)


### 2.2 How to run

```sh
git clone https://github.com/rosekelly6400/lightning-simulation-and-rendering.git
```
```sh
cd lightning-simulation-and-rendering
```
```sh
npm install
```
```sh
npm run dev
```
Copy and paste the local host link onto Google Chrome or a WebGPU compatible browser. Make sure that Graphics Acceleration is turned on in your browser's settings

### 2.3 How to use

The app opens in the scene editor. On the right hand side you can access various parameters to change the lighting and clouds. In the viewport you can also click near a bolt's main channel to select it, then drag a colored axis handle to move its start or end point along that world axis.

You can either choose **Animate** to play the scene with the sound or **Animate without sound** to visualize how the animation will look. Use **Replay** to restart playback.

[
https://github.com/user-attachments/assets/1569b49e-00cf-48b4-8289-3a6e3f73c032
 the scene editor tutorial]

## 3. Implementation details

### 3.1 Lightning

#### Lightning bolt generation and storage

We generate bolts with a GPU implementation of space colonization by Reis and Fernandes. Each bolt starts with a pair of endpoints and a seeded cloud of attractor points sampled in a cylinder around the line between them. A WebGPU compute shader grows the main channel from its start point, one node at a time. At each step, it deactivates attractors within the deletion radius and averages the directions toward the remaining attractors within the influence radius. It then blends that direction with a direction toward the endpoint. When no usable attractor direction remains, the tip takes an angled step toward the endpoint. Growth stops once the tip is close enough to the endpoint or the channel runs out of node capacity. Secondary channels grow from the main channel, and tertiary channels grow from secondary channels.

We store the nodes in a flat GPU buffer. Each node holds its 3D position, parent index, channel index, depth, and a reference to where its branch attaches to the main channel. Channel records track the endpoints and the ranges of nodes and attractors. The vertex shader draws directly from the compute output by pairing each node with its parent. We also export the main channel as an ordered list of points for cloud illumination and thunder. The editor uses a CPU copy of those points for selection and splitting.

![Diagram](images/diagramforlightninggen.png)

The diagram shows how attractor points guide new branches and how the algorithm removes nearby attractors before the next growth step.

#### Splitting the bolt path

To give the editor more control over the path of a lightning bolt, we wanted a feature where the user could select a lighting bolt and split it up into smaller lighting bolts and the start and end points now act as contorl points to change the shape of the lighting bolt. To segment our main bolt, we measure the distance along its sampled primary channel and place three new endpoints at 25%, 50%, and 75% of that distance. We interpolate between adjacent samples at each split and regenerate four connected sections.

![Splitting a lightning bolt into four connected sections in the editor](images/splittingexample.gif)

During playback, each section takes a share of the reveal time proportional to the distance between its endpoints. A branch begins to appear when the main channel reaches its attachment point and finishes revealing by the end of its section. Once the full strike (a main lightning bolt that has been divided into smaller lighting bolts) is visible, all four sections fade together.

We join the main channel points into a single path for cloud illumination, keeping one copy of each shared endpoint. The thunder solver uses the same path with each sample’s pressure and emission time to produce one recording for the full strike.

#### Camera-facing bolt geometry

We wanted the main channel to appear thicker than its branches, so we switched from a line list with two vertices per segment to a triangle list with six. The vertex shader projects both endpoints and offsets them along the perpendicular to the segment in screen space. The resulting camera facing quad has a consistent pixel width. We use channel index 0 to give the main channel a width of four pixels and draw the branches at one pixel.

| Lines | Camera-facing quads | Quads with bloom |
| --- | --- | --- |
| <img src="images/NoThickness.png" alt="Lightning drawn with thin lines" width="230"> | <img src="images/thickness.png" alt="Lightning with a thicker main channel and thin branches" width="230"> | <img src="images/bloom.png" alt="Lightning with a glow around the main channel and branches" width="230"> |

#### Bloom and fading

<video controls src="20261207-0247-26.0048101.mp4" title="Title"></video>To make the strike glow, the volumetric pass writes the visible bolt contribution to a separate texture after accounting for terrain occlusion and cloud density. A fullscreen fragment shader applies a weighted blur to that texture and adds the halo back to the scene.

After the reveal, the bolt's brightness falls linearly over the configured fade duration. This dims the bloom and reduces the light the bolt contributes to the clouds. The scene composite also uses brightness as the blend weight for the visible bolt, so the terrain and clouds behind it become visible again as it fades.

| Fade off | Fade on |
| --- | --- |
| <img src="images/nofade.gif" alt="Lightning strike playback with fading disabled" width="260"> | <img src="images/fade.gif" alt="Lightning strike playback with fading enabled" width="260"> |

#### Bolt selection and gizmos

We draw a gizmo at each endpoint of the selected bolt. The gizmo vertex shader expands the projected world-axis handles into screen-space quads, just as it does for the bolt geometry. A fragment shader colors the axes, and we draw the gizmos after bloom so the handles stay visible over the scene. When a click misses the handles, we project the bolts’ main-channel segments into screen space and select the closest one within 10 pixels.

![Selecting a lightning bolt and moving an endpoint with its 3D gizmo](images/boltandgizmo.gif)

### 3.2 Clouds

### 3.3 Sound

#### FDTD

#### Thunder Pressure Profile

#### Post-processing

## 4. Performance details

### 4.1 Lightning

#### Bolt thickness and bloom

We wanted to see how much thicker bolts and bloom changed the cost of rendering the whole scene. We tested all four combinations with three bolts at 2560 by 1468 over the same 240 animation frames. For each frame, we added up the GPU pass timings in the capture and averaged those totals over the run. We used lines with bloom off as the baseline and set bloom strength to 2 for the runs with bloom on.

| Bolt geometry | Bloom | Mean measured GPU time per frame (ms) | Change from baseline (ms) |
| --- | --- | ---: | ---: |
| Lines | Off | 104.55 | 0.00 |
| Quads | Off | 104.67 | +0.12 |
| Lines | On | 105.27 | +0.72 |
| Quads | On | 105.35 | +0.80 |

As we expected, both changes increased the measured GPU time in the rerun. Switching from lines to quads tripled the vertex count per segment and raised the total by 0.12 ms with bloom off. With both effects enabled, the total was 0.80 ms above the baseline.

What surprised us was how much more time went into the glow than into drawing the bolt. The bloom pass averaged 0.79 ms, while the bolt draw was around 0.05 ms. We theorize that this happened because the bolt covers only a small part of the image, but the bloom shader applies a 10 x 10 blur across the entire frame, taking 100 weighted texture samples per pixel even far from the bolt.

#### Cloud summary and playback

The **Lightning Encode Cloud Summary** pass copies each generated bolt’s main channel points into a shared GPU buffer. It records where the points start, how many there are, and when the bolt reveals so the cloud renderer can light the clouds as the strike grows. The thunder solver uses the same main channel path with its own pressure and timing data. We expected this setup to cost more with additional bolts, but it stayed under a millisecond in all three profiles. It took 0.26 ms in the one and two bolt runs and 0.60 ms in the three bolt run.

#### Bolt generation pipeline comparison

We wanted to see whether starting branches earlier would speed up bolt generation. In our **level-by-level** pipeline, we finish the primary channels first. Once that geometry is ready, we grow all the secondary branches and then use those to grow the tertiary branches.

For the **indirect dispatch** prototype, we grew the primary channels in batches and checked after each batch for places where secondary branches could start. We initialized those branches and used an indirect dispatch to give each one its own workgroup. Once the secondary branches had grown enough, we ran the same check for tertiary branches. That let us start growing new branches while the primary and secondary channels were still active.

| Generation approach | Total generation time |
| --- | ---: |
| Level by level | 35.155 ms |
| Indirect dispatch | 35.603 ms |

Level-by-level generation finished 0.448 ms sooner in this comparison, so we kept it for the final implementation. We measured total generation time, which leaves the individual cost of the prototype’s eligibility checks and indirect dispatches open.

#### Editing and animation performance

When editing with no animation, we wanted the preview to be responsive, so our editing mode shows each lighting bolt fully revealed and skips thunder preparation. We keep the same cloud density field so we can still see where clouds obscure the bolt, however we simplify the shading of the clouds by having a fixed color, which lets us skip the light grid computation and full scattering calculations while editing.

We captured 240 frames per run at 2560 x 1468 with thickness and bloom enabled in both modes to visualize the performance increases.

| Bolts | Animation cloud render avg. | Editing cloud render avg. | Reduction in editing mode |
| ---: | ---: | ---: | ---: |
| 1 | 55.47 ms | 31.15 ms | 24.32 ms (44%) |
| 2 | 76.45 ms | 31.13 ms | 45.32 ms (59%) |
| 3 | 90.84 ms | 31.09 ms | 59.75 ms (66%) |

### 4.2 Clouds

### 4.3 Sound

## 5. References

### Lightning

- Nuno Reis and António Ramires Fernandes. 2022. [Using a Space Colonization Algorithm for Lightning Simulation](https://www.researchgate.net/publication/366487453_Using_a_Space_Colonization_Algorithm_for_Lightning_Simulation). International Conference on Graphics and Interaction.
- Greg James and John O'Rorke. [Real-Time Glow](https://developer.nvidia.com/gpugems/gpugems/part-iv-image-processing/chapter-21-real-time-glow). GPU Gems, Chapter 21.

### Sound
- [Kangrui Xue, Jui-Hsien Wang, Timothy R. Langlois, Doug L. James. WaveBlender: Practical Sound-Source Animation in Blended Domains. SIGGRAPH Asia 2024 Conference Papers.](https://graphics.stanford.edu/papers/waveblender/)
- Vladimir A. Rakov, and Martin A. Uman. Lightning : Physics and Effects. Cambridge University Press, 2003. EBSCOhost, research.ebsco.com/plink/0a8fff26-7972-3343-8481-2de5277a80c6.
- Abegunawardana, Sidath & Bodhika, J.A.P. & Nanayakkara, Sankha & Sonnadara, Upul & Fernando, Mahendra & Cooray, Vernon. (2016). Frequency Analysis of Thunder Features. 

### WebGPU
- [Vite](https://github.com/vitejs/vite)
  - Frontend tooling to make development and deployment easier.
  - Modified on top of the [vanilla-ts](https://vitejs.dev/guide/#trying-vite-online) setup.
  - Use [vite-raw-plugin](https://www.npmjs.com/package/vite-raw-plugin) to import spearate WGSL shader files.
- [Typescript](https://www.typescriptlang.org/docs/)
  - Compared to Javascript, the typings can help avoid a lot of common bugs. `tsc` is integrated in Vite so no more overhead for using typescript.
  - [@webgpu/types](https://www.npmjs.com/package/@webgpu/types): types for WebGPU API.
- [wgpu-matrix](https://github.com/greggman/wgpu-matrix): 3D math library for WebGPU.
- [tweakpane](https://cocopon.github.io/tweakpane/) the new dat.GUI thing.
  - [@tweakpane/core](https://www.npmjs.com/package/@tweakpane/core) for typescript support.


```typescript
import triangleVertWGSL from './shaders/triangle.vert.wgsl';
```
