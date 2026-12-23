<div align="center">

**[🇷🇺 Русский](README.md)** · 🇬🇧 English

<img src="media/icon.png" width="112" alt="AI Project Hub">

# AI Project Hub

**All your projects and their Claude Code and Codex chats in one VS Code panel.**

No need to keep ten windows open just so you don't lose your chats.
Close a project, and when you need it again, open it in one click with its last chat already there.

<sub>*The interface is in Russian for now. Unofficial, not affiliated with Anthropic or OpenAI.*</sub>

[![Install](https://img.shields.io/badge/Install-VS%20Code%20Marketplace-F5B83D?style=for-the-badge)](https://marketplace.visualstudio.com/items?itemName=appswire.claude-project-hub)

[![License](https://img.shields.io/badge/License-MIT-8A8A94?style=flat-square)](LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-1.90%2B-8A8A94?style=flat-square)](https://code.visualstudio.com/)
[![Stars](https://img.shields.io/github/stars/DanT2000/ai-project-hub?color=F5B83D&style=flat-square)](https://github.com/DanT2000/ai-project-hub/stargazers)

<br>

<img src="docs/main.png" width="820" alt="The panel: chats of the open project, all projects and the project's files">

<sub>At the top, the chats of the project open in this window. Below, every project in your folder, pinned ones first,<br>and the files of the open project. Double-click a project and it opens together with its last chat.</sub>

</div>

<br>

<div align="center">

### Search across all chats

<img src="docs/search.png" width="820" alt="Chat search: chats from different projects with a piece of the conversation">

<sub>Remember what you talked about but not where? The magnifier in the Projects header searches every chat of every project at once:<br>titles, project names and the conversation itself. Free: it does not use your Claude or Codex limits.</sub>

</div>

<br>

<div align="center">

### Or right in the Explorer

<img src="docs/explorer.png" width="820" alt="Project chats and Projects sections inside the Explorer">

<sub>If you'd rather not have a separate tab, the project chats and projects sit in the Explorer below the files.</sub>

</div>

---

## 📥 Install

1. You need the **[Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code)** extension by Anthropic, the **[Codex](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt)** extension by OpenAI, or both: the panel shows the chats of each.
2. In VS Code, open Extensions, search for **AI Project Hub** and click **Install**. Or from a file: `···` → **Install from VSIX…** → `claude-project-hub-*.vsix`.
3. A folder-with-chat icon appears on the left. Open it and pick your projects folder: the folder where your projects live, one subfolder per project.

> **Note:** by default Claude Code deletes chats with no activity for 30 days. To come back to old projects, raise the limit: add `"cleanupPeriodDays": 3650` (10 years) to `~/.claude/settings.json`.

---

## 🧭 How to use it

Two sections: the **project's chats** (the project open in this window) and **Projects** (every project in the folder). The first section is named after the open folder, so you can tell at a glance which window you are in.

| Action | What happens |
|---|---|
| Click | Just selects |
| Double-click a project | Opens it in this window with its latest Claude or Codex chat (or a new one if it has none) |
| Double-click a chat | Opens that chat |
| Ctrl+click | The same, in a new window |
| Buttons on hover | New Claude Code chat, new Codex chat and "In a new window" |
| Arrow next to a project | Its chats with titles and dates |
| Magnifier in the Projects header | Search all chats of all projects |
| `Aa` / clock in the Projects header | Sort by name / back to most recent chat |
| `+` in the Projects header | Create a project and open it with a new chat |
| Claude Code and Codex buttons in the project chats header | A new chat with that assistant in the open project. You can swap the two buttons for a single `+`, see below |
| Right-click a project | Everything else: pin to top, open in the file manager, new project inside, delete (to the recycle bin, with confirmation) |
| Drag a project onto a pinned one | Takes its place among the pinned. Folders on disk are not moved |

The project open in this window comes first, then pinned projects in your order, from any depth (nested ones show where they live, like "Работа › Пекарня"). The rest are sorted by their latest chat or by name. Nesting is unlimited. Folders with code (`.git`, `package.json` and so on) show only the subfolders that had chats, so `src` and `node_modules` stay out of the list.

The sections live in their own tab by default, with a third section, **Project files**: a file tree with Explorer-like context menu, drag and drop and keys (`F2`, `Delete`, `Ctrl+X/C/V`). Switch to "everything in the Explorer" in `···` → "Where to show the Claude sections…".

---

## 🤖 Claude Code and Codex side by side

Codex chats appear next to Claude chats: each project has one list, newest first, and every row says whose chat it is. A double-click opens the conversation in its own assistant, and opening a folder brings back the latest chat of either one.

The new-chat buttons are set in `···` → "New chat buttons", with the current mode checked:

- **Two buttons** (default): the orange star starts a Claude Code chat, the green terminal starts a Codex chat;
- **One `+` that asks** which assistant to start;
- **One `+` with the default assistant**: straight to Claude Code or straight to Codex.

Codex history is read from `CODEX_HOME` or `~/.codex`. Local active chats are shown; archived ones, cloud tasks and subagent threads are not.

Opening Codex chats needs the [Codex](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt) extension (`openai.chatgpt`). AI Project Hub opens the conversation in its editor; that is an internal Codex interface (checked on version 26.1209.21055) and may change when Codex updates.

---

## 🔎 Chat search

- Searches chat titles, project names and the conversation: your messages and the answers of Claude or Codex, without command output, file contents or reasoning.
- Case doesn't matter, part of a word matches, and with several words you get the chats that have all of them.
- Under each title, the piece of conversation around the match. Enter opens the chat in its project, the button on the row opens it in a new window.
- With an empty box, the latest chats of all projects.

The first time, the extension reads all chats (a few seconds, with progress in the title), keeps their text and afterwards reads only what was added. You can bind the search to keys, with a ready query too:

```json
{ "key": "ctrl+alt+f", "command": "claudeProjectHub.searchChats", "args": "invoice" }
```

---

## ⚙️ Settings

| Setting | What it sets |
|---|---|
| `claudeProjectHub.rootFolder` | The projects folder |
| `claudeProjectHub.projectSort` | `activity` (latest chat) or `name` |
| `claudeProjectHub.pinnedProjects` | Pinned projects, in order |
| `claudeProjectHub.location` | `panel` (own tab) or `explorer` |
| `claudeProjectHub.showFiles` | The Project files section in the tab |
| `claudeProjectHub.openChatOnProjectOpen` | Whether opening a project opens a chat |
| `claudeProjectHub.claudeDataDir` | Where Claude Code keeps its data (`~/.claude` by default) |
| `claudeProjectHub.codexDataDir` | Where Codex keeps its data (`CODEX_HOME` or `~/.codex` by default) |
| `claudeProjectHub.newChatMode` | New chat buttons: `buttons` (two buttons), `ask` (one `+` that asks), `default` (one `+` with the default assistant) |
| `claudeProjectHub.defaultProvider` | The default assistant, `claude` or `codex`: for the single `+` and for projects with no history |

---

## 🔒 What it reads and keeps

The extension reads the chats Claude Code already saves in `~/.claude/projects` and Codex in `~/.codex/sessions`, and opens them through those extensions' commands. It sends nothing anywhere.

It keeps only the conversation text for search (`search-index.json` in its VS Code data folder, about 15 MB per hundred chats); the chats themselves are never changed.

It is unofficial and depends on how Claude Code and Codex store chats. If Anthropic or OpenAI change that, something may stop working until an update — please open an [issue](https://github.com/DanT2000/ai-project-hub/issues).

---

## 🛠 Build it yourself

You need [Node.js 20+](https://nodejs.org/).

```powershell
git clone https://github.com/DanT2000/ai-project-hub.git
cd ai-project-hub

npm install
npm test             # tests
npm run package      # claude-project-hub-x.y.z.vsix
```

---

## 📄 License

[MIT](LICENSE) — take it, change it, use it anywhere, commercial projects included. Just **keep the attribution**.

Made by Dmitry Tretyakov ([DanT2000](https://github.com/DanT2000), [appswire.ru](https://appswire.ru)).

Claude and Claude Code are trademarks of Anthropic, Codex of OpenAI. This extension is made independently and is not affiliated with Anthropic or OpenAI.

---

<div align="center">

**Found it useful?** Star it ⭐ — that's how other people find the project.

[![Star](https://img.shields.io/badge/⭐-Star%20on%20GitHub-F5B83D?style=for-the-badge)](https://github.com/DanT2000/ai-project-hub/stargazers)

</div>
