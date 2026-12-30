// Pure helpers for the Wordmark plugin: settings, draft-page geometry (logical points),
// and the Windows PowerShell importer that keeps transparency (PNG) or re-encodes to JPEG.

export type Fit = "cover" | "contain" | "stretch"
export type TabLayoutSetting = "side" | "top"

export interface Settings {
  enabled: boolean
  fit: Fit
  /** `wm-file:<relative plugin-data path>`, or `""` when no picture is chosen. */
  source: string
  /** Picture scale inside the wordmark box, percent (50..250, default 100 = the fit mode's own size). */
  zoomPct: number
  /** Horizontal picture shift, percent of the box width (-40..40, default 0). */
  offsetXPct: number
  /** Vertical picture shift, percent of the box height (-40..40, default 0). */
  offsetYPct: number
  /** Picture opacity, percent (10..100, default 100). */
  opacityPct: number
  /** Corner radius of the picture box in pt (0..48, default 0 = square corners). */
  radius: number
  /** Titlebar layout of the app: side tabs have a 36 pt row and a left sidebar, top tabs a 44 pt row. */
  layout: TabLayoutSetting
  sidebarOpen: boolean
  /** Sidebar width in pt (app range 136..640, default 240). */
  sidebarW: number
  /** Height of the `window.top` plugin slot under the titlebar (Full Custom adds a 10 pt spacer). */
  topSlot: number
  /** The 28 pt debug status bar at the bottom of the panel. */
  debugBar: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  fit: "contain",
  source: "",
  zoomPct: 100,
  offsetXPct: 0,
  offsetYPct: 0,
  opacityPct: 100,
  radius: 0,
  layout: "side",
  sidebarOpen: true,
  sidebarW: 240,
  topSlot: 10,
  debugBar: false,
}

export const FIT_ITEMS = [
  { id: "cover", label: "Заполнить" },
  { id: "contain", label: "Вместить" },
  { id: "stretch", label: "Растянуть" },
]

export const LAYOUT_ITEMS = [
  { id: "side", label: "Боковые вкладки" },
  { id: "top", label: "Верхние вкладки" },
]

export const IMAGE_EXTENSIONS: readonly string[] = ["jpg", "jpeg", "png", "bmp", "gif"]
export const IMPORTED_PREFIX = "wm-file:"
export const IMPORTED_PNG = "wordmark/picked.png"
export const IMPORTED_JPG = "wordmark/picked.jpg"
/** Longest side kept by the importer; the wordmark box is at most 576 pt wide. */
export const IMPORT_MAX_SIZE = 2048

const FIT_CODE: Record<Fit, number> = { cover: 0, contain: 1, stretch: 2 }

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number.NaN
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/** Relative plugin-data path for a `wm-file:` source, or null for anything else / unsafe paths. */
export function importedImagePath(source: string): string | null {
  const trimmed = source.trim()
  if (trimmed.slice(0, IMPORTED_PREFIX.length).toLowerCase() !== IMPORTED_PREFIX) return null
  const rel = trimmed.slice(IMPORTED_PREFIX.length).replace(/\\/g, "/").replace(/^\/+/, "")
  if (!rel || rel.includes("..") || rel.includes(":")) return null
  return rel
}

export function parseSettings(value: unknown): Settings {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {}
  const fit: Fit = raw.fit === "cover" || raw.fit === "stretch" || raw.fit === "contain" ? raw.fit : DEFAULT_SETTINGS.fit
  const layout: TabLayoutSetting = raw.layout === "top" || raw.layout === "side" ? raw.layout : DEFAULT_SETTINGS.layout
  const source = typeof raw.source === "string" && importedImagePath(raw.source) !== null ? raw.source.trim() : ""
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_SETTINGS.enabled,
    fit,
    source,
    zoomPct: Math.round(clampNumber(raw.zoomPct, 50, 250, DEFAULT_SETTINGS.zoomPct)),
    offsetXPct: Math.round(clampNumber(raw.offsetXPct, -40, 40, DEFAULT_SETTINGS.offsetXPct)),
    offsetYPct: Math.round(clampNumber(raw.offsetYPct, -40, 40, DEFAULT_SETTINGS.offsetYPct)),
    opacityPct: Math.round(clampNumber(raw.opacityPct, 10, 100, DEFAULT_SETTINGS.opacityPct)),
    radius: Math.round(clampNumber(raw.radius, 0, 48, DEFAULT_SETTINGS.radius)),
    layout,
    sidebarOpen: typeof raw.sidebarOpen === "boolean" ? raw.sidebarOpen : DEFAULT_SETTINGS.sidebarOpen,
    sidebarW: Math.round(clampNumber(raw.sidebarW, 136, 640, DEFAULT_SETTINGS.sidebarW)),
    topSlot: Math.round(clampNumber(raw.topSlot, 0, 80, DEFAULT_SETTINGS.topSlot)),
    debugBar: typeof raw.debugBar === "boolean" ? raw.debugBar : DEFAULT_SETTINGS.debugBar,
  }
}

