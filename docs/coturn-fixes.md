# coturn fixes: symptom → cause → fix

A relay that passes every "is it running?" check and still produces no video is usually
one of the failures below. None of them announce themselves where you are looking.

The fastest way to tell which half of the problem you have is to run the browser probe
in this repository (or the hosted copy at
<https://lowlatencykit.com/tools/turn-doctor/>). It separates **port unreachable** from
**relay refused**, which look identical inside a media session.

## Is TURN even your problem?

Three checks, in this order:

1. **Which candidate type won?** In `chrome://webrtc-internals` (or `about:webrtc` in
   Firefox) find the selected candidate pair and read the local candidate's type. If it
   says `relay`, TURN is in the path and working — the fault is elsewhere. If it says
   `srflx` or `host` while the connection fails, TURN is not being used at all, which is
   an ICE configuration bug rather than a broken relay.
2. **Force the relay.** Build the peer connection with `iceTransportPolicy: 'relay'`.
   TURN is then the only permitted path. If this connects while the normal config does
   not, the relay is fine.
3. **Rule out the cheap ones first.** An unroutable advertised address and a closed UDP
   media range produce the same symptom as a dead relay (signaling green, ICE stuck
   checking, then failed) and are far more common than a broken coturn.

## The failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| `systemctl status coturn` says active, nothing works | On Debian/Ubuntu `/etc/default/coturn` has `TURNSERVER_ENABLED` commented out, so the unit exits cleanly without binding. A `-c` mismatch can also make coturn read a different config than the one you edit. | Check what is bound, not whether the service is "running": `ss -lunp \| grep -E '3478\|5349'` and `journalctl -u coturn -n 50 --no-pager`. Set `TURNSERVER_ENABLED=1`, restart, re-check. |
| Allocation succeeds, relay candidate is `10.x` or `172.16–31.x`, ICE never passes | A cloud VM's NIC only knows its private address; the public IP lives in the provider's NAT. coturn advertises the private address. | `external-ip=203.0.113.10/10.0.0.4` (public first, private second). Setting only the public address is a half-fix. Then re-read the candidate. |
| Allocation succeeds with a public candidate, media never flows (or works for one client and not another) | Only the control port 3478 is open. Media uses a port from `min-port`..`max-port` (default 49152–65535) over **UDP**. | Open the relay range in **both** the provider security group and the host firewall, over UDP. Do not narrow the range "for security": each client takes one port per allocation and one page can open several. |
| Every allocation refused; relay is bound, reachable, and will not talk | Credential mode is unset or mismatched. `lt-cred-mech` needs users created via `turnadmin`; `use-auth-secret` needs `username = <unix-expiry>:<label>` and `password = base64(HMAC-SHA1(secret, username))`. Neither mode set is an open relay. | Pick one mode explicitly and enable `verbose` — then read the response code in the log (below). Generate REST credentials with the exact expiry units and HMAC variant. `turnutils_uclient` does a real allocation without a browser. |
| `turn:` works, `turns:` fails, or coturn cannot open a cert that exists | coturn runs as an unprivileged user that cannot traverse `/etc/letsencrypt/live/` symlinks into `archive/`. | Give the turnserver user read access, or copy the pair somewhere readable in the renewal hook. Better: for UDP relay in browsers, skip `turns:` entirely — UDP TURN from an HTTPS page is not mixed content. |
| All probes pass, media still does not flow; log mentions the peer | coturn's default `denied-peer-ip` entries (loopback, private ranges, link-local, multicast) are refusing a peer that legitimately lives on a private network / VPN. | `allowed-peer-ip=10.20.0.0-10.20.255.255`, kept as narrow as possible. |
| Fine in testing, degrades under load; allocations fail; relay bandwidth looks too high | No quotas (`total-quota`, `user-quota`, `max-bps`), relay ratio is high because NAT traversal is failing elsewhere, or allocations expire at TTL because the client stopped refreshing. | Set quotas. Treat a rising relay ratio as a defect in ICE configuration, not a bandwidth problem. Expect TTL disconnects from throttled tabs and suspended apps. |

## TURN response codes worth knowing

| Code | Meaning |
| --- | --- |
| 401 | Challenge. Normal on the **first** request — the client retries with credentials. |
| 441 | Wrong credentials — your HMAC or expiry is off. |
| 438 | Stale nonce — a conforming client retries; persistent 438s are a client bug. |
| 403 | Forbidden, including a denied peer (see blocklist above). |
| 486 | Allocation quota reached. |

## Generate a REST credential

```sh
# username = <unix expiry>:<label>;  password = base64(hmac-sha1(secret, username))
EXP=$(( $(date +%s) + 3600 ))
USER="$EXP:demo"
PASS=$(printf '%s' "$USER" | openssl dgst -binary -sha1 -hmac "$SECRET" | openssl base64)
printf 'username=%s\npassword=%s\n' "$USER" "$PASS"
```

## The order to check things in

Cheapest first:

1. `ss -lunp | grep 3478` — is anything actually bound, or did the service decline to start?
2. Read the relayed candidate's address — public, or a private address nobody can route to?
3. Confirm the relay UDP range is open in **both** the provider firewall and the host firewall.
4. Put `verbose` in the config, reproduce, and read the TURN response code.
5. Force `iceTransportPolicy: 'relay'` in a test page (or run `turn-doctor`) — does the relay allocate when relay is the only permitted path?
6. Watch the relay ratio — if most sessions relay, the relay is a symptom and not the cure.

And test from a network that is not your development machine: wifi off, cellular on,
open the page on a phone. That is a genuinely different NAT and the only test that
answers the question you are actually asking.