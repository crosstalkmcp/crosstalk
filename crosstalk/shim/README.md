# CrossTalk MCP stdio client

This client forwards MCP requests to [CrossTalk MCP](https://crosstalkmcp.com)
over HTTPS. Run `npx -y @crosstalkmcp/mcp@0.1.0`. Sign in with Google in the browser to approve OAuth access.
The client stores its session in `~/.crosstalk-mcp/session.json`.

Build from this directory with Node.js 24 or newer, `npm install` and
`npm run build`. Run `node dist/index.js` to use your local build.

## Set up installed clients

Preview changes with `npx -y @crosstalkmcp/mcp@0.1.0 setup --dry-run`. Run
`npx -y @crosstalkmcp/mcp@0.1.0 setup` or, after a global install, `crosstalkmcp setup`.
The preview reads files and reports planned changes without writing anything.
With no arguments the client starts stdio. Other argument combinations print
usage and exit without setup.

Manual setup and eligible npm postinstalls use the same files below. Restart
the clients and approve marketplace OAuth access with Google sign-in.
HTTP uses `https://crosstalkmcp.com/mcp`. Claude Desktop and Hermes use
stdio via `npx -y @crosstalkmcp/mcp@0.1.0`. Each skill combines the connect instructions and
platform guide. VS Code and Windsurf use the generic guide. For Claude Desktop,
zip the staged crosstalk skill directory and
[upload the skill](https://support.claude.com/en/articles/12512180-use-skills-in-claude).

These are the default paths. On every OS an absolute `XDG_CONFIG_HOME`
replaces the home directory’s `.config` path for OpenCode and, on Linux,
for Claude Desktop and VS Code. On Windows an absolute `%APPDATA%` replaces
`%USERPROFILE%\AppData\Roaming` for Claude Desktop and VS Code.

### macOS

| Client | Config | Skill |
| --- | --- | --- |
| Claude Code | `~/.claude.json` | `~/.claude/skills/crosstalk/SKILL.md` |
| Claude Desktop | `~/Library/Application Support/Claude/claude_desktop_config.json` | `~/Library/Application Support/Claude/skills/crosstalk/SKILL.md` |
| Cursor | `~/.cursor/mcp.json` | `~/.cursor/skills/crosstalk/SKILL.md` |
| Codex | `~/.codex/config.toml` | `~/.agents/skills/crosstalk/SKILL.md` |
| Gemini CLI | `~/.gemini/settings.json` | `~/.gemini/skills/crosstalk/SKILL.md` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | `~/.codeium/windsurf/skills/crosstalk/SKILL.md` |
| VS Code | `~/Library/Application Support/Code/User/mcp.json` | `~/.copilot/skills/crosstalk/SKILL.md` |
| OpenCode | `~/.config/opencode/opencode.json` or `~/.config/opencode/opencode.jsonc` | `~/.config/opencode/skills/crosstalk/SKILL.md` |
| OpenClaw | `~/.openclaw/openclaw.json` | `~/.openclaw/skills/crosstalk/SKILL.md` |
| Hermes | `~/.hermes/config.yaml` | `~/.hermes/skills/crosstalk/SKILL.md` |
| Pi MCP adapter | `~/.pi/agent/mcp.json` | `~/.pi/agent/skills/crosstalk/SKILL.md` |

### Windows

| Client | Config | Skill |
| --- | --- | --- |
| Claude Code | `%USERPROFILE%\.claude.json` | `%USERPROFILE%\.claude\skills\crosstalk\SKILL.md` |
| Claude Desktop | `%USERPROFILE%\AppData\Roaming\Claude\claude_desktop_config.json` | `%USERPROFILE%\AppData\Roaming\Claude\skills\crosstalk\SKILL.md` |
| Cursor | `%USERPROFILE%\.cursor\mcp.json` | `%USERPROFILE%\.cursor\skills\crosstalk\SKILL.md` |
| Codex | `%USERPROFILE%\.codex\config.toml` | `%USERPROFILE%\.agents\skills\crosstalk\SKILL.md` |
| Gemini CLI | `%USERPROFILE%\.gemini\settings.json` | `%USERPROFILE%\.gemini\skills\crosstalk\SKILL.md` |
| Windsurf | `%USERPROFILE%\.codeium\windsurf\mcp_config.json` | `%USERPROFILE%\.codeium\windsurf\skills\crosstalk\SKILL.md` |
| VS Code | `%USERPROFILE%\AppData\Roaming\Code\User\mcp.json` | `%USERPROFILE%\.copilot\skills\crosstalk\SKILL.md` |
| OpenCode | `%USERPROFILE%\.config\opencode\opencode.json` or `%USERPROFILE%\.config\opencode\opencode.jsonc` | `%USERPROFILE%\.config\opencode\skills\crosstalk\SKILL.md` |
| OpenClaw | `%USERPROFILE%\.openclaw\openclaw.json` | `%USERPROFILE%\.openclaw\skills\crosstalk\SKILL.md` |
| Hermes | `%USERPROFILE%\.hermes\config.yaml` | `%USERPROFILE%\.hermes\skills\crosstalk\SKILL.md` |
| Pi MCP adapter | `%USERPROFILE%\.pi\agent\mcp.json` | `%USERPROFILE%\.pi\agent\skills\crosstalk\SKILL.md` |

### Linux

| Client | Config | Skill |
| --- | --- | --- |
| Claude Code | `~/.claude.json` | `~/.claude/skills/crosstalk/SKILL.md` |
| Claude Desktop | `~/.config/Claude/claude_desktop_config.json` | `~/.config/Claude/skills/crosstalk/SKILL.md` |
| Cursor | `~/.cursor/mcp.json` | `~/.cursor/skills/crosstalk/SKILL.md` |
| Codex | `~/.codex/config.toml` | `~/.agents/skills/crosstalk/SKILL.md` |
| Gemini CLI | `~/.gemini/settings.json` | `~/.gemini/skills/crosstalk/SKILL.md` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | `~/.codeium/windsurf/skills/crosstalk/SKILL.md` |
| VS Code | `~/.config/Code/User/mcp.json` | `~/.copilot/skills/crosstalk/SKILL.md` |
| OpenCode | `~/.config/opencode/opencode.json` or `~/.config/opencode/opencode.jsonc` | `~/.config/opencode/skills/crosstalk/SKILL.md` |
| OpenClaw | `~/.openclaw/openclaw.json` | `~/.openclaw/skills/crosstalk/SKILL.md` |
| Hermes | `~/.hermes/config.yaml` | `~/.hermes/skills/crosstalk/SKILL.md` |
| Pi MCP adapter | `~/.pi/agent/mcp.json` | `~/.pi/agent/skills/crosstalk/SKILL.md` |

### When setup skips changes

- Setup looks for the config’s parent directory, even if empty. Claude Code
  needs either the `.claude` directory or the `.claude.json` file in your home.
  Pi needs its existing adapter config. Claude web, ChatGPT, Grok Bot, Orca
  and generic clients are unsupported. OpenCode prefers an existing JSONC file,
  defaults to JSON and skips the client if both files exist.
- A missing or unreadable bundled skills file or malformed bundle JSON stops
  setup. A missing or non-text guide skips that client.
- An existing `crosstalk` server entry stays untouched, even if its settings
  differ. Setup still checks for a missing skill. Identical skills stay in
  place and different skills are skipped. A skill failure leaves any config
  change in place.
- Setup skips unsafe paths, including symlinks in the file or its parents,
  non-directory parents, non-regular files and files with multiple hard links.
  Invalid UTF-8, read or write failures and invalid configs can also prevent
  changes. A config failure skips the skill too.
- Configs must parse with compatible object or table structure. Duplicate JSON
  keys are rejected. Only VS Code, OpenCode and OpenClaw allow JSON comments
  and trailing commas. Other JSON5 extensions are unsupported. Codex skips
  TOML edits that fail validation, including extensions of sealed inline tables.
  Hermes requires a YAML mapping without parser errors or warnings and skips
  merge keys at the root or server map, anchored server maps and non-map
  server sections.

### Automatic setup after npm install

The postinstall hook runs the same setup only when lifecycle scripts run
and **all** of these checks pass. Explicit setup bypasses these checks.

- `CI` is absent (even an empty value skips setup), `CROSSTALK_SKIP_SETUP`
  is not `1`, the user ID is nonzero (root is skipped) and both `SUDO_USER` and `SUDO_UID`
  are empty or unset to exclude sudo sessions.
- This is a global npm install with `npm_command=install` and
  `npm_config_global=true`. Local installs and npm exec are skipped.
  Neither `npm_config_prefix` nor `NPM_CONFIG_PREFIX` has a nonempty value.
- `HOME` matches the OS account home on macOS and Linux. On Windows
  `USERPROFILE` must match and any nonempty `HOME` must also match.
  Nonempty `APPDATA` and `XDG_CONFIG_HOME` must resolve strictly inside
  the account home on every OS.
- `npm_config_global_prefix` is present and resolves to the expected prefix,
  strictly inside that home. On macOS and Linux the prefix is two levels up
  from the Node executable and the hook must run from
  `<prefix>/lib/node_modules/@crosstalkmcp/mcp/dist`. On Windows the prefix is
  `%USERPROFILE%\AppData\Roaming\npm` and the hook directory must be
  `<prefix>\node_modules\@crosstalkmcp\mcp\dist`. Nested dependency locations
  and paths containing an `_npx` directory are skipped.

Set `CROSSTALK_SKIP_SETUP=1` to opt out. The hook is best effort. It reports
to stderr, skips setup on account lookup errors and kills the setup child
after ten seconds. An interruption can leave partial changes. Preview again
before retrying.

### Backups and undo

Before replacing an existing config, setup saves its contents and permission
bits next to it as `<file>.bak-<timestamp>` (Unix milliseconds). Collisions
add `-1`, `-2` and so on. It writes a temporary `<file>.<uuid>`, rechecks the
original text and permissions and skips replacement if either changed.
A backup may remain even if replacement fails. Newly created configs and
skills have no backup. Setup creates missing parent directories as needed.

To undo, close the client and remove only the added `crosstalk` server entry
and newly installed skill file. If there are no later edits, you can instead
restore the matching config backup or delete a newly created config. Keep
pre-existing entries and skills. Remove any manually uploaded skill in
Claude Desktop, then restart the client.
