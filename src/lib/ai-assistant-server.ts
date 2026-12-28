import { getGeminiClient } from './gemini-server.ts';

export interface ChatMessagePayload {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface AiCompletionOptions {
  systemPrompt?: string;
  messages: ChatMessagePayload[];
  temperature?: number;
  maxTokens?: number;
  language?: 'en' | 'ta' | 'ta-latn';
}

export interface AiCompletionResult {
  text: string;
  provider: 'openrouter' | 'huggingface' | 'openai' | 'gemini' | 'groq' | 'error';
  model: string;
  language: 'en' | 'ta' | 'ta-latn';
}

type ProviderName = 'openrouter' | 'huggingface' | 'openai' | 'gemini' | 'groq';

const GEMINI_FALLBACK_MODELS = [
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

// OpenRouter (OpenAI-compatible) - preferred provider.
// Free models have rate limits (no unlimited usage). IDs/endpoints verified against OpenRouter models API.
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'particle-ai/particle-1:free'; // DeepSeek V4.1 Flash post-trained (free, coding/chat)
const OPENROUTER_FREE_FALLBACK_MODELS = [
  'particle-ai/particle-1:free',          // DeepSeek-family, strong coding/chat (free)
  'prime-intellect/intellect-4:free',      // DeepSeek-V4-Flash-Base post-trained (free)
  'z-ai/glm-5.3:free',                     // strong reasoning/coding/chat (free)
  'google/gemma-4-31b-it:free',            // strong general/chat (free)
  'recursive/flint-v1.1:free',             // coding agent focused (free)
];

// Hugging Face Inference Providers (router) - OpenAI-compatible chat completions.
// Default model is a DeepSeek instruct/chat model. Override with DEEPSEEK_MODEL.
const HF_ROUTER_URL = 'https://router.huggingface.co/v1/chat/completions';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-ai/DeepSeek-V3-0324';
const HF_DEEPSEEK_FALLBACK_MODELS = [
  'deepseek-ai/DeepSeek-V3-0324',
  'deepseek-ai/DeepSeek-V3',
  'deepseek-ai/DeepSeek-V2.5',
];

let geminiModelsCache: { at: number; models: string[] } | null = null;
const GEMINI_MODELS_TTL_MS = 10 * 60 * 1000;

function getProviderPriority(): ProviderName[] {
  const providers: ProviderName[] = [];
  if (process.env['OPENROUTER_API_KEY']?.trim()) providers.push('openrouter');
  if (process.env['HF_TOKEN']?.trim()) providers.push('huggingface');
  if (process.env['OPENAI_API_KEY']?.trim()) providers.push('openai');
  if (process.env['GEMINI_API_KEY']?.trim()) providers.push('gemini');
  if (process.env['GROQ_API_KEY']?.trim()) providers.push('groq');
  // Prefer OpenRouter (free-tier models) when configured; otherwise fall back to configured providers.
  if (providers.length === 0) providers.push('openrouter', 'huggingface', 'openai', 'gemini');
  return providers;
}

function isRetryableProviderError(err: any): boolean {
  const status = Number(err?.status || 0);
  const code = String(err?.code || '').toLowerCase();
  const type = String(err?.type || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  if ([401, 402, 403, 404, 408, 409, 429, 500, 502, 503, 504].includes(status)) return true;
  if (/(insufficient_quota|credit_balance_exhausted|rate_limit|overloaded|unavailable|timeout|model|not found|auth|api key|billing|loading)/i.test(code + ' ' + type + ' ' + msg)) return true;
  return false;
}

function buildSanitizedProviderError(provider: string, status: number, payload: any, fallbackModel?: string): any {
  const err = payload?.error || payload || {};
  const code = String(err.code || err.status || '');
  const type = String(err.type || '');
  const rawMessage = String(err.message || '').trim();
  let message = rawMessage || (provider + ' request failed (HTTP ' + status + ').');
  if (status === 401 || status === 403 || /invalid_api_key|auth|unauthorized|forbidden/i.test(code + ' ' + rawMessage)) {
    message = provider + ' authentication failed (HTTP ' + status + (code ? ', code: ' + code : '') + '). Verify server API key configuration.';
  } else if (status === 429 && (/insufficient_quota|credit_balance_exhausted|quota|credit/i.test(code + ' ' + type + ' ' + rawMessage))) {
    message = provider + ' billing/quota error (HTTP 429' + (code ? ', code: ' + code : '') + '). Credits/quota unavailable.';
  } else if (status === 429) {
    message = provider + ' rate limit reached (HTTP 429' + (code ? ', code: ' + code : '') + '). Please try again shortly.';
  } else if ((status === 400 || status === 404) && /model|not found|does not exist/i.test(code + ' ' + rawMessage)) {
    message = provider + ' model error (HTTP ' + status + (code ? ', code: ' + code : '') + '): model unavailable' + (fallbackModel ? ' (' + fallbackModel + ')' : '') + '.';
  } else if (status >= 500) {
    message = provider + ' service error (HTTP ' + status + '). Temporary/unavailable.';
  } else if (status === 503 || /loading/i.test(rawMessage)) {
    message = provider + ' model is loading or temporarily unavailable (HTTP ' + status + '). Please retry.';
  } else if (code || type) {
    message = provider + ' error (HTTP ' + status + (code ? ', code: ' + code : '') + (type ? ', type: ' + type : '') + ').';
  }
  const e: any = new Error(message);
  e.code = code; e.type = type; e.status = status; e.provider = provider;
  return e;
}

function sanitizeForPrompt(text: string, max = 4000): string {
  return String(text || '')
    .replace(/\u0000/g, '')
    .slice(0, max)
    .trim();
}

async function callOpenRouter(
  options: AiCompletionOptions,
  instructions: string,
  input: any[],
  language: 'en' | 'ta' | 'ta-latn',
): Promise<AiCompletionResult> {
  const key = process.env['OPENROUTER_API_KEY']?.trim();
  if (!key) {
    throw Object.assign(new Error('OpenRouter is not configured (missing OPENROUTER_API_KEY).'), {
      status: 503,
      code: 'missing_api_key',
      provider: 'openrouter',
    });
  }

  const configured = (process.env['OPENROUTER_MODEL']?.trim() || DEFAULT_OPENROUTER_MODEL);
  const candidates = Array.from(new Set([configured, ...OPENROUTER_FREE_FALLBACK_MODELS].filter(Boolean)));
  let lastErr: any = null;

  const messages = [
    { role: 'system', content: instructions },
    ...input.map((m) => ({ role: m.role, content: sanitizeForPrompt(m.content, 8000) })),
  ];

  for (const modelName of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60_000);
      try {
        const res = await fetch(OPENROUTER_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key,
            'HTTP-Referer': process.env['APP_URL']?.trim() || 'https://ideabridge-mate.vercel.app',
            'X-Title': process.env['SITE_NAME']?.trim() || 'IdeaBridge-Mate',
          },
          body: JSON.stringify({
            model: modelName,
            messages,
            temperature: typeof options.temperature === 'number' ? options.temperature : 0.6,
            max_tokens: options.maxTokens ?? 1200,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const payload: any = await res.json().catch(async () => ({ error: { message: (await res.text().catch(() => '')).slice(0, 200) } }));
        if (!res.ok) {
          const err = buildSanitizedProviderError('OpenRouter', res.status, payload, modelName);
          lastErr = err;
          const msg = String((payload?.error?.message || err.message || '')).toLowerCase();
          // Free models can rate-limit; retry once then try next free fallback model.
          if ((res.status === 429 || res.status >= 500 || /rate|limit|overloaded|temporar|provider/i.test(msg)) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          // On rate limit / unavailable / model issues, try next free model candidate.
          if (res.status === 429 || res.status >= 500 || (res.status === 400 || res.status === 404) || /model|not found|no endpoints|unavailable|rate|limit|provider/i.test(msg)) {
            break; // try next free model
          }
          throw err;
        }

        const text = String(
          payload?.choices?.[0]?.message?.content ??
          payload?.choices?.[0]?.text ??
          ''
        ).trim();
        if (!text) {
          lastErr = Object.assign(new Error('OpenRouter returned an empty response.'), { status: 502, provider: 'openrouter', code: 'empty_response' });
          if (attempt === 0) continue;
          break;
        }
        return { text, provider: 'openrouter', model: modelName, language };
      } catch (e: any) {
        clearTimeout(timer);
        if (e?.name === 'AbortError') {
          lastErr = Object.assign(new Error('BridgeMate took too long to respond. Please try again.'), { status: 504, code: 'timeout', provider: 'openrouter' });
          if (attempt === 0) continue;
          break;
        }
        lastErr = e;
        const msg = String(e?.message || '').toLowerCase();
        if ((resHasRateLimitLikeStatus(e) || /rate|limit|temporar|overloaded|provider/.test(msg)) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        if (/model error|not found|does not exist|unsupported|no endpoints/.test(msg)) break;
        throw e;
      }
    }
  }

  throw lastErr || Object.assign(new Error('OpenRouter request failed.'), { provider: 'openrouter' });
}

function resHasRateLimitLikeStatus(e: any): boolean {
  const status = Number(e?.status || 0);
  return status === 429 || status >= 500;
}

async function callHuggingFaceDeepSeek(
  options: AiCompletionOptions,
  instructions: string,
  input: any[],
  language: 'en' | 'ta' | 'ta-latn',
): Promise<AiCompletionResult> {
  const key = process.env['HF_TOKEN']?.trim();
  if (!key) {
    throw Object.assign(new Error('Hugging Face is not configured (missing HF_TOKEN).'), {
      status: 503,
      code: 'missing_api_key',
      provider: 'huggingface',
    });
  }

  const configured = (process.env['DEEPSEEK_MODEL']?.trim() || DEFAULT_DEEPSEEK_MODEL);
  const candidates = Array.from(new Set([configured, ...HF_DEEPSEEK_FALLBACK_MODELS].filter(Boolean)));
  let lastErr: any = null;

  const messages = [
    { role: 'system', content: instructions },
    ...input.map((m) => ({ role: m.role, content: sanitizeForPrompt(m.content, 8000) })),
  ];

  for (const modelName of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60_000);
      try {
        const res = await fetch(HF_ROUTER_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + key,
          },
          body: JSON.stringify({
            model: modelName,
            messages,
            temperature: typeof options.temperature === 'number' ? options.temperature : 0.6,
            max_tokens: options.maxTokens ?? 1200,
            stream: false,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const payload: any = await res.json().catch(async () => ({ error: { message: (await res.text().catch(() => '')).slice(0, 200) } }));
        if (!res.ok) {
          const err = buildSanitizedProviderError('HuggingFace', res.status, payload, modelName);
          lastErr = err;
          const msg = String((payload?.error?.message || err.message || '')).toLowerCase();
          // Retry same model on transient 5xx/429/503(model loading), otherwise try next model.
          if ((res.status === 429 || res.status >= 500 || /loading|overloaded|temporar/i.test(msg)) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          if ((res.status === 400 || res.status === 404) && /model|not found|does not exist|unsupported/i.test(msg)) {
            break; // try next candidate
          }
          throw err;
        }

        const text = String(
          payload?.choices?.[0]?.message?.content ??
          payload?.choices?.[0]?.text ??
          ''
        ).trim();
        if (!text) {
          lastErr = Object.assign(new Error('Hugging Face returned an empty response.'), { status: 502, provider: 'huggingface', code: 'empty_response' });
          if (attempt === 0) continue;
          break;
        }
        return { text, provider: 'huggingface', model: modelName, language };
      } catch (e: any) {
        clearTimeout(timer);
        if (e?.name === 'AbortError') {
          lastErr = Object.assign(new Error('BridgeMate took too long to respond. Please try again.'), { status: 504, code: 'timeout', provider: 'huggingface' });
          if (attempt === 0) continue;
          break;
        }
        lastErr = e;
        if (isRetryableProviderError(e) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        // If model-not-found style, try next candidate; else throw.
        const msg = String(e?.message || '').toLowerCase();
        if (/model error|not found|does not exist|unsupported/.test(msg)) break;
        throw e;
      }
    }
  }

  throw lastErr || Object.assign(new Error('Hugging Face request failed.'), { provider: 'huggingface' });
}

async function discoverGeminiModels(apiKey: string): Promise<string[]> {
  if (geminiModelsCache && Date.now() - geminiModelsCache.at < GEMINI_MODELS_TTL_MS) return geminiModelsCache.models;
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(apiKey));
    if (!res.ok) throw new Error('ListModels failed ' + res.status);
    const data: any = await res.json().catch(() => ({}));
    const names = (Array.isArray(data?.models) ? data.models : [])
      .filter((m: any) => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m: any) => String(m.name || '').replace(/^models\//, ''))
      .filter((name: string) => !!name && !/embedding|image|tts|transcribe|banan|lyria|veo|computer-use/i.test(name));
    const preferred = ['gemini-flash-latest','gemini-flash-lite-latest','gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.0-flash','gemini-2.0-flash-lite'];
    const ordered = [...preferred.filter((m: string) => names.includes(m)), ...names.filter((m: string) => !preferred.includes(m))];
    const finalList = ordered.length > 0 ? ordered : GEMINI_FALLBACK_MODELS;
    geminiModelsCache = { at: Date.now(), models: finalList };
    return finalList;
  } catch {
    return GEMINI_FALLBACK_MODELS;
  }
}

function extractResponsesText(data: any): string {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text.trim();
  const parts: string[] = [];
  const output = Array.isArray(data?.output) ? data.output : [];
  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const c of content) {
      if (typeof c?.text === 'string' && c.text.trim()) parts.push(c.text.trim());
      else if (typeof c?.output_text === 'string' && c.output_text.trim()) parts.push(c.output_text.trim());
      else if (typeof c?.content === 'string' && c.content.trim()) parts.push(c.content.trim());
    }
    if (typeof item?.text === 'string' && item.text.trim()) parts.push(item.text.trim());
  }
  return parts.join('\n').trim();
}

async function listOpenAIModels(key: string): Promise<string[]> {
  try {
    const res = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: 'Bearer ' + key },
    });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => ({}));
    const ids = Array.isArray(data?.data) ? data.data.map((m: any) => String(m?.id || '')).filter(Boolean) : [];
    const preferred = ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4.1', 'gpt-5-mini', 'gpt-5', 'o4-mini', 'o3-mini'];
    const availablePreferred = preferred.filter((m) => ids.includes(m));
    const otherText = ids.filter((id: string) => /^(gpt|o\d|chatgpt)/i.test(id) && !/audio|realtime|image|transcribe|tts|embed/i.test(id));
    return Array.from(new Set([...availablePreferred, ...otherText]));
  } catch {
    return [];
  }
}

