<div align="center">

**[🇷🇺 Русский](README.md)** · 🇬🇧 English

<img src="media/icon.png" width="112" alt="Project Hub for Claude Code">

# Project Hub for Claude Code

**All your projects and their Claude Code chats in one VS Code panel.**

No need to keep ten windows open just so you don't lose your chats.
Close a project, and when you need it again, open it in one click with its last chat already there.

<sub>*The interface is in Russian for now. Unofficial, not affiliated with Anthropic.*</sub>

[![Install](https://img.shields.io/badge/Install-VS%20Code%20Marketplace-F5B83D?style=for-the-badge)](https://marketplace.visualstudio.com/items?itemName=appswire.claude-project-hub)

[![License](https://img.shields.io/badge/License-MIT-8A8A94?style=flat-square)](LICENSE)
[![VS Code](https://img.shields.io/badge/VS%20Code-1.90%2B-8A8A94?style=flat-square)](https://code.visualstudio.com/)
[![Stars](https://img.shields.io/github/stars/DanT2000/claude-project-hub?color=F5B83D&style=flat-square)](https://github.com/DanT2000/claude-project-hub/stargazers)

<br>

<img src="docs/main.png" width="820" alt="The panel: chats of the open project, all projects and the project's files">

<sub>At the top, the chats of the project open in this window. Below, every project in your folder, pinned ones first,<br>and the files of the open project. Double-click a project and it opens together with its last chat.</sub>

</div>

<br>

<div align="center">

### Search across all chats

<img src="docs/search.png" width="820" alt="Chat search: chats from different projects with a piece of the conversation">

<sub>Remember what you talked about but not where? The magnifier in the Projects header searches every chat of every project at once:<br>titles, project names and the conversation itself. Free: it does not use your Claude limits.</sub>

</div>

<br>

<div align="center">

### Or right in the Explorer

<img src="docs/explorer.png" width="820" alt="Project chats and Projects sections inside the Explorer">

<sub>If you'd rather not have a separate tab, the project chats and projects sit in the Explorer below the files.</sub>

</div>

---

## 📥 Install

1. You need the **[Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code)** extension by Anthropic.
2. In VS Code, open Extensions, search for **Project Hub for Claude Code** and click **Install**. Or from a file: `···` → **Install from VSIX…** → `claude-project-hub-*.vsix`.
3. A folder-with-chat icon appears on the left. Open it and pick your projects folder: the folder where your projects live, one subfolder per project.

> **Note:** by default Claude Code deletes chats with no activity for 30 days. To come back to old projects, raise the limit: add `"cleanupPeriodDays": 3650` (10 years) to `~/.claude/settings.json`.

---

## 🧭 How to use it

Two sections: the **project's chats** (the project open in this window) and **Projects** (every project in the folder). The first section is named after the open folder, so you can tell at a glance which window you are in.

| Action | What happens |
|---|---|
| Click | Just selects |
| Double-click a project | Opens it in this window with its last chat (or a new one if it has none) |
| Double-click a chat | Opens that chat |
| Ctrl+click | The same, in a new window |
| Buttons on hover | "New chat" and "In a new window" |
| Arrow next to a project | Its chats with titles and dates |
| Magnifier in the Projects header | Search all chats of all projects |
| `Aa` / clock in the Projects header | Sort by name / back to most recent chat |
| `+` in the Projects header | Create a project and open it with a new chat |
| Right-click a project | Everything else: pin to top, open in the file manager, new project inside, delete (to the recycle bin, with confirmation) |
| Drag a project onto a pinned one | Takes its place among the pinned. Folders on disk are not moved |

The project open in this window comes first, then pinned projects in your order, from any depth (nested ones show where they live, like "Работа › Пекарня"). The rest are sorted by their latest chat or by name. Nesting is unlimited. Folders with code (`.git`, `package.json` and so on) show only the subfolders that had chats, so `src` and `node_modules` stay out of the list.

The sections live in their own tab by default, with a third section, **Project files**: a file tree with Explorer-like context menu, drag and drop and keys (`F2`, `Delete`, `Ctrl+X/C/V`). Switch to "everything in the Explorer" in `···` → "Where to show the Claude sections…".

---

## 🔎 Chat search

- Searches chat titles, project names and the conversation: your messages and Claude's answers, without command output or file contents.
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

---

## 🔒 What it reads and keeps

The extension reads the chats Claude Code already saves in `~/.claude/projects` and opens them through the Claude Code extension's commands. It sends nothing anywhere.

It keeps only the conversation text for search (`search-index.json` in its VS Code data folder, about 15 MB per hundred chats); the chats themselves are never changed.

It is unofficial and depends on how Claude Code stores chats. If Anthropic changes that, something may stop working until an update — please open an [issue](https://github.com/DanT2000/claude-project-hub/issues).

---

## 🛠 Build it yourself

You need [Node.js 20+](https://nodejs.org/).

```powershell
git clone https://github.com/DanT2000/claude-project-hub.git
cd claude-project-hub

npm install
npm test             # tests
npm run package      # claude-project-hub-x.y.z.vsix
```

---

## 📄 License

[MIT](LICENSE) — take it, change it, use it anywhere, commercial projects included. Just **keep the attribution**.

Made by Dmitry Tretyakov ([DanT2000](https://github.com/DanT2000), [appswire.ru](https://appswire.ru)).

Claude and Claude Code are trademarks of Anthropic. This extension is made independently and is not affiliated with Anthropic.

---

<div align="center">

**Found it useful?** Star it ⭐ — that's how other people find the project.

[![Star](https://img.shields.io/badge/⭐-Star%20on%20GitHub-F5B83D?style=for-the-badge)](https://github.com/DanT2000/claude-project-hub/stargazers)

</div>
