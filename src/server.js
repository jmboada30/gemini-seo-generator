import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import config from './config.js';
import {
  runProcess,
  stopProcess,
  isProcessing
} from './processor.js';
import {
  readPendingProducts,
  readProcessedProducts,
  readDuplicateProducts
} from './csvHandler.js';
import { loadProcessedSkus } from './storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.resolve(rootDir, 'public');

const openBrowser = (url) => {
  const start = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  exec(`${start} ${url}`);
};

const PORT = 3000;
let sseClients = [];
let lastProgress = { current: 0, total: 0, percentage: 0, pending: 0, processed: 0 };

// Función para transmitir datos por Server-Sent Events
const broadcast = (data) => {
  const payload = JSON.stringify(data);
  sseClients.forEach((res) => {
    res.write(`data: ${payload}\n\n`);
  });
};

// Capturador y re-direccionador de console.log/error/warn para streaming
const setupConsoleInterceptors = () => {
  const originalLog = console.log;
  const originalError = console.error;
  const originalWarn = console.warn;

  console.log = (...args) => {
    originalLog(...args);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    broadcast({ type: 'log', level: 'info', message: msg });
  };

  console.error = (...args) => {
    originalError(...args);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    broadcast({ type: 'log', level: 'error', message: msg });
  };

  console.warn = (...args) => {
    originalWarn(...args);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    broadcast({ type: 'log', level: 'warn', message: msg });
  };
};

// Actualiza .env en disco e in-memory
const updateEnvFile = (updates) => {
  const envPath = path.resolve(rootDir, '.env');
  let content = '';
  if (fs.existsSync(envPath)) {
    content = fs.readFileSync(envPath, 'utf8');
  }

  const lines = content.split('\n');
  const parsed = {};

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const parts = trimmed.split('=');
      if (parts.length >= 2) {
        const key = parts[0].trim();
        const val = parts.slice(1).join('=').trim();
        parsed[key] = val;
      }
    }
  });

  // Aplicar cambios
  Object.assign(parsed, updates);

  const newLines = [];
  for (const [key, val] of Object.entries(parsed)) {
    newLines.push(`${key}=${val}`);
  }

  fs.writeFileSync(envPath, newLines.join('\n') + '\n', 'utf8');

  // Actualizar configuración en memoria
  if (updates.GEMINI_API_KEY) config.apiKey = updates.GEMINI_API_KEY;
  if (updates.INPUT_CSV) config.inputCsv = updates.INPUT_CSV;
  if (updates.OUTPUT_CSV) config.outputCsv = updates.OUTPUT_CSV;
  if (updates.TAXONOMY_FILE) config.taxonomyFile = updates.TAXONOMY_FILE;
  if (updates.TRACKING_FILE) config.trackingFile = updates.TRACKING_FILE;
  if (updates.OUTPUT_DELIMITER) config.outputDelimiter = updates.OUTPUT_DELIMITER;
  if (updates.BATCH_SIZE) config.batchSize = parseInt(updates.BATCH_SIZE, 10);
  if (updates.WAIT_BETWEEN_BATCHES_MS) {
    config.waitMs = Math.max(parseInt(updates.WAIT_BETWEEN_BATCHES_MS, 10), 5000);
  }
};

// Mapeador de tipo MIME
const getMimeType = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  const mimes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.csv': 'text/csv; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
  };
  return mimes[ext] || 'application/octet-stream';
};

