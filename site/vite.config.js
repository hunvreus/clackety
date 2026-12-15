import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

import assets from './assets.js'
import metadata from './metadata.js'

export default defineConfig({ plugins: [tailwindcss(), assets(), metadata()] })
