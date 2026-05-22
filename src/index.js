import { startServer } from './server.js';
import { runProcess } from './processor.js';

const main = async () => {
  if (process.argv.includes('--cli')) {
    console.log('🚀 Iniciando procesador SEO en modo Consola (CLI)...');
    try {
      await runProcess(
        (msg, level) => {
          const prefixes = {
            success: '✅',
            warn: '⚠️',
            error: '🚨',
            info: 'ℹ️'
          };
          const prefix = prefixes[level] || '⏳';
          console.log(`${prefix} [${level.toUpperCase()}] ${msg}`);
        },
        (progress) => {
          if (progress.percentage !== undefined) {
            console.log(`📊 Progreso: ${progress.percentage}% (Lote ${progress.current}/${progress.total})`);
          }
        }
      );
    } catch (err) {
      console.error('🚨 Error crítico en ejecución CLI:', err.message);
      process.exit(1);
    }
  } else {
    startServer();
  }
};

main();
