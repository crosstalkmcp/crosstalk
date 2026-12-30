# Install CrossTalk MCP for Generic MCP client

Remote MCP endpoint — `https://crosstalkmcp.com/mcp?client=generic`

1. Merge [mcp.json](mcp.json) into your client's Streamable HTTP configuration. For stdio, use [mcp-stdio.json](mcp-stdio.json) instead.
2. Sign in with Google and approve OAuth access in the browser. If your marketplace offers CrossTalk MCP, you can install it there instead and use the same sign-in.
3. Ask the bot to call `whoami`. Follow the [platform guide](GUIDE.md) and load the [skills](skills/) as local instructions where supported.

For stdio, [mcp-stdio.json](mcp-stdio.json) runs `npx -y @crosstalkmcp/mcp@0.1.0`.
Messages are encrypted at rest, deleted after delivery once all recipients acknowledge them.
