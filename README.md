# ai-app-audit

One command shows every AI desktop app on your Mac and what it can actually do: screen recording, accessibility control, full disk access, camera, microphone, input monitoring, automation, login items and background helpers. Read-only, offline, no sudo.

## Example output

Illustrative output from the demo fixture (`--fixture test/fixtures/demo`).

```
ai-app-audit  ·  8 AI apps found  ·  Full Disk Access: yes

Superwhisper                  AI app
  ● Full Disk Access   can read every file you own
  ● Accessibility      can control your mouse and keyboard
  ● Input Monitoring   can log your keystrokes and mouse input
  ● Microphone         can hear you whenever it runs
  ○ Login item         starts at login and runs in the background, restarts whenever it quits

Claude                        AI app
  ● Full Disk Access   can read every file you own
  ● Screen Recording   can see everything on your screen
  ● Accessibility      can control your mouse and keyboard
  ○ Login item         starts at login and runs in the background
  ○ Bundled login helper   bundles a helper that can start at login

ChatGPT                       AI app
  ● Screen Recording   can see everything on your screen
  ● Camera (limited)   can see you through your camera
  ● Microphone         can hear you whenever it runs

Raycast                       General app with AI features
  ● Accessibility      can control your mouse and keyboard
  ● Automation         can control other apps on your Mac

Granola                       AI app
  ● Microphone         can hear you whenever it runs

Possibly AI (guessed by name or bundled models):
GPT Pad                       guessed: name contains "gpt"
  ● Screen Recording   can see everything on your screen

Summary: 2 can read all your files, 2 can see your screen, 3 can control input, 1 can see you, 3 can hear you, 2 start at login.
Read-only. Nothing left this Mac.
```

(Colors in a real terminal: red for screen, input and full disk access, yellow for mic, camera and background items, dim for the rest.)

## Install and run

```
npx ai-app-audit
```

Requires Node 20 or newer and macOS. No install step needed beyond npx. Runs in about a second.

Flags:

| Flag | Effect |
|---|---|
| `--json` | print the audit as JSON (schema below) |
| `--all` | include apps with no powerful permissions or background items |
| `--no-color` | disable colored output |
| `--help` | usage |
| `--version` | print version |

Colors are also disabled when stdout is not a terminal or when `NO_COLOR` is set.

## What it checks

**Apps.** `/Applications` and `~/Applications` (top level, plus `.app` bundles one folder deep) are matched against a curated table of AI desktop apps: Claude, ChatGPT and Codex, Cursor, Windsurf, Perplexity, Comet, Gemini, Antigravity, Granola, Superwhisper, Ollama, LM Studio, Jan, MacWhisper, Wispr Flow, AnythingLLM, Kiro, OpenCode, Copilot variants, plus general apps with AI features (Raycast, Notion, Warp, Zed). Unknown apps with AI-flavored names (`ai`, `gpt`, `llm`, `copilot`, `whisper`, `agent` as whole tokens) or bundled model files (`*.gguf`, `*.mlmodelc`, `*.onnx` near the top of `Contents/Resources`) are listed separately under "Possibly AI", labeled as a guess.

**TCC permissions.** macOS stores permission decisions in two SQLite databases: the per-user `~/Library/Application Support/com.apple.TCC/TCC.db` and the system-wide `/Library/Application Support/com.apple.TCC/TCC.db`. ai-app-audit reads both with the system `sqlite3` in read-only mode, handles both the modern `auth_value` schema (0 denied, 2 allowed, 3 limited) and the legacy `allowed` column, and maps these services:

| Service | Shown as | Meaning |
|---|---|---|
| `kTCCServiceScreenCapture` | Screen Recording | can see everything on your screen |
| `kTCCServiceAccessibility` | Accessibility | can control your mouse and keyboard |
| `kTCCServiceSystemPolicyAllFiles` | Full Disk Access | can read every file you own |
| `kTCCServiceCamera` | Camera | can see you through your camera |
| `kTCCServiceMicrophone` | Microphone | can hear you whenever it runs |
| `kTCCServiceListenEvent` | Input Monitoring | can log your keystrokes and mouse input |
| `kTCCServiceAppleEvents` | Automation | can control other apps on your Mac |

