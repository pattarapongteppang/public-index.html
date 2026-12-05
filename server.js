const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');
const ffmpegPath = require('ffmpeg-static');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;
const uploadDir = path.join(__dirname, 'uploads');
const outputDir = path.join(__dirname, 'outputs');
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const uploads = new Map();
const jobs = new Map();
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_BYTES || 3 * 1024 * 1024 * 1024);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname)}`)
});
const upload = multer({ storage, limits: { fileSize: MAX_UPLOAD }, fileFilter: (_req, file, cb) => {
  const ok = /\.(mp4|mov|webm|mkv|m4v|avi|mpeg|mpg)$/i.test(file.originalname);
  cb(ok ? null : new Error('รองรับไฟล์ MP4, MOV, WEBM, MKV, M4V, AVI, MPEG'), ok);
}});

function apiKey() {
  if (!process.env.ELEVENLABS_API_KEY) {
    const e = new Error('ยังไม่ได้ตั้งค่า ELEVENLABS_API_KEY ใน Environment Variables ของเซิร์ฟเวอร์');
    e.status = 503; throw e;
  }
  return process.env.ELEVENLABS_API_KEY;
}
function eleven(pathname) {
  return `https://api.elevenlabs.io/v1${pathname}`;
}
function errMessage(e) {
  return e.response?.data?.detail?.message || e.response?.data?.detail || e.response?.data?.message || e.message || 'เกิดข้อผิดพลาด';
}

app.get('/api/status', (_req, res) => res.json({
  app: 'ThaiDub AI', provider: 'ElevenLabs Dubbing v2',
  aiConfigured: Boolean(process.env.ELEVENLABS_API_KEY),
  ffmpegConfigured: Boolean(ffmpegPath),
  maxUploadBytes: MAX_UPLOAD,
  message: process.env.ELEVENLABS_API_KEY ? 'ตั้งค่า API Key แล้ว' : 'กรุณาตั้งค่า ELEVENLABS_API_KEY บนเซิร์ฟเวอร์'
}));

app.post('/api/upload', upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'ไม่พบไฟล์วิดีโอ' });
  uploads.set(req.file.filename, { path: req.file.path, originalName: req.file.originalname, size: req.file.size });
  res.json({ ok: true, fileId: req.file.filename, originalName: req.file.originalname, size: req.file.size, message: 'อัปโหลดสำเร็จ' });
});

// Start an actual ElevenLabs Dubbing v2 job. API key remains on the server.
app.post('/api/dub', async (req, res) => {
  try {
    const key = apiKey();
    const file = uploads.get(req.body.fileId);
    if (!file || !fs.existsSync(file.path)) return res.status(404).json({ error: 'ไม่พบไฟล์ กรุณาอัปโหลดใหม่' });
    const form = new FormData();
    form.append('file', fs.createReadStream(file.path), { filename: file.originalName });
    form.append('reference', `ThaiDub AI - ${file.originalName}`.slice(0, 500));
    if (req.body.sourceLanguage !== 'auto') form.append('source_language', 'en');
    form.append('target_language', 'th');
    form.append('model_id', 'dubbing_v2');
    const created = await axios.post(eleven('/dubbing/project'), form, {
      headers: { ...form.getHeaders(), 'xi-api-key': key }, maxBodyLength: Infinity, maxContentLength: Infinity, timeout: 0
    });
    const project = created.data;
    const languageId = project.language_ids?.[0];
    if (!languageId) throw new Error('สร้างโปรเจกต์แล้ว แต่ไม่ได้รับ language_id จากผู้ให้บริการ');
    const id = project.project_id;
    jobs.set(id, { id, languageId, fileId: req.body.fileId, sourcePath: file.path, originalName: file.originalName, createdAt: new Date().toISOString() });
    res.json({ ok: true, jobId: id, languageId, status: project.status, provider: 'ElevenLabs Dubbing v2' });
  } catch (e) { res.status(e.status || e.response?.status || 500).json({ error: errMessage(e) }); }
});

