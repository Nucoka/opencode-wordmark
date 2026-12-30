import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import {
  FIT_ITEMS,
  IMAGE_EXTENSIONS,
  IMPORTED_JPG,
  IMPORTED_PNG,
  IMPORTED_PREFIX,
  IMPORT_MAX_SIZE,
  LAYOUT_ITEMS,
  importedImagePath,
  importImageScript,
  isAnimatedGif,
  packUniforms,
  parseSettings,
  powershellArgs,
  sameSettings,
  type Fit,
  type Settings,
} from "./wordmark.ts"

interface RowMeta {
  id: string
  title: string
  description?: string
}

const ROW: Record<string, RowMeta> = {
  enabled: {
    id: "wm-enabled",
    title: "Включить Wordmark",
    description:
      "Заменяет надпись opencode на экране новой сессии выбранной картинкой. Выключение возвращает стандартный логотип.",
  },
  pick: {
    id: "wm-pick",
    title: "Картинка",
    description:
      "Откроет системный диалог выбора файла (JPG, PNG, BMP, GIF). PNG сохраняет прозрачность, большие картинки уменьшаются до " +
      `${IMPORT_MAX_SIZE} px, файл сохраняется в данных плагина — путь прописывать не нужно.`,
  },
  status: { id: "wm-status", title: "Состояние", description: "Загрузка, размеры или ошибка." },
  preview: { id: "wm-preview", title: "Предпросмотр", description: "Как картинка выглядит на месте логотипа." },
  fit: {
    id: "wm-fit",
    title: "Вписывание",
    description: "Заполнить — заполнить рамку логотипа с обрезкой краёв (cover), Вместить — показать целиком (contain), Растянуть — растянуть на рамку.",
  },
  zoom: {
    id: "wm-zoom",
    title: "Масштаб",
    description: "Увеличивает или уменьшает картинку внутри рамки логотипа (%). В режиме «Заполнить» значения выше 100% сильнее обрезают края.",
  },
  offsetX: {
    id: "wm-offset-x",
    title: "Сдвиг ↔",
    description: "Сдвигает картинку влево/вправо внутри рамки, в процентах от её ширины. Удобно подгонять обрезку в режиме «Заполнить».",
  },
  offsetY: {
    id: "wm-offset-y",
    title: "Сдвиг ↕",
    description: "Сдвигает картинку вверх/вниз внутри рамки, в процентах от её высоты. Удобно подгонять обрезку в режиме «Заполнить».",
  },
  opacity: {
    id: "wm-opacity",
    title: "Прозрачность",
    description: "Насколько картинка непрозрачная (%). Ниже 100% — картинка становится полупрозрачной, как фоновая.",
  },
  radius: {
    id: "wm-radius",
    title: "Скругление углов",
    description: "Радиус углов рамки картинки в точках. 0 — прямыe углы, как у стандартного логотипа.",
  },
  clear: { id: "wm-clear", title: "Убрать картинку", description: "Удаляет сохранённую картинку и возвращает стандартный логотип." },
  shader: { id: "wm-shader", title: "Шейдер", description: "Состояние WGSL-шейдера (нужен OpenCode Desktop с capability shaders)." },
  presets: {
    id: "wm-presets",
    title: "Пресеты раскладки",
    description: "Готовые сочетания настроек геометрии: вкладки приложения — боковые или верхние — и открыта ли левая панель. Выберите свой вариант в один клик.",
  },
  layout: {
    id: "wm-layout",
    title: "Вкладки",
    description: "Раскладка вкладок приложения: от неё зависит высота полосы заголовка (36 pt для боковых, 44 pt для верхних) и наличие боковой панели.",
  },
  sidebarOpen: {
    id: "wm-sidebar-open",
    title: "Боковая панель открыта",
    description: "Если панель слева свёрнута, логотип смещается к левому краю — включите/выключите, чтобы совпасть с раскладкой.",
  },
  sidebarW: { id: "wm-sidebar-width", title: "Ширина боковой панели", description: "Ширина панели слева в точках (по умолчанию 240)." },
  topSlot: {
    id: "wm-top-slot",
    title: "Отступ сверху под слотом window.top",
    description: "Высота плагинного слота под заголовком. Full Custom добавляет туда 10 pt; без него — 0.",
  },
  debugBar: {
    id: "wm-debug-bar",
    title: "Нижняя панель отладки",
    description: "28-точечная полоса отладки внизу окна уменьшает высоту страницы новой сессии.",
  },
  narrow: {
    id: "wm-narrow",
    title: "Узкое окно",
    description: "В окне уже 768 pt плагин отключается и остаётся стандартный логотип.",
  },
}