Rows are attributed to apps by exact bundle id, by bundle id prefix (so `com.openai.codex.helper` counts for ChatGPT), by vendor prefix for single-app vendors (so a `com.anthropic.*` helper counts for Claude), or by path inside the `.app` bundle for path-based rows. Shared vendor updaters (Google Keystone, Microsoft AutoUpdate) are never attributed to a single app, because they serve every app of that vendor.

**macOS 27 note.** The per-user TCC database moved to `/private/var/containers/Data/ProtectedSystem/[UUID]/Data/Library/Application Support/com.apple.TCC/` and is unreadable even with Full Disk Access, as reported by [Csaba Fitzl](https://x.com/theevilbit/status/2066636569818136663) and Wojciech Regula via [mjtsai.com](https://mjtsai.com/blog/2026/07/24/golden-gate-application-support-protection/). The old path in the home folder no longer exists. The system database is still readable with Full Disk Access. `tccutil list` can return these records without Full Disk Access on builds where it is enabled; on 27.0.1 it exits with code 64. ai-app-audit uses `tccutil list` automatically on systems where it answers, reads the system database directly, and merges everything it finds. On macOS 26 and earlier both databases are read directly.

What that means in practice, since the two databases split services by type:

| Scenario | Screen Recording, Accessibility, Input Monitoring, Full Disk Access | Camera, Microphone, Automation |
|---|---|---|
| macOS 26 and earlier, with Full Disk Access | visible | visible |
| macOS 26 and earlier, no Full Disk Access | not visible | not visible |
| macOS 27, with Full Disk Access | visible (system database) | visible only where `tccutil list` is enabled |
| macOS 27, `tccutil list` enabled | visible, no Full Disk Access needed | visible, no Full Disk Access needed |
| macOS 27, neither | not visible | not visible, and a dim note says so |

The split is documented in public TCC forensics writeups and is not guaranteed stable across releases, so ai-app-audit always queries every source it can and merges the rows instead of trusting the split. Fields it cannot read are reported as `unknown`, never as `none`, and the tool prints exactly what is missing and why instead of failing quietly.

**Persistence.** LaunchAgents and LaunchDaemons in `~/Library/LaunchAgents`, `/Library/LaunchAgents` and `/Library/LaunchDaemons` are parsed (`Label`, `Program` or `ProgramArguments[0]`, `RunAtLoad`, `KeepAlive`) and attributed the same way. Bundled helpers inside each app (`Contents/Library/LoginItems`, `Contents/Library/LaunchServices`) are reported as potential background items, worded as such because a bundled helper is not proof of an active login item.

## Full Disk Access: why and how

Reading the system TCC database requires Full Disk Access for your terminal. Without it you still get the full app inventory, login items, bundled helpers, and (where `tccutil list` is enabled) user-scope permission records, but permission data can be incomplete. The tool says so clearly instead of failing quietly, and affected fields are reported as `unknown`, never as `none`.

To grant it: System Settings > Privacy & Security > Full Disk Access > enable your terminal app, then rerun.

## Privacy

- Read-only: the tool changes nothing on your Mac. sqlite is invoked with `-readonly` and plists are only converted to stdout.
- Offline: zero network requests. No telemetry, no analytics, no update checks. You can verify: the built output contains no `http`, `fetch`, `net` or socket usage of any kind.
- No sudo, ever.
- Writes nothing but stdout: no cache, no config, no log files.

## JSON output

`--json` prints the complete audit (all known apps are always included, `--all` only affects the pretty output). Schema version 1:

```json
{
  "schemaVersion": 1,
  "tool": "ai-app-audit",
  "toolVersion": "0.1.0",
  "host": {
    "macosVersion": "27.0.1",
    "fullDiskAccess": "yes",
    "tccReadable": true,
    "coverage": {
      "userScope": true,
      "systemScope": true,
      "tccutil": false,
      "macosMajor": 27
    },
    "userScopeGap": false
  },
  "apps": [
    {
      "name": "Claude",
      "bundleId": "com.anthropic.claudefordesktop",
      "path": "/Applications/Claude.app",
      "version": "20.5529.0",
      "tag": "AI app",
      "permissions": {
        "screenRecording": "granted",
        "accessibility": "granted",
        "fullDiskAccess": "none",
        "camera": "unknown",
        "microphone": "none",
        "inputMonitoring": "none",
        "automation": "none"
      },
      "persistence": [
        {
          "kind": "launch-agent",
          "label": "com.anthropic.claudefordesktop.login",
          "detail": "~/Library/LaunchAgents/com.anthropic.claudefordesktop.login.plist",
          "runAtLoad": true,
          "keepAlive": false
        }
      ]
    }
  ],
  "possiblyAi": [],
  "summary": {
    "screen": 1,
    "controlInput": 1,
    "fullDisk": 0,
    "microphone": 0,
    "camera": 0,
    "startAtLogin": 1
  }
}
```

Permission states: `granted`, `limited`, `denied`, `none` (no record exists), `unknown` (the data source was unreadable, usually missing Full Disk Access). Persistence kinds: `launch-agent`, `launch-daemon`, `login-item` (helper bundled inside the app), `helper`.

Host fields: `coverage.userScope` means camera, microphone and automation records were readable (per-user database or `tccutil list`), `coverage.systemScope` means screen recording, accessibility, input monitoring and full disk access records were readable (system database or `tccutil list`), `coverage.tccutil` means `tccutil list` answered on this system, and `userScopeGap` means this macOS 27 build exposes no way to read the user-scope records at all.

## Adding an app

The detection table lives in `src/known-apps.ts` and each row is one line:

```ts
{ name: 'Claude', bundleId: 'com.anthropic.claudefordesktop', tag: 'AI app' },
```

Find the bundle id with `plutil -convert json -o - "/Applications/The App.app/Contents/Info.plist" | grep CFBundleIdentifier` and open a PR. The installed app's own display name is what users see, not the table name.

## Development

```
npm install
npm run build
npm test
```

Tests use Node's built-in test runner with fixture data in `test/fixtures/` (no real Mac data needed). `node dist/cli.js --fixture test/fixtures/demo` renders the full interface from fixture data. TypeScript compiles to plain JavaScript in `dist/`; there are zero runtime dependencies.

## Prior art

- [LayoutXML/Umber-Finch-check](https://github.com/LayoutXML/Umber-Finch-check) checks whether the hidden "Umber Finch" device check inside Claude Desktop ran on your computer: it reads the records Claude Desktop saved in its data folder and searches the app's logs for the module's start line, then reports how far the check got (no trace, started, activated, or report accepted) and which affected versions appear in your logs. It is a single-app forensic checker for one specific module; ai-app-audit is the wider version across many AI apps, covering live permissions and persistence rather than one app's traces.
- [Objective-See KnockKnock](https://objective-see.org/products/knockknock.html) and [BlockBlock](https://objective-see.org/products/blockblock.html) by Patrick Wardle are the classic persistence auditing tools: KnockKnock scans many persistence locations and tells you what is set to run at startup, BlockBlock alerts when something new persists itself. They cover persistence generically for all software; ai-app-audit covers persistence plus TCC capabilities, scoped to AI apps specifically.
- TCC database viewers: [Mac-Nerd/tcctool](https://github.com/Mac-Nerd/tcctool) dumps both TCC databases to CSV, [slyd0g/SwiftParseTCC](https://github.com/slyd0g/SwiftParseTCC) prints them as tables, and [cch1rag/Clearance](https://github.com/cch1rag/Clearance) is a local-first GUI for browsing and editing a copy of the database. These show raw rows for every app on the system; ai-app-audit interprets the rows for AI apps and adds persistence, helper and risk context.
- Context: https://x.com/mert/status/2137886754015207615

ai-app-audit builds on the work above.

## License

MIT. Copyright (c) 2026 Nazeeh Vahora.
