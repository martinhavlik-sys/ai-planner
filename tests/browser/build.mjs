import { build } from '/opt/npm-tools/node_modules/esbuild/lib/main.js';
await build({
  entryPoints: [import.meta.dirname + '/entry.tsx'], bundle: true, outdir: import.meta.dirname + '/out', format: 'iife', jsx: 'automatic',
  nodePaths: ['/opt/npm-tools/node_modules'], loader: { '.css': 'css' }, logLevel: 'warning',
  define: { 'process.env.NEXT_PUBLIC_CLOUD_PLANNER': '"1"', 'process.env.NEXT_PUBLIC_SUPABASE_URL': '"https://yqleboakzkowfxsmynfy.supabase.co"', 'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': '"sb_publishable_QA"', 'process.env.NODE_ENV': '"development"' },
});
console.log('build ok');
