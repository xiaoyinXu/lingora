# Lingora · 语屿

**English** · [简体中文](README.zh-CN.md)

Lingora is an English learning app for Apple Silicon Macs. Press **⌥ Space** to look up a word or translate a sentence, save expressions you want to remember, and revisit them with spaced repetition. The dictionary, pronunciation, and reviews work offline.

[Quick start](#quick-start) · [Terminal quiz](#terminal-quiz) · [Chrome extension](#chrome-extension) · [Selection assistant](#selection-assistant) · [Daily English](#daily-english) · [Data and migration](#data-and-migration) · [Development and testing](#development-and-testing)

## Quick start

Use Node.js 22.12+ or 24, pnpm 12, and Python 3.10+. Building the native selection module requires Xcode Command Line Tools and the development headers for your version of Node.js. The first install downloads npm packages and Electron.

```sh
git clone https://github.com/xiaoyinXu/lingora.git
cd lingora
pnpm install --frozen-lockfile
pnpm dev
```

Once Lingora opens, press **⌥ Space**, type `resilient`, and press **Enter** to see its offline definition. If another app uses that shortcut, press **⌘K** inside Lingora.

**To use AI features**, install the Codex CLI and run `codex login`. You need an internet connection and available Codex usage. Lingora uses your existing login without a project API key or a separate server.

**To build a standalone app**, quit the development instance and run these commands from the repository root. The resulting app is ad hoc signed on your Mac and has not been notarized by Apple. You can open it without installing Node.js or Python on the destination Mac.

```sh
pnpm run package:mac
open out/Lingora.app
```

## Terminal quiz

After installing dependencies, run these commands from the repository root. The symlink lets you run `lingora` anywhere if `~/.local/bin` is on your PATH. You can also use `./bin/lingora.mjs test` directly.

```sh
pnpm run build:cli
mkdir -p ~/.local/bin
ln -s "$PWD/bin/lingora.mjs" ~/.local/bin/lingora
lingora test
```

`lingora test` opens an OpenTUI reading quiz with 10 questions. Use `lingora test 5` for a shorter round (1–20 questions). On Apple Silicon, pnpm installs a project-local Bun runtime. A wide terminal puts the questions beside the passage. Narrow windows stack them. Use the wheel or Page Up / Page Down to scroll.

| Input | Action |
| --- | --- |
| A–D or 1–4, then Enter | Choose and submit. Enter alone skips. Press Enter again for the next question. |
| H | Toggle the English hint |
| Click a word or drag over text | Select text in the passage, question, options or hint |
| Tab / Shift+Tab | Jump between sections |
| ← / →, ↑ / ↓, Shift+arrows | Move by word or sentence, or extend the selection |
| S | Select the current sentence, or the question if nothing is selected |
| Enter with a selection | Show or hide the Chinese translation without submitting |
| Space / F | Listen using macOS speech / save the selection to Vocabulary |
| Esc / Q | Step back one mode / quit |

**Vim keys.** Click a word or use Tab to start reading. Press `vis` to select its sentence, `vip` for the paragraph, or `v2w` for the word plus the next two. Enter translates the selection. Without a cursor these selections start at the first paragraph.

- `h/l` and `b/w` move by word, `j/k` by wrapped row. Use `0/$` for row edges, `gg/G` for the first and last rows, `()` for sentences, `{}` for sections, and Ctrl+U / Ctrl+D for half a page.
- `v` toggles word selection, `V` selects whole rows, and `o` switches the active end. The header shows NORMAL, VISUAL or V-LINE. While reading, numbers repeat movements and lowercase `b` and `h` move back.
- In VISUAL or V-LINE, `Esc` or `Ctrl+C` returns to NORMAL at the active end of the selection. In NORMAL, `Esc` returns to the quiz and `Ctrl+C` cancels the current action without moving the cursor. Repeated `Ctrl+C` presses never quit the interactive quiz. Use `q` or `:q` followed by Enter to quit.

**Vim commands.** Type `:` to open the command line. Enter runs the command. Esc or Ctrl+C cancels it and keeps your selection. Backspace edits the command and Ctrl+U clears it.

| Command | Action |
| --- | --- |
| `:q`, `:quit`, `:qa` | Quit. If a lookup or save is pending, stay in the quiz. |
| `:q!`, `:qa!` | Quit immediately and cancel pending work. Existing cards are kept. |
| `:w` | Save the selection to Vocabulary, just like F. |
| `:wq` | Quit only after the selection is saved or confirmed to already exist. |
| `:help`, `:h` | Show the command list. |

The first passage is local. Codex prepares later passages and questions in one background request using your default AI profile. Lingora sends the genre and word sets. Once a passage is open it stays the same. If generation is slow or fails validation, the local reading remains available. Single words use ECDICT first. Translating or saving longer selections and unknown words sends the selected text to Codex using your translation profile. These requests use your Codex allowance. The CLI reuses the desktop app's server through `~/.lingora/quiz.sock` or starts a temporary server without opening a window.

Use `lingora test --offline` to disable Codex. The local bank has 10 readings and 80 choices across five ECDICT frequency bands. Scores describe this sample only. Skips count as misses. Only explicitly saved cards go into `~/.lingora/lingora.db`. Answers and scores stay in the terminal. Piped input or output uses the plain-text, single-sentence quiz.

## Using Lingora

| In quick lookup | Action |
| --- | --- |
| ⌥ Space | Open quick lookup from any app, or use the current text selection when available |
| ⌥ 1 | Switch to Lookup / Translate (the default on open) |
| ⌥ 2 | Switch to Quick Chat |
| ↑ / ↓ | Choose a suggestion |
| Enter | Look up a word, translate a sentence, or send a message in Quick Chat |
| ⌘ Enter | Force translation |
| ⇧ Enter | Insert a line break |
| Esc | Dismiss the panel and clear its contents |

**Quick Chat** opens inside the quick window. Use the buttons at the bottom or press **⌥ 1** and **⌥ 2** while the window has focus. Switching modes keeps your lookup and chat draft. Text chat starts independently of your search and the main AI Tutor. If a screenshot is attached in lookup, Quick Chat can discuss it. Sending a message uses Codex with up to six prior turns. Dismissing the window clears the draft and starts a fresh session next time. Completed exchanges remain in History.

**Quick lookup** checks the local dictionary for English words and known phrases. It translates sentences and unfamiliar multiword expressions, detects the language, and lets you copy, hear, or save the bilingual result. Choose **Open Lingora** to continue with the source text in the main window. The panel grows with its content and scrolls for long results. History appears only in the main window. Lingora never reads the clipboard automatically.

**Dictionary** shows pronunciations, definitions, tags, and word forms where available. Both lookup views suggest spelling corrections offline, with short definitions to help you choose. Exact entries take precedence. When a correction is clear, Enter opens the suggested entry. Choose **Search instead for** to keep your spelling. Click **Explain with AI** for additional meanings, examples, and comparisons.

**Translate** supports English ↔ Chinese. Press **⌘ Enter** to translate, select the source language manually, or swap the two sides. Quick lookup, Translate, and the selection assistant share the same local language detector. For mixed passages, it weighs the dominant language and ignores URLs, email addresses, and inline code. Very short or evenly mixed text may need a manual override. The limit is 5,000 characters. Saved translations put English on the front of the card.

**Today** offers a daily word and sentence. Click either bookmark to save it to **Vocabulary**. Saved cards are available for **Review** immediately. Recall the answer, reveal it, and rate the difficulty. Lingora uses `ts-fsrs` to schedule the next review. Removing a bookmark deletes the card and its schedule but preserves past activity.

**AI Tutor** sends a message on Enter and inserts a line break on Shift+Enter. **New chat** clears the conversation context. Previous messages remain in **History**, where filters apply to the 500 most recent events.

Closing the main window keeps Lingora running. Press **⌘Q** to quit.

## Image translation and Quick Chat

Paste a screenshot with **⌘V**, drop an image, or click **Add image**. On macOS, **⌃⇧⌘4** copies a selected area to the clipboard. Use one image at a time, up to 16 MB and 5,000 recognized characters.

- **Translate** places the recognized text in the source editor. Check the text and language, then press **⌘ Enter**. You can copy, play, and save the translation just like a typed sentence.
- **Quick lookup** (⌥ Space) accepts screenshots directly. Press **Enter** to translate even a single word, or click **Quick Chat** to ask about the text. Follow-up questions can refer to the translation.
- **AI Tutor** and the **Chat** tab in the selection panel accept images in the message composer. Send an image alone for automatic English ↔ Chinese translation, or add a question to discuss the text.

Open **Settings → Image Translation** (⌘ ,) to set the defaults. The image preview shows which engine will run and lets you switch for this attachment.

- **Smart** is the default for Translate, quick lookup, and AI Tutor. It uses Apple Vision for clear passages and selects GPT Vision for sparse text, low recognition confidence, or side-by-side blocks. These rules can misjudge a layout.
- **Apple Vision** reads text on the Mac. Only the text and relevant context go to Codex for translation or questions.
- **GPT Vision** sends the whole image to a vision-capable Codex model. It can use graphics, colors, and layout. **Quick Chat** defaults to GPT Vision and has its own setting for quick lookup and selection chat. Each question about the attached image in quick lookup resends it while GPT Vision is selected.

Attaching an image only creates a local preview and reads its text. Editing the source in Translate or quick lookup detaches the image. Lingora asks for permission before the first image upload and remembers your choice if you allow it. The entire frame, including any private background details, will be visible to the model. A temporary JPEG with a maximum long edge of 3,072 pixels is removed after the request. The learning database stores text history and preferences without images or thumbnails. GPT Vision requests use your Codex allowance and bypass the text translation cache.

## Interface language

Lingora opens in English by default. Press **⌘,** to open **Settings**, preview **English** or **简体中文** in the top-right corner, then click **Save**. The change applies immediately to the main window, quick lookup, selection assistant, and desktop card. **Cancel** discards the preview.

The preference lives in `~/.lingora/lingora.db`. It leaves dictionary entries, learning content, translation direction, and speech preferences unchanged. The Services menu and WidgetKit extension follow macOS language settings.

## Shortcuts

Open **Lingora → Settings…** using the menu, **⌘,**, or the button at the bottom of the sidebar. Under **Shortcuts**, click **Change shortcut**, press a key combination, and save. Combine ⌥, ⌃, or ⇧⌘ with a letter, number, or Space.

You can disable the global shortcut or restore **⌥ Space**. If registration fails, the existing binding stays active. The shortcut moves with your database. The in-app shortcuts **⌘K**, **⌘1**, **⌘ Enter**, **Esc**, and **⌘,** are fixed.

## Chrome extension

Select text in Chrome and right-click **Look up with Lingora**. A single menu item keeps the action at the top level. English words open an offline definition. By default, phrases, sentences, and Chinese text go straight to translation. You can turn this off in **Settings → Selection**.

The context menu works without macOS Accessibility access or website permissions. Lingora still respects the selection assistant switch and excluded apps.

### Install

1. [Build the standalone app](#quick-start) and quit any running copy of Lingora.
2. From the repository root, run `node scripts/chrome-host.mjs` to register the native messaging host. Open `out/Lingora.app`.
3. Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, and select the [chrome](chrome/) directory.

Reload the extension after changing its code. If you move the repository, register the host again and load the extension from the new path. To uninstall, remove the extension from Chrome and run `node scripts/chrome-host.mjs --remove`.

### Show on selection

1. Keep Lingora running. In **Settings → Selection**, choose **Smart selection** or **Floating toolbar**.
2. Click Lingora in Chrome's toolbar. Choose **Turn on for all sites** and approve the permission once, or choose **Turn on here** for the current site only.
3. Double-click a word or drag to select a passage. The menu appears without making an AI request.

All-sites access applies to existing and new HTTP and HTTPS pages and survives a Chrome restart. You can exclude the current hostname on both protocols or turn off selection everywhere. These controls affect the extension. With Accessibility access, macOS selection can still work independently. Chrome internal pages, restricted pages, and embedded frames are excluded.

### Permissions and privacy

The extension uses `contextMenus` and `nativeMessaging` for lookup, plus `activeTab` and `scripting` for selection on authorized sites. Site access is optional. Chrome stores site rules and exceptions locally and checks them against permissions at startup. The extension does not store selected text.

On approved pages, the extension watches mouse selections in the main document and skips inputs and editable areas. It passes only the trigger type and selected text to Lingora, without the page URL or clipboard access. Chrome's native host accepts only this extension ID and connects to Lingora through a local socket in your home directory. If the icon shows an exclamation mark, hover over it for the error.

## Selection assistant

Open **Settings → Selection** to enable or disable the assistant and choose a trigger.

| Trigger | What happens |
| --- | --- |
| Smart selection (default) | Select text to open the toolbar. English words also show an offline preview. Click the preview or book icon for details. |
| Floating toolbar | Show actions only, even for words. Click the book icon to look up the selection. |
| Services menu only | In a supported app, right-click selected text and choose **Services → Look Up or Translate with Lingora**. This requires the packaged app and works without Accessibility access. |
| Shortcut only | Select text and press the global shortcut, initially **⌥ Space**. If the selection is unavailable, quick lookup opens. |

The Services menu is also available in other modes. The global shortcut tries to read the selection in every mode except **Services menu only**. If access is unavailable or nothing is selected, you can type or paste into quick lookup.

**Auto-translate on right-click or shortcut** is on by default. Explicit requests from Chrome's context menu, macOS Services, or the shortcut translate phrases and sentences immediately. Turn it off to see the action menu first. The automatic popup delay defaults to 300 ms and accepts 0–1,500 ms. Automatic pronunciation is off by default. When enabled, dictionary matches use your speech preferences. Exclude apps by name or bundle ID, for example `Google Chrome, com.apple.Safari`.

### Work with a selection

The floating window keeps the selection on the left and shows the translation, summary, or conversation on the right. The two sides scroll independently. Below 600 pixels wide, the window stacks them vertically.

- **Translate** lets you copy or play the original and translation separately.
- **Summarize** produces a Chinese summary.
- **Chat** keeps the input below the conversation as messages scroll. Press Enter to send a question or Shift+Enter for a new line. Switching actions preserves results and chat for the current selection.

Drag any of the four borders or an empty area of the toolbar to move the panel. Drag a corner to resize it. Releasing the pointer saves the size in SQLite for subsequent expanded views. The initial action menu starts compact. Double-click an edge or corner to restore automatic sizing. The diagonal arrows temporarily expand the panel for reading.

Scrolling the page dismisses the initial menu and dictionary preview. **Translate**, **Summarize**, and **Chat** stay open while you scroll, including while a response is pending or you are typing a question. This also applies to automatic translations. Click outside the unpinned panel to dismiss it.

Click the **pin** to keep the current content when you switch windows, scroll, or make another selection. Click again to unpin. The close button and Esc while focused always dismiss the panel. Pinning ends when the panel closes.

### macOS access and history

For system-wide selection and shortcut capture, grant Lingora access under **System Settings → Privacy & Security → Accessibility**. Use **Grant access** in Lingora, then **Check again**. Restart if necessary. Replacing an ad hoc signed build may require a new grant. Some apps, renderers, and documents hide their selections. Try Services or paste manually.

Lingora skips excluded apps and protected text fields, reads up to 5,000 characters, and never simulates Copy. Automatic definition previews stay out of history. Explicit lookups, saves, translations, summaries, explanations, and questions are recorded locally. Uncached AI actions send the selected text to Codex. Selection chat sends the passage, question, and up to six recent turns only when you send a message. These chats appear in History and have their own context separate from AI Tutor.

## Daily English

Lingora checks the local date on launch, while running, and after waking. Codex generates one word and one sentence per day using the default AI profile. The word includes pronunciation, part of speech, a Chinese definition, and an example. The sentence includes a Chinese translation.

In **Settings → Daily English**, choose a level, writing style, and topics. The initial choices are B1–B2, Reflective, and topics in philosophy, personal growth, and psychology. Clear all topics to remove that restriction.

**Custom prompt** accepts up to 2,000 characters in English or Chinese. Describe word and sentence preferences separately if you like. The prompt takes precedence over style and topics while preserving the level, bilingual format, and length limits. Clear it to use the other preferences and general generation rules. **Restore defaults** resets this page. Click **Save** to apply.

Settings are stored locally and shared by the main window and desktop card. Saving leaves the current lesson intact. On the next generation, Lingora sends the preferences, prompt, local date, and recent generated items to help avoid repeats. It excludes lookup, vocabulary, and chat history.

- Regenerate either item independently in the main window or desktop card. Each refresh uses one Codex request and counts against your allowance. Lingora sets no additional limit. The current item stays visible while you wait.
- Validated lessons are saved by date in the `daily_lessons` table of `~/.lingora/lingora.db`, separately from the AI cache. Restarting restores the last pair you viewed that day. **Back to today’s pair** restores the original word and sentence. Switching languages or card views uses no requests.
- If generation fails, Lingora shows the previous lesson and its date, or a retry prompt on first use. Click the retry icon for either item. While running, Lingora retries after 15, 60, and 240 minutes. Initial generation and retries require Codex login, connectivity, and available usage.

## AI settings

Open **Settings → AI settings** to choose the model, reasoning effort, and Fast Mode for each task. Lingora prefers GPT-6.3 Astra with Low reasoning and Fast Mode enabled. If unavailable in the local catalog, it selects the first listed model and adapts to its supported options.

| Task | Initial settings | Also used for |
| --- | --- | --- |
| Default | Preferred model, Low, Fast Mode on when supported | Daily English |
| Explanations | Inherit defaults | Selection summaries |
| Translate | Inherit defaults | Quick lookup and selection translations |
| AI Tutor | Default model, Medium, Fast Mode off | Selection chat |
| Grammar | Default model, High, Fast Mode off | **Grammar** in Translate for English input |

Each unset field inherits the default. Use the arrow at the end of a row to restore inheritance or **Restore defaults** to reset the page. **Save** applies changes to future requests across all windows.

The model picker reads the local Codex `models_cache.json` and shows selectable models and SDK-supported reasoning levels. Without a catalog, it offers the built-in GPT-6.3 Astra option. Your account's actual access may differ. Fast Mode requests priority service and may consume more of your allowance. Turning it off omits the priority request. Lingora stores these preferences in its own database and leaves global Codex settings untouched.

**Local caching** is on by default. Explanations, translations, summaries, and grammar analyses are matched by task, source, model, and reasoning effort. Changing Fast Mode alone preserves cache hits. Disabling caching stops reads and writes while retaining previous entries and history. Chats always bypass the cache.

## Pronunciation

Under **Settings → Speech**, choose an American or British accent, an installed system voice, and a speed from 0.5× to 1.5×. The default is American English with Samantha at 1.0× (about 165 words per minute). British English prefers Daniel. Lingora remembers a voice for each accent and falls back to an available voice after migration. Click **Preview** before saving or **Cancel** to discard changes.

Pronunciation uses `/usr/bin/say` on your Mac and makes no Codex request. All playback buttons share these settings, including quick lookup, Today, Translate, Vocabulary, Review, and chat. Click the stop icon to interrupt playback. Chinese text uses a system Chinese voice when available. Install additional voices under macOS Accessibility settings and reopen Speech to refresh the list. Automated speech tests write to a temporary file without playing sound.

## Desktop card and macOS widget

### Desktop card

For a locally signed build, choose **Lingora → Show Daily English on Desktop**. This optional SwiftUI card stays on the desktop when you close the main window and exits when you quit Lingora. The switch defaults to off and is saved in your database. The card receives content from the main process without opening the database itself.

Switch between both items, the word with its example, or the sentence. The circular arrow refreshes one item. A filled bookmark means the item is saved. Click it again to remove it. The speaker plays or stops the English text using your speech preferences. The card and main window share content and bookmark states. Saved items remain in Vocabulary when a new day begins.

### WidgetKit extension

**Availability is unconfirmed.** On macOS 26.4 the ad hoc signed build passed signature checks and PluginKit found the extension, but the widget service removed its descriptor. The widget may be missing from the gallery. If you have an Apple signing identity, set `LINGORA_SIGN_IDENTITY` and rebuild with `pnpm run package:mac` to test it.

Packaging uses Swift and the macOS SDK to build a WidgetKit extension for macOS 14 and later. Development mode does not load it. If macOS accepts the extension, launch the packaged app, Control-click the desktop, choose **Edit Widgets**, and search for Lingora or 语屿. See [Apple's widget guide](https://support.apple.com/guide/mac-help/mchl52be5da5/mac).

- **Small** shows the word, Chinese definition, and English sentence. **Medium** adds pronunciation and the sentence translation. **Large** also shows the word's example.
- Bookmark links open Lingora to add items from the latest 128 local snapshots. Clicking again leaves the item saved. Use the desktop card or main window to remove, regenerate, or play an item.
- The extension requests read-only access to a single snapshot, `~/.lingora/daily.json`. It cannot access the learning database. macOS schedules refreshes, so the widget may lag behind the app. Generation stops when you quit Lingora.

Run `pnpm run preview:widget` to test with sample data or `sh scripts/widget-preview.sh ~/.lingora/daily.json` to render your current lesson. Previews exclude the desktop and system effects.

## Data and migration

Choose **Learning Data → Show Data Folder in Finder**. The SQLite file `~/.lingora/lingora.db` holds preferences, lookups, saved items, review schedules, translations, cached explanations, conversations, and history. Lingora adds no database encryption. Keep backups and screenshots private. Window state and browser caches in macOS Application Support can stay behind.

1. Quit Lingora with **⌘Q** on both Macs. Back up any existing destination data first. Replacing the folder does not merge records.
2. Copy the entire `~/.lingora/` folder into your home directory on the new Mac, keeping the leading dot. Press **⇧⌘G** in Finder to enter the path.
3. Launch Lingora and sign in to Codex separately on the new Mac. The app includes the dictionary, so a copy of the source repository is unnecessary for your learning data.

If the new database is missing, Lingora tries to take a SQLite snapshot of the older `~/Library/Application Support/Lingora/lingora.db` at startup. It preserves the original and never overwrites an existing destination.

## Local and online features

The Electron main process manages SQLite, global shortcuts, and the local Codex App Server. React requests data through a restricted IPC interface.

- **Local** — dictionary lookup, spelling suggestions, pronunciation, saved daily lessons, vocabulary, reviews, and history work offline.
- **Online** — generating daily lessons uses Codex. Translation, summaries, explanations, and grammar analysis send the relevant text on a cache miss. Chat includes the current message and up to six recent turns.
- **Process lifetime** — Lingora starts one Codex App Server over standard input and output at launch. All AI features share it, including image requests and daily generation for the desktop card. Each request gets a separate ephemeral thread with its own model settings. The server stays up while Lingora runs, including when the main window is closed. It stops on quit.
- **Recovery** — Lingora checks the connection on wake and restarts the server after a crash. If setup fails before submission, the Codex SDK can handle the request. Lingora never automatically resends a submitted request through the SDK.
- **Authentication** — both paths use the local Codex CLI with temporary working directories, a read-only sandbox and ephemeral sessions. SDK calls go through [resources/codex-run](resources/codex-run). Lingora looks for Codex in `~/.local/bin/codex`, common Homebrew locations, and `PATH`. Lingora does not read or store your password.

## Development and testing

Follow the [quick start](#quick-start) to install dependencies. Quit any running copy of Lingora before interaction tests to avoid shortcut conflicts. Tests use temporary data directories. Main window screenshots come from Electron's offscreen frames and exclude the native title bar, menu bar, and desktop.

| Command | Purpose |
| --- | --- |
| `pnpm test` | Build the dictionary and app, check types, and run offline unit tests |
| `pnpm run screenshots` | Run Playwright interaction tests in offscreen Electron windows and write images to `screenshots/` |
| `pnpm run check-ai` | Translate a test string online using the local Codex login |
| `pnpm run package:mac` | Build the macOS app and verify its signature using Xcode Command Line Tools |
| `node scripts/preview.mjs --packaged` | Run offline interaction tests against the packaged app |
| `node scripts/image-preview.mjs` | Check local OCR, paste, drop, and chat inputs in the packaged app. Add `--live` for translation and follow-up questions through Codex |
| `node scripts/panel-preview.mjs` | Test panel resizing, pinning, scrolling, and restoration in the packaged app. Add `--live` to translate a passage and capture the pinned panel |
| `node scripts/preview.mjs --packaged --mixed-live` | Translate a mixed English and Chinese selection |
| `node scripts/preview.mjs --packaged --quick-chat-live` | Send two Quick Chat messages via Codex and verify mode switching |
| `node scripts/preview.mjs --packaged --quick-live` | Test both translation directions, bookmarking, and cache hits in quick lookup |
| `node scripts/preview.mjs --packaged --ai-live` | Test grammar analysis, Fast Mode translation, and cache reuse |
| `node scripts/preview.mjs --packaged --live` | Test both translation directions, two chat turns, and an AI explanation |

**Live tests and `check-ai` consume Codex usage.**

### Chrome integration tests

Run `node scripts/chrome-selection.mjs --packaged` to double-click words and drag over text on an isolated Chrome test page. The packaged native host forwards the selections to a temporary Electron process. Add `--live` to exercise bidirectional translation, caching, and the auto-translate switch. Combining it with `--extension` also runs one summary and two selection chat turns.

Run these commands to test the extension in a separate Chrome for Testing profile.

```sh
node node_modules/playwright-core/cli.js install chromium --no-shell
node scripts/chrome-selection.mjs --extension
```

The test checks context menu registration, click handling, and the selection popup. It simulates all-sites permission only in an isolated copy of the extension. Locally intercepted HTTP and HTTPS pages exercise site exclusions, the global switch, and persistence across restarts. Headless tests cannot verify native menu placement, system Accessibility capture, or window stacking.

## Dictionary

The repository includes a [compressed snapshot](resources/ecdict.csv.gz) of the full [ECDICT](https://github.com/skywind3000/ECDICT) CSV with 770,611 entries. See the [ECDICT license](resources/ECDICT-LICENSE.txt).

The original CSV has SHA-256 digest `d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc`. During the build, [scripts/dictionary.py](scripts/dictionary.py) decompresses the snapshot locally, parses it, and creates indexes in `resources/dictionary.db`. Lingora opens the generated dictionary read-only. Git excludes personal databases, the generated dictionary, app bundles, and screenshots.