export function sameSettings(a: Settings, b: Settings): boolean {
  return (
    a.enabled === b.enabled &&
    a.fit === b.fit &&
    a.source === b.source &&
    a.zoomPct === b.zoomPct &&
    a.offsetXPct === b.offsetXPct &&
    a.offsetYPct === b.offsetYPct &&
    a.opacityPct === b.opacityPct &&
    a.radius === b.radius &&
    a.layout === b.layout &&
    a.sidebarOpen === b.sidebarOpen &&
    a.sidebarW === b.sidebarW &&
    a.topSlot === b.topSlot &&
    a.debugBar === b.debugBar
  )
}

/**
 * Parameters for `wordmark.wgsl` (`rune_param(0..10)`): main_x, panel top, panel side inset,
 * panel bottom inset, fit code, debug-bar flag (logical points), then picture zoom (factor),
 * shift X/Y (box fractions), opacity (0..1) and corner radius (pt). The shader guards every
 * newer slot so a host that only fills 0..7 degrades to the plain defaults.
 */
export function packUniforms(settings: Settings, narrow: boolean): number[] {
  const side = settings.layout === "side" && !narrow
  const mainX = side && settings.sidebarOpen ? settings.sidebarW : 0
  // Windows row: 36 pt in side-tabs layout, 44 pt in top tabs; the panel sits 1 pt under it.
  const rowH = side ? 36 : 44
  const chromeTop = rowH + 1 + settings.topSlot
  const insetX = narrow ? 1 : 8
  return [
    mainX,
    chromeTop,
    insetX,
    8,
    FIT_CODE[settings.fit],
    settings.debugBar ? 1 : 0,
    settings.zoomPct / 100,
    settings.offsetXPct / 100,
    settings.offsetYPct / 100,
    settings.opacityPct / 100,
    settings.radius,
  ]
}

/** True when the encoded image is a GIF carrying more than one frame, so the host plays it as an animation. */
export function isAnimatedGif(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.length < 14) return false
  if (bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x38) return false
  const skipSubBlocks = (p: number): number => {
    while (p < bytes.length) {
      const size = bytes[p++]
      if (!size) return p
      p += size
    }
    return p
  }
  const flags = bytes[10]
  let p = 13
  if (flags & 0x80) p += 3 * (1 << ((flags & 0x07) + 1))
  let frames = 0
  while (p < bytes.length) {
    const block = bytes[p++]
    if (block === 0x3b) break
    if (block === 0x21) {
      p = skipSubBlocks(p + 1)
    } else if (block === 0x2c) {
      if (++frames > 1) return true
      if (p + 9 > bytes.length) return false
      const local = bytes[p + 8]
      p += 9
      if (local & 0x80) p += 3 * (1 << ((local & 0x07) + 1))
      p = skipSubBlocks(p + 1)
    } else {
      break
    }
  }
  return false
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function base64FromBytes(bytes: readonly number[]): string {
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    const n = (a << 16) | (b << 8) | c
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "="
    out += i + 2 < bytes.length ? B64[n & 63] : "="
  }
  return out
}