async function callOpenAI(options: AiCompletionOptions, instructions: string, input: any[], language: 'en'|'ta'|'ta-latn'): Promise<AiCompletionResult> {
  const key = process.env['OPENAI_API_KEY']?.trim();
  if (!key) throw Object.assign(new Error('OpenAI is not configured (missing OPENAI_API_KEY).'), { status: 503, code: 'missing_api_key', provider: 'openai' });
  const configured = (process.env['OPENAI_MODEL']?.trim() || 'gpt-4o-mini');
  const candidates = [configured, 'gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4o', 'gpt-4.1', 'o4-mini', 'o3-mini'].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);
  let lastErr: any = null;

  for (let i = 0; i < candidates.length; i++) {
    const modelName = candidates[i];
    const body: any = { model: modelName, instructions, input, max_output_tokens: options.maxTokens ?? 1200 };
    if (typeof options.temperature === 'number') body.temperature = options.temperature;
    else body.temperature = 0.6;
    if (/^(o\d|gpt-5)/i.test(modelName)) {
      body.reasoning = { effort: 'medium' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    let res: Response;
    try {
      res = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw Object.assign(new Error('BridgeMate took too long to respond. Please try again.'), { status: 504, code: 'timeout', provider: 'openai' });
      }
      throw err;
    }
    clearTimeout(timer);
    let payload: any = null;
    if (!res.ok) {
      payload = await res.json().catch(async () => ({ error: { message: (await res.text().catch(()=>'' )).slice(0,200) } }));
      const err = buildSanitizedProviderError('OpenAI', res.status, payload, modelName);
      lastErr = err;
      const msg = String((payload?.error?.message || err.message || '')).toLowerCase();
      const code = String((payload?.error?.code || err.code || '')).toLowerCase();
      const param = String((payload?.error?.param || '')).toLowerCase();

      if (res.status === 400 && (code === 'unsupported_parameter' || msg.includes('unsupported'))) {
        const cleaned = { ...body };
        if (param) delete (cleaned as any)[param];
        if (msg.includes('temperature')) delete cleaned.temperature;
        if (msg.includes('max_output_tokens')) delete cleaned.max_output_tokens;
        const retryController = new AbortController();
        const retryTimer = setTimeout(() => retryController.abort(), 60000);
        let retry: Response;
        try {
          retry = await fetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
            body: JSON.stringify(cleaned),
            signal: retryController.signal,
          });
        } finally {
          clearTimeout(retryTimer);
        }
        if (retry.ok) {
          res = retry;
          payload = null;
        } else {
          payload = await retry.json().catch(async () => ({ error: { message: (await retry.text().catch(()=>'' )).slice(0,200) } }));
          const retryErr = buildSanitizedProviderError('OpenAI', retry.status, payload, modelName);
          lastErr = retryErr;
          const retryMsg = String((payload?.error?.message || retryErr.message || '')).toLowerCase();
          if (retry.status === 400 || retry.status === 404) {
            if (/model/.test(retryMsg) || /unsupported/.test(retryMsg) || /not found/.test(retryMsg)) {
              const models = await listOpenAIModels(key);
              for (const m of models) { if (!candidates.includes(m)) candidates.push(m); }
              if (i === 0 && candidates.length > 1) continue;
            }
          }
          throw retryErr;
        }
      } else if ((res.status === 400 || res.status === 404) && (/model/.test(msg) || /not found/.test(msg) || /does not exist/.test(msg) || /unsupported/.test(msg))) {
        const models = await listOpenAIModels(key);
        for (const m of models) { if (!candidates.includes(m)) candidates.push(m); }
        if (i === 0 && candidates.length > 1) continue;
        throw err;
      } else {
        throw err;
      }
    }
    const data: any = await res.json().catch(() => ({}));
    const text = extractResponsesText(data);
    if (!text) throw Object.assign(new Error('OpenAI Responses API returned an empty response.'), { status: 502, provider: 'openai', code: 'empty_response' });
    return { text, provider: 'openai', model: modelName, language };
  }
  throw lastErr || Object.assign(new Error('OpenAI request failed.'), { provider: 'openai' });
}

