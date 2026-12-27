'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const { performance } = require('node:perf_hooks');

const ROOT = __dirname;
const BANNER = path.join(ROOT, 'assets', 'banner.mp4');
const BYTES_PER_FRAME = 3840; // 20ms of stereo signed 16-bit PCM at 48kHz
const MAX_QUEUE = BYTES_PER_FRAME * 100; // two seconds
const START_BUFFER = BYTES_PER_FRAME * 12;

class AudioQueue {
  constructor() { this.buffer = Buffer.alloc(0); }
  push(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    if (this.buffer.length > MAX_QUEUE) {
      const drop = Math.ceil((this.buffer.length - MAX_QUEUE) / 4) * 4;
      this.buffer = this.buffer.subarray(drop);
    }
  }
  take(size) {
    if (this.buffer.length < size) return null;
    const part = this.buffer.subarray(0, size);
    this.buffer = this.buffer.subarray(size);
    return part;
  }
  clear() { this.buffer = Buffer.alloc(0); }
  get length() { return this.buffer.length; }
}

function getConfig(env, preview) {
  if (preview) {
    return { preview: true, destination: path.join(ROOT, 'preview.flv'), radio: null, port: null, secret: '' };
  }
  if (env.REBROADCAST_AUTHORIZED !== 'yes') {
    throw new Error('Broadcast disabled. Obtain station/music rebroadcast rights and host approval, then set REBROADCAST_AUTHORIZED=yes.');
  }
  const key = (env.KICK_STREAM_KEY || '').trim();
  const stream = (env.KICK_STREAM_URL || '').trim();
  if (!key || /[\s/\\?#]/.test(key)) throw new Error('Set a valid KICK_STREAM_KEY privately in environment variables.');
  let server;
  try { server = new URL(stream); } catch { throw new Error('Set KICK_STREAM_URL to the RTMP(S) URL from Kick.'); }
  if (!['rtmp:', 'rtmps:'].includes(server.protocol) || server.username || server.password || server.search || server.hash) {
    throw new Error('KICK_STREAM_URL must be a plain RTMP(S) server URL without the key or query parameters.');
  }
  // Fail on obvious doubled keys; use the provided URL exactly otherwise.
  if (server.pathname.split('/').includes(key)) throw new Error('Remove the stream key from KICK_STREAM_URL; put it only in KICK_STREAM_KEY.');
  const radio = (env.RADIO_URL || 'https://furzona.radio/listen/clubradio/stream.mp3').trim();
  let source;
  try { source = new URL(radio); } catch { throw new Error('Invalid RADIO_URL.'); }
  if (!['https:', 'http:'].includes(source.protocol)) throw new Error('RADIO_URL must be HTTP(S).');
  const port = Number(env.SERVER_PORT || env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SERVER_PORT / PORT.');
  return { preview: false, destination: stream.replace(/\/+$/, '') + '/' + key, radio, port, secret: key };
}

function findFFmpeg() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  else {
    candidates.push('ffmpeg');
    try { candidates.push(require('ffmpeg-static')); } catch {}
  }
  for (const candidate of candidates.filter(Boolean)) {
    const result = spawnSync(candidate, ['-version'], { encoding: 'utf8', timeout: 5000 });
    if (result.status === 0) return candidate;
  }
  throw new Error('FFmpeg not found. Install optional npm dependency ffmpeg-static, or set FFMPEG_PATH to a compatible executable.');
}

function checkFFmpeg(ffmpeg) {
  if (!fs.existsSync(BANNER)) throw new Error('Missing assets/banner.mp4. Extract the entire project ZIP.');
  const run = args => {
    const result = spawnSync(ffmpeg, args, { encoding: 'utf8', timeout: 5000 });
    if (result.status !== 0) throw new Error('FFmpeg capability check failed.');
    return result.stdout;
  };
  const protocols = run(['-hide_banner', '-protocols']);
  const encoders = run(['-hide_banner', '-encoders']);
  for (const scheme of ['https', 'rtmp', 'rtmps']) {
    if (!new RegExp('^\\s*' + scheme + '\\s*$', 'm').test(protocols)) throw new Error('FFmpeg build is missing ' + scheme + ' support.');
  }
  if (!/\baac\b/.test(encoders)) throw new Error('FFmpeg build lacks the AAC encoder.');
  console.log('[check] FFmpeg, HTTPS, RTMP(S), AAC and video asset available.');
}

async function start(config, ffmpeg) {
  const state = {
    startedAt: Date.now(), radio: 'connecting', output: 'connecting',
    radioReconnects: 0, outputReconnects: 0, outputProgressAt: 0,
    radioProgressAt: 0, silentFrames: 0, relayFrames: 0
  };
  const queue = new AudioQueue();
  const silence = Buffer.alloc(BYTES_PER_FRAME);
  let radioProc = null, outProc = null, server = null, pump = null;
  let radioRetry = null, outputRetry = null, watchdog = null;
  let stopped = false, buffered = false, radioDelay = 2000, outDelay = 2000;
  let radioStart = 0, outputStart = 0;
  let nextAt = 0;
  // Do not pass the key via the environment or print command lines.
  const childEnv = { ...process.env };
  delete childEnv.KICK_STREAM_KEY;
  delete childEnv.KICK_STREAM_URL;
  const redact = value => {
    let s = String(value);
    for (const secret of [config.destination, config.secret, config.radio].filter(Boolean)) s = s.split(secret).join('[redacted]');
    return s.replace(/rtmps?:\/\/[^\s'"]+/gi, '[redacted RTMP URL]');
  };
  function log(tag, message) { console.log(new Date().toISOString(), '[' + tag + ']', redact(message)); }
  function stderr(proc, tag) {
    let pending = '';
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', chunk => {
      pending += chunk;
      const lines = pending.split(/[\r\n]+/);
      pending = lines.pop() || '';
      for (const line of lines) if (line.trim()) log(tag, redact(line).slice(0, 1000));
      if (pending.length > 8192) pending = '';
    });
    proc.stderr.on('end', () => { if (pending.trim()) log(tag, redact(pending).slice(0, 1000)); });
  }
  function kill(proc) {
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
    proc.kill('SIGTERM');
    const timer = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
    }, 3000);
    timer.unref();
  }

  function startRadio() {
    if (stopped) return;
    queue.clear(); buffered = false;
    state.radio = 'connecting';
    radioStart = Date.now(); state.radioProgressAt = 0;
    const input = config.preview
      ? ['-re', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '3']
      : ['-rw_timeout', '8000000', '-i', config.radio];
    const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin', ...input,
      '-vn', '-sn', '-dn', '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1'];
    const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], env: childEnv });
    radioProc = proc;
    stderr(proc, 'radio');
    proc.stdout.on('data', data => {
      if (radioProc !== proc || stopped) return;
      state.radioProgressAt = Date.now();
      if (state.radio !== 'receiving') { state.radio = 'receiving'; log('radio', 'Audio input connected.'); }
      // Decoder can momentarily deliver in bursts; bounded buffer avoids RAM growth.
      queue.push(data);
    });
    proc.on('error', error => log('radio', error.message));
    proc.on('close', () => {
      if (radioProc !== proc) return;
      radioProc = null; queue.clear(); buffered = false;
      if (stopped) return;
      state.radio = 'reconnecting'; state.radioReconnects++;
      if (Date.now() - radioStart > 30000) radioDelay = 2000;
      log('radio', 'Input disconnected; output will continue with silence. Retrying in ' + radioDelay / 1000 + 's.');
      radioRetry = setTimeout(startRadio, radioDelay);
      radioDelay = Math.min(30000, radioDelay * 2);
    });
  }

  function tick() {
    if (stopped || !outProc || outProc.stdin.destroyed || !outProc.stdin.writable) return;
    // Catch up short scheduling delays without unlimited bursts after suspension.
    const now = performance.now();
    if (now - nextAt > 1000) nextAt = now;
    if (outProc.stdin.writableLength > 16 * BYTES_PER_FRAME) {
      nextAt = now; return; // watchdog will restart a stalled output
    }
    let writes = 0;
    while (nextAt <= now && writes < 10) {
      if (!buffered && queue.length >= START_BUFFER) buffered = true;
      let chunk = buffered ? queue.take(BYTES_PER_FRAME) : null;
      if (!chunk) { buffered = false; chunk = silence; state.silentFrames++; }
      else state.relayFrames++;
      nextAt += 20; writes++;
      if (!outProc.stdin.write(chunk)) break;
    }
  }

  function startOutput() {
    if (stopped) return;
    outputStart = Date.now(); state.outputProgressAt = 0; state.output = 'connecting';
    const args = [
      '-hide_banner', '-loglevel', 'warning', '-nostats', '-stats_period', '2', '-progress', 'pipe:3', '-nostdin',
      '-thread_queue_size', '256', '-re', '-stream_loop', '-1', '-i', BANNER,
      '-thread_queue_size', '256', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0',
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
      ...(config.preview ? ['-t', '16', '-y'] : ['-rw_timeout', '12000000']),
      '-f', 'flv', '-flvflags', 'no_duration_filesize', config.destination
    ];
    const proc = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe', 'pipe'], env: childEnv });
    outProc = proc;
    stderr(proc, 'output');
    proc.stdin.on('error', error => { if (!stopped && error.code !== 'EPIPE') log('output', error.message); });
    let pending = '', lastFrame = 0;
    proc.stdio[3].setEncoding('utf8');
    proc.stdio[3].on('data', chunk => {
      pending += chunk;
      const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
      for (const line of lines) {
        // Only mark active after FFmpeg reports a positive output video frame.
        const frameMatch = line.match(/^frame=\s*(\d+)\s*$/);
        if (frameMatch && Number(frameMatch[1]) > lastFrame) {
          lastFrame = Number(frameMatch[1]);
          state.outputProgressAt = Date.now();
          if (state.output !== 'streaming') {
            state.output = 'streaming';
            log('output', config.preview ? 'Local preview encoding.' : 'Broadcast output sending frames.');
          }
        }
      }
    });
    nextAt = performance.now();
    pump = setInterval(tick, 10);
    proc.on('error', error => log('output', error.message));
    proc.on('close', code => {
      if (outProc !== proc) return;
      clearInterval(pump); outProc = null;
      if (stopped) return;
      if (config.preview) {
        log('preview', 'Finished: radio reconnects=' + state.radioReconnects + ', input frames=' + state.relayFrames + ', silence frames=' + state.silentFrames);
        stop(code === 0 && state.relayFrames > 0 && state.silentFrames > 0 && state.radioReconnects > 0 ? 0 : 1);
        return;
      }
      state.output = 'reconnecting'; state.outputReconnects++;
      if (Date.now() - outputStart > 30000) outDelay = 2000;
      log('output', 'Disconnected; retrying in ' + outDelay / 1000 + 's.');
      outputRetry = setTimeout(startOutput, outDelay);
      outDelay = Math.min(30000, outDelay * 2);
    });
  }

  function stop(code = 0) {
    if (stopped) return;
    stopped = true; state.output = 'stopped';
    clearTimeout(radioRetry); clearTimeout(outputRetry);
    clearInterval(pump); clearInterval(watchdog);
    kill(radioProc); kill(outProc);
    if (server) server.close();
    process.exitCode = typeof code === 'number' ? code : 0;
    setTimeout(() => process.exit(process.exitCode), 4000).unref();
  }

  if (!config.preview) {
    server = http.createServer((req, res) => {
      if (req.method !== 'GET' || !['/', '/health', '/status'].includes(req.url)) {
        res.writeHead(404); return res.end('Not found');
      }
      const active = state.output === 'streaming' && Date.now() - state.outputProgressAt < 20000;
      res.writeHead(req.url === '/health' && !active ? 503 : 200,
        { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        service: 'FurZona radio fan relay', output: active ? 'sending' : state.output,
        radio: state.radio, uptimeSeconds: Math.round((Date.now() - state.startedAt) / 1000),
        radioReconnects: state.radioReconnects, outputReconnects: state.outputReconnects
      }));
    });
    server.on('error', error => { log('health', error.message); stop(1); });
    server.listen(config.port, '0.0.0.0', () => log('health', 'Status listening on assigned port ' + config.port));
  }
  process.once('SIGINT', () => stop());
  process.once('SIGTERM', () => stop());
  startRadio(); startOutput();
  watchdog = setInterval(() => {
    const now = Date.now();
    if (radioProc && now - (state.radioProgressAt || radioStart) > 15000) {
      log('radio', 'No audio progress; restarting decoder.'); kill(radioProc);
    }
    if (outProc && now - (state.outputProgressAt || outputStart) > 25000) {
      log('output', 'No output progress; restarting sender.'); kill(outProc);
    }
  }, 2000);
}

if (require.main === module) {
  try {
    if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));
    const ffmpeg = findFFmpeg();
    checkFFmpeg(ffmpeg);
    if (!process.argv.includes('--check')) {
      const config = getConfig(process.env, process.argv.includes('--preview'));
      start(config, ffmpeg).catch(error => { console.error('[fatal]', error.message); process.exit(1); });
    }
  } catch (error) {
    console.error('[startup]', error.message); process.exitCode = 1;
  }
}
module.exports = { AudioQueue, getConfig };
