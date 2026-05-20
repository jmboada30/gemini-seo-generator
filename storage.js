import fs from 'fs';
import config from './config.js';

export const loadProcessedSkus = () => {
  if (!fs.existsSync(config.trackingFile)) return new Set();

  const data = fs.readFileSync(config.trackingFile, 'utf-8');
  const skus = data
    .split('\n')
    .map((sku) => sku.trim())
    .filter(Boolean);
  return new Set(skus);
};

export const saveProcessedSkus = (skus) => {
  if (!skus.length) return; // Early return

  const data = skus.join('\n') + '\n';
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