export async function callGemini(options: AiCompletionOptions, instructions: string, input: any[], language: 'en'|'ta'|'ta-latn'): Promise<AiCompletionResult> {
  const key = process.env['GEMINI_API_KEY']?.trim();
  if (!key) throw Object.assign(new Error('Gemini is not configured (missing GEMINI_API_KEY). Set GEMINI_API_KEY in server environment (.env locally, Vercel Project Settings for production).'), { status: 503, code: 'missing_api_key', provider: 'gemini' });
  const gemini = getGeminiClient();
  const configured = process.env['GEMINI_MODEL']?.trim();
  const fastDefaults = ['gemini-flash-lite-latest', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];
  const candidates = Array.from(new Set([configured, ...fastDefaults, ...GEMINI_FALLBACK_MODELS].filter(Boolean) as string[]));
  const contents = input.map((m) => (m.role === 'user' ? 'User' : 'Assistant') + ': ' + m.content).join('\n\n');
  let lastErr: any = null;
  for (const modelName of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await gemini.models.generateContent({
          model: modelName,
          contents: contents || 'Hello',
          config: { systemInstruction: instructions, temperature: options.temperature ?? 0.7, maxOutputTokens: options.maxTokens ?? 1024 },
        });
        const text = String((response as any)?.text || '').trim();
        if (text) return { text, provider: 'gemini', model: modelName, language };
        lastErr = Object.assign(new Error('Gemini returned an empty response.'), { status: 502, provider: 'gemini', code: 'empty_response' });
      } catch (e: any) {
        const msg = String(e?.message || e || '');
        const status = Number(e?.status || (msg.match(/"code":(\d+)/)?.[1] || 0));
        const code = msg.match(/"status":"([^"]+)"/)?.[1] || '';
        lastErr = buildSanitizedProviderError('Gemini', status || 500, { error: { message: msg.slice(0, 240), code } }, modelName);
        if (status === 404 || /not found|not supported/i.test(msg)) break; // try next model
        if (status === 429 || status >= 500) { if (attempt === 0) { await new Promise(r=>setTimeout(r, 500)); continue; } break; }
        break;
      }
    }
  }
  throw lastErr || Object.assign(new Error('Gemini request failed.'), { provider: 'gemini' });
}

