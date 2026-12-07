# WebGPU Lightning + Thunder Simulation and Rendering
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
   - 3.2 [Clouds](#32-clouds)
   - 3.3 [Sound](#33-sound)
4. [Performance details](#4-performance-details)
   - 4.1 [Lightning](#41-lightning)
   - 4.2 [Clouds](#42-clouds)
   - 4.3 [Sound](#43-sound)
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

## 3. Implementation details

### 3.1 Lightning

### 3.2 Clouds

### 3.3 Sound

Our sound simulation is physically inspired, using a 2D finite difference time domain method to update pressure and velocities within the air, and also referencing real thunder acoustic pressure profiles. We use a WebGPU compute shader to simulate sound.

#### FDTD
---
Relevant code: 
- src/shaders/sound/fdtd_2d.cs.wgsl
- src/sound/fdtd_2d.ts
- src/shaders/sound/fdtd_3d.cs.wgsl
- src/sound/fdtd_3d.ts
- src/sound/fdtd.ts

We used the finite difference time domain (FDTD) method in order to simulate sound, inspired by the 2024 SIGGRAPH paper Waveblender by Xue et al. 2024. However, instead of a 3D FDTD grid that the original paper uses, we decided to use an 2D grid to be able to simulate over large distances that thunder sound requires. Deprecated 3D FDTD code is also included in the codebase for reference. The update equations that we use are the same as the paper's:

$$
p^{n+1} = p^{n} - \rho_0 c_0^2 \,\tilde{\nabla}\cdot \mathbf{v}^{n+1/2}\,\Delta t
$$

$$
\mathbf{v}^{n+1/2} = (1-\beta)\left(\mathbf{v}^{n-1/2} - \frac{\tilde{\nabla} p^{n}}{\rho_0}\,\Delta t\right) + \beta\,\mathbf{v}_b^{n+1/2}
$$

We update the pressures $p$ and velocities $v$ at each time step. The pressures are defined at the center of each grid cell whereas the velocities are defined at the cell faces (thus, the 1/2 index).
- $\rho_0$ acoustic medium density (1.204 kg/m^3 for air)
- $c_0$ speed of sound (343.2 m/s for air)
-  $\Delta t$ timestep (seconds)
- $\tilde{\nabla} $ discrete gradient operator
- $\beta$ - "blending factor" , 0 for air, 1 for solid

We defer the reader to the paper (linked below in references) for further details regarding FDTD and sound simulation semantics.


Here are the values we use as input to our grid, as well as other relevant features:
- cell width (dx)
  - set to 0.15 meters, yields good results between 0.1 to 0.3 meters. Caveat is trading off resolution for time it takes to simulate everything (smaller/better resolution => longer to simulate + better quality in output sound, larger/worse res => shorter to simulate + worse quality in output sound)
- simulation timestep (dt)
  - dt is determined by the Courant-Friedrichs-Lewy (CFL) condition to ensure stability in our simulation, where
    $$
    c\,\Delta t \le \frac{\Delta x}{\sqrt{\eta}}
    $$ 
    $c$: speed of sound= 343.2 m/s, $\Delta t$: dt,  $\Delta x$: dx, $\eta$: number of dimensions (2 for 2D, 3 for 3D)
  - for our simulation, dt =  3.091* 10^-4 seconds for dx = 0.15 meters
- Number of iterations
  - typically we set this value to 20,000 iterations ~= 6 seconds of simulation
- Perfectly matched layer (PML)
  - Similar to Xue et al. 2024, we use a PML with padding of 8 to prevent the sound from reflecting off the boundaries. We do not set any solid data or inject pressure into the padding 

To provide a sense of scale, the lightning bolts in our simulation are typically around 500 meters - 1km long. Given an average camera distance from the center of the bolt to also be around 500 meters - 1km, the dimensions in terms of grid cells are ~3000 by 3000 to 6000 by 6000 ~= 36,000,000 cells.

#### FDTD Compute pipeline
---
Relevant code: 
- src/shaders/sound/fdtd_2d.cs.wgsl
- src/sound/fdtd_2d.ts

The FDTD simulation is executed by a compute shader. The compute pipeline is:
for t in [0, number of total iterations]
1. inject sound sound sources at time/index t (if there are any to inject)
2. update velocities across the grid
3. update pressures across the grid
4. at microphone position p, record the audio into a buffer at index t (read the pressure at position p)

After the loop finishes, copy back the recording back to the CPU for postprocessing and playback. 

The compute pipeline execution specifically is in the start_simulation function in fdtd_2d.ts, and the entirety of fdtd_2d.cs.wgsl (WGSL compute shader)

Here is a depiction of the FDTD 2D grid in action:

| num iterations | 1 | 100 | 1000 |
| --- | --- | --- | --- |
| timestamp in simulation (ms)| 0.309 | 30.9 | 309 |
| Pressures grid in simulation|![iteration1](images/README/thundersim1.png) | ![iteration1](images/README/thundersim100.png) | ![iteration1](images/README/thundersim1000.png) | 



#### Pipeline to put Thunder onto FDTD Grid
---
Relevant code:
- src/sound/thunder_sound_solver_2d.ts
- src/sound/thunder_sound.ts
- src/sound/units.ts

After the main lightning bolt is generated, we take a set of sampled points along the length of the bolt in world space, and buffer them to create a ThunderSound object (inside thunder_sound.ts). The ThunderSound object holds the world positions, pressures, and times at which the pressures get injected into the FDTD grid. The times are all set to 0 for each point, since the FDTD grid is instantiated at the creation of each lightning bolt.

The ThunderSoundSolver2D object inside thunder_sound_solver_2d.ts acts as a wrapper for the FDTD solver. It takes as input the camera position and the ThunderSound object, then creates a 2D plane that slices along the two. It is oriented such that it is perpendicular to the xz plane (the y axis goes along the 2D plane). A FDTD grid is dynamically from the 2D plane making sure that the camera, entire lightning bolt, ground, and the PML padding is encapsualted in the grid. The camera position in grid space acts as the microphone position in the FDTD grid. The solid data is also written to the grid (to account for reflections/absorption from the ground) by taking the cross section of the solid that intersects the 2D plane (set_solid function). The lightning is also projected to the 2D cross section by using a world to grid projection matrix that is created after determining the dimensions, orientation, and placement of the 2D plane.



#### Thunder Pressure Profile
---
Relevant code:
- src/shaders/sound/fdtd_2d.cs.wgsl

When buffering the ThunderSound data into the GPU, we are only given a set of points sampled along the bolt. Thus, on the GPU, we inject the pressures along the segment defined by point i and point i + 1 ( think of it as a line with some thickness from one point to another, or a cylinder from one end point to another in 3D), given a pressure profile defined radially from the cylinder/line.

There are two pressure profiles implemented. One is an N shaped profile for the acoustic pressure described in the Lightning: Physics and Effects textbook, and the other that uses a Gaussian kernel for procedural testing purposes, shown below:

![gaussian](/images/README/gaussianprofile.png)
The white refers to the magnitude of pressures injected along the bolt, visualized at timestep 1. The red dot is our microphone/camera

![gaussian](/images/README/physicalprofile.png)
The pressure appear like this for the N shaped profile.

Here's what the two sound like in comparison:

| Gaussian | N-shaped |
| --- | --- |
| [Listen to audio](/images/README/gaussian.wav) |[Listen to audio](/images/README/physical.wav) |

#### Details regarding the N-shaped pressure profile:
A lot of the values regarding the N shaped profile are hardcoded based on the values stated in Chapter 11 of Lightning: Physics and Effects and largely follows Few's theory for acoustic thunder. In addition, the pressures injected into our simulation are purely the acoustic pressures, and not the thermodynamically driven pressures (that contribute to the shockwave going at ultrasonic speeds. no we do not simulate that).

Here is a screenshot of the N shaped pressure profile from Chapter 11 of Lightning: Physics and Effects page 380:

![nshape from textbook](/images/README/nshape.png)


We will defer the reader to Chapter 11 of Lightning: Physics and Effects for more details regarding the justificaion of the N shaped pressure profile, and how to derive those values. For here, we will just state out the variables used to create the N shape profile from the 2D FDTD compute shader, their values, and a short description.

- Relaxation radius (R0)
  - thermodynamic expansion is done within this radius. For the purposes of our simulation, this is the point where we begin our acoustic wave.
  - According to the book, R0 is typically between 0.55 to 1.8 meters. For the purposes of resolution, we set R0 to 1.8 meters
- Overall wave length (nwav_len)
  - the overall length of the profile. Set to 2.6R0 by the analysis of Few and computed by [Brode 1956 ](https://www.rand.org/content/dam/rand/pubs/research_memoranda/2009/RM1825.pdf)
- Shock cells (SHOCK_CELLS)
  -  shock front is smoothed over this many cells to limit ringing in final signal
- trough (trough_t)
  - used to procedurally generate the N shape signal. Determines how much dip vs spike (shock) there is in the N wave profile
  - Set to 0.44
- negative ratio (neg_ratio)
  - determines how deep the trough is. 
  - Set to 0.55

#### Post-processing
---
Our sample frequency is $f = 1 / dt$. Due to the Nyquist limit, only the frequencies $< f / 2$ are reliable and unaliased. After analyzing the power spectrum and from listening to the audio, we decided it was better to keep the frequencies $<f / 4$. We therefore apply a low pass filter to keep frequencies from 0 to f / 4.

Here is a spectrum of our exported .wav file, before the low pass filter. Our sample frequency is 2404 Hz. Any frequencies beyond that you see in the power spectrum is due to spectral leakage.

![power psectrum](/images/README/power.png)
The red line indicates our sample frequency (2404 Hz), the orange line indicates the Nyquist limit frequency (1202 Hz), and the green line indicates our cutoff frequency (601 Hz). Anything above 601 Hz is attenuated, and we keep signals from 0 to 601 Hz in the final recording. Feel free to listen and compare below:

| Unfiltered audio | Low pass filtered |
| --- | --- |
| [Listen to audio](/images/README/unfiltered.wav) |[Listen to audio](/images/README/filtered.wav) |

## 4. Performance details

### 4.1 Lightning

### 4.2 Clouds

### 4.3 Sound

All performance metrics will be performed with respect to the GPU.

#### Requesting minimum device limits
The WebGPU default device limits were overall too small to simulate sound sound - mostly, we needed a larger storage buffer size and invocations per workgroup. Thus, we increased it such that our max storage buffer size is 2048 MiB, and 1024 max invocations per work group. Across all of the comptuers tested, this allows us to use up to 134,217,728 cells (however, in below sections, we are able to test on a 4096 MiB max buffer size computer).

#### 2D vs 3D performance
---
We compared the performance between a 2D and 3D FDTD grid for a single iteration, averaged over 1000 iterations. Both solvers simulate over 261,000,000 cells. Recoridng and injecting sound into the grid had negligible performance impact, so we highlight the time it takes to compute the pressures and velocities.

![fdtd performance breakdown](images/README/fdtd_breakdown.png)

A 2D grid, despite having the same number of cells to simulate, seems to perform 1.6 times faster.

#### Justification for using a 2D FDTD over 3D 
---
Although performance is one thing, our justification for why we decided to use a 2D grid over a 3D one is largely due to the distance that our computers can feasibly simulate over. When determining whether we wanted to move forth with a 2D vs a 3D grid, we decided on a 2D grid, trading off for quality of the final simulated sound due to the extra dimension in 3D giving better resolution. Since thunder is expected to be simulated over long distances - around the order of hundreds of meters in our simulation, we needed to make sure that as many cells goes into capturing the distance from the camera to the bolt. 

Given a 0.2 meter cell and 10,000 iterations, this would provide up to 601 Hz signal after the low pass filter, and 4 seconds worth of simulation in a 2D grid, whereas in a 3D grid, we would yield only 3.4 seconds of simulation, and give us up to 736 Hz after the filtering. A 2D grid, utilizing the maximum amount of cells, can allow for a grid with dimensions 3km by 3km. Whereas for a 3D grid, can only give us 119 by 119 by 119 meters - not feasible for lightning, which stretches up to 5km long (for purposes of our simulation, we shorten our lightning to 500m - 1km).

 However, using the maximum amount of cells for our simulation makes it way too slow to compute out the sound in a reasonable amount of time, making it all the better to use a 2D grid. 

#### How performance scales with # of cells in grid
---
These performance metrics are taken with respect to a 2D FDTD grid.
![cellsvtime](images/README/cellsvfdtd.png)

As expected, as the number of cells increases in our grid, the time to complete an iteration increase linearly, since we are only able to dispatch a total of 1024 threads at a time. However, when the number of cells were smaller, around the same order of magnitude as the nubmer of threads, the time to simulate each iteration plateaued out:
![cellsvtime](images/README/cellsvfdtd2.png)



## 5. References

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
