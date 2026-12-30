# 🖼️ Wordmark — своё лого в OpenCode

[![Release](https://img.shields.io/github/v/release/Nucoka/opencode-wordmark?label=release&color=8b5cf6)](https://github.com/Nucoka/opencode-wordmark/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Плагин для **OpenCode Desktop**: заменяет стандартную надпись-логотип `opencode` на экране новой сессии вашей картинкой. Картинка рисуется WGSL-шейдером поверх страницы нового чата ровно на месте логотипа — с той же геометрией, что у стандартного вордмарка.

- Репозиторий: <https://github.com/Nucoka/opencode-wordmark>
- Релизы: <https://github.com/Nucoka/opencode-wordmark/releases>
- Скачать готовый плагин: [opencode-wordmark-v0.2.0.zip](https://github.com/Nucoka/opencode-wordmark/releases/download/v0.2.0/opencode-wordmark-v0.2.0.zip)

_An OpenCode Desktop plugin that puts your own picture in place of the new-session `opencode` wordmark, drawn by a WGSL content shader._

## Возможности

- 🖼️ Любая картинка вместо логотипа: JPG, PNG, BMP и GIF (включая анимированные)
- 🎛️ Страница настроек плагина в OpenCode: включить/выключить, выбор картинки системным диалогом, предпросмотр
- ✂️ Три режима вписывания: «Заполнить» (cover, с обрезкой краёв), «Вместить» (contain, целиком) и «Растянуть» (stretch)
- 🔍 Подгонка картинки: масштаб 50–250%, сдвиг влево/вправо и вверх/вниз, прозрачность 10–100% и скругление углов рамки (0–48 pt) — всё в настройках плагина, превью сразу показывает результат
- 🧩 Пресеты раскладки в один клик: «Боковые + панель», «Боковые без панели», «Верхние вкладки» — вместо ручной настройки четырёх параметров геометрии
- ⚡ Картинка появляется на экране новой сессии сразу и без моргания: плагин ждёт готовности декодирования картинки, обновляет геометрию через живые GPU-юниформы и не перезагружает картинку при обычном возврате фокуса в окно
- 🌑 Прозрачность PNG сохраняется; большие картинки уменьшаются до 2048 px по длинной стороне, EXIF-ориентация учитывается, непрозрачные перекодируются в JPEG
- ▶️ Анимированные GIF проигрываются как анимация
- 📐 Геометрия подгоняется под раскладку приложения: боковые/верхние вкладки, открытая боковая панель и её ширина, отступ слота `window.top`, нижняя панель отладки; в узком окне (< 768 pt) плагин отключается и остаётся стандартный логотип
- ↩️ Выключение в настройках или кнопка «Убрать картинку» возвращают стандартный логотип OpenCode

## Требования

- OpenCode Desktop с поддержкой шейдеров (capability `shaders`, contract `1.23`)
- Windows: импорт картинки реализован через PowerShell (`System.Drawing`) — выбор файла работает на Windows
- Node.js для `npm install` зависимостей плагина

## Установка

1. Скачай [opencode-wordmark-v0.2.0.zip](https://github.com/Nucoka/opencode-wordmark/releases/download/v0.2.0/opencode-wordmark-v0.2.0.zip) или клонируй репозиторий:

   ```bash
   git clone https://github.com/Nucoka/opencode-wordmark.git
   ```

2. Поставь зависимости в папке плагина:

   ```bash
   cd opencode-wordmark
   npm install
   ```

3. Зарегистрируй локальный пакет в `~/.config/opencode/opencode.json`:

   ```json
   {
     "plugins": [
       { "package": "C:/Users/<you>/opencode-wordmark" }
     ]
   }
   ```

   Укажи абсолютный путь к папке плагина на своём компьютере.

4. Перезапусти OpenCode, открой настройки плагина **Wordmark**, выбери картинку — и она появится на месте логотипа на экране новой сессии.

## Структура репозитория

```
opencode-wordmark/
├── package.json          # npm-пакет: зависимости, скрипты test/typecheck
├── package-lock.json
├── tsconfig.json         # конфиг для тестов
├── gui/
│   ├── plugin.toml       # манифест плагина (id opencode-wordmark, версия 0.2.0, contract 1.23)
│   ├── init.ts           # страница настроек, выбор картинки, загрузка шейдера
│   ├── wordmark.ts       # настройки, геометрия страницы, PowerShell-импорт картинок
│   └── wordmark.wgsl     # WGSL-шейдер: картинка вместо вордмарка
└── test/
    └── wordmark.test.ts  # node:test — парсинг настроек, геометрия, импорт, GIF
```

## Разработка

```bash
npm test          # тесты (node --test)
npm run typecheck # tsc по корневому и gui-конфигам
```

## Лицензия

MIT — см. [LICENSE](LICENSE). Автор: [Nucoka](https://github.com/Nucoka).
