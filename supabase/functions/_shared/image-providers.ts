import { InferenceClient } from 'npm:@huggingface/inference'

export type ImageSize = '1024x1024' | '1536x1024' | '1024x1536'

export type ImageGenerationRequest = {
  prompt: string
  size: ImageSize
  outputFormat: 'png'
  jobId: string
  userId: string
}

export type ImageGenerationResult = {
  bytes: Uint8Array
  contentType: 'image/png' | 'image/jpeg'
  extension: 'png' | 'jpg'
  provider: string
  model: string
  metadata: Record<string, unknown>
}

export interface ImageGenerationProvider {
  readonly id: string
  generate(request: ImageGenerationRequest): Promise<ImageGenerationResult>
}

type OpenAiImageResponse = {
  data?: Array<{ b64_json?: string }>
  error?: { message?: string }
}

class OpenAIImageProvider implements ImageGenerationProvider {
  readonly id = 'openai:gpt-image-1'

  constructor(private readonly apiKey: string) {}

  async generate(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    const response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-image-1',
        prompt: request.prompt,
        size: request.size,
        // Premium and pack prices are based on the documented low-quality
        // rate. Never rely on the provider's variable default quality when
        // deciding customer entitlement or unit economics.
        quality: 'low',
        output_format: request.outputFormat,
      }),
    })
    const payload: OpenAiImageResponse = await response.json().catch(() => ({}))
    const base64 = payload.data?.[0]?.b64_json
    if (!response.ok || !base64) throw new Error(payload.error?.message ?? 'The image provider returned no image.')

    const raw = atob(base64)
    return {
      bytes: Uint8Array.from(raw, (character) => character.charCodeAt(0)),
      contentType: 'image/png',
      extension: 'png',
      provider: 'openai',
      model: 'gpt-image-1',
      metadata: { provider: 'openai', model: 'gpt-image-1', size: request.size, output_format: 'png' },
    }
  }
}

const dimensions: Record<ImageSize, { width: number; height: number }> = {
  '1024x1024': { width: 1024, height: 1024 },
  '1536x1024': { width: 1536, height: 1024 },
  '1024x1536': { width: 1024, height: 1536 },
}

class HuggingFaceImageProvider implements ImageGenerationProvider {
  readonly id = 'huggingface:inference-providers'

  constructor(private readonly token: string, private readonly model: string) {}

  async generate(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
    const { width, height } = dimensions[request.size]
    // FLUX.1-schnell is served by fal through Hugging Face Inference
    // Providers. The SDK selects that provider's supported task endpoint.
    const client = new InferenceClient(this.token)
    const image = await client.textToImage({
      provider: 'fal-ai', model: this.model, inputs: request.prompt,
      parameters: { width, height },
    })
    const contentType = image.type.split(';')[0].toLowerCase()
    if (contentType !== 'image/png' && contentType !== 'image/jpeg') {
      throw new Error('The Hugging Face image provider returned an unsupported image format.')
    }
    const bytes = new Uint8Array(await image.arrayBuffer())
    if (!bytes.length) throw new Error('The Hugging Face image provider returned no image.')
    return {
      bytes,
      contentType,
      extension: contentType === 'image/png' ? 'png' : 'jpg',
      provider: 'huggingface',
      model: this.model,
      metadata: { provider: 'huggingface', model: this.model, size: request.size, output_format: contentType },
    }
  }
}

/**
 * Maps a server-side provider id to a CEZIK-owned contract. New vendors or a
 * self-hosted adapter are added here; callers never consume vendor payloads.
 */
export function resolveImageGenerationProvider(
  providerId: string,
  secrets: { openAiApiKey?: string; huggingFaceToken?: string; huggingFaceImageModel?: string },
): ImageGenerationProvider | null {
  if (providerId === 'openai:gpt-image-1' && secrets.openAiApiKey) {
    return new OpenAIImageProvider(secrets.openAiApiKey)
  }
  if (providerId === 'huggingface:inference-providers' && secrets.huggingFaceToken && secrets.huggingFaceImageModel) {
    return new HuggingFaceImageProvider(secrets.huggingFaceToken, secrets.huggingFaceImageModel)
  }
  return null
}
