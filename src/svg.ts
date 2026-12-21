// Imported text is never interpolated into HTML. Parse XML, validate a passive
// subset and import nodes into a scriptless sandbox with a separate CSP.
const SVG = 'http://www.w3.org/2000/svg'
const safeTags = new Set(
  (
    'svg g defs title desc metadata path rect circle ellipse line polyline polygon text textPath tspan symbol use view switch style ' +
    'linearGradient radialGradient stop clipPath mask pattern marker filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence animate animateTransform animateMotion set mpath'
  ).split(' '),
)
export const maxSVG = 4 * 1024 * 1024
const localLink = /^#[^\s"'<>()]+$/
function passive(value: string) {
  if (
    /@import|@font-face|javascript\s*:|expression\s*\(|-moz-binding|image-set\s*\(|\\|\/\*/i.test(
      value.replace(/\/\*[\s\S]*?\*\//g, ''),
    )
  )
    return false
  for (const match of value.matchAll(/url\s*\(\s*([^)]*)\)/gi)) {
    if (!localLink.test(match[1].trim().replace(/^["']|["']$/g, ''))) return false
  }
  return true
}
function check(why: string): never {
  throw new Error('无法预览 · ' + why)
}
export function parseSvg(input: string) {
  if (input.length > maxSVG || new Blob([input]).size > maxSVG) check('单份源码不能超过 4 MiB')
  if (/<!DOCTYPE|<!ENTITY/i.test(input)) check('请移除 DOCTYPE 和实体声明')
  const start = input.search(/<svg(?=[\s>])/i)
  const stop = input.toLowerCase().lastIndexOf('</svg>')
  if (start < 0 || stop < start) check('没有找到完整的 <svg>…</svg>，请检查输出是否被截断')
  const before = input.slice(0, start).trim()
  const raw = input.slice(start, stop + 6)
  let source = raw
  if (!/\sxmlns\s*=/.test(raw.slice(0, raw.indexOf('>'))))
    source = raw.replace(/^<svg/, '<svg xmlns="' + SVG + '"')
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml')
  if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'svg')
    check('SVG 的 XML 格式有误，请检查标签、引号与命名空间')
  const root = xml.documentElement as unknown as SVGSVGElement
  const nodes = xml.getElementsByTagName('*')
  if (nodes.length > 35000) check('图形节点过多')
  let seconds = 0
  for (const node of Array.from(nodes)) {
    if (node.namespaceURI !== SVG || !safeTags.has(node.localName))
      check('不支持元素 <' + node.localName + '>，仅播放独立 SVG')
    if (node.localName === 'style' && !passive(node.textContent || ''))
      check('样式引用了外部资源或不受支持的规则')
    for (const attr of Array.from(node.attributes)) {
      const key = attr.localName.toLowerCase()
      const v = attr.value.trim()
      if (key.startsWith('on') || key === 'base' || key === 'src' || key === 'srcdoc')
        check('包含事件、基地址或页面属性')
      if (key === 'href' && !localLink.test(v)) check('仅允许指向当前 SVG 内部的链接')
      if (key === 'attributename' && /(?:^on|href|src|style|base|:|^id$|^class$)/i.test(v))
        check('不允许用动画修改链接或脚本属性')
      if ((key === 'style' || /url|\\|javascript:/i.test(v)) && !passive(v))
        check('包含外部资源或不安全的属性')
      if (key === 'dur' && /^[\d.]+m?s$/.test(v))
        seconds = Math.max(seconds, parseFloat(v) / (v.endsWith('ms') ? 1000 : 1))
    }
  }
  const original = /^<\?xml\s+[^<>]*\?>$/.test(before)
    ? input.slice(input.indexOf('<?xml'), stop + 6)
    : raw
  // Keep the original bytes for viewing and copying when no XML normalization is needed.
  const code = source === raw ? original : source
  return { code, root, seconds }
}
export const sandbox =
  "<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'\"><style>html,body{width:100%;height:100%;margin:0;overflow:hidden;background:transparent}body>svg{width:100%!important;height:100%!important;max-height:100%!important;display:block!important;pointer-events:none!important}</style></head><body></body></html>"
export function mountFrame(frame: HTMLIFrameElement, code: string) {
  const d = frame.contentDocument!
  const { root, seconds } = parseSvg(code)
  const svg = d.importNode(root, true)
  if (!svg.getAttribute('viewBox')) {
    const w = parseFloat(svg.getAttribute('width') || '') || 1200,
      h = parseFloat(svg.getAttribute('height') || '') || 800
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h)
  }
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  d.body.replaceChildren(svg)
  svg.pauseAnimations?.()
  const css = d.getAnimations?.() || []
  for (const animation of css) animation.pause()
  const duration = Math.max(
    seconds,
    ...css.map((a) => Number(a.effect?.getTiming().duration || 0) / 1000).filter(Number.isFinite),
    0,
  )
  function seek(t: number) {
    svg.setCurrentTime?.(t)
    for (const animation of css) animation.currentTime = t * 1000
  }
  seek(0)
  return { seek, duration }
}
export type FrameHandle = ReturnType<typeof mountFrame>
