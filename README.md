# turn-doctor

**Try it in a browser:** <https://ailaohuyu.github.io/turn-doctor/> — no install, no account.

A free, browser-side diagnostic for a TURN relay that "is not working".

"No video through the relay" usually has one of two causes that look identical from a
media session:

1. the relay's UDP control port is **unreachable** from this network, or
2. the port is fine and the relay **refused** the allocation (credentials, quota, relay
   port range).

`turn-doctor` separates those two with independent probes and prints the candidates it
actually saw. It is one static page — no server, no build step, no account, no data sent
anywhere except to the relay you type in.

## What it does

| Probe | What it sends | What it tells you |
| --- | --- | --- |
| Port reachability | A plain STUN binding request to the same `host:port` that `turn:` uses | Whether that UDP port answers from your network at all |
| Relay allocation | A peer connection with `iceTransportPolicy: 'relay'` and your username/credential | Whether the relay hands out a `relay` candidate |

Verdicts:

- **PASS — relay allocated** — TURN is working with these credentials; if a session still
  fails, the fault is elsewhere.
- **FAIL — port unreachable** — the relay never answered. Open 3478/UDP *and* the relay
  port range (`min-port`..`max-port`) in the provider security group and the host
  firewall. On a cloud VM, a missing `external-ip` in `turnserver.conf` looks the same
  from here.
- **FAIL — relay refused** — the control port answered, so the network is fine and the
  relay said no. Usually the credential (a 441 in the coturn log), or the relay port
  range was never opened even though the control port was.

`turn:` on 3478 is UDP. `turns:` on 5349 is TLS on its own port and is not covered by the
reachability probe.

## Run it

Any static file host works. Serve the three files over **HTTPS** (WebRTC production
pages should be HTTPS; `localhost` is fine for a quick look).

```sh
python3 -m http.server 8080        # then open http://localhost:8080/
```

Docker:

```sh
docker build -f deploy/Dockerfile -t turn-doctor .
docker run --rm -p 8080:80 turn-doctor
```

URL parameters pre-fill the form for deployment pages:

```
https://your-host/turn-doctor/?turn=turn:relay.example.com:3478&user=label
```

The credential is deliberately **never** accepted from the URL — it would end up in
history, proxy logs and anything that echoes the address bar.

## Reading the result

The raw candidate lines are printed under **Candidates** so you can compare them with
`chrome://webrtc-internals` (or `about:webrtc` in Firefox). Symptom → cause → fix for
the coturn-side failures, plus the response codes worth knowing (401, 441, 438, 403,
486), are in [docs/coturn-fixes.md](docs/coturn-fixes.md).

## What this is not

- Not a speed or media-quality benchmark — it allocates and reports, it does not relay
  media.
- Not a packet capture. If both probes pass and a session still fails, look at the ICE
  configuration and the application, not the relay.
- Not tied to one relay implementation. It speaks TURN/STUN the way the browser does, so
  it works against any relay a browser can use.

## Relation to Low-Latency Kit

`turn-doctor` was extracted from the diagnostic page of
[Low-Latency Kit](https://lowlatencykit.com/) — a self-hosted WebRTC starter kit (Go
signaling + Pion SFU, browser publisher/viewer, TURN wiring, auto-reconnect, pitfalls
doc). The tool diagnoses the relay; the kit is the server side it was built alongside.
This tool does not require and does not include the kit.

## License

MIT — see [LICENSE](LICENSE).