# SkyCode

SkyCode — настольный агент для работы с кодом. В приложении доступны сессии по проектам, просмотр и редактирование файлов, Git, терминал, MCP и встроенный браузер. Интерфейс поддерживает русский и английский языки.

Единственный поставщик моделей — [morowAI](https://ai.morow.lol). Можно авторизоваться через браузер или ввести ключ `sk-morow-…`. Движок запрашивает каталог при запуске и обновляет его каждые 15 минут. В настройках поставщика видны квоты за 5 часов и неделю, каталог с требованиями тарифа и кнопка обновления моделей. Данные приложения и локальные сессии хранятся в `~/.skycode`, учётные данные morowAI — в `~/.skycode/auth.enc`.

Перед показом чатов SkyCode запрашивает вход в morowAI. Существующее подключение используется при следующем запуске.

## Kompukter

На macOS и Windows инструмент `kompukter` позволяет агенту наблюдать за приложениями и управлять ими с разрешения пользователя. Доступны снимки экрана, дерево элементов, клики, ввод и прокрутка. Запросы проходят через разрешения SkyCode. Для остановки доступны `computer_stop`, клавиша Esc и системная кнопка остановки.

Нативные компоненты при первом использовании собираются из исходников. Сборка может занять несколько минут. На macOS 14 и новее нужны Xcode Command Line Tools и разрешения «Универсальный доступ», «Запись экрана» и «Мониторинг ввода». На Windows нужен установленный .NET Framework с компилятором C#. Данные Kompukter хранятся в `~/.skycode/komputer`.

Основа Kompukter — [Antigravity Computer Use](https://github.com/shayann07/antigravity-computer-use), MIT, ревизия `7a91813862bd9458bf84f11b3564afd60a340247`. Лицензия и уведомления находятся в [packages/komputer](packages/komputer/LICENSE).

## Локальная сборка

Понадобятся Bun, Rust из `packages/desktop/rust-toolchain.toml` и инструменты сборки для вашей ОС. На macOS установите инструменты Xcode. На Linux установите также Git и ripgrep для работы с проектами.

```sh
bun install --frozen-lockfile --filter @skycode/engine --ignore-scripts
bun run dev:desktop
```

Команда собирает локальный движок и запускает приложение. Пакеты выпуска содержат свой `skycode-engine`.

## Сборка в Google Colab

Создайте архив исходников командой `python3 scripts/packaging/source.py`. По умолчанию он сохраняется в `artifacts/skycode-source.zip`.

1. Откройте [ноутбук сборки](colab/build_skycode.ipynb) в Colab и выберите среду Linux x86_64.
2. Загрузите ZIP исходников в `MyDrive/SkyCode-Builds/skycode-source.zip`. Для сборок macOS добавьте в папку `sdk/` архив SDK, подготовленный из Xcode по инструкции [OSXCross](https://github.com/tpoechtrager/osxcross/blob/master/docs/building/osxcross.md).
3. Запустите ячейки. Для каждого успешного выпуска ноутбук копирует пакеты, `SHA256SUMS.txt` и `latest.json` в `MyDrive/SkyCode-Builds/releases/<версия>/`.

| Платформа | Пакеты |
| --- | --- |
| macOS Intel x64 | `.dmg`, `.zip` для обновлений |
| macOS Apple Silicon | `.dmg`, `.zip` для обновлений |
| Windows x64 | установщик `.exe` и портативный `.zip` |
| Linux amd64 | `.AppImage` и `.deb` |

Исходный код распространяется по [лицензии MIT](LICENSE). Уведомления о сторонних компонентах находятся в [THIRD_PARTY_NOTICES.md](packages/desktop/THIRD_PARTY_NOTICES.md).

Проверка обновлений запускается вручную в настройках. Для GitHub Releases задайте при запуске `SKYCODE_GITHUB_REPOSITORY=owner/repo` и приложите `latest.json` и пакеты к одному релизу. Для сервера с протоколом Anomaly задайте `SKYCODE_UPDATE_FEED` с адресом сервера. Без настройки источника проверка отключена. Пакеты из Colab сохраняются в выбранную папку Google Drive.

## GitHub Releases

В GitHub откройте Actions → SkyCode Release → Run workflow и укажите тег версии движка, например `v1.0.0`. Также запуск происходит при отправке тега `v<версия>`. Версия берётся из `packages/engine/package.json`. Для нового выпуска сначала измените её и отправьте коммит в `main`.

Workflow создаёт черновик релиза, загружает пакеты каждой платформы непосредственно в него и публикует релиз после успешной сборки всех платформ. GitHub Actions artifacts не используются. При сбое черновик остаётся доступным для повторного запуска.