/** Encodes a script for `powershell.exe -EncodedCommand` (base64 of UTF-16LE, no BOM). */
export function encodePowerShellCommand(script: string): string {
  const bytes: number[] = []
  for (let i = 0; i < script.length; i++) {
    const code = script.charCodeAt(i)
    bytes.push(code & 0xff, (code >> 8) & 0xff)
  }
  return base64FromBytes(bytes)
}

/** Arguments for a hidden, non-interactive `powershell.exe` running `script` via `-EncodedCommand`. */
export function powershellArgs(script: string): string[] {
  return ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encodePowerShellCommand(script)]
}

function psLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/**
 * PowerShell: decodes an image file, applies EXIF orientation, scales it down to `maxSize` px and
 * writes it to stdout as PNG (sources with an alpha channel keep transparency) or JPEG (opaque).
 * Animated GIFs are passed through untouched.
 */
export function importImageScript(srcPath: string, maxSize: number): string {
  const max = Math.max(64, Math.round(Number.isFinite(maxSize) ? maxSize : IMPORT_MAX_SIZE))
  return `$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Drawing
  $src = ${psLiteral(srcPath)}
  $max = ${max}
  $item = Get-Item -LiteralPath $src
  if ($item.Length -gt 64MB) { throw 'image file is too large (over 64 MB)' }
  $head = New-Object byte[] 6
  $fs = [System.IO.File]::OpenRead($src)
  try { [void]$fs.Read($head, 0, 6) } finally { $fs.Dispose() }
  if ($head[0] -eq 0x47 -and $head[1] -eq 0x49 -and $head[2] -eq 0x46 -and $head[3] -eq 0x38 -and $item.Length -le 48MB) {
    $probe = [System.Drawing.Image]::FromFile($src)
    try { $frames = $probe.GetFrameCount([System.Drawing.Imaging.FrameDimension]::Time) } finally { $probe.Dispose() }
    if ($frames -gt 1) {
      $raw = [System.IO.File]::ReadAllBytes($src)
      $stream = [Console]::OpenStandardOutput()
      $stream.Write($raw, 0, $raw.Length)
      $stream.Flush()
      exit 0
    }
  }
  $img = [System.Drawing.Image]::FromFile($src)
  try {
    $w = $img.Width
    $h = $img.Height
    if ($w -lt 1 -or $h -lt 1) { throw 'invalid image size' }
    if ([double]$w * [double]$h -gt 80000000) { throw 'image is too large (over 80 megapixels)' }
    try {
      if ($img.PropertyIdList -contains 0x0112) {
        $o = [BitConverter]::ToUInt16($img.GetPropertyItem(0x0112).Value, 0)
        switch ($o) {
          2 { $img.RotateFlip([System.Drawing.RotateFlipType]::RotateNoneFlipX) }
          3 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone) }
          4 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipX) }
          5 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipX) }
          6 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
          7 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipX) }
          8 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
        }
      }
    } catch { }
    $w = $img.Width
    $h = $img.Height
    $hasAlpha = [System.Drawing.Image]::IsAlphaPixelFormat($img.PixelFormat)
    $scale = [Math]::Min(1.0, $max / [Math]::Max($w, $h))
    $nw = [int][Math]::Max(1, [Math]::Round($w * $scale))
    $nh = [int][Math]::Max(1, [Math]::Round($h * $scale))
    $fmt = [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
    $bmp = New-Object System.Drawing.Bitmap $nw, $nh, $fmt
    try {
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      try {
        if ($hasAlpha) { $g.Clear([System.Drawing.Color]::Transparent) } else { $g.Clear([System.Drawing.Color]::White) }
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.DrawImage($img, 0, 0, $nw, $nh)
      } finally { $g.Dispose() }
      $stream = New-Object System.IO.MemoryStream
      try {
        if ($hasAlpha) {
          $bmp.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        } else {
          $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
          if (-not $codec) { throw 'no JPEG encoder' }
          $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
          $ep.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]92)
          $bmp.Save($stream, $codec, $ep)
        }
        $bytes = $stream.ToArray()
      } finally { $stream.Dispose() }
    } finally { $bmp.Dispose() }
  } finally { $img.Dispose() }
  $out = [Console]::OpenStandardOutput()
  $out.Write($bytes, 0, $bytes.Length)
  $out.Flush()
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}`
}
