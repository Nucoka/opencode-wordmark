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
  clear: { id: "wm-clear", title: "Убрать картинку", description: "Удаляет сохранённую картинку и возвращает стандартный логотип." },
  shader: { id: "wm-shader", title: "Шейдер", description: "Состояние WGSL-шейдера (нужен OpenCode Desktop с capability shaders)." },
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
  let windowSlept = false
  let imageSource = ""
  let imageId: ImageId | null = null
  let imageAnimated = false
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

  function withdrawShader(): void {
    if (!shaderContribution) return
    shaderContribution.Withdraw()
    shaderContribution = null
    shaderKey = ""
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
    withdrawShader()
    shaderKey = key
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

  // A window covered by another window sleeps: the host drops its window effects and the picture texture, so re-attach both on return.
  function reattachWindowEffects(): void {
    withdrawShader()
    syncShader()
  }

  // Decodes the picture again; a fresh image id makes syncShader swap onto the new texture once it is ready.
  function refreshImage(): void {
    if (!shaderContribution || !settings.source) return
    imageSource = ""
    releaseImage()
    syncImage()
    if (imageId) syncShader()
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

  // Another window can invalidate the texture, so every focus gain reloads it; a covered window also lost its effects.
  ctx.FocusChanged.Connect((focused) => {
    if (focused) refreshImage()
  })
  App.VisibilityChanged.Connect((visible) => {
    if (!visible) {
      windowSlept = true
      return
    }
    if (windowSlept) {
      windowSlept = false
      reattachWindowEffects()
    }
    refreshImage()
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
    if (state.status === "loaded") return `Загружено: ${state.width ?? "?"}×${state.height ?? "?"}`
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
              onChange: H((event) => {
                if (typeof event.numberValue === "number") onValue(event.numberValue)
              }),
            }),
          )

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

        const preview: UiNode = imageId
          ? ui.image({ image: imageId, w: 288, h: 64, fit: "contain", radius: 6 })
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