const ROW_LIST: RowMeta[] = Object.keys(ROW).map((key) => ROW[key])

const PLUGIN_ICON = "photo"

function shaderStatusLabel(status: ShaderStatus): string {
  if (status === "ready") return "Готов"
  if (status === "pending") return "Компилируется…"
  if (status === "failed") return "Ошибка компиляции шейдера"
  if (status === "missing") return "Шейдер не загружен (нужен OpenCode Desktop и capability shaders)"
  return String(status)
}

export default plugin.defineWindow((ctx) => {
  const Store = ctx.GetService("Store")
  const Shaders = ctx.GetService("Shaders")
  const Images = ctx.GetService("Images")
  const Layout = ctx.GetService("Layout")
  const App = ctx.GetService("App")
  const Process = ctx.GetService("Process")
  const Workspace = ctx.GetService("Workspace")

  const saved = Store.Value<unknown>("settings", ctx.options)
  let settings = parseSettings(saved.Get())
  const changed = ctx.CreateSignal()

  const shaderId = Shaders.Load("wordmark.wgsl")
  const uniformId = shaderId ? Shaders.Uniforms(packUniforms(settings, Layout.Narrow())) : null

  let shaderContribution: Contribution | null = null
  let shaderKey = ""
  let shaderStructureKey = ""
  let windowSlept = false
  let imageSource = ""
  let imageId: ImageId | null = null
  let imageAnimated = false
  let imageKind = ""
  let imageError = ""
  let imageToken = 0
  let picking = false
  let pickStatus = ""

  function save(next: Settings): void {
    saved.Set(next)
  }

  // Applies a mutation, clamped and rounded through parseSettings; skips no-op saves. Returns the settings now in effect.
  function update(mutate: (current: Settings) => unknown): Settings {
    const next = parseSettings(mutate(settings))
    if (sameSettings(next, settings)) return settings
    settings = next
    save(next)
    return next
  }

  function releaseImage(): void {
    if (imageId) Images.Release(imageId)
    imageId = null
  }

  function syncImage(): void {
    const source = settings.source
    if (source === imageSource) return
    imageSource = source
    imageError = ""
    imageAnimated = false
    imageKind = ""
    const token = ++imageToken
    releaseImage()
    if (!source) return
    const rel = importedImagePath(source)
    if (rel === null) return
    App.ReadDataBytesAsync(rel).then(
      (bytes) => {
        if (token !== imageToken || imageSource !== source) return
        if (!bytes || bytes.length === 0) {
          imageError = "Файл картинки не найден — выберите файл заново"
        } else {
          try {
            const loaded = Images.FromEncoded(bytes)
            if (loaded) {
              imageId = loaded
              imageAnimated = isAnimatedGif(bytes)
              imageKind =
                bytes[0] === 0x89 && bytes[1] === 0x50
                  ? "PNG"
                  : bytes[0] === 0xff && bytes[1] === 0xd8
                    ? "JPEG"
                    : bytes[0] === 0x47 && bytes[1] === 0x49
                      ? "GIF"
                      : bytes[0] === 0x52 && bytes[3] === 0x46
                        ? "WebP"
                        : "картинка"
              // The decode lands asynchronously; attach the shader once it is ready,
              // not whenever the next unrelated event happens to fire.
              watchImageReady(token, source)
            } else imageError = "Не удалось декодировать картинку"
          } catch (error) {
            imageError = `Ошибка загрузки: ${String(error)}`
          }
        }
        syncShader()
        changed.Fire()
      },
      (error: unknown) => {
        if (token !== imageToken || imageSource !== source) return
        imageError = `Ошибка чтения файла картинки: ${String(error)}`
        syncShader()
        changed.Fire()
      },
    )
  }

  // Images decode off the UI thread: FromEncoded hands back a "loading" handle and nothing
  // reports when it lands outside a render, so poll the state on the frame clock for a
  // bounded while and attach the shader as soon as the picture is ready. This is what makes
  // the picture appear on the draft page it was opened on, instead of whenever the next
  // unrelated focus/route event happens to re-run syncShader.
  function watchImageReady(token: number, source: string): void {
    task.spawn(async () => {
      for (let i = 0; i < 240; i++) {
        if (token !== imageToken || imageSource !== source || !imageId) return
        if (Images.State(imageId).status !== "loading") break
        await task.wait(0.05)
      }
      if (token !== imageToken || imageSource !== source) return
      syncShader()
      changed.Fire()
    })
  }

  function withdrawShader(): void {
    if (!shaderContribution) return
    shaderContribution.Withdraw()
    shaderContribution = null
    shaderKey = ""
    shaderStructureKey = ""
  }

  function syncShader(): void {
    const narrow = Layout.Narrow()
    const packed = packUniforms(settings, narrow)
    if (uniformId) Shaders.SetUniforms(uniformId, packed)
    const id = imageId
    const loaded = id !== null && Images.State(id).status === "loaded"
    const active = shaderId !== null && settings.enabled && !narrow && loaded && id !== null && App.Route().kind === "draft"
    if (!active) {
      withdrawShader()
      return
    }
    // Animated GIFs keep the frame clock running so their frames advance.
    const clock = imageAnimated
    const key = `${id}|${settings.fit}|${clock ? 1 : 0}|${packed.join(",")}`
    if (shaderContribution && key === shaderKey) return
    // The texture and the clock did not change — only the uniform values did (geometry
    // sliders, fit, tuning). The live uniform block above already carries the new values,
    // so keep the contribution instead of withdrawing and re-attaching (which flickered
    // the picture on every slider tick).
    const structureKey = `${id}|${clock ? 1 : 0}`
    if (shaderContribution && uniformId && structureKey === shaderStructureKey) {
      shaderKey = key
      return
    }
    withdrawShader()
    shaderKey = key
    shaderStructureKey = structureKey
    shaderContribution = Shaders.SetWindowShader("content", {
      shader: shaderId,
      uniformId: uniformId ?? undefined,
      uniforms: packed,
      textures: [{ image: id, fit: "stretch" }],
      clock,
      pending: "unshaded",
      order: 0,
    })
  }

  function syncAll(): void {
    syncImage()
    syncShader()
  }

  function applySource(source: string, force = false): void {
    pickStatus = ""
    const previous = imageSource
    const next = update((current) => ({ ...current, source }))
    // Re-picking the same file is a store no-op, so kick the loader directly; a changed source is loaded by the save signal.
    if (force && next.source !== "" && previous === next.source) {
      imageSource = ""
      syncImage()
      syncShader()
    }
    changed.Fire()
  }

  async function pickImageFile(): Promise<void> {
    if (picking) return
    if (App.Platform !== "windows") {
      pickStatus = "Выбор файла с диска поддерживается только в Windows."
      changed.Fire()
      return
    }
    picking = true
    pickStatus = "Выбор файла…"
    changed.Fire()
    try {
      const paths = await Workspace.PickFileAsync({
        title: "Выбрать картинку для логотипа",
        multiple: false,
        extensions: [...IMAGE_EXTENSIONS],
      })
      const file = paths && paths.length > 0 ? paths[0] : ""
      if (!file) {
        pickStatus = ""
        return
      }
      pickStatus = "Импорт картинки…"
      changed.Fire()
      const output = await Process.RunAsync({
        program: "powershell.exe",
        args: powershellArgs(importImageScript(file, IMPORT_MAX_SIZE)),
        encoding: "bytes",
        timeout: 45,
      })
      const bytes = output.stdoutBytes
      if (!output.ok || !bytes || bytes.length === 0) {
        pickStatus = `Не удалось импортировать файл: ${
          output.error ?? (output.timedOut ? "истекло время ожидания" : "ошибка декодирования")
        }`
        return
      }
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50
      const rel = isPng ? IMPORTED_PNG : IMPORTED_JPG
      const write = await App.WriteDataFileAsync(rel, bytes)
      if (!write.ok) {
        pickStatus = `Не удалось сохранить картинку: ${write.error ?? "неизвестная ошибка"}`
        return
      }
      void App.DeleteDataFileAsync(isPng ? IMPORTED_JPG : IMPORTED_PNG)
      pickStatus = ""
      applySource(`${IMPORTED_PREFIX}${rel}`, true)
    } catch (error) {
      pickStatus = `Ошибка выбора файла: ${String(error)}`
    } finally {
      picking = false
      changed.Fire()
    }
  }

  function clearImage(): void {
    const rel = importedImagePath(settings.source)
    pickStatus = ""
    applySource("")
    if (rel !== null) void App.DeleteDataFileAsync(rel)
    void App.DeleteDataFileAsync(rel === IMPORTED_PNG ? IMPORTED_JPG : IMPORTED_PNG)
  }

  // Decodes the picture again (the host may have dropped the texture while the window
  // slept covered by another window). Withdraw first so the dead texture is never drawn,
  // then reload; watchImageReady attaches the shader to the fresh texture once decoded.
  function refreshImage(): void {
    if (!settings.source) return
    withdrawShader()
    imageSource = ""
    releaseImage()
    syncImage()
    syncShader()
  }

  saved.Changed.Connect((value) => {
    settings = parseSettings(value)
    syncAll()
    changed.Fire()
  })

  App.RouteChanged.Connect(() => {
    syncShader()
    changed.Fire()
  })

  // A plain focus gain does not invalidate the texture — only a window that slept covered
  // loses it (VisibilityChanged below). Reloading on every focus made the picture flicker
  // whenever the user clicked back into the window, so reload only when the picture is not
  // in a healthy loaded state, and otherwise just re-check the shader.
  ctx.FocusChanged.Connect((focused) => {
    if (!focused || !settings.source) return
    if (imageId !== null && Images.State(imageId).status === "loaded") syncShader()
    else refreshImage()
  })
  App.VisibilityChanged.Connect((visible) => {
    if (!visible) {
      windowSlept = true
      return
    }
    if (windowSlept) {
      windowSlept = false
      refreshImage()
    }
  })

  ctx.Disposing.Connect(() => {
    imageToken++
    releaseImage()
    withdrawShader()
  })

  syncAll()

  function imageStatusLabel(): string {
    if (picking) return pickStatus || "Выбор файла…"
    if (pickStatus) return pickStatus
    if (imageError) return imageError
    if (!settings.source) return "Картинка не выбрана — виден стандартный логотип"
    if (!imageId) return "Загрузка картинки…"
    const state = Images.State(imageId)
    if (state.status === "loaded") {
      const kind = imageAnimated ? "анимированный GIF" : imageKind || "картинка"
      return `Загружено: ${state.width ?? "?"}×${state.height ?? "?"} · ${kind}`
    }
    if (state.status === "failed") return `Ошибка загрузки: ${state.error ?? "нет данных"}`
    return "Загрузка…"
  }

  ctx.AddCommand({
    id: "opencode-wordmark-open",
    title: "Wordmark: картинка вместо логотипа",
    description: "Открыть настройки картинки на месте надписи opencode",
    keywords: "wordmark logo логотип opencode картинка draft новая сессия",
    group: "appearance",
    run: () => Layout.OpenSettings("opencode-wordmark"),
  })

  ctx.AddSettingsPage({
    id: "opencode-wordmark",
    title: "Wordmark",
    description: "Своя картинка вместо надписи opencode на экране новой сессии.",
    icon: PLUGIN_ICON,
    entries: ROW_LIST,
    render: (view) => {
      const status = shaderId ? Shaders.Status(shaderId) : "missing"
      const imageState = imageId ? Images.State(imageId).status : imageError ? "error" : "none"
      const narrow = Layout.Narrow()
      const version = [
        saved.Version(),
        changed.Version(),
        status,
        imageState,
        imageId ?? "",
        narrow ? 1 : 0,
        picking ? 1 : 0,
        pickStatus,
        imageError,
      ].join("|")

      return view.Memo("opencode-wordmark-settings", version, () => {
        const H = (fn: UiHandler): UiHandler => view.Handler(fn)
        const current = settings

        const segmentedRow = (
          meta: RowMeta,
          items: { id: string; label: string }[],
          value: string,
          onPick: (id: string) => void,
        ): UiNode =>
          ui.settingsRow(
            meta,
            ui.segmented({
              items,
              value,
              showLabels: true,
              onChange: H((event) => {
                if (event.value) onPick(event.value)
              }),
            }),
          )

        const sliderRow = (
          meta: RowMeta,
          value: number,
          min: number,
          max: number,
          step: number,
          onValue: (value: number) => void,
          disabled = false,
        ): UiNode =>
          ui.settingsRow(
            meta,
            ui.slider({
              value,
              min,
              max,
              step,
              showValue: true,
              w: 220,
              disabled,
              onChange: H((event) => {
                if (typeof event.numberValue === "number") onValue(event.numberValue)
              }),
            }),
          )

        const applyPreset = (patch: Partial<Settings>): void => {
          update((s) => ({ ...s, ...patch }))
        }

        const shaderNote =
          shaderId === null
            ? "не загружен (нужен OpenCode Desktop)"
            : status !== "ready"
              ? shaderStatusLabel(status)
              : !current.enabled
                ? "выключен"
                : narrow
                  ? "не применяется в узком окне"
                  : !current.source
                    ? "ждёт картинку"
                    : imageState === "loaded"
                      ? "Готов — применится на экране новой сессии"
                      : "ждёт загрузку картинки"

        const tuneDisabled = !current.enabled || !current.source
        const previewFit = current.fit === "cover" ? "cover" : current.fit === "stretch" ? "fill" : "contain"
        const preview: UiNode = imageId
          ? ui.image({
              image: imageId,
              w: 288,
              h: 64,
              fit: previewFit,
              radius: Math.min(current.radius, 24),
              opacity: current.opacityPct / 100,
            })
          : ui.text("—", { size: 12, color: "text-weak" })

        const imageRows: UiNode[] = [
          ui.settingsRow(
            ROW.enabled,
            ui.switch({
              checked: current.enabled,
              onChange: H((event) => {
                const enabled = Boolean(event.checked)
                if (enabled !== current.enabled) update((s) => ({ ...s, enabled }))
              }),
            }),
          ),
          ui.settingsRow(
            ROW.pick,
            ui.button({
              text: picking ? "Импорт…" : "Выбрать файл…",
              variant: "outline",
              size: "small",
              disabled: picking,
              onPress: H(() => {
                void pickImageFile()
              }),
            }),
          ),
          ui.settingsRow(ROW.status, ui.text(imageStatusLabel(), { size: 12, color: "text-weak" })),
          ui.settingsRow(ROW.preview, preview),
          segmentedRow(ROW.fit, FIT_ITEMS, current.fit, (id) => update((s) => ({ ...s, fit: id as Fit }))),
          sliderRow(ROW.zoom, current.zoomPct, 50, 250, 5, (value) => update((s) => ({ ...s, zoomPct: value })), tuneDisabled),
          sliderRow(ROW.offsetX, current.offsetXPct, -40, 40, 1, (value) => update((s) => ({ ...s, offsetXPct: value })), tuneDisabled),
          sliderRow(ROW.offsetY, current.offsetYPct, -40, 40, 1, (value) => update((s) => ({ ...s, offsetYPct: value })), tuneDisabled),
          sliderRow(ROW.opacity, current.opacityPct, 10, 100, 5, (value) => update((s) => ({ ...s, opacityPct: value })), tuneDisabled),
          sliderRow(ROW.radius, current.radius, 0, 48, 1, (value) => update((s) => ({ ...s, radius: value })), tuneDisabled),
          ui.settingsRow(
            ROW.clear,
            ui.button({
              text: "Убрать",
              variant: "outline",
              size: "small",
              disabled: !current.source && !imageId,
              onPress: H(() => clearImage()),
            }),
          ),
          ui.settingsRow(ROW.shader, ui.text(shaderNote, { size: 12, color: status === "ready" ? "text-weak" : "text-base" })),
        ]

        const geoRows: UiNode[] = [
          ui.settingsRow(
            ROW.presets,
            ui.row({ gap: 8, align: "center" }, [
              ui.button({
                text: "Боковые + панель",
                variant: "outline",
                size: "small",
                onPress: H(() => applyPreset({ layout: "side", sidebarOpen: true })),
              }),
              ui.button({
                text: "Боковые без панели",
                variant: "outline",
                size: "small",
                onPress: H(() => applyPreset({ layout: "side", sidebarOpen: false })),
              }),
              ui.button({
                text: "Верхние вкладки",
                variant: "outline",
                size: "small",
                onPress: H(() => applyPreset({ layout: "top" })),
              }),
            ]),
          ),
          segmentedRow(ROW.layout, LAYOUT_ITEMS, current.layout, (id) =>
            update((s) => ({ ...s, layout: id as Settings["layout"] })),
          ),
          ui.settingsRow(
            ROW.sidebarOpen,
            ui.switch({
              checked: current.layout === "side" && current.sidebarOpen,
              disabled: current.layout !== "side",
              onChange: H((event) => {
                const sidebarOpen = Boolean(event.checked)
                if (sidebarOpen !== current.sidebarOpen) update((s) => ({ ...s, sidebarOpen }))
              }),
            }),
          ),
          sliderRow(ROW.sidebarW, current.sidebarW, 136, 640, 1, (value) => update((s) => ({ ...s, sidebarW: value }))),
          sliderRow(ROW.topSlot, current.topSlot, 0, 80, 1, (value) => update((s) => ({ ...s, topSlot: value }))),
          ui.settingsRow(
            ROW.debugBar,
            ui.switch({
              checked: current.debugBar,
              onChange: H((event) => {
                const debugBar = Boolean(event.checked)
                if (debugBar !== current.debugBar) update((s) => ({ ...s, debugBar }))
              }),
            }),
          ),
          ui.settingsRow(
            ROW.narrow,
            ui.text(narrow ? "окно узкое — плагин отключён" : "окно широкое", { size: 12, color: "text-weak" }),
          ),
        ]

        const summary = !current.enabled
          ? "Wordmark выключен — на экране новой сессии стандартный логотип opencode."
          : current.source
            ? "Картинка заменит надпись opencode на экране новой сессии."
            : "Картинка не выбрана — виден стандартный логотип. Нажмите «Выбрать файл…»."

        return ui.col({ gap: 14, pad: 20, w: "full", h: "full", fill: "bg-base", scrollY: true }, [
          ui.row({ gap: 10, align: "center", w: "full" }, [
            ui.icon(PLUGIN_ICON, { size: 18, color: "icon-strong" }),
            ui.text(summary, { size: 12, color: "text-weak", wrap: true, grow: 1 }),
          ]),
          ui.settingsList({ title: "Картинка", w: "full" }, imageRows),
          ui.settingsList({ title: "Геометрия экрана новой сессии", w: "full" }, geoRows),
        ])
      })
    },
  })
})
