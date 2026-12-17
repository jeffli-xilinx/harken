# Remote browser access (desktop and mobile)

Harken uses the same browser UI and bearer-token authentication on desktop and
mobile. Choose either path below; HTTPS is optional, not a replacement for SSH.
The Harken backend stays on `127.0.0.1:4317` in both cases.

| Path | Browser address | What you manage |
| --- | --- | --- |
| SSH local forwarding | `http://127.0.0.1:4317` | An SSH connection on the browsing device; no certificate needed |
| Direct private-network HTTPS | `https://harken.example.com:8443` | Reachable DNS, trusted issued certificate, reverse proxy, and network policy |

All hostnames and non-loopback addresses below are documentation placeholders.
Replace them with your own approved configuration. Harken does not install or
start a proxy, obtain certificates, change DNS/firewalls, or manage VPN access.

## Option 1: SSH forwarding (unchanged)

Start the server on the session host:

```sh
harken-server --discover
```

On the computer where the browser runs, keep a local forward open:

```sh
ssh -N -L 127.0.0.1:4317:127.0.0.1:4317 USER@HOST
```

Open the private `http://127.0.0.1:4317/#token=...` URL printed by the server.
Do not add `--public-origin` for this path. HTTP is confined to loopback; SSH
protects the network hop. No TLS certificate is required. Browser microphone
permission is still required; loopback is treated as a potentially trustworthy
context by supporting browsers.

On a phone, configure the equivalent local forward in an SSH app on that phone
and keep it connected. The phone's `127.0.0.1` is the phone, not the server.
Harken does not create or keep the tunnel alive, and iOS can suspend the SSH app.
Do not forward the backend port onto a network interface.

## Option 2: Direct corporate/private LAN or VPN HTTPS

This path lets desktop browsers and iPhone Safari open the same HTTPS URL
without a local SSH forward. Keep it reachable only on your approved private
LAN or VPN; do not expose it to the public Internet by default.

### DNS and certificate trust

Arrange DNS and routing so the browsing device can reach the chosen proxy
hostname and port. The example origin is `https://harken.example.com:8443`.
Use an issued certificate whose subject alternative names include your actual
hostname, with its complete intermediate chain and matching private key.
A publicly trusted certificate or an organization-issued certificate can work,
but the browser/device must trust its issuing CA.

Do not assume corporate CA trust is automatically installed on personal or
managed phones. Follow your device administrator's enrollment/trust procedure.
For a manually installed CA profile on iOS, full trust may also need enabling
under Settings > General > About > Certificate Trust Settings; management
policies can control or prohibit this. Distribute only CA certificates, never
CA private keys. Do not bypass TLS warnings or disable certificate checking.
An untrusted HTTPS certificate is not a supported microphone setup.

Keep the issued full chain, private key, and proxy configuration host-local,
owned by the account running the proxy, outside HOME and temporary directories.
For example, use `/scratch/$USER/harken-tls` with directory mode `0700` and
file mode `0600`, including `fullchain.pem` and `privkey.pem`. This is an example
storage location, not automatic provisioning; ensure your host's storage and
renewal policy keep the files available. Never put keys, tokens, or private
certificate resources in this repository.

### Start Harken with the exact browser origin

```sh
harken-server --discover --public-origin https://harken.example.com:8443
```

The backend still listens only on `127.0.0.1:4317`; `--public-origin` declares
which HTTPS browser origin is trusted and used in the printed token URL. It
does not enable TLS or start a network listener. The bearer token is still
required for every API request. Sending remains disabled unless separately
opted into with the existing `--enable-send` and `--state-dir` options.

Only an HTTPS origin is accepted: no trailing slash, path, query, fragment,
userinfo, wildcard, percent escapes, or whitespace. Hosts are normalized to
lowercase and port 443 is omitted. Use the printed normalized URL. Nondefault
ports such as `8443` must match exactly in the browser, proxy, and server option.
Forwarded headers never determine authentication trust.

### Example user-managed Caddy proxy

Run the proxy on the same host as Harken. This is a configuration template,
not a deployed service. `192.0.2.10` is an RFC 5737 documentation address:
replace it with the host's actual approved LAN/VPN interface address, and
replace the example hostname. Bind only that interface, not `0.0.0.0`.
Permit the intended private network/VPN clients through the normal firewall
policy; a fixed phone IP is not required. Keep backend port 4317 off the network.

The following uses an already-issued certificate, with no automatic issuance,
redirect listener, administration endpoint, or persisted runtime configuration.
`{$USER}` is Caddy's environment substitution; set it to the account owning the
files, or replace the paths explicitly for an administrator-managed service.

```caddyfile
{
    admin off
    auto_https off
    persist_config off
    servers {
        strict_sni_host on
        protocols h1 h2
    }
}

https://harken.example.com:8443 {
    bind 192.0.2.10
    tls /scratch/{$USER}/harken-tls/fullchain.pem /scratch/{$USER}/harken-tls/privkey.pem
    reverse_proxy 127.0.0.1:4317 {
        header_up Host 127.0.0.1:4317
    }
}
```

