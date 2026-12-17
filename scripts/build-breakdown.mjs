import {build} from 'esbuild';
await build({entryPoints:['apps/api/breakdown/composition.tsx'],outfile:'.source-context/breakdown.js',bundle:true,platform:'browser',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