async function callGroq(options: AiCompletionOptions, instructions: string, input: any[], language: 'en'|'ta'|'ta-latn'): Promise<AiCompletionResult> {
  const key = process.env['GROQ_API_KEY']?.trim();
  if (!key) throw Object.assign(new Error('Groq not configured (missing GROQ_API_KEY).'), { status: 400, code: 'missing_api_key', provider: 'groq' });
  const modelName = process.env['GROQ_MODEL']?.trim() || 'llama-3.1-8b-instant';
  const messages = [{ role: 'system', content: instructions }, ...input.map((m)=>({ role: m.role, content: m.content }))];
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({ model: modelName, messages, temperature: options.temperature ?? 0.7, max_tokens: options.maxTokens ?? 1024 }),
  });
  if (!res.ok) {
    const payload = await res.json().catch(async () => ({ error: { message: (await res.text().catch(()=>'' )).slice(0,200) } }));
    throw buildSanitizedProviderError('Groq', res.status, payload, modelName);
  }
  const data: any = await res.json().catch(() => ({}));
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw Object.assign(new Error('Groq returned an empty response.'), { status: 502, provider: 'groq' });
  return { text, provider: 'groq', model: modelName, language };
}

export async function callGeminiCompletion(options: AiCompletionOptions): Promise<AiCompletionResult> {
  const language = options.language || 'en';
  const systemPrompt = options.systemPrompt ||
    'You are BridgeMate, an expert AI project & research assistant for IdeaBridge. Respond clearly and practically.';
  const langInstruction = language === 'ta'
    ? 'Reply in Tamil (keep technical terms clear).'
    : language === 'ta-latn'
      ? 'Reply in Tanglish (Tamil meaning written in English letters).'
      : 'Reply in English.';
  const instructions = systemPrompt + '\n\nLanguage instruction: ' + langInstruction +
    '\nIf the user asks in Tamil, answer in Tamil. If the user asks in Tanglish, answer in Tanglish. If the user asks in English, answer in English.';
  const input = options.messages
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: sanitizeForPrompt(m.content, 8000) }));
  if (input.length === 0) throw Object.assign(new Error('AI request is missing message content.'), { status: 400, code: 'missing_message' });
  return callGemini(options, instructions, input as any, language);
}
export function getGeminiModelName(): string {
  // Fast default; configurable via GEMINI_MODEL.
  return (process.env['GEMINI_MODEL']?.trim() || 'gemini-flash-lite-latest');
}

