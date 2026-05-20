import { GoogleGenAI } from '@google/genai';
import config from './config.js';

const ai = new GoogleGenAI({ apiKey: config.apiKey });

const buildSystemInstruction = (
  taxonomy,
) => `Rol: Eres un experto en catalogación y SEO para E-commerce.
Contexto (Tabla de Taxonomía):
${taxonomy}

Tareas para CADA producto de la lista que recibas:
1. Descripción corta: Redacta un texto claro ("qué es, para qué sirve enfocado en el beneficio para el cliente").
   ⚠️ IMPORTANTE: Tienes acceso a la herramienta de Google Search. Úsala de forma AUTÓNOMA para investigar un producto si su nombre es ambiguo para saber exactamente qué es antes de describirlo.
2. Categoría: Usa la pista "Ref_Original" que viene con cada producto para entender su contexto general. Luego, clasifícalo ESTRICTAMENTE según tu Tabla de Taxonomía en formato: Categoría > Subcategoría > Subcategoria (opcional). Si hay dudas, colocar "Sin Clasificar".
3. Etiquetas: Extraer 5-7 etiquetas separadas por comas.

Regla ESTRICTA: Devuelve ÚNICAMENTE las líneas procesadas. Nada de saludos ni markdown.
Usa EXACTAMENTE el delimitador "${config.outputDelimiter}".
Formato por línea: SKU;Descripción corta;Categorías y subcategorias;Etiquetas`;

// Le pasamos el 'productsChunk' original para recuperar el nombre
const parseAiResponse = (text, productsChunk) => {
  if (!text) return [];

  const cleanText = text
    .replace(/^```[a-z]*\n/i, '')
    .replace(/\n```$/i, '')
    .trim();
  const lines = cleanText.split('\n').filter(Boolean);

  return lines
    .map((line) => {
      const cols = line.split(config.outputDelimiter).map((c) => c.trim());

      // Ahora validamos 4 columnas devueltas por la IA (SKU, Desc, Cat, Etiquetas)
      if (cols.length < 4) return null;

      const cleanSku = cols[0].replace(/^SKU:\s*/i, '').trim();

      // 🚀 MAGIA: Buscamos el nombre original usando el SKU procesado
      const originalProduct = productsChunk.find((p) => p.SKU === cleanSku);

      return {
        sku: cleanSku,
        nombre: originalProduct ? originalProduct.Nombre : '', // Reinyectamos el nombre gratis
        descripcion: cols[1],
        categorias: cols[2],
        etiquetas: cols[3],
      };
    })
    .filter(Boolean); // Limpia nulos
};

// --- MÉTODOS DE CACHÉ ---
export const initializeCache = async (taxonomy) => {
  console.log('🧠 Generando caché de contexto en los servidores de Google...');
  try {
    const cache = await ai.caches.create({
      model: 'models/gemini-2.5-flash',
      config: {
        systemInstruction: buildSystemInstruction(taxonomy),
        tools: [{ googleSearch: {} }],
        ttl: '3600s', // El caché expirará automáticamente en 1 hora por seguridad
      },
    });
    console.log(`✅ Caché creado exitosamente. ID: ${cache.name}`);
    return cache.name;
  } catch (error) {
    console.error('🚨 Error al crear el caché:', error.message);
    throw error;
  }
};

export const cleanupCache = async (cacheName) => {
  if (!cacheName) return;
  console.log(`🧹 Eliminando caché temporal (${cacheName})...`);
  try {
    await ai.caches.delete({ name: cacheName });
    console.log('✅ Caché eliminado con éxito.');
  } catch (error) {
    console.error(
      '⚠️ No se pudo eliminar el caché (quizás expiró por tiempo).',
      error.message,
    );
  }
};

export const processProductBatch = async (productsChunk, cacheName) => {
  if (!productsChunk.length) return [];

  const prompt = productsChunk
    .map(
      (p) =>
        `SKU: ${p.SKU} | Nombre: ${p.Nombre} | Ref_Original: ${p.Categorías || 'Ninguna'}`,
    )
    .join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        cachedContent: cacheName,
        temperature: 0.1,
        safetySettings: [
          {
            category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
            threshold: 'BLOCK_NONE',
          },
          {
            category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
            threshold: 'BLOCK_NONE',
          },
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        ],
      },
    });

    if (!response.text) {
      const reason = response.candidates?.[0]?.finishReason || 'Desconocida';
      console.warn(
        `\n⚠️ Gemini bloqueó la respuesta de este lote. Razón: ${reason}`,
      );
    }

    // 🚀 Pasamos el chunk original a la función que arma la respuesta
    return parseAiResponse(response.text, productsChunk);
  } catch (error) {
    console.error(`❌ Error en API de Gemini:`, error.message);
    return [];
  }
};
