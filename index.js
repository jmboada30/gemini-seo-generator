import config from './config.js';
import {
  loadProcessedSkus,
  saveProcessedSkus,
  loadTaxonomy,
} from './storage.js';
import { readPendingProducts, writeResults } from './csvHandler.js';
import { processProductBatch, initializeCache, cleanupCache } from './ai.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const chunkArray = (array, size) => {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
};

const main = async () => {
  let cacheName = null; // Almacenará la referencia del caché

  try {
    const taxonomy = loadTaxonomy();
    const processedSkus = loadProcessedSkus();
    const pendingProducts = await readPendingProducts(processedSkus);

    if (!pendingProducts.length) {
      console.log('🎉 Todo el catálogo está procesado. Nada por hacer.');
      return; // Early return
    }

    console.log(`📦 Productos a procesar: ${pendingProducts.length}`);

    // 🚀 Creamos el caché antes de iniciar los lotes
    cacheName = await initializeCache(taxonomy);

    const batches = chunkArray(pendingProducts, config.batchSize);

    for (let i = 0; i < batches.length; i++) {
      console.log(
        `\n⏳ Procesando lote ${i + 1}/${batches.length} (Enviando ${batches[i].length} productos juntos)...`,
      );

      // Le pasamos la referencia del caché en lugar del texto crudo
      const results = await processProductBatch(batches[i], cacheName);

      if (results.length > 0) {
        await writeResults(results);
        saveProcessedSkus(results.map((r) => r.sku));
        console.log(
          `✅ Lote completado. Guardados ${results.length} productos.`,
        );
      } else {
        console.log(
          `⚠️ El lote no devolvió resultados válidos. Se omitió para intentar luego.`,
        );
      }

      if (i < batches.length - 1) {
        console.log(`⏸️ Rate Limit: Esperando ${config.waitMs / 1000}s...`);
        await sleep(config.waitMs);
      }
    }

    console.log('\n🚀 ¡Procesamiento finalizado con éxito!');
  } catch (error) {
    console.error('🚨 Error fatal en la ejecución:', error.message);
  } finally {
    // 🧹 Bloque de limpieza asegurada (se ejecuta falle o tenga éxito el script)
    if (cacheName) {
      await cleanupCache(cacheName);
    }
  }
};

main();
