import config from './config.js';
import {
  loadProcessedSkus,
  saveProcessedSkus,
  loadTaxonomy,
} from './storage.js';
import {
  readPendingProducts,
  writeResults,
  preprocessDuplicates,
} from './csvHandler.js';
import { processProductBatch, initializeCache, cleanupCache } from './ai.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const chunkArray = (array, size) => {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
};

// Estado del proceso activo
export let isProcessing = false;
let cancelRequested = false;
let currentCacheName = null;

export const stopProcess = async (log = console.log) => {
  if (!isProcessing) return false;
  log('🛑 Petición de parada recibida. Cancelando en el próximo lote...', 'warn');
  cancelRequested = true;
  return true;
};

export const runProcess = async (log = console.log, progressCallback = () => {}) => {
  if (isProcessing) {
    throw new Error('Ya hay un proceso en ejecución.');
  }

  isProcessing = true;
  cancelRequested = false;
  currentCacheName = null;

  try {
    log('🔄 Iniciando preprocesamiento de duplicados...', 'info');
    await preprocessDuplicates();

    log('📖 Cargando taxonomía y SKUs procesados...', 'info');
    const taxonomy = loadTaxonomy();
    const processedSkus = loadProcessedSkus();
    const pendingProducts = await readPendingProducts(processedSkus);

    if (!pendingProducts.length) {
      log('🎉 Todo el catálogo está procesado. Nada por hacer.', 'success');
      progressCallback({ current: 0, total: 0, percentage: 100, pending: 0 });
      return;
    }

    log(`📦 Productos únicos a procesar por Gemini: ${pendingProducts.length}`, 'info');

    log('🧠 Generando caché de contexto en los servidores de Google...', 'info');
    currentCacheName = await initializeCache(taxonomy);
    log(`✅ Caché creado exitosamente. ID: ${currentCacheName}`, 'success');

    const batches = chunkArray(pendingProducts, config.batchSize);
    progressCallback({
      current: 0,
      total: batches.length,
      percentage: 0,
      pending: pendingProducts.length,
      processed: 0
    });

    let processedCount = 0;

    for (let i = 0; i < batches.length; i++) {
      if (cancelRequested) {
        log('🛑 Procesamiento cancelado por el usuario de forma segura.', 'warn');
        break;
      }

      log(`⏳ Procesando lote ${i + 1}/${batches.length} (Enviando ${batches[i].length} productos juntos)...`, 'info');

      const results = await processProductBatch(batches[i], currentCacheName);

      if (cancelRequested) {
        log('🛑 Procesamiento cancelado por el usuario de forma segura.', 'warn');
        break;
      }

      if (results.length > 0) {
        await writeResults(results);
        saveProcessedSkus(results.map((r) => r.sku));
        processedCount += results.length;
        log(`✅ Lote completado. Guardados ${results.length} productos en este lote.`, 'success');
      } else {
        log(`⚠️ El lote no devolvió resultados válidos o fue bloqueado por Gemini. Se omitió.`, 'warn');
      }

      const percentage = Math.round(((i + 1) / batches.length) * 100);
      progressCallback({
        current: i + 1,
        total: batches.length,
        percentage,
        pending: pendingProducts.length - processedCount,
        processed: processedCount
      });

      if (i < batches.length - 1) {
        log(`⏸️ Rate Limit: Esperando ${config.waitMs / 1000}s...`, 'info');
        // Hacemos el sleep en pequeños intervalos para poder reaccionar rápido a la cancelación
        const waitTime = config.waitMs;
        const interval = 500;
        let elapsed = 0;
        while (elapsed < waitTime) {
          if (cancelRequested) break;
          await sleep(interval);
          elapsed += interval;
        }
      }
    }

    if (!cancelRequested) {
      log('🚀 ¡Procesamiento finalizado con éxito!', 'success');
    }
  } catch (error) {
    log(`🚨 Error fatal en la ejecución: ${error.message}`, 'error');
    throw error;
  } finally {
    if (currentCacheName) {
      log(`🧹 Eliminando caché temporal (${currentCacheName})...`, 'info');
      await cleanupCache(currentCacheName);
      log('✅ Caché eliminado con éxito.', 'success');
    }
    isProcessing = false;
    cancelRequested = false;
    currentCacheName = null;
  }
};
