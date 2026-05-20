import dotenv from 'dotenv';

dotenv.config();

// Función auxiliar con Early Return para validar variables
const getEnv = (key, defaultValue) => {
  const value = process.env[key] || defaultValue;
  if (!value)
    throw new Error(`🚨 Falta la variable de entorno obligatoria: ${key}`);
  return value;
};

// Objeto de configuración centralizado
const config = {
  apiKey: getEnv('GEMINI_API_KEY'),
  inputCsv: getEnv('INPUT_CSV'),
  outputCsv: getEnv('OUTPUT_CSV'),
  taxonomyFile: getEnv('TAXONOMY_FILE'),
  trackingFile: getEnv('TRACKING_FILE'),
  outputDelimiter: getEnv('OUTPUT_DELIMITER', ';'),
  batchSize: parseInt(getEnv('BATCH_SIZE', '5'), 10),
  waitMs: Math.max(
    parseInt(getEnv('WAIT_BETWEEN_BATCHES_MS', '5000'), 10),
    5000,
  ), // Fuerza mínimo 5000ms
};

export default config;
