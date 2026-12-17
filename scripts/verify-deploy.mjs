import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const [origin, buildDir, release] = process.argv.slice(2)
if (!origin || !buildDir || !/^[a-f0-9]{40}$/.test(release ?? '')) {
  throw new Error('Uso: node scripts/verify-deploy.mjs <URL> <directorio compilado> <SHA>')
}

const index = await readFile(join(buildDir, 'index.html'), 'utf8')
const assetPattern = /["'](\/assets\/index-[a-zA-Z0-9_-]+\.(?:js|css))["']/g
const indexAssets = (html) => [...html.matchAll(assetPattern)].map((match) => match[1]).sort()
const expectedAssets = indexAssets(index)
if (!expectedAssets.some((path) => path.endsWith('.js')) || !expectedAssets.some((path) => path.endsWith('.css'))) {
  throw new Error('La compilación debe tener un archivo de entrada JS y otro CSS')
}

const expectedFiles = new Map(await Promise.all([...expectedAssets, '/sw.js'].map(async (path) => [
  path,
  await readFile(join(buildDir, path.slice(1))),
])))

async function fetchFresh(path, attempt) {
  const url = new URL(path, origin)
  url.searchParams.set('deploy_check', `${release}-${attempt}`)
  const response = await fetch(url, {
    headers: { 'Cache-Control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error(`${path} devolvió HTTP ${response.status}`)
  return response
}

async function verify(attempt) {
  const page = await fetchFresh('/pedidos', attempt)
  if (indexAssets(await page.text()).join(',') !== expectedAssets.join(',')) {
    throw new Error('La página de pedidos todavía apunta a otra compilación')
  }

  await Promise.all([...expectedFiles].map(async ([path, expected]) => {
    const response = await fetchFresh(path, attempt)
    const actual = Buffer.from(await response.arrayBuffer())
    if (!actual.equals(expected)) throw new Error(`${path} difiere de la compilación publicada`)
  }))

  const response = await fetchFresh('/api/v1/health', attempt)
  const health = await response.json()
  if (health.success !== true || health.release !== release) {
    throw new Error('La API del sistema no informa el commit de esta publicación')
  }
}

for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    await verify(attempt)
    console.log(`ERP verificado en ${origin} para el commit ${release}`)
    break
  } catch (error) {
    console.error(`Verificación ${attempt}/5: ${error.message}`)
    if (attempt === 5) process.exitCode = 1
    else await wait(8_000)
  }
}
