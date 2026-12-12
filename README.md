# Hold to Think

Hold to Think is a Chrome and Edge extension that gives ChatGPT a keyboard shortcut for switching models and reasoning effort. Tap Enter to send with the settings you already picked. Hold Enter to move through your presets. The bar shows which model and effort you’ll get if you release now. Press Esc to keep editing.

[Download the extension](https://github.com/liuruhuo/hold-to-think/releases/latest/download/Hold-to-Think-extension.zip) · [Latest release](https://github.com/liuruhuo/hold-to-think/releases/latest)

## Why build this for ChatGPT and Codex?

OpenAI’s December 2026 rollout gives ChatGPT and Codex a shared, token-based usage allowance on Plus, Pro, and Business. A reasoning-heavy chat can draw from the same allowance you use for coding. Hold to Think lets you send a quick question with your usual settings, then choose deeper reasoning for a harder prompt without opening the model picker. You can also check how much of your allowance was left the last time you opened the usage dashboard. [OpenAI’s guide to ChatGPT and Codex usage limits](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits)

## Install on Chrome or Edge

1. Download and unzip the [browser extension](https://github.com/liuruhuo/hold-to-think/releases/latest/download/Hold-to-Think-extension.zip).
2. Open `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, and click **Load unpacked**.
3. Select the extracted `extension` folder containing `manifest.json`. Refresh your ChatGPT tab.
4. Open Hold to Think from the extensions menu to edit your stages. You can try the shortcut on an empty ChatGPT composer without sending anything.

To update, replace the files in the folder you loaded, click **Reload** on the extension, and refresh ChatGPT.

## How do I change ChatGPT reasoning effort with Enter?

The default hold times work like this. A tap respects a model or effort you’ve already selected on the page.

| Release after | Chat | Work |
| --- | --- | --- |
| Tap | Current model and effort | Current model and effort |
| 270 ms | Current model · Medium | GPT-6.2 Sol · High |
| 490 ms | Current model · High | GPT-6.3 Astra · Extra High |
| 730 ms | Current model · Extra High | GPT-6.3 Astra · Max |

## How do I use GPT-6.3 Astra in ChatGPT Work?

In **Work**, hold Enter for about half a second for GPT-6.3 Astra at Extra High, or a little longer for Max. If you prefer to stay on Astra, choose **Presets → Astra only**. The three holds then select High, Extra High, and Max on the same model. A tap still follows the page unless you turn on **Use a fixed tap**.

If your Work slider includes Ultra, choose **Deep reasoning · Ultra** or **Six stages · Ultra**. In Chat, the available models and levels can differ. If your Chat slider stops at High, choose **Chat → Presets → Plus (3 stages)**. [OpenAI’s model and reasoning level guide](https://help.openai.com/en/articles/20001354-choosing-a-model-in-chatgpt)

Upgrading from 0.4.2 automatically updates saved Work presets that still have their original model and effort pairs. Your hold times carry over. For custom stages or imported settings, **Use GPT-6.3 Astra** switches GPT-6.2 Astra stages in place and keeps the same effort levels. You can undo the change. If two stages would become identical, the editor highlights the conflict before saving.

## Customize the shortcut

Click a marker to edit its model and reasoning effort. Drag the marker to change the hold time, or type an exact value in milliseconds. Drag a row by its handle to move that model and effort to another time. Chat and Work have separate profiles. If you want a tap to always send with a particular pair, select the tap stage and switch on **Use a fixed tap**.

**Preview** lets you try the timing or compare it with picking the same stage from a menu. The bar follows ChatGPT’s accent color by default. You can choose a color or turn on sound in settings.

To fine-tune a preset:

- Select a timeline marker and press Left or Right to move it by 10 ms. Hold Shift for 100 ms steps. The time field accepts whole milliseconds up to 60,000.
- Select a row handle and press Up or Down to reorder the choices. **Assign by effort** puts progressively stronger pairs on the existing Work times. Use **Undo assignment** to get your choices back.
- Each stage needs a distinct time and model/effort pair. If a suggested stage needs more room, the editor shows which times would move before you apply it.

The extension uses the controls available to your account on chatgpt.com. If the requested stage is unavailable, your draft stays in the composer. Shift + Enter still inserts a line break, and Enter still confirms a selection while you’re using an input method.

## How do I check my shared ChatGPT and Codex usage limits?

Open ChatGPT’s **Settings → Usage** in the browser where you installed the extension. Hold to Think reads the remaining percentage and reset time for each session or weekly limit shown on that page. It recognizes English and Chinese dashboard labels. Open the extension settings to see the readings and when they were taken. Revisit the dashboard to refresh them. [Open the ChatGPT usage dashboard](https://chatgpt.com/codex/settings/usage)

Two readings at least five minutes apart within the same reset window can show a trend. If the balance dropped, Hold to Think estimates when you’ll reach the limit at that pace. The dashboard reading stays visible alongside the forecast. If a reset time is missing, the extension shows the balance it found. You can also enter a reading manually.

The small token count in the composer estimates the text of the current draft. Responses, attachments, conversation history, and tool use can all affect what OpenAI actually counts. The send counter covers messages sent through this extension in this browser over the past five hours or seven days.

## Where is my data stored?

Settings, usage readings, and aggregate send counts stay on this device. Hold to Think reads the draft in the composer to estimate its size and uses ChatGPT’s own send button. It doesn’t save drafts, ask for an API key, or send usage data to a separate server. If you switch ChatGPT accounts in the same browser profile, clear the previous account’s readings in settings.

**Export settings** and **Import settings** transfer your stages, accent color, and sound preference. Usage readings stay with the browser profile. The [macOS download](https://github.com/liuruhuo/hold-to-think/releases/latest/download/Hold-to-Think-macOS.zip) is a standalone settings editor and preview. Install the browser extension to use the shortcut on chatgpt.com.

## Development

The extension uses plain JavaScript. The local preview and unit tests need Node.js 20 or later and have no package dependencies.

```sh
node --test tests/*.test.cjs
node tools/serve.cjs
```

Open [the local settings preview](http://127.0.0.1:4186). Under `/tests/`, open `harness.html` to exercise the Chat and Work controls, `motion.html` to test the settings and keyboard interactions, or `usage-page.html` to test dashboard parsing. The browser tests use local fixtures.

To build the Mac editor for your Mac’s architecture, install Xcode Command Line Tools and run `bash macos/build.sh`. The locally signed app is packaged in `dist/Hold-to-Think-macOS.zip`.

The hold animation draws on Apple’s [Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/), Emil Kowalski’s [The Magic of Clip Path](https://emilkowal.ski/ui/the-magic-of-clip-path), and the [web.dev animation guide](https://web.dev/articles/animations-guide).

[MIT license](LICENSE)
