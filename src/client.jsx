import cssText from './styles.css'
import { buildMermaidConfig, readThemeColors } from './palette.js'

const NS = 'dsh-mermaid-diagrams'
const PACKAGE_NAME = '@local/dsh-mermaid-diagrams'
const SLOT_NAME = 'conversation.chat.markdown.fence'
const LAYER_ID = `${PACKAGE_NAME}/fence/mermaid`

const DICTS = {
  en: {
    diagram: 'Diagram',
    code: 'Code',
    viewMode: 'Display mode',
    copySource: 'Copy source code',
    copyShort: 'Copy code',
    copied: 'Copied',
    copyFailed: 'Could not copy',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    zoomControls: 'Zoom controls',
    fit: 'Fit',
    fitLabel: 'Fit diagram to frame',
    actualSize: 'Actual size (100%)',
    viewport: 'Mermaid diagram. Drag or use the arrow keys to pan; Shift plus an arrow pans faster. Hold Ctrl and scroll to zoom. Plus and minus keys zoom; 0 fits the diagram.',
    rendering: 'Rendering diagram…',
    streaming: 'Diagram will appear when the response is complete',
    diagramUnavailable: 'The diagram will be available after the response completes',
    emptyCode: 'There is no Mermaid source to display',
    retry: 'Try rendering again',
    errorTitle: 'Could not render the diagram',
    errorText: 'The source code is shown below. Check the Mermaid syntax, then select Diagram to try again.',
    hint: 'Drag or use arrow keys to pan · Ctrl + scroll to zoom',
  },
  ru: {
    diagram: 'Диаграмма',
    code: 'Код',
    viewMode: 'Режим отображения',
    copySource: 'Копировать исходный код',
    copyShort: 'Копировать код',
    copied: 'Скопировано',
    copyFailed: 'Не удалось скопировать',
    zoomIn: 'Приблизить',
    zoomOut: 'Отдалить',
    zoomControls: 'Управление масштабом',
    fit: 'Вписать',
    fitLabel: 'Вписать диаграмму в окно',
    actualSize: 'Исходный размер (100 %)',
    viewport: 'Диаграмма Mermaid. Перетаскивайте её или панорамируйте стрелками; Shift со стрелкой перемещает быстрее. Удерживая Ctrl, прокручивайте колесо для масштаба. Клавиши плюс и минус меняют масштаб, 0 вписывает диаграмму.',
    rendering: 'Рисуем диаграмму…',
    streaming: 'Диаграмма появится, когда ответ будет готов',
    diagramUnavailable: 'Диаграмма станет доступна после завершения ответа',
    emptyCode: 'В блоке нет кода Mermaid для отображения',
    retry: 'Попробовать построить диаграмму снова',
    errorTitle: 'Не удалось построить диаграмму',
    errorText: 'Ниже показан исходный код. Проверьте синтаксис Mermaid и нажмите «Диаграмма», чтобы попробовать снова.',
    hint: 'Перетаскивайте или используйте стрелки · Ctrl + колесо — масштаб',
  },
}

const MIN_SCALE = 0.1
const MAX_SCALE = 5
const SCALE_STEP = 1.25
const STAGE_OVERSCROLL = 24
const STAGE_MAX_HEIGHT = 520
const STAGE_MIN_HEIGHT = 140
const STAGE_NARROW_HEIGHT = 360
const STAGE_DEFAULT_HEIGHT = 220

let nextRenderId = 0
let mermaidPromise
let renderChain = Promise.resolve()

function getMermaid() {
  if (mermaidPromise === undefined) {
    mermaidPromise = import('mermaid').then(
      module => module.default ?? module,
      error => {
        mermaidPromise = undefined
        throw error
      },
    )
  }
  return mermaidPromise
}

