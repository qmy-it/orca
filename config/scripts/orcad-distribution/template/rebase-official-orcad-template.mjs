import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const resources = resolve(process.argv[2])
const output = resolve(process.argv[3])
const template = join(output, 'orcad-template')
const requireProject = createRequire(join(root, 'package.json'))
const { verifyPackagedOrcadTemplate } = requireProject(
  './config/scripts/orcad-distribution/template/verify-packaged-orcad-template.cjs'
)
const { resealOrcadTemplateManifest } = requireProject(
  './config/scripts/orcad-distribution/template/packaged-orcad-template.cjs'
)
const { orcadTemplatePackagedRipgrep } = await import(
  pathToFileURL(join(root, 'src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'))
)
const { buildOrcadNodeJavaScript } = await import(
  pathToFileURL(
    join(root, 'config/scripts/orcad-distribution/server-bundle/orcad-node-javascript.mjs')
  )
)
const copy = (source, target) => {
  mkdirSync(dirname(target), { recursive: true })
  cpSync(source, target)
}
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
verifyPackagedOrcadTemplate(resources)
if (existsSync(template)) {
  throw new Error('Output template already exists')
}
mkdirSync(output, { recursive: true })
cpSync(join(resources, 'orcad-template'), template, { recursive: true })
const manifestPath = join(template, 'orcad-template.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
if (manifest.runtime && manifest.runtime !== 'node') {
  throw new Error('Expected a Node template')
}
for (const [name, source] of Object.entries(manifest.packagedCommonPaths ?? {})) {
  copy(join(resources, source), join(template, name))
}
delete manifest.packagedCommonPaths
for (const [target, slot] of Object.entries(manifest.targets)) {
  if (slot.packagedRipgrep) {
    const name = orcadTemplatePackagedRipgrep(manifest.schemaVersion, target, slot.packagedRipgrep)
    copy(join(resources, name), join(template, 'targets', target, name))
    delete slot.packagedRipgrep
  }
  if (slot.packagedBrowser) {
    copy(join(resources, slot.browserName), join(template, 'targets', target, slot.browserName))
    delete slot.packagedBrowser
  }
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
verifyPackagedOrcadTemplate(output)
await buildOrcadNodeJavaScript(template)
const changed = Object.entries(manifest.commonSha256)
  .filter(([name, expected]) => hash(join(template, name)) !== expected)
  .map(([name]) => name)
if (
  !changed.length ||
  changed.some((name) => !name.endsWith('.js') && name !== 'out/package.json')
) {
  throw new Error(`Unexpected changed template files: ${changed.join(', ')}`)
}
resealOrcadTemplateManifest(template, changed)
verifyPackagedOrcadTemplate(output)
console.log(JSON.stringify({ targets: Object.keys(manifest.targets), changed }, null, 2))
