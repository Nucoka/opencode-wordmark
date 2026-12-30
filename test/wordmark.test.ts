import assert from "node:assert/strict"
import { test } from "node:test"
import {
  DEFAULT_SETTINGS,
  IMPORTED_JPG,
  IMPORTED_PNG,
  IMPORTED_PREFIX,
  IMPORT_MAX_SIZE,
  encodePowerShellCommand,
  importedImagePath,
  importImageScript,
  isAnimatedGif,
  packUniforms,
  parseSettings,
  powershellArgs,
  sameSettings,
} from "../gui/wordmark.ts"

test("parseSettings falls back to defaults for garbage", () => {
  assert.deepEqual(parseSettings(undefined), DEFAULT_SETTINGS)
  assert.deepEqual(parseSettings("nope"), DEFAULT_SETTINGS)
  assert.deepEqual(parseSettings({ fit: "weird", layout: "x", sidebarW: Number.NaN, topSlot: -5 }), {
    ...DEFAULT_SETTINGS,
    topSlot: 0,
  })
})

test("parseSettings clamps geometry and accepts only imported sources", () => {
  const parsed = parseSettings({
    enabled: false,
    fit: "cover",
    layout: "top",
    sidebarOpen: false,
    sidebarW: 9999,
    topSlot: 500,
    debugBar: true,
    source: `${IMPORTED_PREFIX}${IMPORTED_PNG}`,
  })
  assert.deepEqual(parsed, {
    enabled: false,
    fit: "cover",
    layout: "top",
    sidebarOpen: false,
    sidebarW: 640,
    topSlot: 80,
    debugBar: true,
    source: `wm-file:${IMPORTED_PNG}`,
    zoomPct: 100,
    offsetXPct: 0,
    offsetYPct: 0,
    opacityPct: 100,
    radius: 0,
  })
  assert.equal(parseSettings({ source: "https://example.com/logo.png" }).source, "")
  assert.equal(parseSettings({ source: "wm-file:../secret.png" }).source, "")
  assert.equal(parseSettings({ source: "wm-file:C:/Windows/win.ini" }).source, "")
  assert.equal(sameSettings(parsed, { ...parsed }), true)
  assert.equal(sameSettings(parsed, { ...parsed, fit: "contain" }), false)
})

test("importedImagePath normalizes separators", () => {
  assert.equal(importedImagePath(`${IMPORTED_PREFIX}${IMPORTED_JPG}`), IMPORTED_JPG)
  assert.equal(importedImagePath("WM-FILE:\\wordmark\\picked.png"), "wordmark/picked.png")
  assert.equal(importedImagePath("fc-file:wallpapers/picked.jpg"), null)
  assert.equal(importedImagePath("wm-file:"), null)
})

test("packUniforms matches the draft layout on desktop", () => {
  // 1920x1040 window, side tabs, sidebar open (240), Full Custom's 10 pt window.top spacer.
  const side = packUniforms(parseSettings({}), false)
  assert.deepEqual(side.slice(0, 6), [240, 36 + 1 + 10, 8, 8, 1, 0])

  const closed = packUniforms(parseSettings({ sidebarOpen: false, fit: "cover" }), false)
  assert.deepEqual(closed.slice(0, 6), [0, 47, 8, 8, 0, 0])

  const top = packUniforms(parseSettings({ layout: "top", topSlot: 0, debugBar: true, fit: "stretch" }), false)
  assert.deepEqual(top.slice(0, 6), [0, 45, 8, 8, 2, 1])

  const narrow = packUniforms(parseSettings({}), true)
  assert.deepEqual(narrow.slice(0, 4), [0, 55, 1, 8])
})

test("parseSettings clamps picture tuning and packUniforms carries it to slots 6..10", () => {
  const clamped = parseSettings({ zoomPct: 9999, offsetXPct: -999, opacityPct: 0, radius: -3 })
  assert.equal(clamped.zoomPct, 250)
  assert.equal(clamped.offsetXPct, -40)
  assert.equal(clamped.offsetYPct, 0)
  assert.equal(clamped.opacityPct, 10)
  assert.equal(clamped.radius, 0)

  const packed = packUniforms(
    parseSettings({ zoomPct: 150, offsetXPct: 10, offsetYPct: -20, opacityPct: 50, radius: 12 }),
    false,
  )
  assert.deepEqual(packed.slice(6), [1.5, 0.1, -0.2, 0.5, 12])

  // Defaults must reproduce the pre-tuning behaviour exactly: zoom 1, no shift, opaque, square.
  assert.deepEqual(packUniforms(parseSettings({}), false).slice(6), [1, 0, 0, 1, 0])

  const base = parseSettings({})
  assert.equal(sameSettings(base, { ...base, radius: 4 }), false)
  assert.equal(sameSettings(base, { ...base, zoomPct: 100 }), true)
})

test("powershellArgs encode the script as UTF-16LE base64", () => {
  const args = powershellArgs("echo ok")
  assert.deepEqual(args.slice(0, 4), ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden"])
  assert.equal(args[4], "-EncodedCommand")
  assert.equal(args[5], encodePowerShellCommand("echo ok"))
  assert.equal(Buffer.from(args[5], "base64").toString("utf16le"), "echo ok")
})

test("importImageScript keeps transparency as PNG and escapes the path", () => {
  const script = importImageScript("C:\\Users\\O'Brien\\logo.png", IMPORT_MAX_SIZE)
  assert.match(script, /\$src = 'C:\\Users\\O''Brien\\logo\.png'/)
  assert.match(script, new RegExp(`\\$max = ${IMPORT_MAX_SIZE}`))
  assert.match(script, /IsAlphaPixelFormat/)
  assert.match(script, /ImageFormat\]::Png/)
  assert.match(script, /image\/jpeg/)
  // CLI must stay ASCII: the script is sent through -EncodedCommand and never shown.
  assert.match(script, /^[\x00-\x7f]*$/)
})

function gifWithFrames(frames: number): Uint8Array {
  const bytes: number[] = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0]
  for (let i = 0; i < frames; i++) {
    // Image descriptor: 1,0,1,0, packed=0, then LZW min code size 2 and an empty sub-block terminator.
    bytes.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0)
    bytes.push(2, 0)
  }
  bytes.push(0x3b)
  return new Uint8Array(bytes)
}

test("isAnimatedGif only flags multi-frame GIFs", () => {
  assert.equal(isAnimatedGif(gifWithFrames(1)), false)
  assert.equal(isAnimatedGif(gifWithFrames(2)), true)
  assert.equal(isAnimatedGif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), false)
  assert.equal(isAnimatedGif(null), false)
})
