import { GoogleGenAI } from '@google/genai';
import config from './config.js';

const ai = new GoogleGenAI({ apiKey: config.apiKey });

const buildSystemInstruction = (
  taxonomy,
) => `Rol: Eres un experto en catalogación y SEO para E-commerce.
Contexto (Tabla de Taxonomía):
${taxonomy}

Tareas para CADA producto de la lista que recibas:
1. Nombre: Mantener el título.
2. Descripción corta: Redacta un texto claro ("qué es y para qué sirve").
3. Categoría: Asignar Categoría > Subcategoría > Detalle. Si dudas, "Sin Clasificar".
4. Etiquetas: Extraer 5-7 etiquetas separadas por comas.
5. Marcas: Extraer o inferir la marca.

Regla ESTRICTA: Devuelve ÚNICAMENTE las líneas procesadas. Nada de saludos ni markdown.
Usa EXACTAMENTE el delimitador "${config.outputDelimiter}".
Formato por línea: SKU;Nombre;Descripción corta;Categorías y subcategorias;Etiquetas;Marcas`;

const parseAiResponse = (text) => {
  // Limpiamos formato markdown si la IA insiste en ponerlo
  const cleanText = text
    .replace(/^```[a-z]*\n/i, '')
    .replace(/\n```$/i, '')
    .trim();
  const lines = cleanText.split('\n').filter(Boolean);

  return lines
    .map((line) => {
      const cols = line.split(config.outputDelimiter).map((c) => c.trim());
      if (cols.length < 6) return null; // Falla validación

      return {
        sku: cols[0],
        nombre: cols[1],
        descripcion: cols[2],
        categorias: cols[3],
        etiquetas: cols[4],
        marca: cols[5],
      };
    })
    .filter(Boolean); // Limpia nulos
};

export const processProductBatch = async (productsChunk, taxonomy) => {
  if (!productsChunk.length) return []; // Early return

  const prompt = productsChunk
    .map((p) => `SKU: ${p.SKU} | Nombre: ${p.Nombre}`)
    .join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-pro',
      contents: prompt,
      config: {
        systemInstruction: buildSystemInstruction(taxonomy),
        temperature: 0.1,
      },
    });

    return parseAiResponse(response.text);
  } catch (error) {
    console.error(`❌ Error en API de Gemini:`, error.message);
    return []; // Si falla el lote, devuelve vacío para que no se marque como completado
  }
};
