/**
 * Build a Mermaid base theme from the live DSH theme tokens.
 *
 * Mermaid manipulates its theme colors with khroma, so semantic CSS variables
 * are resolved to concrete sRGB values first. Only the documented DSH alias
 * colors feed the palette; every other diagram color is derived from them.
 */

const TOKENS = {
  bgBase: '--dsw-alias-bg-base',
  bgLayer1: '--dsw-alias-bg-layer-1',
  bgLayer2: '--dsw-alias-bg-layer-2',
  bgOverlay: '--dsw-alias-bg-overlay',
  brand: '--dsw-alias-brand-primary',
  labelPrimary: '--dsw-alias-label-primary',
  labelSecondary: '--dsw-alias-label-secondary',
  error: '--dsw-alias-state-error-primary',
  idle: '--dsw-alias-state-idle-primary',
  success: '--dsw-alias-state-success-primary',
  warning: '--dsw-alias-state-warn-primary',
}

/** Parse the sRGB serialization returned by getComputedStyle for color probes. */
function parseCssColor(value) {
  const input = value.trim()
  if (input === '' || input === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const hexMatch = input.match(/^#([\da-f]{3,8})$/iu)
  if (hexMatch) {
    let h = hexMatch[1]
    if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('')
    if (h.length === 6 || h.length === 8) {
      return {
        r: Number.parseInt(h.slice(0, 2), 16),
        g: Number.parseInt(h.slice(2, 4), 16),
        b: Number.parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? Number.parseInt(h.slice(6, 8), 16) / 255 : 1,
      }
    }
  }
  const fnMatch = input.match(/^rgba?\(([^)]+)\)$/iu)
  if (fnMatch) {
    const parts = fnMatch[1].trim().split(/[\s,/]+/u).filter(Boolean)
    if (parts.length >= 3) {
      const channel = (part) => part.endsWith('%')
        ? Number.parseFloat(part) * 2.55
        : Number.parseFloat(part)
      const alpha = parts[3] === undefined
        ? 1
        : parts[3].endsWith('%') ? Number.parseFloat(parts[3]) / 100 : Number.parseFloat(parts[3])
      const color = { r: channel(parts[0]), g: channel(parts[1]), b: channel(parts[2]), a: alpha }
      if ([color.r, color.g, color.b, color.a].every(Number.isFinite)) return color
    }
  }
  return null
}

/** Normalize an opaque CSS color to 8-bit channels. */
function opaque(color) {
  return {
    r: Math.max(0, Math.min(255, Math.round(color.r))),
    g: Math.max(0, Math.min(255, Math.round(color.g))),
    b: Math.max(0, Math.min(255, Math.round(color.b))),
  }
}

/** Linear sRGB mix; `amount` is the share of `to`. */
function mix(from, to, amount) {
  return opaque({
    r: from.r + (to.r - from.r) * amount,
    g: from.g + (to.g - from.g) * amount,
    b: from.b + (to.b - from.b) * amount,
  })
}

function hex(color) {
  const c = opaque(color)
  return `#${[c.r, c.g, c.b].map(v => v.toString(16).padStart(2, '0')).join('')}`
}

function luminance(color) {
  const c = opaque(color)
  const linear = [c.r, c.g, c.b].map(value => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function contrastRatio(first, second) {
  const a = luminance(first)
  const b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/**
 * Tint a surface toward an accent while keeping enough contrast for text in
 * the active theme. Returning toward the surface always increases contrast
 * with the theme's ink, so one search works for both light and dark palettes.
 */
function readableTint(surface, color, ink, preferred, target = 5) {
  let amount = preferred
  let candidate = mix(surface, color, amount)
  for (let step = 0; step < 36 && contrastRatio(candidate, ink) < target && amount > 0.06; step++) {
    amount = Math.max(0.06, amount - 0.02)
    candidate = mix(surface, color, amount)
  }
  return hex(candidate)
}

/** Keep thin chart lines distinct from the plot surface (WCAG non-text 3:1). */
function legibleOnSurface(color, surface, ink, target = 3.2) {
  let candidate = color
  for (let amount = 0.04; amount <= 1 && contrastRatio(candidate, surface) < target; amount += 0.04) {
    candidate = mix(color, ink, amount)
  }
  return hex(candidate)
}

/**
 * Resolve documented theme tokens through an in-component, invisible probe.
 * Resolving through computed color bypasses any var()/color-space syntax in
 * a custom theme and gives Mermaid the concrete sRGB values it expects.
 */
export function readThemeColors(root) {
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;'
  root.appendChild(probe)
  try {
    const colors = {}
    for (const [key, token] of Object.entries(TOKENS)) {
      probe.style.color = ''
      probe.style.color = `var(${token})`
      const computed = getComputedStyle(probe).color
      const parsed = parseCssColor(computed)
      if (parsed === null) throw new Error(`Unable to resolve theme token ${token} (${computed || 'empty'})`)
      colors[key] = opaque(parsed)
    }
    return colors
  } finally {
    probe.remove()
  }
}

/**
 * Build the Mermaid configuration for one resolved palette.
 * @param colors - tokens returned by readThemeColors.
 * @param options - whether the active theme is dark and host typography.
 */
export function buildMermaidConfig(colors, { dark, fontFamily, fontSize }) {
  const { bgLayer1, bgLayer2, brand, labelPrimary, labelSecondary, error, idle, success, warning } = colors
  const surface = bgLayer1
  const tint = (color, amount) => mix(surface, color, amount)
  const shade = (amount) => tint(brand, dark ? amount * 1.55 : amount)
  const ink = hex(labelPrimary)
  const line = hex(mix(labelSecondary, labelPrimary, 0.24))
  const primaryColor = hex(shade(0.075))
  const primaryBorder = hex(shade(dark ? 0.3 : 0.25))
  const secondaryColor = hex(shade(0.038))
  const secondaryBorder = hex(shade(0.16))
  const tertiaryColor = hex(tint(bgLayer2, dark ? 0.02 : 0.025))
  const tertiaryBorder = hex(shade(0.11))
  const clusterBorder = hex(mix(surface, labelSecondary, dark ? 0.42 : 0.3))

  // A compact, theme-derived categorical palette. Each entry is a tint toward
  // the active surface so both label ink and fills stay legible in either mode.
  const categoricalBases = [
    brand, success, warning, error, idle,
    mix(brand, success, 0.5), mix(brand, error, 0.48), mix(success, warning, 0.5),
    mix(brand, warning, 0.5), mix(success, error, 0.5), mix(idle, brand, 0.5), mix(warning, error, 0.48),
  ]
  const series = categoricalBases.map((color, index) => {
    const preferred = (dark ? 0.58 : 0.56) - (index % 3) * 0.02
    return readableTint(surface, color, labelPrimary, preferred, 5)
  })

  const noteBg = hex(tint(warning, dark ? 0.21 : 0.16))
  const noteBorder = hex(mix(surface, warning, dark ? 0.56 : 0.45))
  const errorBg = hex(tint(error, dark ? 0.26 : 0.13))
  const errorBorder = hex(mix(surface, error, dark ? 0.58 : 0.45))
  const taskFill = readableTint(surface, brand, labelPrimary, dark ? 0.3 : 0.2, 5)
  const activeFill = readableTint(surface, brand, labelPrimary, dark ? 0.5 : 0.34, 4.8)
  const doneFill = hex(shade(0.09))
  const todayColor = hex(dark ? warning : mix(warning, brand, 0.22))
  const grid = hex(mix(surface, labelSecondary, dark ? 0.33 : 0.22))
  const plotPalette = categoricalBases.slice(0, 10).map(color => legibleOnSurface(color, surface, labelPrimary))

  const cScale = {}
  const cScaleLabel = {}
  for (let i = 0; i < 12; i++) {
    cScale[`cScale${i}`] = series[i]
    cScaleLabel[`cScaleLabel${i}`] = ink
  }

  const seriesMap = {}
  for (let i = 0; i < 12; i++) seriesMap[`pie${i + 1}`] = series[i]
  for (let i = 0; i < 8; i++) {
    seriesMap[`fillType${i}`] = series[i]
    seriesMap[`git${i}`] = series[i]
    seriesMap[`gitBranchLabel${i}`] = ink
    seriesMap[`venn${i + 1}`] = series[i]
  }

  const themeVariables = {
    darkMode: dark,
    background: hex(surface),
    fontFamily,
    fontSize: `${fontSize}px`,
    useGradient: false,
    dropShadow: 'none',
    radius: 6,
    strokeWidth: 1,

    primaryColor,
    primaryTextColor: ink,
    primaryBorderColor: primaryBorder,
    secondaryColor,
    secondaryTextColor: ink,
    secondaryBorderColor: secondaryBorder,
    tertiaryColor,
    tertiaryTextColor: ink,
    tertiaryBorderColor: tertiaryBorder,
    lineColor: line,
    arrowheadColor: line,
    textColor: ink,
    mainBkg: primaryColor,
    nodeBorder: primaryBorder,
    nodeTextColor: ink,
    titleColor: ink,
    edgeLabelBackground: hex(surface),
    clusterBkg: hex(tint(brand, dark ? 0.06 : 0.028)),
    clusterBorder,
    defaultLinkColor: line,
    border2: tertiaryBorder,
    labelBackground: hex(surface),

    actorBkg: primaryColor,
    actorBorder: primaryBorder,
    actorTextColor: ink,
    actorLineColor: line,
    signalColor: line,
    signalTextColor: ink,
    labelBoxBkgColor: primaryColor,
    labelBoxBorderColor: primaryBorder,
    labelTextColor: ink,
    loopTextColor: ink,
    noteBkgColor: noteBg,
    noteTextColor: ink,
    noteBorderColor: noteBorder,
    activationBkgColor: secondaryColor,
    activationBorderColor: primaryBorder,
    sequenceNumberColor: hex(surface),
    rectBkgColor: tertiaryColor,

    sectionBkgColor: hex(tint(brand, dark ? 0.09 : 0.045)),
    altSectionBkgColor: hex(bgLayer2),
    sectionBkgColor2: secondaryColor,
    excludeBkgColor: hex(bgLayer2),
    taskBorderColor: primaryBorder,
    taskBkgColor: taskFill,
    taskTextColor: ink,
    taskTextLightColor: ink,
    taskTextDarkColor: ink,
    taskTextOutsideColor: ink,
    taskTextClickableColor: ink,
    activeTaskBkgColor: activeFill,
    activeTaskBorderColor: primaryBorder,
    doneTaskBkgColor: doneFill,
    doneTaskBorderColor: primaryBorder,
    critBkgColor: errorBg,
    critBorderColor: errorBorder,
    todayLineColor: todayColor,
    vertLineColor: line,
    gridColor: grid,
    rowOdd: hex(surface),
    rowEven: hex(tint(brand, dark ? 0.055 : 0.025)),
    tagLabelColor: ink,
    tagLabelBackground: secondaryColor,
    tagLabelBorder: primaryBorder,
    commitLabelColor: ink,
    commitLabelBackground: secondaryColor,
    branchLabelColor: ink,

    labelColor: ink,
    altBackground: tertiaryColor,
    specialStateColor: line,
    transitionColor: line,
    transitionLabelColor: ink,
    stateLabelColor: ink,
    stateBkg: primaryColor,
    compositeBackground: hex(surface),
    compositeTitleBackground: primaryColor,
    compositeBorder: primaryBorder,
    innerEndBackground: primaryBorder,
    errorBkgColor: errorBg,
    errorTextColor: ink,
    classText: ink,
    scaleLabelColor: ink,
    ...cScale,
    ...cScaleLabel,

    pieTitleTextColor: ink,
    pieLegendTextColor: ink,
    pieSectionTextColor: ink,
    pieStrokeColor: hex(surface),
    pieOuterStrokeColor: clusterBorder,
    pieStrokeWidth: '1px',
    pieOuterStrokeWidth: '1px',
    pieOpacity: '1',
    pieSectionTextSize: '14px',
    pieLegendTextSize: '14px',
    pieTitleTextSize: '20px',

    ...seriesMap,
    quadrant1Fill: primaryColor,
    quadrant2Fill: secondaryColor,
    quadrant3Fill: tertiaryColor,
    quadrant4Fill: hex(tint(brand, dark ? 0.1 : 0.05)),
    quadrant1TextFill: ink,
    quadrant2TextFill: ink,
    quadrant3TextFill: ink,
    quadrant4TextFill: ink,
    quadrantPointFill: hex(mix(labelPrimary, brand, 0.2)),
    quadrantPointTextFill: ink,
    quadrantXAxisTextFill: ink,
    quadrantYAxisTextFill: ink,
    quadrantInternalBorderStrokeFill: primaryBorder,
    quadrantExternalBorderStrokeFill: clusterBorder,
    quadrantTitleFill: ink,

    requirementBackground: primaryColor,
    requirementBorderColor: primaryBorder,
    requirementTextColor: ink,
    relationColor: line,
    relationLabelBackground: hex(surface),
    relationLabelColor: ink,
    attributeBackgroundColorOdd: hex(surface),
    attributeBackgroundColorEven: hex(tint(brand, dark ? 0.07 : 0.035)),

    archEdgeColor: line,
    archEdgeArrowColor: line,
    archGroupBorderColor: primaryBorder,
    gradientStart: primaryBorder,
    gradientStop: secondaryBorder,

    xyChart: {
      backgroundColor: hex(surface),
      titleColor: ink,
      dataLabelColor: ink,
      legendTextColor: ink,
      xAxisTitleColor: ink,
      xAxisLabelColor: ink,
      xAxisTickColor: line,
      xAxisLineColor: line,
      yAxisTitleColor: ink,
      yAxisLabelColor: ink,
      yAxisTickColor: line,
      yAxisLineColor: line,
      plotColorPalette: plotPalette.join(','),
    },
  }

  return {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'base',
    darkMode: dark,
    fontFamily,
    themeVariables,
    look: 'classic',
    htmlLabels: true,
    flowchart: { useMaxWidth: false, curve: 'basis' },
    sequence: { useMaxWidth: false },
    gantt: { useMaxWidth: false },
    journey: { useMaxWidth: false },
    timeline: { useMaxWidth: false },
    class: { useMaxWidth: false },
    state: { useMaxWidth: false },
    er: { useMaxWidth: false },
    pie: { useMaxWidth: false },
    quadrantChart: { useMaxWidth: false },
    xyChart: { useMaxWidth: false },
    requirement: { useMaxWidth: false },
    architecture: { useMaxWidth: false },
    mindmap: { useMaxWidth: false },
    kanban: { useMaxWidth: false },
    gitGraph: { useMaxWidth: false },
    c4: { useMaxWidth: false },
    sankey: { useMaxWidth: false },
    packet: { useMaxWidth: false },
    block: { useMaxWidth: false },
    radar: { useMaxWidth: false },
    venn: { useMaxWidth: false },
  }
}
