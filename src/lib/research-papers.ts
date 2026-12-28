import crypto from 'crypto';

export type ResearchPaper = {
  source: string;
  externalId: string;
  title: string;
  authors: string[];
  publishedAt: string;
  abstract: string;
  category: string;
  doi: string;
  url: string;
  pdfUrl: string;
  isRetracted: boolean;
};

const TIMEOUT = 12000;

async function fetchJson(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': 'IdeaBridgeMate/1.0 (research-discovery)' }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function fetchText(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': 'IdeaBridgeMate/1.0 (research-discovery)' }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function clean(s: unknown, max=4000){ return String(s ?? '').replace(/\s+/g,' ').trim().slice(0,max); }
function arr(a: unknown){ return Array.isArray(a) ? a : []; }

export async function fetchArxivPapers(query='cat:cs.AI OR cat:cs.LG OR cat:cs.SE', max=12): Promise<ResearchPaper[]> {
  const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&start=0&max_results=${max}&sortBy=submittedDate&sortOrder=descending`;
  const xml = await fetchText(url);
  const entries = xml.split('<entry>').slice(1).map(x=>x.split('</entry>')[0]);
  return entries.map(e=>{
    const get=(tag:string)=>clean((e.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`,'i'))||[])[1]||'').replace(/<!\[CDATA\[|\]\]>/g,'');
    const id = get('id');
    const title = get('title');
    const abstract = get('summary');
    const publishedAt = get('published').slice(0,10);
    const authors = [...e.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)].map(m=>clean(m[1],120)).filter(Boolean);
    const doi = get('arxiv:doi') || (e.match(/<link[^>]+title="doi"[^>]+href="([^"]+)"/i)||[])[1] || '';
    const link = (e.match(/<link[^>]+rel="alternate"[^>]+href="([^"]+)"/i)||[])[1] || id;
    const pdf = (e.match(/<link[^>]+title="pdf"[^>]+href="([^"]+)"/i)||[])[1] || (id ? id.replace('/abs/','/pdf/') + '.pdf' : '');
    const cat = (e.match(/<category[^>]+term="([^"]+)"/i)||[])[1] || 'arXiv';
    return { source:'arXiv', externalId: id || crypto.randomUUID(), title, authors, publishedAt, abstract, category: cat, doi: clean(doi,200), url: link, pdfUrl: pdf, isRetracted:false };
  }).filter(p=>p.title && p.url);
}

export async function fetchCrossrefPapers(query='artificial intelligence education software', rows=10): Promise<ResearchPaper[]> {
  const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&sort=published&order=desc&rows=${rows}`;
  const json:any = await fetchJson(url);
  const items = arr(json?.message?.items);
  return items.map((it:any)=>{
    const title = clean(arr(it.title)[0], 500);
    const authors = arr(it.author).map((a:any)=>clean([a.given,a.family].filter(Boolean).join(' '),120)).filter(Boolean);
    const dateParts = it.published?.['date-parts']?.[0] || it.created?.['date-parts']?.[0] || [];
    const publishedAt = dateParts.length ? [dateParts[0], String(dateParts[1]||1).padStart(2,'0'), String(dateParts[2]||1).padStart(2,'0')].join('-') : '';
    const abstract = clean(String(it.abstract||'').replace(/<[^>]+>/g,''), 4000);
    const doi = clean(it.DOI,200);
    const url = clean(it.URL || (doi ? `https://doi.org/${doi}` : ''), 500);
    const pdf = clean(arr(it.link).find((l:any)=>String(l?.content_type||'').includes('pdf'))?.URL || '', 500);
    const category = clean(arr(it.subject)[0] || it.type || 'Crossref', 120);
    const isRetracted = /retract/i.test(clean(it['update-to']?.[0]?.type || it.type || ''));
    return { source:'Crossref', externalId: doi || url || crypto.randomUUID(), title, authors, publishedAt, abstract, category, doi, url, pdfUrl:pdf, isRetracted };
  }).filter(p=>p.title && p.url);
}

export async function fetchSemanticScholarPapers(query='student project artificial intelligence', limit=10): Promise<ResearchPaper[]> {
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=${limit}&sort=publicationDate:desc&fields=title,authors,publicationDate,abstract,externalIds,url,openAccessPdf,publicationTypes,journal`;
  const json:any = await fetchJson(url);
  return arr(json?.data).map((it:any)=>{
    const doi = clean(it?.externalIds?.DOI || '',200);
    return {
      source:'Semantic Scholar',
      externalId: clean(it?.paperId || doi || it?.url || crypto.randomUUID(),200),
      title: clean(it?.title,500),
      authors: arr(it?.authors).map((a:any)=>clean(a?.name,120)).filter(Boolean),
      publishedAt: clean(it?.publicationDate || '',20),
      abstract: clean(it?.abstract || '',4000),
      category: clean(arr(it?.publicationTypes)[0] || it?.journal?.name || 'Research',120),
      doi,
      url: clean(it?.url || (doi?`https://doi.org/${doi}`:''),500),
      pdfUrl: clean(it?.openAccessPdf?.url || '',500),
      isRetracted: false,
    };
  }).filter(p=>p.title && p.url);
}

export async function fetchPubmedPapers(term='student mental health digital education', retmax=10): Promise<ResearchPaper[]> {
  const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=pub+date&retmax=${retmax}&term=${encodeURIComponent(term)}`;
  const search:any = await fetchJson(searchUrl);
  const ids = arr(search?.esearchresult?.idlist).map(String).slice(0,retmax);
  if (!ids.length) return [];
  const sumUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`;
  const sum:any = await fetchJson(sumUrl);
  return ids.map((id:string)=>{
    const it = sum?.result?.[id]; if(!it) return null;
    const doi = clean(arr(it.articleids).find((a:any)=>a.idtype==='doi')?.value || '',200);
    return {
      source:'PubMed',
      externalId: id,
      title: clean(it.title,500),
      authors: arr(it.authors).map((a:any)=>clean(a?.name,120)).filter(Boolean),
      publishedAt: clean(it.pubdate || '',20),
      abstract: '',
      category: clean(arr(it.pubtype)[0] || 'PubMed',120),
      doi,
      url: doi ? `https://doi.org/${doi}` : `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      pdfUrl: '',
      isRetracted: /retract/i.test(clean(arr(it.pubtype).join(' '))),
    } as ResearchPaper;
  }).filter(Boolean) as ResearchPaper[];
}

export async function fetchAllResearchPapers(): Promise<ResearchPaper[]> {
  const results = await Promise.allSettled([
    fetchArxivPapers(),
    fetchCrossrefPapers(),
    fetchSemanticScholarPapers(),
    fetchPubmedPapers(),
  ]);
  const papers = results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
  const seen = new Set<string>();
  const out: ResearchPaper[] = [];
  for (const p of papers) {
    const key = (p.doi || p.externalId || p.url).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  out.sort((a,b)=> String(b.publishedAt).localeCompare(String(a.publishedAt)));
  return out.slice(0,60);
}
