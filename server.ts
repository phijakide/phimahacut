import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const VAULT_DIR = path.resolve(ROOT_DIR, '.cloud_vault');
const UPLOADS_DIR = path.resolve(VAULT_DIR, 'uploads');
const MANIFEST_PATH = path.resolve(VAULT_DIR, 'manifest.json');
const PROJECTS_PATH = path.resolve(VAULT_DIR, 'projects.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_FOLDERS = new Set(['Dailies', 'B-Roll', 'Audio', 'Exports']);
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/webm': '.weba',
};

interface StoredAssetRecord {
  id: string;
  name: string;
  storedName: string;
  kind: 'video' | 'image' | 'audio';
  folder: 'Dailies' | 'B-Roll' | 'Audio' | 'Exports';
  mimeType: string;
  sizeBytes: number;
  duration: number;
  width?: number;
  height?: number;
  createdAt: string;
  waveform?: number[];
}

interface StoredProjectRecord {
  id: string;
  name: string;
  aspectRatio: string;
  fps: number;
  clips: unknown[];
  tracks: unknown[];
  updatedAt: string;
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function sanitizeDisplayName(raw: string): string {
  const base = path.basename(raw || 'Untitled_Media').replace(/[^\w.\-\s()]/g, '_').trim();
  return base.slice(0, 120) || 'Untitled_Media';
}

function resolveConfinedUploadPath(storedName: string): string | null {
  if (!storedName || storedName.includes('/') || storedName.includes('\\') || storedName.includes('..')) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, storedName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = MIME_TO_EXT[file.mimetype.toLowerCase()];
    if (!ext) {
      cb(new Error('Unsupported media format'), '');
      return;
    }
    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 250 * 1024 * 1024, // 250 MB cap
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const normalized = file.mimetype.toLowerCase();
    if (MIME_TO_EXT[normalized]) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type. Upload MP4, WebM, MOV, PNG, JPG, WebP, MP3, or WAV.'));
    }
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // List uploaded cloud vault assets + real disk usage
  app.get('/api/cloud/files', (_req: Request, res: Response) => {
    const records = readJsonFile<StoredAssetRecord[]>(MANIFEST_PATH, []);
    const validRecords: StoredAssetRecord[] = [];
    let totalUploadedBytes = 0;

    for (const rec of records) {
      const fullPath = resolveConfinedUploadPath(rec.storedName);
      if (fullPath && fs.existsSync(fullPath)) {
        validRecords.push(rec);
        totalUploadedBytes += rec.sizeBytes;
      }
    }

    const assets = validRecords.map((rec) => ({
      id: rec.id,
      name: rec.name,
      kind: rec.kind,
      folder: rec.folder,
      url: `/api/cloud/stream/${rec.id}`,
      thumbnailUrl: rec.kind === 'image' ? `/api/cloud/stream/${rec.id}` : undefined,
      mimeType: rec.mimeType,
      sizeBytes: rec.sizeBytes,
      duration: rec.duration,
      width: rec.width,
      height: rec.height,
      createdAt: rec.createdAt,
      waveform: rec.waveform,
      isSample: false,
    }));

    res.json({
      assets,
      quotaBytes: 2 * 1024 * 1024 * 1024, // 2 GB cloud vault tier
      usedBytes: totalUploadedBytes,
    });
  });

  // Upload media file into Cloud Storage Vault
  app.post('/api/cloud/upload', (req: Request, res: Response) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Upload failed';
        res.status(400).json({ error: message });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No media file provided' });
        return;
      }

      const mime = file.mimetype.toLowerCase();
      const kind: 'video' | 'image' | 'audio' = mime.startsWith('video/')
        ? 'video'
        : mime.startsWith('audio/')
          ? 'audio'
          : 'image';

      const requestedFolder = typeof req.body.folder === 'string' ? req.body.folder : '';
      const defaultFolder = kind === 'audio' ? 'Audio' : 'Dailies';
      const folder = (ALLOWED_FOLDERS.has(requestedFolder) ? requestedFolder : defaultFolder) as StoredAssetRecord['folder'];

      const parsedDuration = Number(req.body.duration);
      const duration =
        Number.isFinite(parsedDuration) && parsedDuration > 0 && parsedDuration <= 7200
          ? Number(parsedDuration.toFixed(2))
          : kind === 'image'
            ? 5
            : 8;

      const parsedWidth = Number(req.body.width);
      const parsedHeight = Number(req.body.height);

      let waveform: number[] | undefined;
      if (typeof req.body.waveform === 'string') {
        try {
          const parsed = JSON.parse(req.body.waveform);
          if (Array.isArray(parsed)) {
            waveform = parsed
              .slice(0, 128)
              .map((n) => Math.max(0.08, Math.min(1, Number(n) || 0.2)));
          }
        } catch {
          waveform = undefined;
        }
      }

      const id = path.parse(file.filename).name;
      const customName = typeof req.body.name === 'string' && req.body.name.trim() ? req.body.name : file.originalname;

      const record: StoredAssetRecord = {
        id,
        name: sanitizeDisplayName(customName),
        storedName: file.filename,
        kind,
        folder,
        mimeType: mime,
        sizeBytes: file.size,
        duration,
        width: Number.isFinite(parsedWidth) && parsedWidth > 0 ? Math.round(parsedWidth) : undefined,
        height: Number.isFinite(parsedHeight) && parsedHeight > 0 ? Math.round(parsedHeight) : undefined,
        createdAt: new Date().toISOString(),
        waveform,
      };

