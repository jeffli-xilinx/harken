# Remote browser access (desktop and mobile)

The same HTTPS setup works for desktop browsers and iPhone Safari. There is no
mobile-only endpoint or separate authentication mode.

Harken can be opened in iPhone Safari over a VPN using a separately managed
HTTPS reverse proxy. This does not start a proxy, change DNS/firewalls, install
certificates, or expose a listener to your network. The Harken server always binds
127.0.0.1. Do not forward its HTTP port from another machine.

## DNS, VPN, and certificates

Choose your own VPN-reachable DNS hostname and arrange DNS resolution and VPN
routing on the phone. Prefer a publicly trusted certificate obtained with a
public-domain DNS challenge, or an existing corporate HTTPS proxy whose CA the
phone trusts. DNS challenge issuance does not require opening inbound Internet
ports. Configure the relevant DNS-provider Caddy module and scoped credentials
outside this repository; no credentials belong in examples or shell history.

An internal Caddy CA is an alternative, but installing its CA profile on iOS is
not enough: enable full trust under Settings > General > About > Certificate
Trust Settings. Distribute only the CA certificate, never its private key.
Corporate device policies can prevent this. Do not disable certificate checking,
ignore TLS warnings, or use insecure browser flags. HTTPS with an untrusted
certificate is not a supported microphone setup.

## Harken server

For example, after replacing the hostname with your chosen hostname:

```sh
harken-server --discover --public-origin https://harken.vpn.example
```

For a scannable terminal QR, install the optional `harken-server[qr]` extra
using your normal package installation process and add `--qr` to the command.
The server generates an ASCII-only QR locally containing the exact private
fragment-token URL (HTTPS when configured, otherwise localhost HTTP for SSH forwarding). No QR website or external service receives it. Treat
the terminal QR and screenshots of it as credentials, just like the printed URL.
The QR requires the optional extra; a missing dependency fails before the listener starts.
Without --public-origin, start the phone's local SSH forward on the SAME port
before scanning. The QR uses 127.0.0.1, which resolves on the phone, not the VDI.
For example: `harken-server --discover --qr`. This does not create or keep alive
the SSH tunnel; the phone SSH app still owns it. Camera decoding depends on terminal font,
contrast, and display size; the printed URL remains the fallback.

Sending remains disabled unless separately opted into using the existing
--enable-send and --state-dir options. The printed URL uses the configured
origin and puts the bearer token in `/#token=...`, never an HTTP query. Open it
privately in Safari; do not paste token URLs into shared chat or logs. The UI
removes the fragment and keeps the token in origin-scoped sessionStorage so a
refresh in that tab works. Closing the tab may require reopening the private
URL. Moving origins requires authenticating again.

After restarting the server, reuse the same tab through Settings > Connection >
Update token and reconnect, or the Update token button in the connection notice.
That button appears only after an HTTP 401 token rejection. Network failures,
timeouts, and other server errors keep the existing token and retry connecting
without suggesting a token change. A compact, persistent notice above the
conversation says `Connection lost - retrying...` during transport failures,
including while the phone sidebar is closed. It clears after a successful
refresh. HTTP server errors show a distinct request-failure notice. Settings >
Connection remains available.
Paste only the new token, not the full URL. The password field is cleared after
submission or closing Settings. Harken checks the token against `/api/health` on
the existing origin only; it never sends the token in a URL, follows redirects,
or accepts a different host. A rejected token leaves the saved token untouched.
A valid token replaces this tab's sessionStorage token and reloads the same tab,
rechecking version compatibility. Saved drafts, selection, and pending request
IDs remain; no prompt or enqueue is retried. Local screenshot previews and
page-only conversation history are lost on reload. The native desktop client
continues to use its existing SSH connection form.

Only an HTTPS origin is accepted: no trailing slash, path, query, fragment,
userinfo, wildcard, percent escapes, or whitespace. Hosts are normalized to
lowercase and port 443 is omitted. Use the printed normalized URL. Nondefault
HTTPS ports must match exactly. Forwarded headers never determine auth trust.

## Caddy example (not installed or deployed)

Replace both placeholders; VPN_INTERFACE_ADDRESS is not a literal IP address.
Run the proxy on the same host as the Harken server. Bind ONLY its VPN interface,
not 0.0.0.0, and restrict reachability to VPN clients using your normal network
administration. Do not expose this service to the Internet by default.

```caddyfile
https://harken.vpn.example {
    bind VPN_INTERFACE_ADDRESS
    tls internal
    reverse_proxy 127.0.0.1:4317
    header Strict-Transport-Security "max-age=31536000"
}
```

Caddy preserves Authorization and the original Host by default. Preserve them
with other proxies too. Do not enable request-header logging of Authorization,
URL-fragment capture, or permissive CORS. Do not rewrite Origin. TLS terminates
at the proxy; HTTP is only the local loopback hop. HSTS belongs at the HTTPS
proxy, never the Harken server's HTTP listener. Enable HSTS only once certificate
trust is configured; the example does not include subdomains or preload.

For a public domain certificate, replace `tls internal` with your separately
configured DNS challenge issuer, for example (provider plugin required):

```caddyfile
tls {
    dns YOUR_DNS_PROVIDER {env.DNS_PROVIDER_API_TOKEN}
}
```

This is a template, not runnable provider configuration. Follow your provider's
Caddy documentation or use your existing corporate proxy instead.

## Security and phone behavior

All API routes require the same bearer token; there is no query-token auth and
no wildcard CORS. POST Origin must exactly equal the configured HTTPS origin or
the actual loopback HTTP origin/port (localhost or 127.0.0.1). Wrong and null
origins are denied. Browser fetch metadata with a missing Origin is denied;
authenticated native clients without Origin/fetch metadata remain supported.
Host is allowlisted independently, never reflected into the Origin policy.

Safari microphone access requires a trusted secure context and explicit user
permission. Permissions-Policy allows only this origin's microphone and disables
camera and geolocation. There is no WebSocket dependency: the UI polls. Local
speech-to-text still runs on the VDI/Harken server host, not on the iPhone. The
provider selected in the UI determines whether any external STT service is used.

Keep Safari in the foreground while recording. iOS can suspend background tabs,
lock-screen capture, timers, audio, and hands-free loops; uninterrupted
background listening is not promised. Stop recording before switching apps.
No wake lock or keep-awake setting is required or enabled. The mobile Threads
button opens navigation; selecting a thread or Close threads closes it. Desktop
sidebar resizing remains available.

No live VPN endpoint, real microphone capture, or certificate installation is
part of the repository's automated tests. Validate trusted HTTPS, VPN DNS, and
microphone permission on your own device after deployment.
