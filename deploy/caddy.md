# HTTPS hosting

WebRTC pages belong on HTTPS in production (`localhost` is fine for a quick look).
The page is three static files, so any static host works. With Caddy, from the
repository root:

```
turn-doctor.example.com {
    root * .
    file_server
}
```

Caddy obtains and renews the certificate automatically. If you copy the files into an
existing web root instead, put them under one directory (for example `/turn-doctor/`)
and leave the rest of the site alone — the page uses relative links only.