      const records = readJsonFile<StoredAssetRecord[]>(MANIFEST_PATH, []);
      records.unshift(record);
      writeJsonFile(MANIFEST_PATH, records);

      res.status(201).json({
        asset: {
          id: record.id,
          name: record.name,
          kind: record.kind,
          folder: record.folder,
          url: `/api/cloud/stream/${record.id}`,
          thumbnailUrl: record.kind === 'image' ? `/api/cloud/stream/${record.id}` : undefined,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
          duration: record.duration,
          width: record.width,
          height: record.height,
          createdAt: record.createdAt,
          waveform: record.waveform,
          isSample: false,
        },
      });
    });
  });

  // Stream uploaded cloud file with HTTP 206 Range support for smooth video seeking
  app.get('/api/cloud/stream/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || !VALID_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid asset ID' });
      return;
    }

    const records = readJsonFile<StoredAssetRecord[]>(MANIFEST_PATH, []);
    const record = records.find((item) => item.id === id);
    if (!record) {
      res.status(404).json({ error: 'Cloud asset not found' });
      return;
    }

    const filePath = resolveConfinedUploadPath(record.storedName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Stored file missing' });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const range = req.headers.range;

    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = parseInt(match[1], 10);
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : Math.min(start + 2 * 1024 * 1024 - 1, total - 1);

      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.setHeader('Content-Length', total);
      fs.createReadStream(filePath).pipe(res);
    }
  });

  // Update cloud file metadata (rename or move folder)
  app.patch('/api/cloud/files/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || !VALID_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid asset ID' });
      return;
    }

    const records = readJsonFile<StoredAssetRecord[]>(MANIFEST_PATH, []);
    const idx = records.findIndex((item) => item.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Cloud asset not found' });
      return;
    }

    if (typeof req.body.name === 'string' && req.body.name.trim()) {
      records[idx].name = sanitizeDisplayName(req.body.name);
    }
    if (typeof req.body.folder === 'string' && ALLOWED_FOLDERS.has(req.body.folder)) {
      records[idx].folder = req.body.folder as StoredAssetRecord['folder'];
    }

    writeJsonFile(MANIFEST_PATH, records);
    res.json({
      asset: {
        ...records[idx],
        url: `/api/cloud/stream/${records[idx].id}`,
        thumbnailUrl: records[idx].kind === 'image' ? `/api/cloud/stream/${records[idx].id}` : undefined,
        isSample: false,
      },
    });
  });

  // Delete cloud file safely
  app.delete('/api/cloud/files/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || !VALID_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid asset ID' });
      return;
    }

    const records = readJsonFile<StoredAssetRecord[]>(MANIFEST_PATH, []);
    const idx = records.findIndex((item) => item.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Cloud asset not found' });
      return;
    }

    const [removed] = records.splice(idx, 1);
    const filePath = resolveConfinedUploadPath(removed.storedName);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    writeJsonFile(MANIFEST_PATH, records);
    res.json({ deleted: id });
  });

  // Cloud Projects persistence
  app.get('/api/projects', (_req: Request, res: Response) => {
    const projects = readJsonFile<StoredProjectRecord[]>(PROJECTS_PATH, []);
    res.json({ projects });
  });

  app.post('/api/projects', (req: Request, res: Response) => {
    const body = req.body as Partial<StoredProjectRecord>;
    if (!body || typeof body.name !== 'string' || !Array.isArray(body.clips) || !Array.isArray(body.tracks)) {
      res.status(400).json({ error: 'Invalid project payload' });
      return;
    }

    const id =
      typeof body.id === 'string' && VALID_ID_REGEX.test(body.id)
        ? body.id
        : `proj_${crypto.randomBytes(6).toString('hex')}`;

    const project: StoredProjectRecord = {
      id,
      name: sanitizeDisplayName(body.name).slice(0, 80),
      aspectRatio: typeof body.aspectRatio === 'string' && ['16:9', '9:16', '1:1'].includes(body.aspectRatio) ? body.aspectRatio : '16:9',
      fps: typeof body.fps === 'number' && [24, 30, 60].includes(body.fps) ? body.fps : 30,
      clips: body.clips.slice(0, 300),
      tracks: body.tracks.slice(0, 12),
      updatedAt: new Date().toISOString(),
    };

    const projects = readJsonFile<StoredProjectRecord[]>(PROJECTS_PATH, []);
    const existingIdx = projects.findIndex((p) => p.id === id);
    if (existingIdx >= 0) {
      projects[existingIdx] = project;
    } else {
      projects.unshift(project);
    }
    writeJsonFile(PROJECTS_PATH, projects.slice(0, 50));
    res.json({ project });
  });

  app.delete('/api/projects/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || !VALID_ID_REGEX.test(id)) {
      res.status(400).json({ error: 'Invalid project ID' });
      return;
    }
    const projects = readJsonFile<StoredProjectRecord[]>(PROJECTS_PATH, []);
    const next = projects.filter((p) => p.id !== id);
    writeJsonFile(PROJECTS_PATH, next);
    res.json({ deleted: id });
  });

  // Global API error handler
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SlateCut server listening on http://localhost:${PORT}`);
  });
}

startServer();
