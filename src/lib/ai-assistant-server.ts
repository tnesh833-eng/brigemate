import { getGeminiClient } from './gemini-server.ts';

/**
 * Message payload for AI chat completion
 */
export interface ChatMessagePayload {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

/**
 * Options for AI completion
 */
export interface AiCompletionOptions {
  systemPrompt?: string;
  messages: ChatMessagePayload[];
  temperature?: number;
  maxTokens?: number;
  language?: 'en' | 'ta' | 'ta-latn'; // English, Tamil, or Tanglish (Latin script Tamil)
}

/**
 * Result from AI completion
 */
export interface AiCompletionResult {
  text: string;
  provider: 'openai' | 'gemini' | 'error';
  model: string;
  language: 'en' | 'ta' | 'ta-latn';
}

/**
 * Executes an AI completion using OpenAI API as primary,
 * with seamless fallback to Google Gemini.
 * Uses the official OpenAI SDK pattern with proper JSON parsing.
 */
export async function callAiCompletion(options: AiCompletionOptions): Promise<AiCompletionResult> {
  const openAiKey = process.env['OPENAI_API_KEY']?.trim();
  const openAiModel = process.env['OPENAI_MODEL']?.trim() || 'gpt-4o-mini';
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
    .map((m) => ({ role: m.role, content: m.content.trim() }));

  if (input.length === 0) {
    throw new Error('AI request is missing message content.');
  }

  const buildSanitizedOpenAiError = async (res: Response) => {
    const contentType = res.headers.get('content-type') || '';
    let payload: any = {};
    if (contentType.includes('application/json')) {
      payload = await res.json().catch(() => ({}));
    } else {
      const text = await res.text().catch(() => '');
      payload = { error: { message: text.slice(0, 200) } };
    }
    const err = payload?.error || {};
    const code = String(err.code || '');
    const type = String(err.type || '');
    const rawMessage = String(err.message || '').trim();
    const status = res.status;
    let message = rawMessage || ('OpenAI request failed (HTTP ' + status + ').');
    if (status === 401 || status === 403 || code === 'invalid_api_key') {
      message = 'OpenAI authentication failed (HTTP ' + status + ', code: ' + (code || 'auth_error') + '). Verify OPENAI_API_KEY on the server.';
    } else if (status === 429 && (code === 'insufficient_quota' || type === 'insufficient_quota' || /credit balance|quota/i.test(rawMessage))) {
      message = 'OpenAI billing/quota error (HTTP 429, code: insufficient_quota). Credit balance exhausted or quota unavailable. Add credits or use a funded key.';
    } else if (status === 429) {
      message = 'OpenAI rate limit reached (HTTP 429' + (code ? ', code: ' + code : '') + '). Retry shortly.';
    } else if (status === 400 && /model/i.test(rawMessage + ' ' + code)) {
      message = 'OpenAI model error (HTTP 400' + (code ? ', code: ' + code : '') + '): configured model is invalid or inaccessible (' + openAiModel + ').';
    } else if (status === 404 && /model/i.test(rawMessage + ' ' + code)) {
      message = 'OpenAI model not found/accessible (HTTP 404' + (code ? ', code: ' + code : '') + '): ' + openAiModel + '.';
    } else if (status >= 500) {
      message = 'OpenAI service error (HTTP ' + status + '). Try again later.';
    } else if (code || type) {
      message = 'OpenAI error (HTTP ' + status + (code ? ', code: ' + code : '') + (type ? ', type: ' + type : '') + ').';
    }
    const e: any = new Error(message);
    e.code = code; e.type = type; e.status = status;
    return e;
  };

  const extractResponsesText = (data: any): string => {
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
  };

  // 1. Primary: OpenAI Responses API (official)
  if (openAiKey) {
    const modelCandidates = Array.from(new Set([openAiModel, 'gpt-4o-mini'].filter(Boolean)));
    let lastErr: any = null;
    for (const modelName of modelCandidates) {
      try {
        const res = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + openAiKey,
          },
          body: JSON.stringify({
            model: modelName,
            instructions,
            input,
            temperature: options.temperature ?? 0.7,
            max_output_tokens: options.maxTokens ?? 1024,
          }),
        });

        if (!res.ok) {
          const err = await buildSanitizedOpenAiError(res);
          if ((res.status === 400 || res.status === 404) && /model/i.test(String((err as any).code || '') + ' ' + err.message) && /invalid|not found|inaccessible/i.test(err.message)) {
            lastErr = err;
            continue;
          }
          throw err;
        }

        const data = await res.json().catch(() => ({}));
        const text = extractResponsesText(data);
        if (!text) {
          throw new Error('OpenAI Responses API returned an empty response.');
        }

        return { text, provider: 'openai', model: modelName, language };
      } catch (e) {
        lastErr = e instanceof Error ? e : new Error(String(e));
        if (/model/i.test(lastErr.message) && /invalid|not found|inaccessible/i.test(lastErr.message)) {
          continue;
        }
        throw lastErr;
      }
    }
    if (lastErr) throw lastErr;
  }

  // 2. Gemini fallback (only real responses; no fake replies)
  const gemini = getGeminiClient();
  const contents = input.map((m) => (m.role === 'user' ? 'User' : 'Assistant') + ': ' + m.content).join('\n\n');
  const candidateModels = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-1.0-flash'];
  let lastGeminiErr: unknown = null;
  for (const modelName of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await gemini.models.generateContent({
          model: modelName,
          contents: contents || 'Hello',
          config: {
            systemInstruction: instructions,
            temperature: options.temperature ?? 0.7,
            maxOutputTokens: options.maxTokens ?? 1024,
          },
        });
        const text = String((response as any)?.text || '').trim();
        if (text) return { text, provider: 'gemini', model: modelName, language };
      } catch (e) {
        lastGeminiErr = e;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  if (!openAiKey) {
    throw new Error('No AI provider is configured. Set OPENAI_API_KEY on the server.');
  }
  const geminiMsg = lastGeminiErr instanceof Error ? lastGeminiErr.message : String(lastGeminiErr || '');
  throw new Error('AI provider unavailable.' + (geminiMsg ? ' Gemini fallback also failed.' : ''));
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
    // Parse XML (existing parser)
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
        id: rawId,
        title,
        authors,
        year,
        abstract,
        journalOrCategory,
        sourceLink,
        pdfUrl,
        isVerifiedAcademic: true,
      });
    }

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
      const papers = await parseArxivXml(xml);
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

// In-memory cache for the "latest papers" feed (shared per serverless instance)
// (deduped cache declaration)
// (deduped ttl)

/**
 * Fetches the newest academic papers from arXiv across AI / ML / CS categories,
 * sorted by submission date (newest first). Cached briefly to respect arXiv rate limits.
 */
export async function getLatestAcademicPapersCached(maxResults = 12): Promise<{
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
      const papers = await parseArxivXml(xml);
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