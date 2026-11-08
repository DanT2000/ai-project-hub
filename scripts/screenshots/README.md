# Скриншоты для README

Снимаются в настоящем VS Code, но на выдуманных проектах и чатах, чтобы в README и магазин не попали настоящие имена и пути.

1. `node make-demo.js` — создаёт рядом папку `Проекты` и данные Claude `claude/` с выдуманными чатами.
2. Один раз: открыть VS Code с профилем «Demo» (`code --profile Demo --new-window`), затем поставить в него расширение и помощника:
   `code --profile Demo --install-extension <claude-project-hub.vsix> --install-extension <driver.vsix>` (помощник собирается из `driver/` командой `vsce package --allow-missing-repository --skip-license`).
3. На каждую сцену: `DEMO_PROFILE_DIR=<папка профиля> node scene.js main src/cart.ts` (или `search src/cart.ts озон`, или `explorer src/cart.ts "" explorer`), затем
   `powershell -File capture.ps1 -Folder "<здесь>\Проекты\Интернет-магазин" -Title 'Интернет-магазин' -Out main.png -Width 1360 -Height 860`.
   Помощник `driver/` раскладывает окно по сцене и оставляет `ready.txt`, скрипт снимает окно и закрывает его.
4. `powershell -File clean.ps1 -In main.png -Out ..\..\docs\main.png` — закрашивает кнопку «Обновить» VS Code в заголовке, если она есть.

Запускать не из песочницы: окна из неё не видны на рабочем столе.
