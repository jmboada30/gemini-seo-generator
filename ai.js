import { GoogleGenAI } from '@google/genai';
import config from './config.js';

const ai = new GoogleGenAI({ apiKey: config.apiKey });

const buildSystemInstruction = (
  taxonomy,
) => `Rol: Eres un experto en catalogación y SEO avanzado para E-commerce farmacéutico y de cuidado personal.
Contexto (Tabla de Taxonomía):
${taxonomy}

Tareas para CADA producto de la lista que recibas:
1. Descripción: Redacta una descripción comercial, altamente persuasiva y detallada, enfocada en los beneficios para el consumidor.
   ⚠️ REGLA CRÍTICA DE SEO: Está TOTALMENTE PROHIBIDO iniciar la descripción repitiendo el nombre exacto del producto o su marca. No comiences jamás con frases como "El producto X es..." o "[Nombre] es una mascarilla...".
   Debes hacer referencia al producto de forma INDIRECTA. Comienza siempre directamente en tercera persona usando el tipo de producto, su consistencia o su propósito principal (ej: "Es una mascarilla capilar altamente nutritiva formulada para...", "Tratamiento corporal avanzado que hidrata profundamente...", "Fórmula de uso diario diseñada para...").
   Haz la descripción un poco más extensa, fluida y robusta (aproximadamente entre 30 y 45 palabras) para aportar valor SEO real, detallando qué es, para qué sirve y cuál es su beneficio diferenciador.
2. Categoría: Usa la pista "Ref_Original" que viene con cada producto para entender su contexto general. Luego, clasifícalo ESTRICTAMENTE según tu Tabla de Taxonomía en formato: Categoría > Subcategoría > Subcategoria (opcional). Si hay dudas, colocar "Sin Clasificar".
3. Etiquetas: Extraer 5-7 etiquetas relevantes separadas por comas.

Regla ESTRICTA: Devuelve ÚNICAMENTE las líneas procesadas. Nada de saludos ni markdown.
Usa EXACTAMENTE el delimitador "${config.outputDelimiter}".
Formato por línea: SKU;Descripción;Categorías y subcategorias;Etiquetas`;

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

      if (cols.length < 4) return null;

      const cleanSku = cols[0].replace(/^SKU:\s*/i, '').trim();
      const originalProduct = productsChunk.find((p) => p.SKU === cleanSku);

      return {
        sku: cleanSku,
        nombre: originalProduct ? originalProduct.Nombre : '',
        descripcion: cols[1],
        categorias: cols[2],
        etiquetas: cols[3],
      };
    })
    .filter(Boolean);
};

export const initializeCache = async (taxonomy) => {
  console.log('🧠 Generando caché de contexto en los servidores de Google...');
  try {
    const cache = await ai.caches.create({
      model: 'models/gemini-2.5-flash',
      config: {
        systemInstruction: buildSystemInstruction(taxonomy),
        ttl: '3600s',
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
    console.error('⚠️ No se pudo eliminar el caché.', error.message);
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

    return parseAiResponse(response.text, productsChunk);
  } catch (error) {
    console.error(`❌ Error en API de Gemini:`, error.message);
    return [];
  }
};
