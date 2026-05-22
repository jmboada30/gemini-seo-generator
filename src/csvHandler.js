import fs from 'fs';
import csv from 'csv-parser';
import { createObjectCsvWriter } from 'csv-writer';
import config from './config.js';

const DUPLICATES_CSV = 'outputs/productos_duplicados.csv';

export const preprocessDuplicates = () => {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(config.inputCsv)) {
      return reject(
        new Error(
          `🚨 No se encontró el archivo de entrada: ${config.inputCsv}`,
        ),
      );
    }

    const rows = [];

    fs.createReadStream(config.inputCsv)
      .pipe(csv())
      .on('data', (data) => rows.push(data))
      .on('end', async () => {
        try {
          // 1. Contar frecuencias exactas de cada nombre
          const nameCounts = {};
          rows.forEach((row) => {
            const name = row.Nombre ? row.Nombre.trim() : '';
            if (name) {
              nameCounts[name] = (nameCounts[name] || 0) + 1;
            }
          });

          const cleanRows = [];
          const duplicateRows = [];

          // 2. Separar: Si aparece más de 1 vez, TODAS sus apariciones van a duplicados
          rows.forEach((row) => {
            const name = row.Nombre ? row.Nombre.trim() : '';
            if (nameCounts[name] > 1) {
              duplicateRows.push(row);
            } else {
              cleanRows.push(row);
            }
          });

          // 3. Si hay duplicados, hacer la división física de archivos
          if (duplicateRows.length > 0) {
            console.log(
              `⚠️  ¡Duplicados detectados! Se encontraron ${duplicateRows.length} filas con nombres repetidos (afecta a todas las apariciones).`,
            );

            // Guardar todas las apariciones en el archivo de auditoría aparte
            const csvWriterDuplicates = createObjectCsvWriter({
              path: DUPLICATES_CSV,
              header: [
                { id: 'SKU', title: 'SKU' },
                { id: 'Nombre', title: 'Nombre' },
                { id: 'Descripción', title: 'Descripción' },
                { id: 'Categorías', title: 'Categorías' },
                { id: 'Etiquetas', title: 'Etiquetas' },
                { id: 'Imágenes', title: 'Imágenes' },
              ],
              append: fs.existsSync(DUPLICATES_CSV), // Si ya existe de otra vuelta, añade abajo
            });

            const duplicateRecords = duplicateRows.map((r) => ({
              SKU: r.SKU,
              Nombre: r.Nombre,
              Descripción: r.Descripción || '',
              Categorías: r.Categorías || '',
              Etiquetas: r.Etiquetas || '',
              Imágenes: r.Imágenes || '',
            }));

            await csvWriterDuplicates.writeRecords(duplicateRecords);
            console.log(
              `📂 Todas las apariciones duplicadas fueron movidas a: ${DUPLICATES_CSV}`,
            );

            // Sobrescribir el archivo original dejando SOLO los productos únicos
            const csvWriterOriginal = createObjectCsvWriter({
              path: config.inputCsv,
              header: [
                { id: 'SKU', title: 'SKU' },
                { id: 'Nombre', title: 'Nombre' },
                { id: 'Descripción', title: 'Descripción' },
                { id: 'Categorías', title: 'Categorías' },
                { id: 'Etiquetas', title: 'Etiquetas' },
                { id: 'Imágenes', title: 'Imágenes' },
              ],
            });

            const cleanRecords = cleanRows.map((r) => ({
              SKU: r.SKU,
              Nombre: r.Nombre,
              Descripción: r.Descripción || '',
              Categorías: r.Categorías || '',
              Etiquetas: r.Etiquetas || '',
              Imágenes: r.Imágenes || '',
            }));

            await csvWriterOriginal.writeRecords(cleanRecords);
            console.log(
              `🧹 Archivo de entrada '${config.inputCsv}' esterilizado. Se eliminaron los duplicados del flujo.`,
            );
          }

          resolve();
        } catch (err) {
          reject(err);
        }
      })
      .on('error', reject);
  });
};

export const readPendingProducts = (processedSkus) => {
  return new Promise((resolve, reject) => {
    const pending = [];
    if (!fs.existsSync(config.inputCsv)) {
      return reject(
        new Error(`🚨 No se encontró el archivo ${config.inputCsv}`),
      );
    }

    fs.createReadStream(config.inputCsv)
      .pipe(csv())
      .on('data', (row) => {
        if (!row.SKU || processedSkus.has(row.SKU)) return;
        pending.push(row);
      })
      .on('end', () => resolve(pending))
      .on('error', reject);
  });
};

export const writeResults = async (results) => {
  if (!results.length) return;

  const csvWriter = createObjectCsvWriter({
    path: config.outputCsv,
    fieldDelimiter: config.outputDelimiter,
    header: [
      { id: 'sku', title: 'SKU' },
      { id: 'nombre', title: 'Nombre' },
      { id: 'descripcion', title: 'Descripción' },
      { id: 'categorias', title: 'Categoría' },
      { id: 'etiquetas', title: 'Etiquetas' },
    ],
    append: fs.existsSync(config.outputCsv),
  });

  await csvWriter.writeRecords(results);
};

export const readProcessedProducts = () => {
  return new Promise((resolve, reject) => {
    const rows = [];
    if (!fs.existsSync(config.outputCsv)) {
      return resolve([]);
    }
    fs.createReadStream(config.outputCsv)
      .pipe(csv({
        separator: config.outputDelimiter,
        headers: ['sku', 'nombre', 'descripcion', 'categorias', 'etiquetas']
      }))
      .on('data', (row) => {
        if (row.sku === 'SKU' || row.sku === 'sku') return;
        rows.push(row);
      })
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
};

export const readDuplicateProducts = () => {
  return new Promise((resolve, reject) => {
    const rows = [];
    if (!fs.existsSync(DUPLICATES_CSV)) {
      return resolve([]);
    }
    fs.createReadStream(DUPLICATES_CSV)
      .pipe(csv({
        headers: ['sku', 'nombre', 'descripcion', 'categorias', 'etiquetas', 'imagenes']
      }))
      .on('data', (row) => {
        if (row.sku === 'SKU' || row.sku === 'sku') return;
        rows.push(row);
      })
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
};