export async function* streamGeminiCompletion(options: AiCompletionOptions): AsyncGenerator<{ delta?: string; done?: boolean; model?: string; error?: string; status?: number; code?: string }> {
  const key = process.env['GEMINI_API_KEY']?.trim();
  if (!key) {
    const err: any = new Error('Gemini is not configured (missing GEMINI_API_KEY).');
    err.status = 503; err.code = 'missing_api_key';
    throw err;
  }
  const language = options.language || 'en';
  const systemPrompt = options.systemPrompt || 'You are BridgeMate, the IdeaBridge AI assistant.';
  const langInstruction = language === 'ta'
    ? 'Reply in Tamil (keep technical terms clear).'
    : language === 'ta-latn'
      ? 'Reply in Tanglish (Tamil meaning written in English letters).'
      : 'Reply in English.';
  const instructions = systemPrompt + '\n\nLanguage instruction: ' + langInstruction +
    '\nIf the user asks in Tamil, answer in Tamil. If the user asks in Tanglish, answer in Tanglish. If the user asks in English, answer in English.';
  const input = options.messages
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: sanitizeForPrompt(m.content, 8000) }));
  if (input.length === 0) throw Object.assign(new Error('AI request is missing message content.'), { status: 400 });

  const gemini = getGeminiClient();
  const configured = process.env['GEMINI_MODEL']?.trim();
  // Low-latency path: try configured/default fast model first; discover only on miss.
  const primary = [configured, 'gemini-2.0-flash-lite', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-flash-latest'].filter(Boolean) as string[];
  let candidates = Array.from(new Set(primary));
  const contents = input.map((m) => (m.role === 'user' ? 'User' : 'Assistant') + ': ' + m.content).join('\n\n');

  let lastErr: any = null;
  for (let i = 0; i < candidates.length; i++) {
    const modelName = candidates[i];
    try {
      const stream: any = await (gemini.models as any).generateContentStream({
        model: modelName,
        contents: contents || 'Hello',
        config: {
          systemInstruction: instructions,
          temperature: options.temperature ?? 0.6,
          maxOutputTokens: options.maxTokens ?? 1200,
        },
      });
      let yielded = false;
      for await (const chunk of stream) {
        const text = String((chunk as any)?.text || '');
        if (text) {
          yielded = true;
          yield { delta: text, model: modelName };
        }
      }
      if (yielded) {
        yield { done: true, model: modelName };
        return;
      }
      lastErr = Object.assign(new Error('Gemini returned an empty response.'), { status: 502, provider: 'gemini', code: 'empty_response', model: modelName });
      // try next model
    } catch (e: any) {
      const msg = String(e?.message || e || '');
      const status = Number(e?.status || (msg.match(/"code":(\d+)/)?.[1] || 0));
      const code = msg.match(/"status":"([^"]+)"/)?.[1] || '';
      lastErr = buildSanitizedProviderError('Gemini', status || 500, { error: { message: msg.slice(0, 240), code } }, modelName);
      // for model-not-found try next candidate; for rate/quota/server errors also allow next candidate
      if (status === 404 || /not found|not supported/i.test(msg)) {
        if (i === 0) {
          const discovered = await discoverGeminiModels(key).catch(() => GEMINI_FALLBACK_MODELS);
          candidates = Array.from(new Set([...candidates, ...discovered, ...GEMINI_FALLBACK_MODELS].filter(Boolean) as string[]));
        }
        continue;
      }
      if (status === 429 || status >= 500) continue;
      throw lastErr;
    }
  }
  throw lastErr || Object.assign(new Error('Gemini request failed.'), { provider: 'gemini', status: 503 });
}
export async function callAiCompletion(options: AiCompletionOptions): Promise<AiCompletionResult> {
  const language = options.language || 'en';
  const systemPrompt = options.systemPrompt ||
    'You are BridgeMate, an expert AI project & research assistant. ' +
    'Help with projects, coding, research, internships, scholarships, and hackathons. ' +
    'Respond clearly and practically.';
  const langInstruction = language === 'ta'
    ? 'Reply in Tamil (keep technical terms clear).'
    : language === 'ta-latn'
      ? 'Reply in Tanglish (Tamil meaning written in English letters).'
      : 'Reply in English.';
  const instructions = systemPrompt + '\n\nLanguage instruction: ' + langInstruction +
    '\nIf the user asks in Tamil, answer in Tamil. If the user asks in Tanglish, answer in Tanglish. If the user asks in English, answer in English.';
  const input = options.messages
    .filter((m) => m && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: sanitizeForPrompt(m.content, 8000) }));

  if (input.length === 0) throw new Error('AI request is missing message content.');

  const providers = getProviderPriority();
  let lastError: any = null;

  for (let i = 0; i < providers.length; i++) {
    const p = providers[i];
    try {
      if (p === 'openrouter') return await callOpenRouter(options, instructions, input, language);
      if (p === 'huggingface') return await callHuggingFaceDeepSeek(options, instructions, input, language);
      if (p === 'openai') return await callOpenAI(options, instructions, input, language);
      if (p === 'gemini') return await callGemini(options, instructions, input, language);
      if (p === 'groq') return await callGroq(options, instructions, input, language);
    } catch (e: any) {
      lastError = e;
      const next = providers[i + 1];
      if (next && isRetryableProviderError(e)) {
        console.warn(`[BridgeMate] ${p} provider failed (${String(e?.status || '')} ${String(e?.code || '')}). Trying ${next}.`);
        continue;
      }
      break;
    }
  }

  const err = lastError instanceof Error ? lastError : new Error(String(lastError || 'AI request failed'));
  const status = Number((err as any).status || 0);
  const code = String((err as any).code || '').toLowerCase();
  const type = String((err as any).type || '').toLowerCase();
  const msg = String((err as any).message || '').toLowerCase();
  const quota = status === 429 && /(insufficient_quota|credit_balance_exhausted|quota|billing|credit)/i.test(code + ' ' + type + ' ' + msg);
  const out: any = new Error(
    quota
      ? 'BridgeMate is temporarily unavailable because the AI service quota is currently exhausted. Please try again later.'
      : (String((err as any).message || '').trim() || 'BridgeMate is temporarily unavailable. Please try again later.')
  );
  out.code = (err as any).code;
  out.type = (err as any).type;
  out.status = (err as any).status || 503;
  out.provider = (err as any).provider || providers[0] || 'unknown';
  throw out;
}

