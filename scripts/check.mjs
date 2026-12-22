import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import vm from 'node:vm'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const checks = []

function check(condition, message) {
  checks.push(message)
  if (!condition) failures.push(message)
}

async function readText(relative) {
  return readFile(resolve(root, relative), 'utf8')
}

const manifest = JSON.parse(await readText('package.json'))
check(manifest.name === '@local/dsh-mermaid-diagrams', 'package name')
check(manifest.private === true, 'package is private')
check(manifest.engines?.dsh === '^0.3.0-rc.4', 'DSH engine range')
check(manifest.dsh?.bundle?.patch === './cordis.patch.yml', 'bundle patch declared')
check(manifest.dsh?.client?.platform === 'web', 'browser client declared')
check(manifest.dsh?.client?.immediately === true, 'client is an immediate registration row')
check(manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-chat'), 'client depends on Chat')
check(manifest.exports?.['./client'] === './client.js', 'client export declared')
check(manifest.exports?.['./icon'] === './icon.svg', 'icon export declared')
check(manifest.exports?.['./locale/*.json'] === './locale/*.json', 'locale exports declared')
check(manifest.files?.includes('client.js') && manifest.files?.includes('icon.svg'), 'runtime files included in packed files')
check(manifest.scripts?.check === 'node scripts/check.mjs', 'check script declared')

const patch = await readText('cordis.patch.yml')
check(patch.includes("name: '@local/dsh-mermaid-diagrams'"), 'patch inserts the package row')
check(patch.includes('id: mermaid-diagrams'), 'patch row id')

const host = await import('../index.js')
check(typeof host.apply === 'function', 'host apply export')

for (const locale of ['en', 'ru']) {
  const metadata = JSON.parse(await readText(`locale/${locale}.json`))
  check(typeof metadata.meta?.title === 'string' && metadata.meta.title.length > 2, `${locale} title`)
  check(typeof metadata.meta?.description === 'string' && metadata.meta.description.length > 40, `${locale} description`)
  check(metadata.meta?.detail === undefined, `${locale} has no missing detail document declaration`)
}

const icon = await readText('icon.svg')
const iconSize = (await stat(resolve(root, 'icon.svg'))).size
check(iconSize > 300 && iconSize < 256 * 1024, 'icon size')
check(/^<svg width="36" height="36" viewBox="0 0 36 36"/u.test(icon), 'icon canvas')
check(!/<(?:script|style|image|foreignObject|text)\b/iu.test(icon), 'icon is self-contained geometry without scripts or text')
check(!/\son[a-z]+\s*=/iu.test(icon), 'icon has no event handlers')

const clientSource = await readText('src/client.jsx')
check(clientSource.includes("inject: ['slots', 'theme', 'locale']"), 'client waits for slots, theme, and locale')
check(clientSource.includes("key: 'mermaid'"), 'Mermaid fence key')
check(clientSource.includes('conversation.chat.markdown.fence'), 'uses the documented Chat fence slot')
const paletteSource = await readText('src/palette.js')
check(paletteSource.includes("securityLevel: 'strict'"), 'Mermaid renders with strict security')
check(paletteSource.includes('suppressErrorRendering: true'), 'Mermaid render errors are handled by the layer')
check(!clientSource.includes('@deepseek-ai/dsh-client-ui-') && !paletteSource.includes('@deepseek-ai/dsh-client-ui-'), 'no Harness Client package imports')
const usedKeys = [...new Set([...clientSource.matchAll(/tr\('([^']+)'\)/g)].map(match => match[1]))]
const dictBlock = clientSource.slice(clientSource.indexOf('const DICTS ='), clientSource.indexOf('const MIN_SCALE'))
for (const [locale, next] of [['en', 'ru'], ['ru', null]]) {
  const start = dictBlock.indexOf(`${locale}: {`)
  const end = next === null ? dictBlock.length : dictBlock.indexOf(`${next}: {`, start)
  const dict = dictBlock.slice(start, end)
  const keys = new Set([...dict.matchAll(/^    ([A-Za-z]+):/gm)].map(match => match[1]))
  check(usedKeys.every(key => keys.has(key)), `${locale} UI dictionary covers every used string`)
}
const cssSource = await readText('src/styles.css')
check(!/(?:^|[\s:,(])(?:#[0-9a-f]{3,8}|rgba?\(|hsla?\(|oklch\(|lab\()/imu.test(cssSource), 'plugin CSS uses no literal colors')
check(!clientSource.includes('styles.insert'), 'client does not rely on the unavailable styles builtin')

const client = await readText('client.js')
const statClient = await stat(resolve(root, 'client.js'))
check(statClient.size > 1_500_000, 'client bundle includes Mermaid')
check(client.includes('window.__ModuleLoader__.load'), 'browser bundle registers with ModuleLoader')
check(client.includes('@local/dsh-mermaid-diagrams'), 'bundle package id')
check(client.includes('conversation.chat.markdown.fence'), 'bundle registers the fence slot')
check(client.includes('dsh-mm-root'), 'bundle carries the plugin styles')
check(client.includes('dsh-mermaid-diagrams'), 'bundle carries locale namespace')
let syntaxOk = true
try {
  new vm.Script(client, { filename: 'client.js' })
} catch {
  syntaxOk = false
}
check(syntaxOk, 'browser bundle parses as JavaScript')

if (failures.length > 0) {
  console.error(`FAILED ${failures.length}/${checks.length} checks:`)
  for (const failure of failures) console.error(` - ${failure}`)
  process.exitCode = 1
} else {
  console.log(`OK: ${checks.length} checks passed. Bundle: ${(statClient.size / 1024 / 1024).toFixed(2)} MiB.`)
}