/** Serialize Mermaid's global initialize + render pair across diagram cards. */
function enqueueMermaidRender(task) {
  const run = renderChain.then(task, task)
  renderChain = run.then(() => undefined, () => undefined)
  return run
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function clampScale(scale, fitScale) {
  return clamp(scale, Math.min(MIN_SCALE, fitScale), MAX_SCALE)
}

function computeGeometry(naturalWidth, naturalHeight, containerWidth) {
  if (!(containerWidth > 0) || !(naturalWidth > 0) || !(naturalHeight > 0)) {
    return { ready: false, fitScale: 1, stageHeight: STAGE_DEFAULT_HEIGHT, padding: 20, viewportWidth: 0 }
  }
  const maxStageHeight = containerWidth < 520 ? STAGE_NARROW_HEIGHT : STAGE_MAX_HEIGHT
  const padding = containerWidth < 360 ? 14 : 20
  const availableWidth = Math.max(40, containerWidth - 2 * padding)
  const availableHeight = maxStageHeight - 2 * padding
  let fitScale = Math.min(1, availableWidth / naturalWidth)
  let contentHeight = naturalHeight * fitScale
  if (contentHeight > availableHeight) {
    fitScale = availableHeight / naturalHeight
    contentHeight = naturalHeight * fitScale
  }
  return {
    ready: true,
    fitScale,
    padding,
    viewportWidth: containerWidth,
    stageHeight: Math.max(STAGE_MIN_HEIGHT, Math.ceil(contentHeight + 2 * padding)),
  }
}

function clampView(view, natural, geom) {
  if (!natural || !geom?.ready) return view
  const viewportWidth = geom.viewportWidth
  const viewportHeight = geom.stageHeight
  const scaledWidth = natural.width * view.scale
  const scaledHeight = natural.height * view.scale
  const excessWidth = scaledWidth - (viewportWidth - 2 * geom.padding)
  const excessHeight = scaledHeight - (viewportHeight - 2 * geom.padding)
  const maxX = excessWidth > 0 ? excessWidth / 2 + STAGE_OVERSCROLL : 0
  const maxY = excessHeight > 0 ? excessHeight / 2 + STAGE_OVERSCROLL : 0
  return {
    scale: view.scale,
    x: clamp(view.x, -maxX, maxX),
    y: clamp(view.y, -maxY, maxY),
  }
}

function normalizeSvg(rawSvg) {
  const holder = document.createElement('div')
  holder.innerHTML = rawSvg
  const svg = holder.querySelector('svg')
  if (!(svg instanceof SVGElement)) throw new Error('Mermaid returned no SVG element')
  let width = 0
  let height = 0
  const viewBox = svg.getAttribute('viewBox')
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/u).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      width = parts[2]
      height = parts[3]
    }
  }
  if (!(width > 0) || !(height > 0)) {
    width = Number.parseFloat(svg.getAttribute('width') ?? '')
    height = Number.parseFloat(svg.getAttribute('height') ?? '')
  }
  if (!(width > 0) || !(height > 0)) throw new Error('Mermaid returned an SVG without usable dimensions')
  width = Math.ceil(width)
  height = Math.ceil(height)
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.style.maxWidth = 'none'
  svg.style.width = `${width}px`
  svg.style.height = `${height}px`
  return { html: holder.innerHTML, width, height }
}

function formatRenderError(error) {
  let text = ''
  if (error && typeof error === 'object') {
    if (typeof error.message === 'string') text = error.message
    else if (typeof error.str === 'string') text = error.str
  }
  if (!text) text = String(error)
  text = text.trim()
  if (text.length > 1400) text = `${text.slice(0, 1400)}…`
  return text || 'Unknown rendering error'
}

async function copyToClipboard(root, text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the selection-based path for restricted Webviews.
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;'
    root.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    textarea.remove()
    return ok
  } catch {
    return false
  }
}