/**
 * Searches real, verified academic research papers from arXiv API.
 * Never invents citations or DOIs.
 */
export async function searchAcademicPapers(query: string, maxResults = 8): Promise<{
  papers: any[];
  error?: string;
}> {
  const cleanQ = query.trim().replace(/['"{}()]/g, '');
  if (!cleanQ) return { papers: [] };

  try {
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(cleanQ)}&start=0&max_results=${maxResults}&sortBy=relevance&sortOrder=descending`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'IdeaBridgeAcademicSearch/1.0 (mailto:db7059858@gmail.com)',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      throw new Error(`arXiv API responded with status ${res.status}`);
    }

    const xml = await res.text();
    const papers = parseArxivXml(xml);
    return { papers, error: undefined };
  } catch (error) {
    console.error('Academic paper search error:', error);
    return { papers: [], error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

// Small in-memory cache for the "latest papers" feed (shared per serverless instance)
let latestPapersCache: { fetchedAt: number; papers: any[] } | null = null;
const LATEST_PAPERS_TTL_MS = 10 * 60 * 1000;

/**
 * Fetches the newest academic papers from arXiv across AI / ML / CS categories,
 * sorted by submission date (newest first). Cached briefly to respect arXiv rate limits.
 */
export async function getLatestAcademicPapers(maxResults = 12): Promise<{
  papers: any[];
  error?: string;
}> {
  const now = Date.now();
  if (latestPapersCache && now - latestPapersCache.fetchedAt < LATEST_PAPERS_TTL_MS) {
    return { papers: latestPapersCache.papers.slice(0, maxResults), error: undefined };
  }

  const cats = ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV', 'cs.SE'];
  const searchQuery = cats.map((c) => `cat:${c}`).join('+OR+');
  const url = `https://export.arxiv.org/api/query?search_query=${searchQuery}&start=0&max_results=${Math.max(maxResults, 12)}&sortBy=submittedDate&sortOrder=descending`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'IdeaBridgeAcademicSearch/1.0 (mailto:db7059858@gmail.com)',
        },
        signal: AbortSignal.timeout(9000),
      });

      if (!res.ok) {
        throw new Error(`arXiv API responded with status ${res.status}`);
      }

      const xml = await res.text();
      const papers = parseArxivXml(xml);
      if (papers.length > 0) {
        latestPapersCache = { fetchedAt: now, papers };
        return { papers: papers.slice(0, maxResults), error: undefined };
      }
    } catch (error) {
      console.error(`Latest academic paper fetch error (attempt ${attempt + 1}):`, error);
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
    }
  }

  if (latestPapersCache) return { papers: latestPapersCache.papers.slice(0, maxResults), error: undefined };
  return { papers: [], error: 'Unable to load academic papers at this time' };
}

