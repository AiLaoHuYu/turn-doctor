// turn-doctor — a browser-side TURN diagnostic.
//
// Two independent probes. The second one forces iceTransportPolicy=relay, so host and
// server-reflexive candidates are suppressed and a relay candidate is the only thing
// that can appear — which turns "no video" into one of two answers:
//   1. STUN binding to the same host:port -> is that UDP port reachable from here?
//   2. relay-only allocation with credentials -> does the relay hand out a candidate?
// A dead port and a refused credential look the same in a media session; they do not
// look the same across these two probes.

const $ = (id) => document.getElementById(id);
const STUN_TIMEOUT_MS = 6000;
const RELAY_TIMEOUT_MS = 12000;

function candidateType(line) {
  const m = /\btyp\s+([a-z]+)/i.exec(line);
  return m ? m[1].toLowerCase() : 'unknown';
}

function splitUrls(raw) {
  return String(raw || '').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}

// turn:host:port and stun:host:port are the same UDP port, so the TURN control port can
// be probed with a plain binding request. turns: is TLS on another port and cannot be.
function stunTwin(turnUrl) {
  const m = /^turn:([^?]+)/i.exec(turnUrl);
  return m ? 'stun:' + m[1] : null;
}

function countByType(lines) {
  const out = {};
  for (const line of lines) {
    const t = candidateType(line);
    out[t] = (out[t] || 0) + 1;
  }
  return out;
}

function setVerdict(text, cls) {
  const el = $('verdict');
  el.textContent = text;
  el.className = 'badge' + (cls ? ' ' + cls : '');
}

function tableRows(el, pairs) {
  el.textContent = '';
  for (const [key, value] of pairs) {
    const tr = document.createElement('tr');
    const th = document.createElement('td');
    th.textContent = key;
    const td = document.createElement('td');
    td.textContent = value;
    tr.append(th, td);
    el.append(tr);
  }
}

// Gathers until ICE gathering completes or the timeout fires, then tears the connection
// down. Returns the raw candidate lines so the caller can classify them.
async function gather({ iceServers, policy, timeoutMs }) {
  const pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: policy });
  const lines = [];
  pc.onicecandidate = (e) => {
    if (e.candidate && e.candidate.candidate) lines.push(e.candidate.candidate);
  };
  pc.createDataChannel('probe');
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') finish();
    });
  });
  pc.close();
  return lines;
}

async function run() {
  const urls = splitUrls($('turn-url').value);
  const username = $('turn-user').value.trim();
  const credential = $('turn-pass').value.trim();
  const advice = $('advice');
  const raw = $('raw');

  if (!urls.length) {
    setVerdict('nothing to test', 'err');
    tableRows($('result'), [['Input', 'Enter the turn: URL of the relay you want to test.']]);
    advice.textContent = '';
    raw.textContent = '';
    return;
  }

  setVerdict('running…');
  $('run').disabled = true;
  advice.textContent = '';
  raw.textContent = '';
  const started = performance.now();

  try {
    const stunUrls = urls.map(stunTwin).filter(Boolean);
    const stunLines = stunUrls.length
      ? await gather({ iceServers: [{ urls: stunUrls }], policy: 'all', timeoutMs: STUN_TIMEOUT_MS })
      : null;
    const stunTypes = stunLines ? countByType(stunLines) : null;
    const portReachable = stunTypes ? (stunTypes.srflx || 0) > 0 : null;

    const relayLines = username && credential
      ? await gather({
        iceServers: urls.map((u) => ({ urls: [u], username, credential })),
        policy: 'relay',
        timeoutMs: RELAY_TIMEOUT_MS,
      })
      : [];
    const relayTypes = countByType(relayLines);
    const relayCount = relayTypes.relay || 0;
    const other = Object.entries(relayTypes)
      .filter(([t]) => t !== 'relay')
      .map(([t, n]) => t + '=' + n)
      .join(', ');

    tableRows($('result'), [
      ['TURN URL(s)', urls.join(', ')],
      ['STUN probe (same host:port)',
        stunTypes
          ? (portReachable ? 'answered — srflx candidate received' : 'no answer on that UDP port')
          : 'not probed (turns: is TLS on its own port)'],
      ['Relay candidates', String(relayCount)],
      ['Other candidates under relay policy', other || 'none'],
      ['Elapsed', Math.round(performance.now() - started) + ' ms'],
    ]);

    const detail = [
      ...(stunLines || []).map((l) => 'stun  ' + l),
      ...relayLines.map((l) => 'relay ' + l),
    ];
    raw.textContent = detail.join('\n') || '(no candidates gathered)';

    if (relayCount > 0) {
      setVerdict('PASS — relay allocated', 'live');
      advice.textContent =
        'The relay returned a candidate with these credentials, so TURN is not your problem.';
    } else if (!username || !credential) {
      setVerdict('FAIL — no credentials', 'err');
      advice.textContent =
        'A TURN allocation needs a username and credential. Fill both in and run it again.';
    } else if (portReachable === false) {
      setVerdict('FAIL — port unreachable', 'err');
      advice.textContent =
        'The relay never answered on that UDP port. Open 3478/UDP and the relay range ' +
        '(min-port..max-port) in the cloud security group and the host firewall. On a ' +
        'cloud VM with a private NIC, a missing external-ip looks the same from here.';
    } else {
      setVerdict('FAIL — relay refused', 'err');
      advice.textContent =
        'The control port answered, so the network path is fine and the relay itself ' +
        'refused. Check the credential (a 441 in the coturn log) and whether the relay ' +
        'range is open, not just the control port.';
    }
  } catch (err) {
    setVerdict('FAIL — error', 'err');
    advice.textContent = String(err && err.message ? err.message : err);
  } finally {
    $('run').disabled = false;
  }
}

// URL prefill for deployment pages: ?turn=turn:host:3478&user=label
// The credential is deliberately never read from the URL — it would end up in history,
// logs and anything that echoes the address bar.
function prefillFromQuery() {
  const params = new URLSearchParams(location.search);
  const turn = params.get('turn');
  const user = params.get('user');
  const note = $('prefill');
  if (turn) $('turn-url').value = turn;
  if (user) $('turn-user').value = user;
  if (!note) return;
  if (turn || user) {
    note.textContent = 'Pre-filled from the URL. The credential is never read from the URL; type it below.';
  } else {
    note.textContent = 'Enter your relay details, or pre-fill with ?turn=turn:host:3478&user=label';
  }
}

$('run').addEventListener('click', run);
for (const id of ['turn-url', 'turn-user', 'turn-pass']) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') run();
  });
}
prefillFromQuery();