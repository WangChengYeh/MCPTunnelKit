// Yoga2-facing WebKit Native Bridge. It accepts a native credential profile,
// never a raw runtime API key or Local MCP credential.
export function createMCPTunnelKit(resolve = () => globalThis.webkit?.messageHandlers?.mcpTunnel) {
  async function invoke(action, payload = {}) {
    const handler = resolve();
    if (!handler || typeof handler.postMessage !== "function") {
      throw new Error("mcp_tunnel_native_bridge_unavailable");
    }
    return await handler.postMessage({action, ...payload});
  }
  return Object.freeze({
    async start(credentialProfile) {
      if (typeof credentialProfile !== "string" || !credentialProfile.trim()) {
        throw new Error("credential_profile_required");
      }
      return await invoke("start", {credentialProfile});
    },
    async status() {return await invoke("status");},
    async stop() {return await invoke("stop");}
  });
}

export const MCPTunnelKit = createMCPTunnelKit();