app.get('/api/jobs/:id', async (req, res) => {
  try {
    const key = apiKey(); const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'ไม่พบงานนี้ในเซิร์ฟเวอร์นี้' });
    const [p, l] = await Promise.all([
      axios.get(eleven(`/dubbing/project/${job.id}`), { headers: { 'xi-api-key': key } }),
      axios.get(eleven(`/dubbing/project/${job.id}/language/${job.languageId}`), { headers: { 'xi-api-key': key } }).catch(e => ({ data: { status: 'queued', providerMessage: errMessage(e) } }))
    ]);
    const result = { jobId: job.id, projectStatus: p.data.status, languageStatus: l.data.status, media: p.data.media, warnings: [...(p.data.warnings || []), ...(l.data.warnings || [])], completed: l.data.status === 'completed', hasOutput: Boolean(l.data.outputs?.lossless_audio) };
    if (l.data.status === 'completed') {
      try {
        const tr = await axios.get(eleven(`/dubbing/project/${job.id}/language/${job.languageId}/transcript`), { headers: { 'xi-api-key': key } });
        result.segments = tr.data.segments;
      } catch (_) { result.segments = []; }
    }
    res.json(result);
  } catch (e) { res.status(e.response?.status || 500).json({ error: errMessage(e) }); }
});

function toSrtTime(seconds) {
  const ms = Math.max(0, Math.round(Number(seconds || 0) * 1000));
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
  const z = String(ms % 1000).padStart(3, '0');
  return `${h}:${m}:${s},${z}`;
}
function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, args);
    let stderr = ''; p.stderr.on('data', d => stderr += d.toString());
    p.on('error', reject); p.on('close', code => code === 0 ? resolve() : reject(new Error(`FFmpeg ทำงานไม่สำเร็จ: ${stderr.slice(-1200)}`)));
  });
}

app.post('/api/jobs/:id/export', async (req, res) => {
  try {
    const key = apiKey(); const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'ไม่พบงานนี้' });
    if (!ffmpegPath) throw new Error('ไม่พบ FFmpeg ในเซิร์ฟเวอร์');
    const lang = await axios.get(eleven(`/dubbing/project/${job.id}/language/${job.languageId}`), { headers: { 'xi-api-key': key } });
    if (lang.data.status !== 'completed' || !lang.data.outputs?.lossless_audio) return res.status(409).json({ error: `งานยังไม่เสร็จ สถานะ: ${lang.data.status}` });
    const base = path.join(outputDir, job.id);
    const audioPath = `${base}.wav`; const srtPath = `${base}.srt`; const mp4Path = `${base}-thai.mp4`;
    const audioUrl = lang.data.outputs.lossless_audio;
    const audio = await axios.get(audioUrl, { responseType: 'stream' });
    await new Promise((resolve, reject) => { const out = fs.createWriteStream(audioPath); audio.data.pipe(out); out.on('finish', resolve); out.on('error', reject); });
    let segments = [];
    try {
      const tr = await axios.get(eleven(`/dubbing/project/${job.id}/language/${job.languageId}/transcript`), { headers: { 'xi-api-key': key } });
      segments = tr.data.segments || [];
    } catch (_) {}
    const srt = segments.map((s, i) => `${i + 1}\n${toSrtTime(s.start_s)} --> ${toSrtTime(s.end_s)}\n${s.translation || s.source_text || ''}\n`).join('\n');
    if (srt) fs.writeFileSync(srtPath, '\uFEFF' + srt, 'utf8');
    const args = ['-y', '-i', job.sourcePath, '-i', audioPath, '-map', '0:v:0?', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k'];
    if (srt) args.push('-i', srtPath, '-map', '2:s:0', '-c:s', 'mov_text');
    args.push('-map_metadata', '0', '-movflags', '+faststart', mp4Path);
    await runFfmpeg(args);
    res.download(mp4Path, `${path.parse(job.originalName).name}-THAI-DUB.mp4`);
  } catch (e) { res.status(e.response?.status || 500).json({ error: errMessage(e) }); }
});

app.get('/api/jobs/:id/subtitles.srt', async (req, res) => {
  try {
    const key = apiKey(); const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'ไม่พบงานนี้' });
    const tr = await axios.get(eleven(`/dubbing/project/${job.id}/language/${job.languageId}/transcript`), { headers: { 'xi-api-key': key } });
    const body = (tr.data.segments || []).map((s, i) => `${i+1}\n${toSrtTime(s.start_s)} --> ${toSrtTime(s.end_s)}\n${s.translation || ''}\n`).join('\n');
    res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8'); res.send('\uFEFF' + body);
  } catch (e) { res.status(e.response?.status || 500).json({ error: errMessage(e) }); }
});

app.use((err, _req, res, _next) => res.status(err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.message || 'เกิดข้อผิดพลาด' }));
app.listen(PORT, () => console.log(`ThaiDub AI listening on ${PORT}`));
