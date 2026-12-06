# Lightning Simulation and Rendering
TODO: link to simulation
Dec 2026

## Authors:
- Rebecca Feng | LinkedIn | Website | Github
- Rose Kelly | LinkedIn | Website | Github
- Thomas Lee | LinkedIn | Website | Github

TODO: put a gif or video the application

### Tested on
TODO: put in your computer specs here

## Contents
1. [Overview](#1-overview)
2. [How to Build and Run](#2-how-to-build-and-run)
3. [Implementation details](#2-implementation-details)
   - 2.1 [Lightning](#21-lightning)
   - 2.2 [Clouds](#22-clouds)
   - 2.3 [Sound](#23-sound)
4. [Performance details](#3-performance-details)
   - 3.1 [Lightning](#31-lightning)
   - 3.2 [Clouds](#32-clouds)
   - 3.3 [Sound](#33-sound)
5. [References](#4-references)

## 1. Overview
TODO: put a description of our project here.

## 2. How to build and run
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

## 3. Implementation details

### 3.1 Lightning

### 3.2 Clouds

### 3.3 Sound

## 4. Performance details

### 4.1 Lightning

### 4.2 Clouds

### 4.3 Sound

## 5. References

### WebGPU
Dependencies used, and why they are used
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
