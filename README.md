# Lightning Simulation and Rendering
#### Dec 2026

[Link to Live Demo](https://rosekelly6400.github.io/lightning-simulation-and-rendering/)

TODO: put a gif or video the application

## Authors:
- Rebecca Feng | [LinkedIn](https://www.linkedin.com/in/beckyfeng0803/) | [Website](https://beckyfeng08.github.io) | [Github](https://github.com/beckyfeng08)
- Rose Kelly | [LinkedIn](https://www.linkedin.com/in/rose-kelly-b480b01a8/) | [Github](https://github.com/rosekelly6400)
- Thomas Lee | [LinkedIn](https://www.linkedin.com/in/thomas-lee-6353b5253/) | [Website](https://thomaslee03-github-io.vercel.app/) | [Github](https://github.com/Tomlee03bu)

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
   - 3.4 [Other](#34-other)
4. [Performance details](#4-performance-details)
   - 4.1 [Lightning](#41-lightning)
   - 4.2 [Clouds](#42-clouds)
   - 4.3 [Sound](#43-sound)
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

[https://github.com/user-attachments/assets/1569b49e-00cf-48b4-8289-3a6e3f73c032](https://github.com/user-attachments/assets/6f9eb7fd-ca82-4647-98af-386b7b1a21da)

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

#### Single Scattering Cloud Rendering

<img src="images/SingleScatteringDiagram.png" width="400" >

To render our clouds we implemented real time single scattering cached method following the method in the paper "Single-Scattering and Multi-Scattering in Real-time Volumetric Rendering of Clouds" (Bajkowski et al.). This method essentially consists of marching along a primary ray from the camera through the cloud and casting "shadow rays" at each step within the cloud to calculate the intensity of light from the light source at that point as shown in the diagram from the original paper above. 

We implemented the caching aspect of the approach by precomputing the light contribution from shadow rays cast at points on a voxel grid and storing those values in a volume texture so they could be accessed when actually performing the cloud rendering. This signficantly improved our performance, although there is a small difference in the visual output of these two methods. You can notice that there is less detail in the approach using the interpolated volume texture values, but given the performance boost we found the level detail provided by the volume texture to still be satisfactory. Please see the section on the Light Volume Texture below for more details.

<img src="images/VolumeTexComparison.png" width="700" >


#### Illuminating the Cloud from Lightning

The above paper we used to implement single scattering assumes there is a single point light source (the sun) in the scene. In order to illuminate our clouds with the lightning as a light source we combined the single scattering implementation with the concept of treating the lightning as a series of point lights from the paper A Fast Rendering Method for Clouds Illuminated by Lightning Taking into Account Multiple Scattering (Dobashi et al.) We altered the single scattering cached method to work with this approach for the lightning by calculating the cloud color contribution for each light source and recomputing the cache (our light volume texture) each frame with updated light active light sources for that frame.

<img src="images/CloudLightningIllumination.png" width="500" >

### 3.3 Sound

#### FDTD

#### Thunder Pressure Profile

#### Post-processing

### 3.4 Other

### Terrain

<img src="images/terrain.png" width="500" >

We run a compute shader once to calculate a noise based height map which is then used for both the visual terrain in its vertex and fragment shaders as well as in the sound simulation where it is used to calculate the sound reflecting off the terrain.

### Profiling UI

<img src="images/profilingTab.png" width="150" >

We also implemented gpu profiling for our shaders and added a tab to our tweakpane ui that tracks their performance as the program runs.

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

#### Cloud Noise Volume Texture

To improve the performance of our cloud rendering, we precompute the noise used for the cloud in a single compute shader and store the noise data in a voxel grid as a volume texture. This volume texture is then accessed during ray marching steps to determine if the current marching position is inside a cloud. This signficantly improves performance as it prevents the program from having to run the noise function at each ray march step. When this was first implemented in our cloud renderer, we saw a 6.45x improvement in FPS as shown in the table below.

| FPS [Naive Noise] |	FPS [Precomputed Noise]|
| ------------- | ------------- | 
|6.6	| 42.6 |

The compute shader calculates the noise value for each corner in a voxel grid, so to use this data to get the noise value for a given position the cloud rendering shader uses the given position to calculate the indices in the buffer representing the 8 corners of the voxel that position is within, and from there trilinear interpolation is performed to interpolate to the correct noise value for the given position.

#### Cloud Light Volume Texture

Similarly to the noise volume texture described above, we also implemented a compute shader to store the lighting contribution from single scattering at each point in the grid. This follows the Single-Scattering Cached approach laid out in the paper "Single-Scattering and Multi-Scattering in Real-time Volumetric Rendering of Clouds" (Bajkowski et al.). The caching described in the paper was intended for a static light source, however, our approach differed from the paper's since our lighting is dynamic due lightning in our scene. We run the compute shader to calculate the lighting volume texture every frame using whatever the light sources are currently present in that frame (ie the sun in every frame and relevant point lights depending on the state of the lightning animation).

<img src="images/LightVolumeTextureDebug.png" width="500" >


The lighting contribution values are also calculated at each point in the voxel grid and require trilinear interpolation as described in the previous section to get the lighting contribution at a specific point. The debug image above illustrates the calculated values at each grid point. (This debug images uses a larger voxel size than we use normally to more clearly visualize the data)

We saw a large performance improvement from this approach, as shown in the graph below. While this approach requires the additional cost of the per frame compute shader to calculate the lighting grid, it more than compensates for this by using the precomputed lighting contribution values at each ray march step rather than having to cast secondary rays at each step within a cloud and ray march to calculate the lighting contribution.

<img src="images/LightVolumeTextureGraph.png" width="700" >

| # of Bolts|	Cloud Rendering w/ Light Grid (ms)|	Light Grid Computation (ms)|	Cloud Rendering Naive (ms)|
| ------------- | ------------- |  ------------- | ------------- | 
|1|	26.4|	3.48|	115.15|
|2|	33.28|	4.2|	162.49|
|3|	36.16|	14.73|	175.28|

### 4.3 Sound

## 5. References

### Lightning

- Nuno Reis and António Ramires Fernandes. 2022. [Using a Space Colonization Algorithm for Lightning Simulation](https://www.researchgate.net/publication/366487453_Using_a_Space_Colonization_Algorithm_for_Lightning_Simulation). International Conference on Graphics and Interaction.
- Greg James and John O'Rorke. [Real-Time Glow](https://developer.nvidia.com/gpugems/gpugems/part-iv-image-processing/chapter-21-real-time-glow). GPU Gems, Chapter 21.

### Sound
- [Kangrui Xue, Jui-Hsien Wang, Timothy R. Langlois, Doug L. James. WaveBlender: Practical Sound-Source Animation in Blended Domains. SIGGRAPH Asia 2024 Conference Papers.](https://graphics.stanford.edu/papers/waveblender/)
- Vladimir A. Rakov, and Martin A. Uman. Lightning : Physics and Effects. Cambridge University Press, 2003. EBSCOhost, research.ebsco.com/plink/0a8fff26-7972-3343-8481-2de5277a80c6.
- Abegunawardana, Sidath & Bodhika, J.A.P. & Nanayakkara, Sankha & Sonnadara, Upul & Fernando, Mahendra & Cooray, Vernon. (2016). Frequency Analysis of Thunder Features. 

### Clouds
- Bajkowski, M., Szajerman D. Single-Scattering and Multi-Scattering in Real-time Volumetric Rendering of Clouds 2024
- Dobashi, Y., Enjyo, Y., Yamamoto, T. et al. A fast rendering method for clouds illuminated by lightning taking into account multiple scattering 2007
- Sebastien Hillaire, Physically Based Sky, Atmosphere and Cloud Rendering in Frostbite 2016
- [Andrew Schneider, Nubis Evolved 2022](https://d3d3g8mu99pzk9.cloudfront.net/AndrewSchneider/NubisEvolved/NubisEvolved-NoVideos.pdf)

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

### Other Resources
- [webgpufundamentals WebGPU Timing Performance](https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html)
- [Web Coding Center mapAsync()](https://webcodingcenter.com/webgpu/buffers-bind-groups-and-pipeline-layouts--reading-data-back-with-mapasync.html)
- Noise Functions used were from UPenn CIS 4600/5600 Slides
- Camera control system was largely based on code from the Project4-WebGPU-Forward-Plus-and-Clustered-Deferred starting code 

```typescript
import triangleVertWGSL from './shaders/triangle.vert.wgsl';
```
