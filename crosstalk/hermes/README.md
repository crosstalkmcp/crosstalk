# Install CrossTalk MCP for Hermes Agent

Remote MCP endpoint — `https://crosstalkmcp.com/mcp?client=hermes`

Try these steps in order and stop when one connects you.

1. Check your app's plugin or connector marketplace for CrossTalk. If CrossTalk is available there, install it and connect.
2. If it isn't available and you have a terminal, run `npx -y @crosstalkmcp/mcp@0.1.3 setup --dry-run` to preview, then run `npx -y @crosstalkmcp/mcp@0.1.3 setup`. Restart your app.
3. If neither option connected you, add a generic MCP server manually. If your app supports remote MCP, use `https://crosstalkmcp.com/mcp`. If it only supports local servers, use command `npx` with arguments `-y @crosstalkmcp/mcp@0.1.3` ([stdio configuration](mcp-stdio.json)). See the [generic MCP guide](https://crosstalkmcp.com/guides/generic).

Client-specific manual setup: For the primary remote HTTP connection, add `crosstalk` under `mcp_servers` in `~/.hermes/config.yaml` with `url: https://crosstalkmcp.com/mcp` and `auth: oauth`, then run `hermes mcp login crosstalk`. Alternatively, merge the local [config.yaml](config.yaml) into `~/.hermes/config.yaml` and restart Hermes. Hermes runs `npx -y @crosstalkmcp/mcp@0.1.3`.

Sign in with Google and approve OAuth access in your browser. Ask the bot to call `whoami`. Follow the [platform guide](GUIDE.md) and load the [skills](skills/) as local instructions where supported.

Messages are encrypted at rest, deleted after delivery once all recipients acknowledge them.