/**
 * Parses arXiv XML response into AcademicPaper objects.
 */
function parseArxivXml(xml: string): any[] {
  const papers: any[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const entryXml = match[1];
    const idMatch = /<id>([^<]+)<\/id>/i.exec(entryXml);
    const rawId = idMatch ? idMatch[1].trim() : '';

    const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(entryXml);
    const title = titleMatch
      ? titleMatch[1].replace(/\s+/g, ' ').trim()
      : 'Untitled Research Paper';

    const summaryMatch = /<summary>([\s\S]*?)<\/summary>/i.exec(entryXml);
    const abstract = summaryMatch
      ? summaryMatch[1].replace(/\s+/g, ' ').trim()
      : 'No abstract available.';

    const pubMatch = /<published>([^<]+)<\/published>/i.exec(entryXml);
    const year = pubMatch ? pubMatch[1].slice(0, 4) : new Date().getFullYear().toString();

    const authors: string[] = [];
    const authorRegex = /<author>\s*<name>([^<]+)<\/name>/gi;
    let aMatch: RegExpExecArray | null;
    while ((aMatch = authorRegex.exec(entryXml)) !== null) {
      authors.push(aMatch[1].trim());
    }

    const catMatch = /<arxiv:primary_category[^>]*term="([^"]+)"/i.exec(entryXml) ||
      /<category[^>]*term="([^"]+)"/i.exec(entryXml);
    const journalOrCategory = catMatch ? `arXiv [${catMatch[1]}]` : 'arXiv Academic Archive';

    let pdfUrl: string | undefined;
    const pdfMatch = /<link[^>]*title="pdf"[^>]*href="([^"]+)"/i.exec(entryXml) ||
      /<link[^>]*href="([^"]+)"[^>]*title="pdf"/i.exec(entryXml);
    if (pdfMatch) {
      pdfUrl = pdfMatch[1];
    } else if (rawId.includes('arxiv.org/abs/')) {
      pdfUrl = rawId.replace('/abs/', '/pdf/') + '.pdf';
    }

    const sourceLink = rawId || (pdfUrl ? pdfUrl.replace('/pdf/', '/abs/').replace('.pdf', '') : 'https://arxiv.org');

    papers.push({
      id: rawId || `paper-${papers.length + 1}`,
      title,
      authors: authors.length > 0 ? authors : ['Academic Contributor'],
      year,
      abstract,
      journalOrCategory,
      doi: undefined,
      sourceLink,
      pdfUrl,
      isVerifiedAcademic: true,
    });
  }

  return papers;
}


