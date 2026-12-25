// One file for the preloaded CLI process: reading its 2,400 modules one by one took half its start.
import { readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { build } from 'esbuild'

/** Modules find workers, native add-ons and package.json beside themselves; keep their own paths. */
function ownPathsPlugin(outDir) {
  return {
    name: 'own-paths',
    setup(esbuild) {
      esbuild.onLoad({ filter: /\.js$/ }, async ({ path }) => {
        const fromOut = relative(outDir, path)
        if (fromOut.startsWith('..')) {
          return undefined
        }
        const source = await readFile(path, 'utf8')
        if (!/\b__(?:dirname|filename)\b/.test(source)) {
          return undefined
        }
        const ownPath = JSON.stringify(fromOut.split(sep).join('/'))
        const paths = `var __filename=require("node:path").join(__orcaOutDir,${ownPath}),__dirname=require("node:path").dirname(__filename);`
        const directive = '"use strict";'
        return {
          contents: source.startsWith(directive)
            ? `${directive}${paths}${source.slice(directive.length)}`
            : `${paths}${source}`,
          loader: 'js'
        }
      })
    }
  }
}

export async function bundleWarmCli({ root, outDir = 'out' }) {
  const output = join(root, outDir)
  await build({
    entryPoints: [join(output, 'cli', 'warm', 'warm-cli-worker.js')],
    outfile: join(output, 'cli', 'warm', 'warm-cli-bundle.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    mainFields: ['module', 'main'],
    external: ['electron'],
    // Names stay, so an error's stack and class read as they do in the plain CLI.
    minifySyntax: true,
    minifyWhitespace: true,
    banner: { js: 'const __orcaOutDir=require("node:path").resolve(__dirname,"../..");' },
    plugins: [ownPathsPlugin(output)],
    logLevel: 'error'
  })
}
