import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

import metadata from './metadata.js'

export default defineConfig({ plugins: [tailwindcss(), metadata()] })
