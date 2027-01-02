"""Standalone public release builder. Only Python's standard library is needed."""
import argparse
import json
import math
import re
from collections import Counter
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile, ZipInfo

DOC_FILES = {
    f"docs/{slug}.md" for slug in (
        "account", "chat-linking", "getting-started", "index", "messaging", "plans",
        "platforms", "receipts", "recovery", "rooms", "security", "tools", "troubleshooting",
    )
}
OPENCODE_FILES = {"opencode/plugin/" + name for name in (
    "LICENSE", "CHANGELOG.md", "README.md", "package.json", "tsconfig.json", "eslint.config.js",
    "gui/init.ts", "gui/plugin.toml", "gui/icons/crosstalk.svg",
    "src/server.ts", "src/tui.tsx", "src/rpc.ts", "src/auth.ts", "src/guard.ts",
    "src/listener.ts", "src/state.ts", "src/lock.ts", "test/host.d.ts", "test/plugin.test.ts",
)}
SHIM_SOURCES = ["index.ts", "oauth-client.ts", "config.ts", "setup.ts", "postinstall.ts"]
SHIM_FILES = {"shim/" + f for f in [*SHIM_SOURCES, "skills.json", "package.json", "tsconfig.json", "LICENSE", "README.md"]}
# Exact schema and runtime expressions in the client, never string literals.
OAUTH_CODE = re.compile(
    r"(?:(?<=access_)|(?<=refresh_))token[:]z\.string\(\)\.min\(1\)(?=,)|"
    r"(?<=const )tokens [=] pair\.parse\(result\);|(?<=refresh_)token[:]current\.refresh_token(?=,)"
)

PATTERNS = {
    "private key": r"-----BEGIN [^-\n]*PRIVATE KEY-----",
    "credential": r"""(?i)(?:api[_-]?key|client[_-]?secret|secret|password|token|access[_-]?key)[\w-]*["']?\s*[:=](?!//)\s*["'`]?[\w+/.-]{6,}""",
    "authorization": r"(?i)\bbearer\s+[\w.~/+-]{8,}",
    "database": r"(?i)\b[a-z][\w+.-]*://[^/\s:@]+:[^/\s]+@",
    "provider key": r"(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{30,}|(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|ya29\.)[\w-]{10,}",
    "signed token": r"eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+",
}
ASSIGNMENT = re.compile(r"""[\w.-]+["']?\s*[:=](?!//)\s*["'`]?([\w+/.=-]{20,})""")
WORDING = re.compile(
    r"end[\s-]+to[\s-]+end|\be[2]e\b|\b(?:paste|enter|copy|supply)\b[^.\n]{0,60}\b(?:tokens?|secrets?|api keys?)\b"
    r"|\b(?:CrossTalk(?: MCP)?|create a|join a) chats?\b", re.I)
CLIENT_FILE = re.compile(
    r"README\.md|GUIDE\.md|LICENSE|assets/logo\.svg|skills/[a-z0-9-]+/SKILL\.md|"
    r"\.(?:cursor|codex|claude)-plugin/plugin\.json|\.?mcp\.json|mcp-stdio\.json|"
    r"config\.(?:toml|yaml)|(?:opencode|openclaw|gemini-extension)\.json")


def scan(name, data):
    text = data.decode("utf8")
    if re.search(r"bot[-_]rooms", name + "\n" + text, re.I):
        raise ValueError(f"{name}: internal identifier")
    oauth = name in ("crosstalk/shim/oauth-client.ts", "shim/oauth-client.ts")
    for kind, pattern in PATTERNS.items():
        for match in re.finditer(pattern, text):
            if oauth and kind == "credential" and OAUTH_CODE.match(text, match.start()):
                continue
            raise ValueError(f"{name}: possible {kind}")
    for value in ASSIGNMENT.findall(text):
        probabilities = (n / len(value) for n in Counter(value).values())
        entropy = -sum(p * math.log2(p) for p in probabilities)
        if entropy >= 3.8:
            raise ValueError(f"{name}: high entropy assignment")
    # The only permitted mention is this prohibitive safety warning.
    wording = text.replace("Never paste tokens.", "")
    if name.endswith((".md", ".json", ".svg", ".yaml", ".toml")) and WORDING.search(wording):
        raise ValueError(f"{name}: prohibited wording")
    if name.endswith(".json"):
        json.loads(text)


def read_tree(root):
    files = {}
    for path in sorted(root.rglob("*")):
        relative = path.relative_to(root)
        if relative.parts[0] == ".git":
            continue
        if path.is_symlink():
            raise ValueError(f"Unexpected symlink {relative}")
        if path.is_dir():
            continue
        name = relative.as_posix()
        data = path.read_bytes()
        scan(name, data)
        if relative.parts[0] == "crosstalk":
            local = relative.relative_to("crosstalk").as_posix()
            if local not in OPENCODE_FILES and local not in SHIM_FILES and not CLIENT_FILE.fullmatch(local):
                platform, _, client = local.partition("/")
                if platform == "shim" or not CLIENT_FILE.fullmatch(client):
                    raise ValueError(f"Unexpected file {name}")
            files[local] = data
        elif name in DOC_FILES:
            files[name] = data
        elif name not in {"README.md", "LICENSE", "SECURITY.md", ".github/platforms.json", ".github/release.py",
                          ".github/workflows/release.yml", ".cursor-plugin/marketplace.json",
                          ".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"}:
            raise ValueError(f"Unexpected file {name}")
    if not DOC_FILES <= files.keys():
        raise ValueError("Incomplete documentation")
    if not SHIM_FILES <= files.keys():
        raise ValueError("Incomplete shim")
    return files


