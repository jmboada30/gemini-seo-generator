import fs from 'fs';
import config from './config.js';

// Generador de timestamp local (YYYY-MM-DD HH:MM:SS)
const getFormattedTimestamp = () => {
  const now = new Date();
  const pad = (n) => n.toString().padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
};

export const loadProcessedSkus = () => {
  if (!fs.existsSync(config.trackingFile)) return new Set();

  const data = fs.readFileSync(config.trackingFile, 'utf-8');
  const skus = data
    .split('\n')
    .map((line) => {
      // Extraemos solo el SKU antes de la coma (si existe el timestamp)
      const parts = line.split(',');
      return parts[0].trim();
    })
    .filter(Boolean);
  return new Set(skus);
};

export const saveProcessedSkus = (skus) => {
  if (!skus.length) return; // Early return

  const timestamp = getFormattedTimestamp();
  // Guardamos con formato: SKU,YYYY-MM-DD HH:MM:SS
  const data = skus.map((sku) => `${sku},${timestamp}`).join('\n') + '\n';
  fs.appendFileSync(config.trackingFile, data, 'utf-8');
};

export const loadTaxonomy = () => {
  if (!fs.existsSync(config.taxonomyFile)) {
    throw new Error(
      `🚨 Archivo de taxonomía no encontrado: ${config.taxonomyFile}`,
    );
  }
  return fs.readFileSync(config.taxonomyFile, 'utf-8');
};
