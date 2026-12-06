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
3. [Implementation details](#2-implementation-details)
   - 3.1 [Lightning](#21-lightning)
   - 3.2 [Clouds](#22-clouds)
   - 3.3 [Sound](#23-sound)
4. [Performance details](#3-performance-details)
   - 4.1 [Lightning](#31-lightning)
   - 4.2 [Clouds](#32-clouds)
   - 4.3 [Sound](#33-sound)
5. [References](#4-references)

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

#### FDTD

#### Thunder Pressure Profile

#### Post-processing

## 4. Performance details

### 4.1 Lightning

### 4.2 Clouds

### 4.3 Sound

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
