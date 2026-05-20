import fs from 'fs';
import csv from 'csv-parser';
import { createObjectCsvWriter } from 'csv-writer';
import config from './config.js';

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
        if (!row.SKU || processedSkus.has(row.SKU)) return; // Early return en el loop
        pending.push(row);
      })
      .on('end', () => resolve(pending))
      .on('error', reject);
  });
};

export const writeResults = async (results) => {
  if (!results.length) return; // Early return

  const csvWriter = createObjectCsvWriter({
    path: config.outputCsv,
    fieldDelimiter: config.outputDelimiter,
    header: [
      { id: 'sku', title: 'SKU' },
      { id: 'nombre', title: 'Nombre' },
      { id: 'descripcion', title: 'Descripción corta' },
      { id: 'categorias', title: 'Categorías y subcategorias' },
      { id: 'etiquetas', title: 'Etiquetas' },
      { id: 'marca', title: 'Marcas' },
    ],
    append: fs.existsSync(config.outputCsv),
  });

  await csvWriter.writeRecords(results);
};
