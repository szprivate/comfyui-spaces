// OAuth providers, MCP servers and callback ports are user-configurable.
// The workspace itself stays pinned to its engine. Child windows have no IPC.
function allowedPopup(raw, origin) {
    if (raw === 'about:blank') return true;
    try {
        const url = new URL(raw);
        if (url.username || url.password) return false;
        return url.protocol === 'https:' || (url.protocol === 'http:' &&
            (url.origin === origin || ['127.0.0.1','localhost','[::1]'].includes(url.hostname)));
    } catch { return false; }
}
module.exports = {allowedPopup};