window.__ModuleLoader__.load({
  id: PACKAGE_NAME,
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement
    const Fragment = React.Fragment

    function SvgIcon({ size = 14, children }) {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          {children}
        </svg>
      )
    }

    function DiagramGlyph({ size = 14, className }) {
      return (
        <svg
          className={className}
          width={size}
          height={size}
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <rect x="1.3" y="6.2" width="5.5" height="5.6" rx="1.55" />
          <rect x="11.2" y="2.05" width="5.5" height="4.9" rx="1.45" />
          <rect x="11.2" y="11.05" width="5.5" height="4.9" rx="1.45" />
          <path d="M6.8 9h1.2c.55 0 .9-.4.9-.95V5.3c0-.42.34-.77.76-.77h1.54" />
          <path d="M6.8 9h1.2c.55 0 .9.4.9.95v2.75c0 .42.34.77.76.77h1.54" />
        </svg>
      )
    }

    function CodeGlyph() {
      return (
        <SvgIcon>
          <path d="M5.4 4.1 1.9 8l3.5 3.9" />
          <path d="M10.6 4.1 14.1 8l-3.5 3.9" />
          <path d="m9.25 2.7-2.5 10.6" />
        </SvgIcon>
      )
    }

    function CopyGlyph() {
      return (
        <SvgIcon>
          <rect x="5.4" y="5.3" width="8.2" height="8.2" rx="1.7" />
          <path d="M3.5 10.6h-.3A1.7 1.7 0 0 1 1.5 8.9V3.3c0-.94.76-1.7 1.7-1.7h5.6c.94 0 1.7.76 1.7 1.7v.2" />
        </SvgIcon>
      )
    }

    function CheckGlyph() {
      return (
        <SvgIcon>
          <path d="m3 8.35 3.05 3.05L13.1 4.4" />
        </SvgIcon>
      )
    }

    function PlusGlyph() {
      return (
        <SvgIcon>
          <path d="M8 3v10M3 8h10" />
        </SvgIcon>
      )
    }

    function MinusGlyph() {
      return (
        <SvgIcon>
          <path d="M3 8h10" />
        </SvgIcon>
      )
    }

    function FitGlyph() {
      return (
        <SvgIcon>
          <path d="M2.5 6V4.1c0-.88.72-1.6 1.6-1.6H6" />
          <path d="M10 2.5h1.9c.88 0 1.6.72 1.6 1.6V6" />
          <path d="M13.5 10v1.9c0 .88-.72 1.6-1.6 1.6H10" />
          <path d="M6 13.5H4.1c-.88 0-1.6-.72-1.6-1.6V10" />
          <rect x="5.5" y="5.5" width="5" height="5" rx="1.1" />
        </SvgIcon>
      )
    }

    function ClockGlyph({ className }) {
      return (
        <svg
          className={className}
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="8" cy="8" r="5.9" />
          <path d="M8 4.7V8l2.2 1.35" />
        </svg>
      )
    }

    function ErrorGlyph({ className }) {
      return (
        <svg
          className={className}
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="8" cy="8" r="6.15" />
          <path d="M8 4.65v4.15" />
          <circle cx="8" cy="11.35" r="0.78" fill="currentColor" stroke="none" />
        </svg>
      )
    }

    function MermaidFence({ code, streaming, useTheme, t }) {
      const tr = useCallback(key => {
        if (typeof t === 'function') {
          const translated = t(key)
          if (typeof translated === 'string' && translated !== key) return translated
        }
        return DICTS.en[key] ?? key
      }, [t])
      const theme = useTheme(snapshot => snapshot)
      const dark = theme.active.colorScheme === 'dark'

      const [mode, setMode] = useState('diagram')
      const [retryToken, setRetryToken] = useState(0)
      const [rendered, setRendered] = useState(null)
      const [status, setStatus] = useState('idle')
      const [error, setError] = useState(null)
      const [containerWidth, setContainerWidth] = useState(0)
      const [view, setView] = useState({ scale: 1, x: 0, y: 0 })
      const [dragging, setDragging] = useState(false)
      const [copyStatus, setCopyStatus] = useState(null)

      const rootRef = useRef(null)
      const stageRef = useRef(null)
      const renderedRef = useRef(rendered)
      const viewRef = useRef(view)
      const geomRef = useRef(null)
      const containerWidthRef = useRef(containerWidth)
      const manualRef = useRef(false)
      const panRef = useRef(null)
      const copyTimer = useRef(null)

      const hasCode = code.trim().length > 0
      const wantsDiagram = !streaming && mode === 'diagram' && hasCode
      const shown = wantsDiagram ? (error !== null ? 'error' : status === 'ready' && rendered ? 'diagram' : 'loading') : 'code'
      const diagramPressed = wantsDiagram && error === null
      const codePressed = !diagramPressed

      const geom = useMemo(
        () => (rendered ? computeGeometry(rendered.width, rendered.height, containerWidth) : null),
        [rendered, containerWidth],
      )
      geomRef.current = geom
      viewRef.current = view
      containerWidthRef.current = containerWidth
      if (rendered !== null) renderedRef.current = rendered

      const commitView = useCallback(next => {
        viewRef.current = next
        setView(next)
      }, [])

      // Measure the card's actual content width without touching host layout.
      useEffect(() => {
        const element = rootRef.current
        if (!element) return undefined
        const applyWidth = width => {
          if (!(width > 0)) return
          containerWidthRef.current = width
          setContainerWidth(previous => Math.abs(previous - width) < 0.5 ? previous : width)
        }
        applyWidth(element.clientWidth)
        if (typeof ResizeObserver === 'undefined') {
          const onResize = () => applyWidth(element.clientWidth)
          window.addEventListener('resize', onResize)
          return () => window.removeEventListener('resize', onResize)
        }
        const observer = new ResizeObserver(entries => {
          const entry = entries[entries.length - 1]
          if (entry) applyWidth(entry.contentRect.width)
        })
        observer.observe(element)
        return () => observer.disconnect()
      }, [])

      // Keep the diagram fitted until the reader zooms or pans; after that,
      // preserve the chosen scale and only keep the pan inside the frame.
      useEffect(() => {
        if (!rendered || !geom?.ready) return
        const previous = viewRef.current
        let next
        if (manualRef.current) {
          next = clampView(previous, rendered, geom)
        } else {
          next = { scale: geom.fitScale, x: 0, y: 0 }
        }
        if (next.scale !== previous.scale || next.x !== previous.x || next.y !== previous.y) {
          viewRef.current = next
          setView(next)
        }
      }, [rendered, geom])

      // Render only complete fences in diagram mode. While a reply streams,
      // code stays visible; the finished fence switches to its diagram unless
      // the reader explicitly picked Code.
      useEffect(() => {
        if (!wantsDiagram) return undefined
        const cached = renderedRef.current
        if (cached && cached.code === code && cached.theme === theme && cached.retry === retryToken) {
          setError(null)
          setStatus('ready')
          return undefined
        }
        let cancelled = false
        setStatus('loading')
        setError(null)
        renderedRef.current = null
        setRendered(null)
        ;(async () => {
          try {
            const mermaid = await getMermaid()
            if (cancelled) return
            // Let the theme presenter paint the new host palette before the
            // probe reads computed colors.
            await new Promise(resolve => requestAnimationFrame(() => resolve()))
            if (cancelled) return
            const root = rootRef.current
            if (!root) throw new Error('Diagram container is not mounted')
            const colors = readThemeColors(root)
            const computed = getComputedStyle(root)
            const fontFamily = computed.fontFamily || 'system-ui, sans-serif'
            const fontSize = clamp(Math.round(theme.fontSizes?.text ?? 14), 13, 18)
            const config = buildMermaidConfig(colors, { dark, fontFamily, fontSize })
            const id = `dshMermaid${++nextRenderId}`
            const result = await enqueueMermaidRender(async () => {
              mermaid.initialize(config)
              return mermaid.render(id, code)
            })
            if (cancelled) return
            if (typeof result?.svg !== 'string' || result.svg.trim() === '') {
              throw new Error('Mermaid returned an empty diagram')
            }
            const normalized = normalizeSvg(result.svg)
            const now = computeGeometry(normalized.width, normalized.height, containerWidthRef.current)
            manualRef.current = false
            const fitted = now.ready ? { scale: now.fitScale, x: 0, y: 0 } : { scale: 1, x: 0, y: 0 }
            viewRef.current = fitted
            setView(fitted)
            const next = {
              html: normalized.html,
              width: normalized.width,
              height: normalized.height,
              code,
              theme,
              retry: retryToken,
            }
            renderedRef.current = next
            setRendered(next)
            setStatus('ready')
          } catch (renderError) {
            if (cancelled) return
            renderedRef.current = null
            setRendered(null)
            setError(formatRenderError(renderError))
            setStatus('error')
          }
        })()
        return () => {
          cancelled = true
        }
      }, [wantsDiagram, code, theme, retryToken, dark])

      useEffect(() => () => {
        if (copyTimer.current !== null) clearTimeout(copyTimer.current)
      }, [])

      const zoomTo = useCallback((nextScale, clientX, clientY) => {
        const natural = renderedRef.current
        const geometry = geomRef.current
        const stage = stageRef.current
        if (!natural || !geometry?.ready || !stage) return
        const current = viewRef.current
        const scale = clampScale(nextScale, geometry.fitScale)
        if (Math.abs(scale - current.scale) < 0.0001) return
        let anchorX = 0
        let anchorY = 0
        if (typeof clientX === 'number' && typeof clientY === 'number') {
          const rect = stage.getBoundingClientRect()
          anchorX = clientX - rect.left - rect.width / 2
          anchorY = clientY - rect.top - rect.height / 2
        }
        const contentX = (anchorX - current.x) / current.scale
        const contentY = (anchorY - current.y) / current.scale
        const raw = {
          scale,
          x: anchorX - contentX * scale,
          y: anchorY - contentY * scale,
        }
        const next = clampView(raw, natural, geometry)
        manualRef.current = true
        commitView(next)
      }, [commitView])

      const zoomBy = useCallback(factor => {
        zoomTo(viewRef.current.scale * factor, undefined, undefined)
      }, [zoomTo])

      const fitView = useCallback(() => {
        const geometry = geomRef.current
        if (!geometry?.ready) return
        manualRef.current = false
        commitView({ scale: geometry.fitScale, x: 0, y: 0 })
      }, [commitView])

      const showActualSize = useCallback(() => {
        const natural = renderedRef.current
        const geometry = geomRef.current
        if (!natural || !geometry?.ready) return
        const scale = clampScale(1, geometry.fitScale)
        manualRef.current = true
        commitView(clampView({ scale, x: 0, y: 0 }, natural, geometry))
      }, [commitView])

      const panBy = useCallback((dx, dy) => {
        const natural = renderedRef.current
        const geometry = geomRef.current
        if (!natural || !geometry?.ready) return
        const current = viewRef.current
        const next = clampView(
          { scale: current.scale, x: current.x + dx, y: current.y + dy },
          natural,
          geometry,
        )
        if (next.x === current.x && next.y === current.y) return
        manualRef.current = true
        commitView(next)
      }, [commitView])

      // Ctrl/Cmd + wheel and trackpad pinch zoom around the pointer. A plain
      // wheel event is deliberately left alone so the chat can still scroll.
      useEffect(() => {
        if (shown !== 'diagram') return undefined
        const stage = stageRef.current
        if (!stage) return undefined
        const onWheel = event => {
          if (!event.ctrlKey && !event.metaKey) return
          event.preventDefault()
          const geometry = geomRef.current
          if (!geometry?.ready) return
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? geometry.stageHeight : 1
          const factor = clamp(Math.exp(-event.deltaY * unit * 0.0018), 0.55, 1.85)
          zoomTo(viewRef.current.scale * factor, event.clientX, event.clientY)
        }
        stage.addEventListener('wheel', onWheel, { passive: false })
        return () => stage.removeEventListener('wheel', onWheel)
      }, [shown, zoomTo])

      const onPointerDown = event => {
        if (event.button !== 0 || event.isPrimary === false) return
        if (!renderedRef.current || !geomRef.current?.ready) return
        event.preventDefault()
        try {
          // Pointerdown prevention keeps native text selection out of the
          // canvas; focus it explicitly so the pan/zoom keys work right after.
          event.currentTarget.focus({ preventScroll: true })
        } catch {
          // Focus options are an enhancement; focus still works without them.
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Pointer capture is an enhancement; dragging still works without it.
        }
        panRef.current = {
          id: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: viewRef.current.x,
          originY: viewRef.current.y,
        }
        setDragging(true)
      }

      const onPointerMove = event => {
        const pan = panRef.current
        if (!pan || pan.id !== event.pointerId) return
        const natural = renderedRef.current
        const geometry = geomRef.current
        if (!natural || !geometry?.ready) return
        const raw = {
          scale: viewRef.current.scale,
          x: pan.originX + event.clientX - pan.startX,
          y: pan.originY + event.clientY - pan.startY,
        }
        const next = clampView(raw, natural, geometry)
        if (next.x === viewRef.current.x && next.y === viewRef.current.y) return
        manualRef.current = true
        commitView(next)
      }

      const finishPan = event => {
        const pan = panRef.current
        if (!pan || pan.id !== event.pointerId) return
        panRef.current = null
        setDragging(false)
        try {
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        } catch {
          // Capture may already be released by the browser.
        }
      }

      const onLostPointerCapture = event => {
        if (panRef.current?.id === event.pointerId) {
          panRef.current = null
          setDragging(false)
        }
      }

      const onStageKeyDown = event => {
        if (event.altKey || event.metaKey) return
        const arrowStep = event.shiftKey ? 72 : 24
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          panBy(arrowStep, 0)
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          panBy(-arrowStep, 0)
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          panBy(0, arrowStep)
        } else if (event.key === 'ArrowDown') {
          event.preventDefault()
          panBy(0, -arrowStep)
        } else if (event.key === '+' || event.key === '=') {
          event.preventDefault()
          zoomBy(SCALE_STEP)
        } else if (event.key === '-' || event.key === '_') {
          event.preventDefault()
          zoomBy(1 / SCALE_STEP)
        } else if (event.key === '0') {
          event.preventDefault()
          fitView()
        }
      }

      const selectCode = () => {
        if (panRef.current) {
          panRef.current = null
          setDragging(false)
        }
        setMode('code')
      }

      const selectDiagram = () => {
        if (!hasCode || streaming) return
        if (error !== null) {
          setError(null)
          setStatus('loading')
          setRetryToken(value => value + 1)
        }
        setMode('diagram')
      }

      const handleCopy = () => {
        void (async () => {
          const root = rootRef.current
          const ok = root ? await copyToClipboard(root, code) : false
          setCopyStatus(ok ? 'copied' : 'error')
          if (copyTimer.current !== null) clearTimeout(copyTimer.current)
          copyTimer.current = setTimeout(() => {
            copyTimer.current = null
            setCopyStatus(null)
          }, 1700)
        })()
      }

      const minScale = geom?.ready ? Math.min(MIN_SCALE, geom.fitScale) : MIN_SCALE
      const canZoomOut = status === 'ready' && view.scale > minScale + 0.0001
      const canZoomIn = status === 'ready' && view.scale < MAX_SCALE - 0.0001
      const percent = Math.max(1, Math.round(view.scale * 100))
      const copyLabel = copyStatus === 'copied' ? tr('copied') : copyStatus === 'error' ? tr('copyFailed') : tr('copySource')
      const copyText = copyStatus === 'copied' ? tr('copied') : copyStatus === 'error' ? tr('copyFailed') : tr('copyShort')
      const diagramTitle = streaming
        ? tr('diagramUnavailable')
        : !hasCode
          ? tr('emptyCode')
          : error !== null
            ? tr('retry')
            : undefined

      const canvasStyle = rendered && geom?.ready
        ? {
            width: `${rendered.width}px`,
            height: `${rendered.height}px`,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale}) translate(${-rendered.width / 2}px, ${-rendered.height / 2}px)`,
          }
        : undefined

      return (
        <div
          ref={rootRef}
          className="dsh-mm-root"
          data-scheme={dark ? 'dark' : 'light'}
          data-dsh-mermaid=""
          data-dsh-mermaid-view={shown}
        >
          {/* Component-local styles are removed with the card; the prefix keeps
              every rule scoped away from host and other plugin UI. */}
          <style>{cssText}</style>
          <div className="dsh-mm-header" data-text-interaction-exclude="">
            <div className="dsh-mm-brand">
              <DiagramGlyph size={18} className="dsh-mm-brand-icon" />
              <span className="dsh-mm-title">Mermaid</span>
            </div>
            <div className="dsh-mm-actions">
              <button
                type="button"
                className="dsh-mm-btn dsh-mm-copy"
                aria-label={copyLabel}
                title={copyLabel}
                data-state={copyStatus ?? undefined}
                onClick={handleCopy}
                data-text-interaction-exclude=""
              >
                {copyStatus === 'copied' ? <CheckGlyph /> : copyStatus === 'error' ? <ErrorGlyph /> : <CopyGlyph />}
                <span className="dsh-mm-copy-label">{copyText}</span>
              </button>
              <div className="dsh-mm-segmented" role="group" aria-label={tr('viewMode')}>
                <button
                  type="button"
                  className="dsh-mm-seg"
                  aria-pressed={diagramPressed}
                  disabled={streaming || !hasCode}
                  title={diagramTitle}
                  onClick={selectDiagram}
                  data-text-interaction-exclude=""
                >
                  <DiagramGlyph />
                  <span>{tr('diagram')}</span>
                </button>
                <button
                  type="button"
                  className="dsh-mm-seg"
                  aria-pressed={codePressed}
                  title={tr('code')}
                  onClick={selectCode}
                  data-text-interaction-exclude=""
                >
                  <CodeGlyph />
                  <span>{tr('code')}</span>
                </button>
              </div>
              <span className="dsh-mm-sr" role="status" aria-live="polite">
                {copyStatus === 'copied' ? tr('copied') : copyStatus === 'error' ? tr('copyFailed') : ''}
              </span>
            </div>
          </div>

          {shown === 'diagram' && rendered && (
            <>
              <div
                ref={stageRef}
                className="dsh-mm-viewport"
                style={{ '--dsh-mm-stage-height': `${geom?.stageHeight ?? STAGE_DEFAULT_HEIGHT}px` }}
                role="region"
                tabIndex={0}
                aria-label={tr('viewport')}
                title={tr('hint')}
                data-dragging={dragging ? 'true' : undefined}
                data-text-interaction-exclude=""
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={finishPan}
                onPointerCancel={finishPan}
                onLostPointerCapture={onLostPointerCapture}
                onKeyDown={onStageKeyDown}
              >
                <div className="dsh-mm-canvas" style={canvasStyle}>
                  <div
                    className="dsh-mm-svg"
                    // Mermaid renders under securityLevel: strict, which sanitizes
                    // labels before this SVG enters the document.
                    dangerouslySetInnerHTML={{ __html: rendered.html }}
                  />
                </div>
              </div>
              <div className="dsh-mm-footer" data-text-interaction-exclude="">
                <div className="dsh-mm-zoom" role="group" aria-label={tr('zoomControls')}>
                  <button
                    type="button"
                    className="dsh-mm-btn dsh-mm-icon-btn"
                    aria-label={tr('zoomOut')}
                    title={tr('zoomOut')}
                    disabled={!canZoomOut}
                    onClick={() => zoomBy(1 / SCALE_STEP)}
                  >
                    <MinusGlyph />
                  </button>
                  <button
                    type="button"
                    className="dsh-mm-btn dsh-mm-percent"
                    aria-label={`${tr('actualSize')} — ${percent}%`}
                    title={tr('actualSize')}
                    onClick={showActualSize}
                  >
                    {percent}%
                  </button>
                  <button
                    type="button"
                    className="dsh-mm-btn dsh-mm-icon-btn"
                    aria-label={tr('zoomIn')}
                    title={tr('zoomIn')}
                    disabled={!canZoomIn}
                    onClick={() => zoomBy(SCALE_STEP)}
                  >
                    <PlusGlyph />
                  </button>
                  <span className="dsh-mm-divider" aria-hidden="true" />
                  <button
                    type="button"
                    className="dsh-mm-btn dsh-mm-fit"
                    aria-label={tr('fitLabel')}
                    title={tr('fitLabel')}
                    onClick={fitView}
                  >
                    <FitGlyph />
                    <span>{tr('fit')}</span>
                  </button>
                </div>
                <span className="dsh-mm-hint" aria-hidden="true">{tr('hint')}</span>
              </div>
            </>
          )}

          {shown === 'loading' && (
            <div className="dsh-mm-state" role="status" aria-live="polite">
              <span className="dsh-mm-spinner" aria-hidden="true" />
              <span>{tr('rendering')}</span>
            </div>
          )}

          {shown === 'error' && (
            <>
              <div className="dsh-mm-error" role="alert">
                <ErrorGlyph className="dsh-mm-error-icon" />
                <div className="dsh-mm-error-body">
                  <strong className="dsh-mm-error-title">{tr('errorTitle')}</strong>
                  <p className="dsh-mm-error-text">{tr('errorText')}</p>
                  {error && <pre className="dsh-mm-error-detail">{error}</pre>}
                </div>
              </div>
              <div className="dsh-mm-code">
                <pre tabIndex={0} data-text-interaction-exclude="">{code}</pre>
              </div>
            </>
          )}

          {shown === 'code' && (
            <>
              {streaming && (
                <div className="dsh-mm-note" role="status">
                  <ClockGlyph />
                  <span>{tr('streaming')}</span>
                </div>
              )}
              <div className="dsh-mm-code">
                <pre tabIndex={0} data-text-interaction-exclude="">{code}</pre>
              </div>
            </>
          )}
        </div>
      )
    }

    return {
      inject: ['slots', 'theme', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTS), 'mermaid-diagrams: dictionaries')
        ctx.slots.inject(SLOT_NAME, () => ctx.slots.register({
          name: SLOT_NAME,
          key: 'mermaid',
          id: LAYER_ID,
          order: 0,
          locale: NS,
        }, MermaidFence))
      },
    }
  },
})
