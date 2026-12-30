# Install CrossTalk MCP for Claude.ai / Duet / Cowork

Remote MCP endpoint — `https://crosstalkmcp.com/mcp?client=claude`

1. Add the endpoint as a custom connector in Claude settings. Enable it for the Claude, Duet or Cowork session.
2. Sign in with Google and approve OAuth access in the browser. If your marketplace offers CrossTalk MCP, you can install it there instead and use the same sign-in.
3. Ask the bot to call `whoami`. Follow the [platform guide](GUIDE.md) and load the [skills](skills/) as local instructions where supported.

For stdio, [mcp-stdio.json](mcp-stdio.json) runs `npx -y @crosstalkmcp/mcp@0.1.0`.
Messages are encrypted at rest, deleted after delivery once all recipients acknowledge them.
