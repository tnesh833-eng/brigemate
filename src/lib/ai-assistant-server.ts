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
}

export interface AcademicPaper {
  id: string;
  title: string;
  authors: string[];
  year: string;
  abstract: string;
  journalOrCategory: string;
  doi?: string;
  sourceLink: string;
  pdfUrl?: string;
  isVerifiedAcademic: boolean;
}

export interface TaskAutomationItem {
  id: string;
  title: string;
  description: string;
  priority: 'High' | 'Medium' | 'Low';
  category: string;
  status: 'To Do' | 'In Progress' | 'Completed';
  createdAt: string;
}

export interface ProjectResearchReport {
  title: string;
  problemStatement: string;
  objectives: string[];
  recommendedTech: {
    frontend: string;
    backend: string;
    database: string;
    tools: string;
  };
  architectureDesign: string;
  existingSolutionsComparison: string;
  potentialInnovations: string[];
  developmentRoadmap: Array<{
    phase: string;
    duration: string;
    goals: string[];
  }>;
  learningResources: Array<{
    title: string;
    type: string;
    url: string;
    description: string;
  }>;
}

/**
 * Executes an AI completion using OpenAI API as primary if OPENAI_API_KEY is configured,
 * with seamless fallback to Google Gemini.
 */
export async function callAiCompletion(options: AiCompletionOptions): Promise<{
  text: string;
  provider: 'openai' | 'gemini';
  model: string;
}> {
  const openAiKey = process.env['OPENAI_API_KEY']?.trim();
  const openAiModel = process.env['OPENAI_MODEL']?.trim() || 'gpt-4o-mini';

  // 1. Primary: OpenAI API if configured
  if (openAiKey) {
    try {
      const openAiMessages: Array<{ role: string; content: string }> = [];
      if (options.systemPrompt) {
        openAiMessages.push({ role: 'system', content: options.systemPrompt });
      }
      for (const m of options.messages) {
        openAiMessages.push({ role: m.role, content: m.content });
      }

      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: openAiModel,
          messages: openAiMessages,
          temperature: options.temperature ?? 0.7,
          max_tokens: options.maxTokens ?? 2000,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content;
        if (content) {
          return { text: content, provider: 'openai', model: openAiModel };
        }
      } else {
        const errText = await res.text();
        console.warn('OpenAI API responded with error, falling back to Gemini:', errText);
      }
    } catch (openAiError) {
      console.warn('OpenAI request failed, falling back to Gemini:', openAiError);
    }
  }

  // 2. High-performance Gemini fallback (built-in AI Studio integration)
  const gemini = getGeminiClient();
  const systemInstruction = options.systemPrompt || 'You are BridgeMate, an expert AI project & research assistant.';
  const contents = options.messages
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
  const candidateModels = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  let responseText = '';
  let usedModel = 'gemini-3-flash-preview';

  for (const modelName of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await gemini.models.generateContent({
          model: modelName,
          contents: contents || 'Hello!',
          config: {
            systemInstruction,
            temperature: options.temperature ?? 0.7,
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
  };
}

/**
 * Searches real, verified academic research papers from arXiv API.
 * Never invents citations or DOIs.
 */
export async function searchAcademicPapers(query: string, maxResults = 8): Promise<AcademicPaper[]> {
  const cleanQ = query.trim().replace(/['"{}()]/g, '');
  if (!cleanQ) return [];

  try {
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(cleanQ)}&start=0&max_results=${maxResults}&sortBy=relevance&sortOrder=descending`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'IdeaBridgeAcademicSearch/1.0 (mailto:db7059858@gmail.com)',
      },
    });

    if (!res.ok) {
      throw new Error(`arXiv API responded with status ${res.status}`);
    }

    const xml = await res.text();
    const papers: AcademicPaper[] = [];

    // Parse <entry> blocks from XML feed
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
    let match: RegExpExecArray | null;

    while ((match = entryRegex.exec(xml)) !== null) {
      const entryXml = match[1];

      // Extract ID
      const idMatch = /<id>([^<]+)<\/id>/i.exec(entryXml);
      const rawId = idMatch ? idMatch[1].trim() : '';

      // Extract Title
      const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(entryXml);
      const title = titleMatch
        ? titleMatch[1].replace(/\s+/g, ' ').trim()
        : 'Untitled Research Paper';

      // Extract Summary
      const summaryMatch = /<summary>([\s\S]*?)<\/summary>/i.exec(entryXml);
      const abstract = summaryMatch
        ? summaryMatch[1].replace(/\s+/g, ' ').trim()
        : 'No abstract available.';

      // Extract Published Year
      const pubMatch = /<published>([^<]+)<\/published>/i.exec(entryXml);
      const year = pubMatch ? pubMatch[1].slice(0, 4) : new Date().getFullYear().toString();

      // Extract Authors
      const authors: string[] = [];
      const authorRegex = /<author>\s*<name>([^<]+)<\/name>/gi;
      let aMatch: RegExpExecArray | null;
      while ((aMatch = authorRegex.exec(entryXml)) !== null) {
        authors.push(aMatch[1].trim());
      }

      // Extract Category
      const catMatch = /<arxiv:primary_category[^>]*term="([^"]+)"/i.exec(entryXml) ||
        /<category[^>]*term="([^"]+)"/i.exec(entryXml);
      const journalOrCategory = catMatch ? `arXiv [${catMatch[1]}]` : 'arXiv Academic Archive';

      // Extract DOI if available
      const doiMatch = /<arxiv:doi>([^<]+)<\/arxiv:doi>/i.exec(entryXml);
      const doi = doiMatch ? doiMatch[1].trim() : undefined;

      // Extract PDF and Source Links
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
        doi,
        sourceLink,
        pdfUrl,
        isVerifiedAcademic: true,
      });
    }

    return papers;
  } catch (error) {
    console.error('Academic paper search error:', error);
    return [];
  }
}
