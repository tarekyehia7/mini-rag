import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
export const EMBEDDING_DIMENSIONS = 384; // must match vector(384) in the documents table

// Stored outside the functions so the model loads once per process. The promise is stored,
// not the loaded model, so calls made while it is still loading wait for that same load.
let extractor: Promise<FeatureExtractionPipeline> | undefined;

function getExtractor(): Promise<FeatureExtractionPipeline> {
  extractor ??= pipeline("feature-extraction", EMBEDDING_MODEL) as Promise<FeatureExtractionPipeline>;
  return extractor;
}

// Embeds several texts in one model call, which is much faster than one call per text.
export async function embedBatch(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = await getExtractor();
  const output = await model(texts, { pooling: "mean", normalize: true });
  const vectors = output.tolist() as number[][];

  for (const v of vectors) {
    if (v.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(`${EMBEDDING_MODEL} returned ${v.length} dimensions, expected ${EMBEDDING_DIMENSIONS}`);
    }
  }
  return vectors;
}

export async function embed(text: string): Promise<number[]> {
  const [vector] = await embedBatch([text]);
  return vector!;
}
