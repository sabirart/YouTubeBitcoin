// Size-limited log file for the download engine's output (server.log).
// When the file would pass `maxBytes` it is renamed to server.log.1 (older ones shift up, the oldest is deleted),
// so the log can never grow without limit however long the app runs.
const fs = require('node:fs');
const { Writable } = require('node:stream');

class RotatingLog extends Writable {
  constructor(file, { maxBytes = 2 * 1024 * 1024, keep = 2 } = {}) {
    super();
    this.file = file; this.maxBytes = maxBytes; this.keep = keep;
    this.size = 0; this.fd = null;
    this.open();
  }
  open() {
    try { this.size = fs.statSync(this.file).size; } catch { this.size = 0; }
    try { this.fd = fs.openSync(this.file, 'a'); } catch { this.fd = null; }
  }
  rotate() {
    try { if (this.fd !== null) fs.closeSync(this.fd); } catch { /* closed */ }
    this.fd = null;
    try {
      fs.rmSync(`${this.file}.${this.keep}`, { force: true });
      for (let i = this.keep - 1; i >= 1; i--) {
        if (fs.existsSync(`${this.file}.${i}`)) fs.renameSync(`${this.file}.${i}`, `${this.file}.${i + 1}`);
      }
      fs.renameSync(this.file, `${this.file}.1`);
    } catch { /* a locked file: keep appending to the current one */ }
    this.open();
  }
  _write(chunk, _enc, done) {
    try {
      if (this.fd !== null && this.size > 0 && this.size + chunk.length > this.maxBytes) this.rotate();
      if (this.fd !== null) { fs.writeSync(this.fd, chunk); this.size += chunk.length; }
    } catch { /* logging must never crash the app */ }
    done();
  }
  _final(done) { try { if (this.fd !== null) fs.closeSync(this.fd); } catch { /* closed */ } this.fd = null; done(); }
}

module.exports = { RotatingLog };
