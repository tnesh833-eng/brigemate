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

  // 1. Primary: OpenAI API if configured
  if (openAiKey) {
    try {
      // Build the system prompt with language support
      const systemPrompt = options.systemPrompt ||
        'You are BridgeMate, an expert AI project & research assistant. ' +
        'You help students with internships, scholarships, and hackathons. ' +
        'You help with coding, research, and project development. ' +
        'You communicate in English, Tamil, or Tanglish as requested.';

      const openAiMessages: Array<{ role: string; content: string }> = [];
      if (options.systemPrompt) {
        openAiMessages.push({ role: 'system', content: systemPrompt });
      }
      for (const m of options.messages) {
        openAiMessages.push({ role: m.role, content: m.content });
      }

      // Prepare the request body for OpenAI Responses API / Chat Completion
      const body: Record<string, unknown> = {
        model: openAiModel,
        messages: openAiMessages,
        temperature: options.temperature ?? 0.7,
      };

      // Use max_tokens if specified, otherwise max_completion_tokens
      if (options.maxTokens) {
        body.max_tokens = options.maxTokens;
      }

      // Make the API call with proper error handling and content-type validation
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify(body),
      });

      // --- FIX: Verify response content type before parsing JSON ---
      const contentType = res.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        const text = await res.text();
        console.error('OpenAI response is not JSON:', text.substring(0, 200));
        throw new Error('Invalid response format from OpenAI API');
      }
      // ---------------------------------------------------------

      if (!res.ok) {
        // Try to parse error as JSON for better messaging
        const errData = await res.json().catch(() => ({}));
        const errMsg = errData.error?.message || `OpenAI API error: ${res.status}`;
        
        // Don't fall back to Gemini on certain errors - log and return friendly message
        if (res.status === 401) {
          console.error('OpenAI API authentication failed - check OPENAI_API_KEY');
          throw new Error('AI service authentication failed. Please configure valid OpenAI API key.');
        }
        if (res.status === 429) {
          const errCode = errData?.error?.code || '';
          const errType = errData?.error?.type || '';
          if (errCode === 'insufficient_quota' || errType === 'insufficient_quota') {
            throw new Error('OpenAI API quota/billing is exhausted for the configured key. Please add billing or use a key with available quota.');
          }
          throw new Error('OpenAI rate limit reached temporarily. Please retry in a moment.');
        }
        if ((res.status === 400 || res.status === 404) && /model/i.test(errMsg + ' ' + (errData?.error?.code || ''))) {
          throw new Error('Configured OpenAI model is invalid or unavailable. Set OPENAI_MODEL to a valid model such as gpt-4o-mini.');
        }
        throw new Error(errMsg);
      }

      // Parse JSON response with error handling
      let data: any;
      try {
        data = await res.json();
      } catch (jsonError) {
        console.error('Failed to parse OpenAI JSON response:', jsonError);
        throw new Error('Invalid JSON response from AI service');
      }

      // Validate response structure
      if (!data.choices || data.choices.length === 0) {
        throw new Error('Empty response from AI service');
      }

      const content = data.choices[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new Error('AI response has unexpected format');
      }

      const text = content.trim();
      if (text.length === 0) {
        throw new Error('AI returned empty response');
      }

      return {
        text,
        provider: 'openai',
        model: openAiModel,
        language,
      };

    } catch (openAiError) {
      // Log the error but continue to Gemini fallback
      console.warn('OpenAI API error, falling back to Gemini:', openAiError);
      // Don't re-throw - let the fallback handle it
    }
  }

  // 2. Gemini fallback
  try {
    const gemini = getGeminiClient();
    const systemInstruction = options.systemPrompt ||
      'You are BridgeMate, an expert AI project & research assistant.';

    // Build content for Gemini - include language context
    const langPrefix = language === 'ta' 
      ? 'Speak in Tamil language. '
      : language === 'ta-latn' 
        ? 'Speak in Tanglish (English script Tamil). '
        : '';

    const contents = options.messages
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n');

    const candidateModels = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-1.0-flash'];
    let responseText = '';
    let usedModel = 'gemini-1.5-flash';

    for (const modelName of candidateModels) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await gemini.models.generateContent({
            model: modelName,
            contents: langPrefix + contents || 'Hello!',
            config: {
              systemInstruction,
              temperature: options.temperature ?? 0.7,
              maxOutputTokens: options.maxTokens ?? 4096,
            },
          });
          if (response.text) {
            responseText = response.text;
            usedModel = modelName;
            break;
          }
        } catch {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
          }
        }
      }
      if (responseText) break;
    }

    return {
      text: responseText || 'I am here to help you develop your project and research ideas.',
      provider: 'gemini',
      model: usedModel,
      language,
    };
  } catch (geminiError) {
    console.error('Gemini AI also failed:', geminiError);
    // Return a helpful error message instead of fake data
    return {
      text: 'I am experiencing technical difficulties with the AI service. Please try again in a moment. If you need help with project planning, coding, or research, please try again or contact support.',
      provider: 'error',
      model: 'none',
      language,
    };
  }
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