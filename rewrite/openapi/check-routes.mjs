import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'

const spec = parse(await readFile(new URL('./openapi.yaml', import.meta.url), 'utf8'))
const source = (await readFile(new URL('../backend/src/app.rs', import.meta.url), 'utf8')).split('#[cfg(test)]')[0]
const routes = [...source.matchAll(/\.route\(\s*"([^"\n]+)"\s*,\s*(?:axum::routing::)?(get|post|put|patch|delete)\s*\(/g)]
if (!routes.length || (source.match(/\.route\s*\(/g) || []).length !== routes.length || /\.(?:nest|merge)\s*\(/.test(source)) {
  throw new Error('Router shape changed; extend route inventory check before adding routes.')
}
const actual = new Set(routes.map((match) => `${match[2]} ${match[1]}`))
const declared = new Set(Object.entries(spec.paths).flatMap(([path, item]) =>
  ['get', 'post', 'put', 'patch', 'delete'].filter(method => item[method]).map(method => `${method} ${path}`)))
const missing = [...actual].filter(route => !declared.has(route))
const extra = [...declared].filter(route => !actual.has(route))
if (missing.length || extra.length) throw new Error(`Route mismatch. Missing: ${missing.join(', ')}; extra: ${extra.join(', ')}`)
console.log(`OpenAPI routes: ${actual.size} registered operations match.`)