const handleStaticFiles = (req, res, targetPath) => {
  const cleanPath = targetPath.replace(/^\//, '');
  const safePath = path.normalize(cleanPath).replace(/^(\.\.[\/\\])+/, '');
  
  let filePath;
  if (safePath.startsWith('inputs') || safePath.startsWith('outputs')) {
    filePath = path.join(rootDir, safePath);
  } else {
    filePath = path.join(publicDir, safePath);
  }

  // Si es un directorio, busca index.html
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': getMimeType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
};

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;
  const method = req.method;

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // --- RUTAS DE API ---

  // GET /api/status: Devuelve el estado actual
  if (pathname === '/api/status' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ isProcessing, lastProgress }));
    return;
  }

  // GET /api/config: Devuelve configuración
  if (pathname === '/api/config' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      apiKey: config.apiKey ? '***' + config.apiKey.slice(-4) : '',
      apiKeyRaw: config.apiKey,
      inputCsv: config.inputCsv,
      outputCsv: config.outputCsv,
      taxonomyFile: config.taxonomyFile,
      trackingFile: config.trackingFile,
      outputDelimiter: config.outputDelimiter,
      batchSize: config.batchSize,
      waitMs: config.waitMs
    }));
    return;
  }

  // POST /api/config: Guarda la configuración
  if (pathname === '/api/config' && method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const updates = {};
        if (data.apiKey) updates.GEMINI_API_KEY = data.apiKey;
        if (data.inputCsv) updates.INPUT_CSV = data.inputCsv;
        if (data.outputCsv) updates.OUTPUT_CSV = data.outputCsv;
        if (data.taxonomyFile) updates.TAXONOMY_FILE = data.taxonomyFile;
        if (data.trackingFile) updates.TRACKING_FILE = data.trackingFile;
        if (data.outputDelimiter) updates.OUTPUT_DELIMITER = data.outputDelimiter;
        if (data.batchSize) updates.BATCH_SIZE = String(data.batchSize);
        if (data.waitMs) updates.WAIT_BETWEEN_BATCHES_MS = String(data.waitMs);

        updateEnvFile(updates);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'Configuración guardada y recargada con éxito.' }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // GET /api/taxonomy: Lee taxonomía
  if (pathname === '/api/taxonomy' && method === 'GET') {
    const taxPath = path.resolve(rootDir, config.taxonomyFile);
    if (!fs.existsSync(taxPath)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Archivo de taxonomía no encontrado.' }));
      return;
    }
    const content = fs.readFileSync(taxPath, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(content);
    return;
  }

  // POST /api/taxonomy: Escribe taxonomía
  if (pathname === '/api/taxonomy' && method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const taxPath = path.resolve(rootDir, config.taxonomyFile);
        fs.writeFileSync(taxPath, body, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'Taxonomía guardada con éxito.' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // GET /api/files: Lista archivos de inputs/ y outputs/
  if (pathname === '/api/files' && method === 'GET') {
    try {
      const getDirFiles = (dirName) => {
        const dirPath = path.resolve(rootDir, dirName);
        if (!fs.existsSync(dirPath)) return [];
        return fs.readdirSync(dirPath).filter(f => !f.startsWith('.')).map(file => {
          const fPath = path.join(dirPath, file);
          const stat = fs.statSync(fPath);
          return {
            name: file,
            path: `${dirName}/${file}`,
            size: stat.size,
            mtime: stat.mtime
          };
        });
      };

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        inputs: getDirFiles('inputs'),
        outputs: getDirFiles('outputs')
      }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // GET /api/products/pending: Productos pendientes
  if (pathname === '/api/products/pending' && method === 'GET') {
    try {
      const processedSkus = loadProcessedSkus();
      const pending = await readPendingProducts(processedSkus);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(pending));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // GET /api/products/processed: Productos procesados
  if (pathname === '/api/products/processed' && method === 'GET') {
    try {
      const processed = await readProcessedProducts();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(processed));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // GET /api/products/duplicates: Productos duplicados
  if (pathname === '/api/products/duplicates' && method === 'GET') {
    try {
      const duplicates = await readDuplicateProducts();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(duplicates));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // POST /api/process/start: Inicia proceso
  if (pathname === '/api/process/start' && method === 'POST') {
    if (isProcessing) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Ya hay un proceso en ejecución.' }));
      return;
    }

    // Iniciar procesamiento asíncronamente
    runProcess(
      (message, level) => {
        // Enviar log por SSE
        broadcast({ type: 'log', level, message });
      },
      (progress) => {
        // Guardar último progreso y emitir por SSE
        lastProgress = progress;
        broadcast({ type: 'progress', data: progress });
      }
    ).catch((err) => {
      // El error ya se loguea en runProcess
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, message: 'Procesamiento iniciado con éxito.' }));
    return;
  }

  // POST /api/process/stop: Detiene el proceso activo
  if (pathname === '/api/process/stop' && method === 'POST') {
    const success = await stopProcess((msg, level) => broadcast({ type: 'log', level, message: msg }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success, message: success ? 'Parada solicitada.' : 'No había procesos activos.' }));
    return;
  }

  // GET /api/process/logs: Endpoint de Server-Sent Events
  if (pathname === '/api/process/logs' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no' // Útil si hay nginx reverse proxy
    });

    sseClients.push(res);
    res.write(`data: ${JSON.stringify({ type: 'connected', isProcessing, lastProgress })}\n\n`);

    req.on('close', () => {
      sseClients = sseClients.filter(c => c !== res);
    });
    return;
  }

  // --- SERVIR ARCHIVOS ESTÁTICOS ---
  handleStaticFiles(req, res, pathname);
});

export const startServer = () => {
  setupConsoleInterceptors();

  server.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log(`🤖 Servidor Web corriendo exitosamente en ${url}`);
    console.log(`✨ Abre este enlace en tu navegador para interactuar con la interfaz gráfica.`);
    
    // Abre el navegador automáticamente
    openBrowser(url);
  });
};