The upstream Host is deliberately fixed to `127.0.0.1:4317`. Preserve the
browser's original `Origin` and `Authorization` headers; Caddy does so by default.
Use the same rules with other proxies. Do not rewrite Origin to loopback, strip
the bearer token, add permissive CORS, or derive trust from forwarded headers.
TLS terminates at the proxy; the HTTP hop is local loopback only.

No access logging is enabled in this example. Do not add credential/header
logging, URL-fragment capture, or debug logging that reveals tokens or
conversation data. Proxy startup, certificate renewal/reload, service lifecycle,
and firewall deployment remain user- or administrator-managed, not built into
Harken. Validate the configuration and certificate trust before opening the
server's private HTTPS URL on a device.

## Private URLs, QR codes, and reconnecting

The printed URL puts the bearer token in `/#token=...`, never an HTTP query.
Open it privately; do not paste it into shared chat, logs, or screenshots. The
UI removes the fragment and keeps the token in origin-scoped `sessionStorage`
so a refresh in that tab works. Closing the tab may require reopening the
private URL. Moving between SSH/HTTPS origins requires authenticating again.

For a scannable terminal QR, install the optional `harken-server[qr]` extra
using your normal package installation process and add `--qr` to either server
command. The ASCII-only QR is generated locally and contains the exact private
fragment-token URL. No QR website or external service receives it. Treat the QR
and any screenshot of it as credentials. A missing optional dependency fails
before the listener starts. Without `--public-origin`, start the phone's local
SSH forward on the same port before scanning: the QR points to the phone's
loopback address. Camera decoding depends on terminal font, contrast, and size;
the printed URL remains the fallback.

Restarting Harken generates a fresh token. To reuse an existing browser tab:

1. Open Settings > Connection.
2. Paste only the new token into **New Harken server token**, not the full URL.
3. Click **Reconnect**, beside the field in the compact connection row.

The main conversation offers an **Update token** button only after an HTTP 401
token rejection. Network failures and timeouts instead show a persistent
`Connection lost - retrying...` notice above the conversation, even with the
phone sidebar closed, and retry without changing the token. HTTP server errors
show a distinct request-failure notice. Settings > Connection remains available.

The password field clears after submission or closing Settings. Harken checks
the candidate against `/api/health` on the existing origin only, without URL
tokens or redirects. A rejected token leaves the saved token untouched. A valid
token replaces this tab's saved token and reloads the same tab, rechecking
version compatibility. Saved drafts, selection, and pending request IDs remain;
no prompt or enqueue is retried. Local screenshot previews and page-only
conversation history are lost on reload. The native desktop client continues
to use its existing SSH connection form.

## Sanitized browser screenshots

These images use synthetic conversation/settings fixtures in desktop or
phone-width browser layouts. They contain no real session content or usable
credentials. They illustrate the UI, not real iPhone Safari, microphone,
certificate, VPN, or native desktop runtime validation.

![Synthetic phone-width browser conversation](images/mobile-conversation.png)

Synthetic phone-width browser fixture: conversation and composer.

![Synthetic phone-width browser thread navigation](images/mobile-threads.png)

Synthetic phone-width browser fixture: Threads navigation.

![Synthetic browser Connection settings](images/connection-settings.png)

Synthetic browser fixture: Settings > Connection token field and Reconnect row.

![Synthetic browser Voice settings](images/voice-settings.png)

Synthetic browser fixture: Settings > Voice; not evidence of device audio capture.

## Security and iOS behavior

All API routes require the same bearer token; there is no query-token auth and
no wildcard CORS. POST Origin must exactly equal the configured HTTPS origin or
the actual loopback HTTP origin/port (`localhost` or `127.0.0.1`). Wrong and null
origins are denied. Browser fetch metadata with a missing Origin is denied;
authenticated native clients without Origin/fetch metadata remain supported.
Host is allowlisted independently, never reflected into the Origin policy.

Safari microphone access requires a trusted secure context and explicit user
permission. Permissions-Policy allows only this origin's microphone and disables
camera and geolocation. There is no WebSocket dependency: the UI polls. Local
speech-to-text runs on the Harken server host, not the iPhone. The selected
provider determines whether audio is sent to an external STT service.

Keep Safari in the foreground while recording. iOS can suspend background tabs,
lock-screen capture, timers, audio, hands-free loops, and SSH/VPN apps;
uninterrupted background listening or tunnel connectivity is not promised.
Stop recording before switching apps. No wake lock or keep-awake setting is
required or enabled. The mobile Threads button opens navigation; selecting a
thread or Close threads closes it. Desktop sidebar resizing remains available.

No live network endpoint, real iPhone microphone capture, or certificate
installation is part of the repository's automated tests. Validate your own
DNS/routing, trusted HTTPS, microphone permission, and foreground/background
behavior on the intended device after deployment.
