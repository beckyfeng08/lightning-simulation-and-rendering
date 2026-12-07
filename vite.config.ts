import rawPlugin from 'vite-raw-plugin';
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/lightning-simulation-and-rendering/',
  plugins: [
    rawPlugin({
      fileRegex: /\.wgsl$/,
    }),
  ],
})