def archive(files):
    output = BytesIO()
    with ZipFile(output, "w") as package:
        for name in sorted(files):
            # Stored entries avoid variation across compression libraries.
            info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            package.writestr(info, files[name])
    with ZipFile(output) as package:
        for name in package.namelist():
            scan(name, package.read(name))
    return output.getvalue()


def split_stdio(text, start, spec):
    """Allow only documented split stdio settings that pin this release."""
    tick = chr(96)
    before = text[max(0, start - 80):start]
    before = before.replace(chr(92) + chr(34), chr(34))
    after = text[start + len("npx"):]
    if before.endswith("command " + tick) and after.startswith(
            tick + " with arguments " + tick + "-y " + spec + tick):
        return True
    quote = chr(34)
    # Hermes YAML alternative in the guide, including JSON-escaped skill content.
    if before.endswith("command: "):
        normalized = after[:240].replace(chr(92) + chr(34), chr(34)).replace(chr(92) + "n", chr(10))
        expected = chr(10) + '    args: ["-y", "' + spec + '"]' + chr(10)
        if normalized.startswith(expected):
            return True
    if before.endswith(quote + "command" + quote + ": " + quote):
        normalized = after[:240].replace(chr(92) + "n", " ").replace(chr(92) + quote, quote)
        pattern = (re.escape(quote) + r"\s*,\s*" + re.escape(quote + "args" + quote) +
                   r"\s*:\s*\[\s*" + re.escape(quote + "-y" + quote) + r"\s*,\s*" +
                   re.escape(quote + spec + quote) + r"\s*\]")
        return re.match(pattern, normalized) is not None
    return False


def build(root, dest, version=None):
    files = read_tree(root)
    manifest = json.loads(files[".cursor-plugin/plugin.json"])
    shim_version = json.loads(files["shim/package.json"])["version"]
    version = shim_version if version is None else version
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Expected version X.Y.Z")
    if version != shim_version or version != manifest["version"]:
        raise ValueError("Release version must match shim and plugin versions")
    # A standalone snapshot can be edited after export. Check its actual commands too.
    spec = f"@crosstalkmcp/mcp@{version}"
    command = re.compile(r"\bnpx -y " + re.escape(spec) + r"(?=[`\s]|$)")
    for name, data in files.items():
        if name.endswith((".md", "skills.json")):
            text = data.decode()
            unpinned_setup = re.compile(r'\bnpx -y @crosstalkmcp/mcp setup(?=\x60|$)')
            if any(not command.match(text, m.start()) and not split_stdio(text, m.start(), spec) and not (
                name == "README.md" and unpinned_setup.match(text[m.start():].split("\n")[0])
            ) for m in re.finditer(r"\bnpx\b", text)):
                raise ValueError(f"{name}: incorrect stdio version")
        elif name.endswith("mcp-stdio.json"):
            entry = json.loads(data)["mcpServers"]["crosstalk"]
            if entry != {"command": "npx", "args": ["-y", spec]}:
                raise ValueError(f"{name}: incorrect stdio version")
        elif name == "hermes/config.yaml" and f'    args: ["-y", "{spec}"]' not in data.decode().splitlines():
            raise ValueError(f"{name}: incorrect stdio version")
    platforms = json.loads((root / ".github/platforms.json").read_bytes())
    if len(set(platforms)) != 13 or "generic" not in platforms or "generic-pack" in platforms:
        raise ValueError("Expected 13 distinct platforms including generic")
    bundles = {p: {} for p in platforms}
    for name, data in files.items():
        folder, _, local = name.partition("/")
        if folder in bundles:
            bundles[folder][local] = data
        elif name not in DOC_FILES and name not in SHIM_FILES and not CLIENT_FILE.fullmatch(name):
            raise ValueError(f"Unexpected file {name}")
    results = {}
    for platform, bundle in bundles.items():
        if not re.fullmatch("[a-z0-9-]+", platform) or not {"README.md", "GUIDE.md", "LICENSE"} <= bundle.keys():
            raise ValueError(f"Incomplete platform {platform}")
        for name in bundle:
            if not CLIENT_FILE.fullmatch(name) and f"{platform}/{name}" not in OPENCODE_FILES:
                raise ValueError(f"Unexpected file {name}")
        label = "generic-pack" if platform == "generic" else platform
        results[label] = archive(bundle)
    results["generic"] = archive(files)
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        raise ValueError("Choose an empty release directory")
    for label, data in results.items():
        (dest / f"crosstalk-{label}-v{version}.zip").write_bytes(data)
    print(f"Scan passed for tree and {len(results)} archives")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("tree", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("version", nargs="?")
    args = parser.parse_args()
    build(args.tree, args.output, args.version)
