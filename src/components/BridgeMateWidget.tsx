import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileCode,
  FileText,
  Languages,
  Linkedin,
  ListTodo,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import type { AiAgentSettings, WebService } from '../types/platform';
import { isValidEmail, sanitizeLinkedInProfileUrl } from '../lib/validation';
import { useLinkedInAuth } from '../lib/linkedinAuth';
import { useLanguage } from '../lib/i18n';

interface BridgeMateWidgetProps {
  settings: AiAgentSettings;
  services: WebService[];
  isOpen: boolean;
  mode: 'chat' | 'website';
  onOpenChange: (open: boolean) => void;
  onModeChange: (mode: 'chat' | 'website') => void;
  onNavigate: (path: string) => void;
}

type ActiveEngine = 'chat' | 'voice' | 'tasks' | 'research' | 'papers' | 'order';

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  timestamp: string;
  provider?: string;
}

interface AcademicPaper {
  id: string;
  title: string;
  authors: string[];
  year: string;
  abstract: string;
  journalOrCategory: string;
  doi?: string;
  sourceLink: string;
  pdfUrl?: string;
}

interface TaskItem {
  id: string;
  title: string;
  description: string;
  priority: 'High' | 'Medium' | 'Low';
  category: string;
  status: 'To Do' | 'In Progress' | 'Completed';
  createdAt: string;
}

interface WebsiteIntakeData {
  name: string;
  email: string;
  linkedinProfileUrl: string;
  phone: string;
  educationBackground: string;
  websiteCategory: string;
  projectDescription: string;
  requiredPages: string;
  requiredFeatures: string;
  referenceWebsites: string;
  preferredDeliveryDate: string;
}

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  0?: { transcript: string };
  length: number;
}

interface SpeechRecognitionResultEvent {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionErrorEvent {
  error?: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

const getRecognitionErrorMessage = (code?: string): string => {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was blocked. Click the lock/microphone icon in the browser address bar, allow microphone access for this site, then try again.';
    case 'no-speech':
      return '';
    case 'audio-capture':
      return 'No microphone was detected. Please connect a microphone and check your system permissions.';
    case 'network':
      return 'Speech recognition needs an internet connection. Check your connection and try again.';
    case 'language-not-supported':
      return 'The selected language is not supported by speech recognition in this browser. Try switching the language (EN / தமிழ்) or use Chrome/Edge.';
    default:
      return 'Voice recognition is unavailable right now. Please try again, or use the Chat & Code tab to type your question.';
  }
};

const getSpeechRecognitionConstructor = (): (new () => SpeechRecognitionInstance) | null => {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

const INLINE_MARKDOWN_REGEX =
  /(\*\*\*[^*\n]+\*\*\*|\*\*\*[^*\n]+\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;

const renderInlineMarkdown = (text: string, keyPrefix: string): React.ReactNode[] => {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let tokenIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_MARKDOWN_REGEX.lastIndex = 0;

  while ((match = INLINE_MARKDOWN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-i${tokenIndex++}`;

    if (token.startsWith('***') && token.endsWith('***') && token.length > 6) {
      nodes.push(
        <strong key={key} className="font-semibold italic text-[#0F172A]">
          {token.slice(3, -3)}
        </strong>,
      );
    } else if (token.startsWith('***') && token.endsWith('**') && token.length > 5) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#0F172A]">
          {token.slice(3, -2)}
        </strong>,
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**') && token.length > 4) ||
      (token.startsWith('__') && token.endsWith('__') && token.length > 4)
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#0F172A]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code key={key} className="px-1 py-0.5 rounded bg-[#EEF3F8] font-mono text-[0.85em] text-[#0F766E]">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#0F766E] underline font-medium break-words"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if (
      (token.startsWith('*') && token.endsWith('*') && token.length > 2) ||
      (token.startsWith('_') && token.endsWith('_') && token.length > 2)
    ) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(token);
    }
    lastIndex = INLINE_MARKDOWN_REGEX.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
};

const isTableSeparatorLine = (line: string): boolean =>
  /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);

const splitTableRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const renderMarkdownText = (text: string, keyPrefix: string): React.ReactNode => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockIndex = 0;
  const nextKey = (label: string) => `${keyPrefix}-${label}-${blockIndex++}`;

  const isBlockStart = (line: string, index: number): boolean => {
    if (!line.trim()) return true;
    if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
    if (/^\s*[-*+]\s+/.test(line)) return true;
    if (/^\s*\d+[.)]\s+/.test(line)) return true;
    if (/^\s*>\s?/.test(line)) return true;
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
    if (line.includes('|') && index + 1 < lines.length && isTableSeparatorLine(lines[index + 1])) {
      return true;
    }
    return false;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={nextKey('table')} className="overflow-x-auto my-1">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr>
                {headers.map((header, hi) => (
                  <th
                    key={hi}
                    className="border border-[#DCE3EE] bg-[#EEF3F8] px-2 py-1.5 text-left font-semibold text-[#0F172A]"
                  >
                    {renderInlineMarkdown(header, `${keyPrefix}-th-${i}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td
                      key={ci}
                      className="border border-[#DCE3EE] px-2 py-1.5 align-top text-[#334155]"
                    >
                      {renderInlineMarkdown(row[ci] || '', `${keyPrefix}-td-${i}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Heading
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      blocks.push(
        <p
          key={nextKey('heading')}
          className={`font-semibold text-[#0F172A] mt-1 ${
            level <= 2 ? 'text-sm sm:text-base' : 'text-xs sm:text-sm'
          }`}
        >
          {renderInlineMarkdown(heading[2].trim().replace(/\s+#+\s*$/, ''), `${keyPrefix}-h-${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={nextKey('hr')} className="border-[#DCE3EE] my-1.5" />);
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={nextKey('quote')}
          className="border-l-2 border-[#0F766E]/50 pl-2.5 italic text-[#475569]"
        >
          {renderInlineMarkdown(quoteLines.join('\n'), `${keyPrefix}-q-${i}`)}
        </blockquote>,
      );
      continue;
    }

    // Bullet list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={nextKey('ul')} className="list-disc pl-5 space-y-1">
          {items.map((item, idx) => (
            <li key={idx} className="text-[#334155]">
              {renderInlineMarkdown(item, `${keyPrefix}-ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={nextKey('ol')} className="list-decimal pl-5 space-y-1">
          {items.map((item, idx) => (
            <li key={idx} className="text-[#334155]">
              {renderInlineMarkdown(item, `${keyPrefix}-ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph: collect consecutive plain lines
    const paragraphLines: string[] = [];
    while (i < lines.length && !isBlockStart(lines[i], i)) {
      paragraphLines.push(lines[i]);
      i += 1;
    }
    if (paragraphLines.length === 0) {
      // Fallback to guarantee progress for any unhandled line.
      paragraphLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={nextKey('p')} className="whitespace-pre-line text-[#334155]">
        {renderInlineMarkdown(paragraphLines.join('\n'), `${keyPrefix}-p-${i}`)}
      </p>,
    );
  }

  return <div className="space-y-2">{blocks}</div>;
};

const toPlainText = (text: string): string =>
  text
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const BridgeMateMascotIcon: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="4" y="8" width="40" height="32" rx="14" fill="#0B1320" stroke="#2DD4BF" strokeWidth="2.5" />
    <path d="M12 31C15.5 23 19.5 19.5 24 19.5C28.5 19.5 32.5 23 36 31" stroke="#2DD4BF" strokeWidth="2.5" strokeLinecap="round" />
    <circle cx="17.5" cy="18" r="2.6" fill="#F7F9FC" />
    <circle cx="30.5" cy="18" r="2.6" fill="#F7F9FC" />
    <circle cx="17.5" cy="18" r="1.1" fill="#0F766E" />
    <circle cx="30.5" cy="18" r="1.1" fill="#0F766E" />
    <circle cx="24" cy="6" r="2.8" fill="#2DD4BF" />
    <path d="M24 8.5V10.5" stroke="#2DD4BF" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const INTAKE_QUESTIONS: Array<{
  key: keyof WebsiteIntakeData;
  prompt: string;
  hint: string;
  type: 'text' | 'email' | 'url' | 'textarea' | 'select' | 'date';
  required?: boolean;
  placeholder?: string;
}> = [
  { key: 'name', prompt: 'First, what is your full name?', hint: 'Question 1 of 11 · Full Name', type: 'text', required: true, placeholder: 'e.g. Ananya Krishnan' },
  { key: 'email', prompt: 'What email address should we use for order updates?', hint: 'Question 2 of 11 · Email Address', type: 'email', required: true, placeholder: 'you@example.com' },
  { key: 'linkedinProfileUrl', prompt: 'Paste your LinkedIn Profile URL (Mandatory for every project order).', hint: 'Question 3 of 11 · LinkedIn Profile URL', type: 'url', required: true, placeholder: 'https://www.linkedin.com/in/your-username' },
  { key: 'phone', prompt: 'Optional: Would you like to share a phone number? (Skip if using LinkedIn only)', hint: 'Question 4 of 11 · Phone Number (Optional)', type: 'text', placeholder: 'Optional — leave blank if preferred' },
  { key: 'educationBackground', prompt: 'What is your education or professional background?', hint: 'Question 5 of 11 · Background', type: 'text', required: true, placeholder: 'e.g. B.Tech Student / Independent Founder / Consultant' },
  { key: 'websiteCategory', prompt: 'Which IDEA BRIDGE service do you want to order?', hint: 'Question 6 of 11 · Service Category', type: 'select', required: true },
  { key: 'projectDescription', prompt: 'Please describe your project idea, goals, and key requirements.', hint: 'Question 7 of 11 · Project Description', type: 'textarea', required: true, placeholder: 'Describe what you want built and who will use it...' },
  { key: 'requiredPages', prompt: 'Which pages or document/slide sections should be included?', hint: 'Question 8 of 11 · Required Pages / Sections', type: 'text', placeholder: 'e.g. Home, About, Services, Contact (or 10–14 slides)' },
  { key: 'requiredFeatures', prompt: 'What specific features or additions do you need?', hint: 'Question 9 of 11 · Additional Requirements & Features', type: 'textarea', placeholder: 'e.g. Inquiry form, project gallery, downloadable resume' },
  { key: 'referenceWebsites', prompt: 'Do you have any reference websites or links? (Optional)', hint: 'Question 10 of 11 · Reference Website', type: 'text', placeholder: 'Paste a URL or describe a style, or leave blank' },
  { key: 'preferredDeliveryDate', prompt: 'When is your preferred delivery date? (Optional)', hint: 'Question 11 of 11 · Preferred Delivery Date', type: 'date' },
];

export const BridgeMateWidget: React.FC<BridgeMateWidgetProps> = ({
  settings,
  services,
  isOpen,
  mode,
  onOpenChange,
  onModeChange,
  onNavigate,
}) => {
  const { user: linkedinUser, connected: linkedinConnected, oauthConfigured, startLinkedInAuth } = useLinkedInAuth();
  const { lang, t } = useLanguage();
  const assistantName = settings.assistantName || 'BridgeMate';

  // Engine tab selection
  const [engine, setEngine] = useState<ActiveEngine>(mode === 'website' ? 'order' : 'chat');
  const [isExpanded, setIsExpanded] = useState(false);
  const [chatLang, setChatLang] = useState<'en' | 'ta'>(lang === 'ta' ? 'ta' : 'en');
  const [voiceSpeak, setVoiceSpeak] = useState(Boolean(settings.voiceEnabledByDefault));
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [voiceInterim, setVoiceInterim] = useState('');
  const voiceActiveRef = useRef(false);
  const voiceSpeakRef = useRef(Boolean(settings.voiceEnabledByDefault));
  const speechTokenRef = useRef(0);
  const startVoiceListeningRef = useRef<() => void>(() => {});
  const sendVoiceMessageRef = useRef<(text: string) => void>(() => {});

  // Chat conversation state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: settings.welcomeMessage || 'Hi! I am BridgeMate, your Intelligent Project & Research Assistant for IDEA BRIDGE. How can I help you build, research, or automate your project today?',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Research Engine state
  const [researchTopic, setResearchTopic] = useState('');
  const [researchTech, setResearchTech] = useState('');
  const [researchReport, setResearchReport] = useState<string | null>(null);
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchError, setResearchError] = useState('');

  // Research Papers state (arXiv API)
  const [paperQuery, setPaperQuery] = useState('');
  const [papers, setPapers] = useState<AcademicPaper[]>([]);
  const [papersLoading, setPapersLoading] = useState(false);
  const [papersError, setPapersError] = useState('');

  // Task Automation Engine state
  const [tasks, setTasks] = useState<TaskItem[]>([
    {
      id: 't-1',
      title: 'Review Project Requirements',
      description: 'Define core deliverables and required pages with stakeholders.',
      priority: 'High',
      category: 'Planning',
      status: 'In Progress',
      createdAt: 'Today',
    },
    {
      id: 't-2',
      title: 'Setup Architecture & Database',
      description: 'Configure schema tables, relations, and server validation.',
      priority: 'High',
      category: 'Database',
      status: 'To Do',
      createdAt: 'Today',
    },
    {
      id: 't-3',
      title: 'Frontend Component Wireframe',
      description: 'Implement responsive layout, color tokens, and navigation.',
      priority: 'Medium',
      category: 'Frontend',
      status: 'To Do',
      createdAt: 'Today',
    },
  ]);
  const [taskPrompt, setTaskPrompt] = useState('');
  const [taskGenerating, setTaskGenerating] = useState(false);
  const [taskFilter, setTaskFilter] = useState<'all' | 'To Do' | 'In Progress' | 'Completed'>('all');

  // Intake Service order state (Module 4 preservation)
  const defaultService = services[0]?.title || 'Website Development';
  const [stepIdx, setStepIdx] = useState(0);
  const [intake, setIntake] = useState<WebsiteIntakeData>({
    name: '',
    email: '',
    linkedinProfileUrl: '',
    phone: '',
    educationBackground: '',
    websiteCategory: defaultService,
    projectDescription: '',
    requiredPages: '',
    requiredFeatures: '',
    referenceWebsites: '',
    preferredDeliveryDate: '',
  });
  const [intakeError, setIntakeError] = useState('');
  const [editingField, setEditingField] = useState<keyof WebsiteIntakeData | null>(null);
  const [generatedSummary, setGeneratedSummary] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [quotePreview, setQuotePreview] = useState<{
    orderNumberForCustomer: number;
    isFreeOrder: boolean;
    calculatedPriceInr: number;
    matchedIdentityReason?: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState<{
    inquiryCode: string;
    emailDeliveryStatus: string;
    calculatedPriceInr?: number;
    orderNumberForCustomer?: number;
  } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    if (mode === 'website') setEngine('order');
  }, [mode]);

  useEffect(() => {
    if (services.length > 0 && !services.some((s) => s.title === intake.websiteCategory)) {
      setIntake((prev) => ({ ...prev, websiteCategory: services[0].title }));
    }
  }, [services, intake.websiteCategory]);

  useEffect(() => {
    if (linkedinConnected && linkedinUser) {
      setIntake((prev) => ({
        ...prev,
        name: prev.name || linkedinUser.fullName || '',
        email: prev.email || linkedinUser.email || '',
        linkedinProfileUrl: prev.linkedinProfileUrl || linkedinUser.linkedinProfileUrl || '',
        phone: prev.phone || linkedinUser.phone || '',
      }));
    }
  }, [linkedinConnected, linkedinUser]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen, engine]);

  // Voice SpeechSynthesis
  const speakText = (text: string, onDone?: () => void) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onDone?.();
      return;
    }
    if (!voiceSpeakRef.current) {
      onDone?.();
      return;
    }
    try {
      const token = ++speechTokenRef.current;
      window.speechSynthesis.cancel();
      // Clean markdown tags for natural speech
      const cleaned = text
        .replace(/```[\s\S]*?```/g, 'Code block omitted from speech.')
        .replace(/[#*_`>]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) {
        onDone?.();
        return;
      }
      const utter = new SpeechSynthesisUtterance(cleaned.slice(0, 700));
      const targetLang = chatLang === 'ta' ? 'ta-IN' : 'en-US';
      utter.lang = targetLang;
      utter.rate = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const exactVoice = voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase());
      const fallbackVoice = voices.find((v) =>
        v.lang.toLowerCase().startsWith(chatLang === 'ta' ? 'ta' : 'en'),
      );
      if (exactVoice || fallbackVoice) {
        utter.voice = exactVoice || fallbackVoice || null;
      }
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (speechTokenRef.current !== token) return;
        setIsSpeaking(false);
        onDone?.();
      };
      utter.onstart = () => {
        if (speechTokenRef.current === token) setIsSpeaking(true);
      };
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    } catch {
      setIsSpeaking(false);
      onDone?.();
    }
  };

  const stopSpeaking = () => {
    speechTokenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  // Voice Input SpeechRecognition (single utterance for the Chat & Code mic button)
  const toggleVoiceInput = (onTranscript: (text: string) => void) => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const Rec = getSpeechRecognitionConstructor();
    if (!Rec) {
      setChatError('Voice input is not supported in this browser. Please type your query or use Google Chrome / Microsoft Edge.');
      return;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore stale recognition instance
    }
    setChatError('');
    const rec = new Rec();
    rec.lang = chatLang === 'ta' ? 'ta-IN' : 'en-US';
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript || '';
      if (transcript) onTranscript(transcript);
    };
    rec.onerror = (e) => {
      setListening(false);
      const msg = getRecognitionErrorMessage(e?.error);
      if (msg) setChatError(msg);
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setChatError('Could not start the microphone. Please check microphone permissions and try again.');
    }
  };

  const endVoiceConversation = () => {
    voiceActiveRef.current = false;
    setVoiceActive(false);
    setVoiceInterim('');
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    stopSpeaking();
  };

  const startVoiceListening = () => {
    if (!voiceActiveRef.current) return;
    const Rec = getSpeechRecognitionConstructor();
    if (!Rec) {
      setVoiceError('Voice conversation is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Safari — or type in the Chat & Code tab.');
      voiceActiveRef.current = false;
      setVoiceActive(false);
      return;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore stale recognition instance
    }
    setVoiceError('');
    setVoiceInterim('');
    const rec = new Rec();
    rec.lang = chatLang === 'ta' ? 'ta-IN' : 'en-US';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalTranscript = '';
    let handledError = false;
    let sent = false;

    rec.onresult = (e) => {
      let interim = '';
      let finalText = '';
      for (let i = 0; i < e.results.length; i += 1) {
        const result = e.results[i];
        const transcript = result?.[0]?.transcript || '';
        if (result?.isFinal) finalText += `${transcript} `;
        else interim += transcript;
      }
      if (finalText.trim()) finalTranscript = finalText.trim();
      setVoiceInterim(interim.trim());
    };

    rec.onerror = (e) => {
      const code = e?.error || 'unknown';
      if (code === 'aborted') {
        setListening(false);
        return;
      }
      handledError = true;
      setListening(false);
      if (code === 'no-speech') {
        setVoiceInterim('');
        if (voiceActiveRef.current) {
          setTimeout(() => {
            if (voiceActiveRef.current) startVoiceListeningRef.current();
          }, 350);
        }
        return;
      }
      setVoiceError(getRecognitionErrorMessage(code));
      setVoiceInterim('');
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
        voiceActiveRef.current = false;
        setVoiceActive(false);
        stopSpeaking();
      } else if (voiceActiveRef.current) {
        // Keep the session alive so the user can retry with the main button.
        setTimeout(() => {
          if (voiceActiveRef.current) startVoiceListeningRef.current();
        }, 800);
      }
    };

    rec.onend = () => {
      setListening(false);
      setVoiceInterim('');
      if (handledError || !voiceActiveRef.current) return;
      const text = finalTranscript.trim();
      if (text && !sent) {
        sent = true;
        sendVoiceMessageRef.current(text);
      } else if (!text && !sent) {
        // Recognition ended without speech; keep the conversation loop alive.
        setTimeout(() => {
          if (voiceActiveRef.current) startVoiceListeningRef.current();
        }, 300);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setVoiceError('Could not start the microphone. Please check microphone permissions and try again.');
    }
  };

  const startVoiceConversation = () => {
    setChatError('');
    setVoiceError('');
    setVoiceInterim('');
    if (!getSpeechRecognitionConstructor()) {
      setVoiceError('Voice conversation is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Safari — or type in the Chat & Code tab.');
      return;
    }
    voiceSpeakRef.current = true;
    setVoiceSpeak(true);
    // Unlock speech synthesis on the user gesture (required on iOS Safari).
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.getVoices();
        const unlock = new SpeechSynthesisUtterance(' ');
        unlock.volume = 0;
        window.speechSynthesis.speak(unlock);
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    voiceActiveRef.current = true;
    setVoiceActive(true);
    startVoiceListeningRef.current();
  };

  const interruptSpeech = () => {
    stopSpeaking();
    if (voiceActiveRef.current) {
      startVoiceListeningRef.current();
    }
  };

  startVoiceListeningRef.current = startVoiceListening;

  useEffect(() => {
    voiceSpeakRef.current = voiceSpeak;
  }, [voiceSpeak]);

  useEffect(() => {
    if (isOpen) return;
    voiceActiveRef.current = false;
    setVoiceActive(false);
    setVoiceInterim('');
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    speechTokenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      voiceActiveRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    };
  }, []);

  // Chat message submit
  const sendChatMessage = async (customText?: string, options?: { fromVoice?: boolean }) => {
    const fromVoice = Boolean(options?.fromVoice);
    const textToSend = (customText ?? chatInput).trim();
    if (!textToSend || chatBusy) return;

    setChatError('');
    if (fromVoice) {
      setVoiceError('');
      setVoiceInterim('');
      setListening(false);
    } else {
      setChatInput('');
    }
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setChatBusy(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: textToSend,
          language: chatLang,
          mode: 'chat',
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'BridgeMate AI service unavailable.');

      const replyText = data.reply || 'How can I assist your project further?';
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        provider: data.provider,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      speakText(replyText, () => {
        if (fromVoice && voiceActiveRef.current && voiceSpeakRef.current) {
          startVoiceListeningRef.current();
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to connect to BridgeMate.';
      setChatError(message);
      if (fromVoice) {
        setVoiceError(message);
        voiceActiveRef.current = false;
        setVoiceActive(false);
      }
    } finally {
      setChatBusy(false);
    }
  };

  sendVoiceMessageRef.current = (text: string) => {
    void sendChatMessage(text, { fromVoice: true });
  };

  // Research Report Generator
  const handleGenerateResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchTopic.trim() || researchBusy) return;

    setResearchBusy(true);
    setResearchError('');
    try {
      const res = await fetch('/api/ai/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea: researchTopic.trim(),
          techStack: researchTech.trim(),
          language: chatLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate research report.');
      setResearchReport(data.report || 'No report generated.');
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Unable to analyze research concept.');
    } finally {
      setResearchBusy(false);
    }
  };

  // Search Real Academic Papers from arXiv
  const handleSearchPapers = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!paperQuery.trim() || papersLoading) return;

    setPapersLoading(true);
    setPapersError('');
    try {
      const res = await fetch(`/api/ai/papers?q=${encodeURIComponent(paperQuery.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to search academic papers.');
      setPapers(data.papers || []);
      if (!data.papers || data.papers.length === 0) {
        setPapersError('No direct academic papers found for this exact term. Try broad keywords like "computer vision", "machine learning", "cloud microservices", or "cryptography".');
      }
    } catch (err) {
      setPapersError(err instanceof Error ? err.message : 'Unable to fetch research papers.');
    } finally {
      setPapersLoading(false);
    }
  };

  // AI Task Generator
  const handleGenerateTasks = async () => {
    if (!taskPrompt.trim() || taskGenerating) return;
    setTaskGenerating(true);
    try {
      const res = await fetch('/api/ai/tasks/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: taskPrompt.trim() }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.tasks)) {
        const newTasks: TaskItem[] = data.tasks.map((t: Record<string, string>, idx: number) => ({
          id: `t-${Date.now()}-${idx}`,
          title: String(t.title || 'Task'),
          description: String(t.description || ''),
          priority: (t.priority === 'High' || t.priority === 'Medium' || t.priority === 'Low' ? t.priority : 'Medium') as 'High' | 'Medium' | 'Low',
          category: String(t.category || 'General'),
          status: 'To Do',
          createdAt: 'Just now',
        }));
        setTasks((prev) => [...newTasks, ...prev]);
        setTaskPrompt('');
      }
    } catch {
      // ignore
    } finally {
      setTaskGenerating(false);
    }
  };

  // Helper to render formatted code blocks with copy button
  const renderMessageContent = (text: string, msgId: string) => {
    const parts = text.split(/(```[\s\S]*?```)/g);
    return (
      <div className="space-y-2.5 text-xs sm:text-sm leading-relaxed">
        {parts.map((part, idx) => {
          if (part.startsWith('```') && part.endsWith('```')) {
            const inner = part.slice(3, -3);
            const firstLineBreak = inner.indexOf('\n');
            const langName = firstLineBreak >= 0 ? inner.slice(0, firstLineBreak).trim() || 'code' : 'code';
            const codeBody = firstLineBreak >= 0 ? inner.slice(firstLineBreak + 1) : inner;
            const blockId = `${msgId}-${idx}`;
            const isCopied = copiedCodeId === blockId;

            return (
              <div key={idx} className="rounded-xl overflow-hidden border border-[#1E293B] bg-[#070D18] my-2">
                <div className="flex items-center justify-between px-3.5 py-1.5 bg-[#0B1320] border-b border-[#1E293B] text-[11px] font-mono text-[#94A3B8]">
                  <span className="flex items-center gap-1.5 text-[#2DD4BF]">
                    <FileCode className="w-3.5 h-3.5" />
                    {langName}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(codeBody);
                      setCopiedCodeId(blockId);
                      setTimeout(() => setCopiedCodeId(null), 2000);
                    }}
                    className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-white transition-colors cursor-pointer"
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5 text-[#2DD4BF]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isCopied ? 'Copied' : 'Copy Code'}</span>
                  </button>
                </div>
                <pre className="p-3.5 overflow-x-auto text-[12px] font-mono text-[#F1F5F9] leading-normal selection:bg-[#0F766E]">
                  <code>{codeBody}</code>
                </pre>
              </div>
            );
          }

          // Rich Markdown formatting: bold, italics, inline code, lists, tables, headings, links
          return (
            <React.Fragment key={idx}>
              {renderMarkdownText(part, `${msgId}-${idx}`)}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  if (!settings.enabled && !isOpen) {
    return null;
  }

  const currentQuestion = INTAKE_QUESTIONS[stepIdx];
  const totalQ = INTAKE_QUESTIONS.length;

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end gap-3">
      <AnimatePresence>
        {isOpen && (
          <motion.section
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            aria-label={`${assistantName} Assistant`}
            className={`flex flex-col bg-[#F7F9FC] border border-[#DCE3EE] rounded-2xl shadow-2xl overflow-hidden transition-all duration-300 ${
              isExpanded
                ? 'w-[calc(100vw-2rem)] sm:w-[940px] h-[86vh] max-h-[86vh]'
                : 'w-[calc(100vw-2rem)] sm:w-[490px] h-[640px] max-h-[84vh]'
            }`}
          >
            {/* Header */}
            <div className="bg-[#0B1320] text-white px-4 py-3 flex items-center justify-between gap-3 border-b border-[#1E293B] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative shrink-0">
                  <BridgeMateMascotIcon className="w-8 h-8" />
                  <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0B1320] ${isSpeaking ? 'bg-[#2DD4BF] animate-ping' : 'bg-[#2DD4BF]'}`} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-sm font-semibold text-white truncate">
                      {assistantName}
                    </p>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#121E30] text-[#2DD4BF] border border-[#2DD4BF]/30 font-bold">
                      AI Studio Pro
                    </span>
                  </div>
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    {isSpeaking ? 'Speaking reply...' : listening ? 'Listening to voice...' : 'Your Intelligent Project & Research Assistant'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Language Toggle */}
                <button
                  type="button"
                  onClick={() => setChatLang((l) => (l === 'en' ? 'ta' : 'en'))}
                  title="Switch Language: English / Tamil"
                  className="px-2 py-1 rounded-lg text-xs font-semibold bg-[#121E30] text-[#CBD5E1] hover:text-white border border-[#1E293B] transition-colors cursor-pointer"
                >
                  {chatLang === 'en' ? 'EN' : 'தமிழ்'}
                </button>

                {/* Voice Read Aloud Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeaking) stopSpeaking();
                    setVoiceSpeak((v) => !v);
                  }}
                  title={voiceSpeak ? 'Voice TTS Enabled (Click to Mute)' : 'Enable Voice TTS'}
                  aria-label="Voice TTS Toggle"
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                    voiceSpeak ? 'bg-[#0F766E]/40 text-[#2DD4BF] border-[#2DD4BF]/40' : 'text-[#94A3B8] border-transparent hover:bg-[#1E293B]'
                  }`}
                >
                  {voiceSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>

                {/* Expand / Minimize Toggle */}
                <button
                  type="button"
                  onClick={() => setIsExpanded((e) => !e)}
                  title={isExpanded ? 'Normal Mode' : 'Expanded Studio View'}
                  aria-label="Expand Widget"
                  className="hidden sm:inline-flex p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
                >
                  {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={() => {
                    stopSpeaking();
                    onOpenChange(false);
                  }}
                  aria-label="Close BridgeMate"
                  className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modular Navigation Bar */}
            <div className="bg-[#0E1726] border-b border-[#1E293B] px-3 py-1.5 flex items-center gap-1 overflow-x-auto text-xs shrink-0 scrollbar-none">
              {[
                { id: 'chat' as const, label: 'Chat & Code', icon: MessageSquare },
                { id: 'voice' as const, label: 'Voice AI', icon: Mic },
                { id: 'tasks' as const, label: 'Task Automation', icon: ListTodo },
                { id: 'research' as const, label: 'Project Research', icon: Sparkles },
                { id: 'papers' as const, label: 'Academic Papers', icon: BookOpen },
                { id: 'order' as const, label: 'Order ₹0 Service', icon: Bot },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = engine === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setEngine(tab.id);
                      if (tab.id === 'order') onModeChange('website');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'text-[#94A3B8] hover:text-white hover:bg-[#1E293B]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Main Interactive Body */}
            <div className="flex-1 overflow-hidden flex flex-col bg-[#F7F9FC]">
              {/* ================= MODE 1: CHAT & CODE ASSISTANT ================= */}
              {engine === 'chat' && (
                <div className="flex-1 flex flex-col h-full overflow-hidden">
                  {/* Messages Feed */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                    {messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-4 py-3 shadow-xs ${
                            m.role === 'user'
                              ? 'bg-[#0F766E] text-white rounded-br-xs'
                              : 'bg-white border border-[#DCE3EE] text-[#0F172A] rounded-bl-xs'
                          }`}
                        >
                          {renderMessageContent(m.text, m.id)}
                        </div>
                        <span className="text-[10px] text-[#64748B] mt-1 px-1">
                          {m.timestamp} {m.provider ? `· ${m.provider}` : ''}
                        </span>
                      </div>
                    ))}
                    {chatBusy && (
                      <div className="flex items-center gap-2 text-xs text-[#0F766E] bg-white border border-[#DCE3EE] rounded-xl px-3.5 py-2.5 max-w-[220px]">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                        <span>BridgeMate is thinking...</span>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Quick Shortcut Chips */}
                  <div className="px-4 py-1.5 flex gap-1.5 overflow-x-auto text-[11px] bg-[#EEF3F8]/60 border-t border-[#DCE3EE] shrink-0">
                    {[
                      'Explain React Server Components',
                      'Generate Tailwind Navigation Bar',
                      'How to structure Student Project Architecture',
                      'Debug JavaScript Promise Error',
                    ].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => sendChatMessage(chip)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[#334155] whitespace-nowrap hover:bg-[#DCE3EE] transition-colors cursor-pointer"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  {/* Input bar */}
                  <div className="p-3 bg-white border-t border-[#DCE3EE] shrink-0 space-y-2">
                    {chatError && (
                      <p className="text-xs text-red-600 px-1">{chatError}</p>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendChatMessage();
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={chatLang === 'ta' ? 'கேள்வி அல்லது குறியீட்டை கேட்கவும்...' : 'Ask technical question, generate code, or debug...'}
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-xs sm:text-sm bg-[#F7F9FC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      />
                      <button
                        type="button"
                        onClick={() => toggleVoiceInput((text) => setChatInput((prev) => (prev ? `${prev} ${text}` : text)))}
                        className={`p-2.5 rounded-xl border transition-colors cursor-pointer ${
                          listening ? 'bg-red-500 text-white border-red-500 animate-pulse' : 'bg-[#EEF3F8] text-[#334155] border-[#CBD5E1] hover:bg-[#DCE3EE]'
                        }`}
                        title="Voice Input"
                      >
                        {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      </button>
                      <button
                        type="submit"
                        disabled={!chatInput.trim() || chatBusy}
                        className="px-4 py-2.5 rounded-xl bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-50 transition-colors flex items-center justify-center cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* ================= MODE 2: REAL-TIME VOICE ASSISTANT ================= */}
              {engine === 'voice' && (
                <div className="flex-1 p-4 sm:p-5 flex flex-col overflow-y-auto space-y-4">
                  <div className="flex flex-col items-center text-center space-y-3">
                    <button
                      type="button"
                      onClick={() => (voiceActive ? endVoiceConversation() : startVoiceConversation())}
                      className="relative w-24 h-24 rounded-full bg-[#0B1320] border-4 border-[#2DD4BF]/40 flex items-center justify-center shadow-xl cursor-pointer"
                      title={voiceActive ? 'End voice conversation' : 'Start voice conversation'}
                      aria-label={voiceActive ? 'End voice conversation' : 'Start voice conversation'}
                    >
                      <BridgeMateMascotIcon className="w-12 h-12" />
                      {(listening || isSpeaking || chatBusy) && (
                        <>
                          <span className="absolute inset-0 rounded-full border-2 border-[#2DD4BF] animate-ping" />
                          <span className="absolute -inset-2 rounded-full border border-[#2DD4BF]/40" />
                        </>
                      )}
                    </button>

                    <div className="space-y-1.5 max-w-sm">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                          listening
                            ? 'bg-red-50 text-red-600 border border-red-200'
                            : chatBusy
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : isSpeaking
                            ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                            : voiceActive
                            ? 'bg-[#EEF3F8] text-[#0F766E] border border-[#0F766E]/20'
                            : 'bg-[#EEF3F8] text-[#475569] border border-[#CBD5E1]/60'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            listening
                              ? 'bg-red-500 animate-pulse'
                              : isSpeaking || chatBusy
                              ? 'bg-[#0F766E] animate-pulse'
                              : voiceActive
                              ? 'bg-[#0F766E]'
                              : 'bg-[#94A3B8]'
                          }`}
                        />
                        {listening
                          ? 'Listening'
                          : chatBusy
                          ? 'Thinking'
                          : isSpeaking
                          ? 'Speaking'
                          : voiceActive
                          ? 'Conversation Active'
                          : 'Voice Ready'}
                      </span>
                      <h3 className="font-display text-lg font-bold text-[#0F172A]">
                        {listening
                          ? 'Listening to You...'
                          : chatBusy
                          ? 'BridgeMate is Thinking...'
                          : isSpeaking
                          ? 'BridgeMate is Speaking'
                          : voiceActive
                          ? "Speak Naturally — I'm Listening"
                          : 'Voice Interaction Engine'}
                      </h3>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        {listening
                          ? 'Speak naturally in English or Tamil (தமிழ்). Tap End Conversation anytime.'
                          : isSpeaking
                          ? 'Tap Interrupt & Ask to cut in and ask your next question immediately.'
                          : voiceActive
                          ? 'BridgeMate automatically listens, answers by voice, and continues the conversation.'
                          : 'Start a hands-free AI voice conversation in English or Tamil (தமிழ்). BridgeMate will listen, understand, reply aloud, and keep listening.'}
                      </p>
                    </div>

                    {voiceError && (
                      <div className="w-full max-w-md text-left text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                        {voiceError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {!voiceActive ? (
                        <button
                          type="button"
                          onClick={startVoiceConversation}
                          className="px-6 py-3.5 rounded-2xl text-sm font-bold flex items-center gap-2 shadow-lg bg-[#0F766E] text-white hover:bg-[#115E59] active:scale-95 transition-transform cursor-pointer"
                        >
                          <Mic className="w-5 h-5" />
                          <span>Start Voice Conversation</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={endVoiceConversation}
                          className="px-5 py-3 rounded-2xl text-sm font-bold flex items-center gap-2 shadow bg-[#0B1320] text-white border border-[#1E293B] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <MicOff className="w-5 h-5" />
                          <span>End Conversation</span>
                        </button>
                      )}

                      {isSpeaking && (
                        <button
                          type="button"
                          onClick={interruptSpeech}
                          className="px-4 py-3 rounded-2xl text-xs font-semibold bg-white text-[#0F172A] border border-[#CBD5E1] hover:bg-[#EEF3F8] cursor-pointer"
                        >
                          Interrupt &amp; Ask
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live transcript / conversation history */}
                  <div className="w-full max-w-md mx-auto bg-white border border-[#DCE3EE] rounded-xl p-3.5 space-y-2.5 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0F172A]">Live Conversation</p>
                      <span className="text-[10px] font-mono text-[#64748B]">
                        {chatLang === 'ta' ? 'தமிழ்' : 'English'}
                      </span>
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                      {messages.slice(-4).map((m) => (
                        <div
                          key={`voice-msg-${m.id}`}
                          className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <p
                            className={`max-w-[88%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-line ${
                              m.role === 'user'
                                ? 'bg-[#0F766E] text-white'
                                : 'bg-[#F1F5F9] text-[#0F172A]'
                            }`}
                          >
                            {(() => {
                              const plain = toPlainText(m.text);
                              return plain.length > 280 ? `${plain.slice(0, 280)}…` : plain;
                            })()}
                          </p>
                        </div>
                      ))}
                      {voiceInterim && (
                        <div className="flex justify-end">
                          <p className="max-w-[88%] rounded-xl px-3 py-2 text-xs bg-[#EEF3F8] text-[#334155] italic">
                            {voiceInterim}…
                          </p>
                        </div>
                      )}
                      {listening && !voiceInterim && (
                        <p className="text-[11px] text-[#64748B]">Listening… start speaking now.</p>
                      )}
                      {chatBusy && (
                        <p className="text-[11px] text-[#0F766E] flex items-center gap-1.5">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          BridgeMate is preparing your answer…
                        </p>
                      )}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void sendChatMessage(undefined, { fromVoice: voiceActive });
                      }}
                      className="flex items-center gap-1.5 pt-2 border-t border-[#DCE3EE]"
                    >
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={
                          chatLang === 'ta'
                            ? 'அல்லது இங்கே தட்டச்சு செய்யவும்...'
                            : 'Or type your question here...'
                        }
                        className="flex-1 px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs bg-[#F7F9FC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim() || chatBusy}
                        className="px-3 py-2 rounded-lg bg-[#0F766E] text-white hover:bg-[#115E59] disabled:opacity-50 cursor-pointer"
                        aria-label="Send typed message"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>

                  <div className="w-full max-w-md mx-auto text-left bg-white p-3.5 rounded-xl border border-[#DCE3EE] text-[11px] space-y-1.5">
                    <p className="font-semibold text-[#0F172A]">Voice Capabilities:</p>
                    <ul className="space-y-1 text-[#475569] list-disc list-inside">
                      <li>Hands-free AI voice conversation loop — listens, replies aloud, then listens again</li>
                      <li>Bilingual speech recognition &amp; natural voice synthesis (English &amp; Tamil)</li>
                      <li>Live speech-to-text transcription with tap-to-interrupt support</li>
                    </ul>
                  </div>
                </div>
              )}

              {/* ================= MODE 3: AI TASK AUTOMATION & SPRINT PLANNER ================= */}
              {engine === 'tasks' && (
                <div className="flex-1 p-4 flex flex-col h-full overflow-hidden space-y-4">
                  <div className="bg-white border border-[#DCE3EE] rounded-xl p-4 shadow-xs space-y-3 shrink-0">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Wand2 className="w-4 h-4 text-[#0F766E]" />
                        <h3 className="font-display text-sm font-bold text-[#0F172A]">
                          AI Sprint Task Automation
                        </h3>
                      </div>
                      <span className="text-[11px] font-mono text-[#0F766E] font-semibold">
                        {tasks.filter((t) => t.status === 'Completed').length}/{tasks.length} Completed
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={taskPrompt}
                        onChange={(e) => setTaskPrompt(e.target.value)}
                        placeholder="Enter project goal (e.g. Build an E-commerce Cart in React)..."
                        className="flex-1 px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      />
                      <button
                        type="button"
                        onClick={handleGenerateTasks}
                        disabled={!taskPrompt.trim() || taskGenerating}
                        className="px-4 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{taskGenerating ? 'Generating...' : 'Auto-Generate Tasks'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Task Filter */}
                  <div className="flex items-center justify-between text-xs px-1 shrink-0">
                    <div className="flex gap-1.5">
                      {(['all', 'To Do', 'In Progress', 'Completed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setTaskFilter(st)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                            taskFilter === st ? 'bg-[#0B1320] text-white' : 'bg-white border border-[#CBD5E1] text-[#334155]'
                          }`}
                        >
                          {st === 'all' ? 'All Tasks' : st}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm('Clear all tasks from the dashboard?')) {
                          setTasks([]);
                        }
                      }}
                      className="text-[#64748B] hover:text-red-600 text-[11px] underline cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>

                  {/* Task List */}
                  <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                    {tasks
                      .filter((t) => (taskFilter === 'all' ? true : t.status === taskFilter))
                      .map((task) => (
                        <div
                          key={task.id}
                          className="bg-white border border-[#DCE3EE] rounded-xl p-3.5 flex items-start justify-between gap-3 shadow-xs hover:border-[#0F766E]/40 transition-colors"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  task.priority === 'High'
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : task.priority === 'Medium'
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}
                              >
                                {task.priority}
                              </span>
                              <span className="text-[10px] font-mono text-[#64748B]">{task.category}</span>
                              <span className="text-[10px] text-[#94A3B8]">· {task.createdAt}</span>
                            </div>
                            <h4
                              className={`text-xs sm:text-sm font-semibold ${
                                task.status === 'Completed' ? 'line-through text-[#94A3B8]' : 'text-[#0F172A]'
                              }`}
                            >
                              {task.title}
                            </h4>
                            <p className="text-xs text-[#475569]">{task.description}</p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setTasks((prev) =>
                                  prev.map((item) =>
                                    item.id === task.id
                                      ? {
                                          ...item,
                                          status: item.status === 'Completed' ? 'To Do' : 'Completed',
                                        }
                                      : item
                                  )
                                );
                              }}
                              className={`p-1.5 rounded-lg border text-xs cursor-pointer ${
                                task.status === 'Completed'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                  : 'bg-[#F7F9FC] text-[#64748B] border-[#CBD5E1] hover:bg-[#EEF3F8]'
                              }`}
                              title="Toggle status"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setTasks((prev) => prev.filter((item) => item.id !== task.id))}
                              className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Delete task"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* ================= MODE 4: PROJECT RESEARCH ASSISTANT ================= */}
              {engine === 'research' && (
                <div className="flex-1 p-4 flex flex-col h-full overflow-hidden space-y-4">
                  <form onSubmit={handleGenerateResearch} className="bg-white border border-[#DCE3EE] rounded-xl p-4 shadow-xs space-y-3 shrink-0">
                    <h3 className="font-display text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#0F766E]" />
                      Project Concept & Architecture Research
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={researchTopic}
                        onChange={(e) => setResearchTopic(e.target.value)}
                        placeholder="Project Topic (e.g. AI Crop Disease Detector)"
                        className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:ring-2 focus:ring-[#0F766E]"
                      />
                      <input
                        type="text"
                        value={researchTech}
                        onChange={(e) => setResearchTech(e.target.value)}
                        placeholder="Target Stack (e.g. React, Python Flask, PyTorch)"
                        className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={researchBusy || !researchTopic.trim()}
                      className="w-full py-2.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2"
                    >
                      {researchBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      <span>{researchBusy ? 'Generating Research Report...' : 'Analyze Concept & Generate Roadmap'}</span>
                    </button>
                  </form>

                  {researchError && <p className="text-xs text-red-600 px-1">{researchError}</p>}

                  {/* Research Report Display */}
                  <div className="flex-1 overflow-y-auto bg-white border border-[#DCE3EE] rounded-xl p-4 shadow-xs">
                    {researchReport ? (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between pb-2 border-b border-[#DCE3EE]">
                          <span className="font-mono text-xs font-bold text-[#0F766E]">
                            Architecture & Development Report
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(researchReport);
                              alert('Research report copied to clipboard!');
                            }}
                            className="inline-flex items-center gap-1 text-xs text-[#0F766E] hover:underline cursor-pointer font-medium"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Report</span>
                          </button>
                        </div>
                        <div className="text-xs sm:text-sm text-[#0F172A] leading-relaxed whitespace-pre-line font-sans">
                          {researchReport}
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2 text-[#64748B]">
                        <BookOpen className="w-8 h-8 text-[#94A3B8]" />
                        <p className="text-xs">
                          Enter your project idea above to get a structured academic and engineering report: problem statement, architecture design, development roadmap, and learning resources.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ================= MODE 5: ACADEMIC RESEARCH PAPER SEARCH ================= */}
              {engine === 'papers' && (
                <div className="flex-1 p-4 flex flex-col h-full overflow-hidden space-y-4">
                  <form onSubmit={handleSearchPapers} className="bg-white border border-[#DCE3EE] rounded-xl p-3.5 shadow-xs space-y-2 shrink-0">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#0F766E]" />
                        <h3 className="font-display text-sm font-bold text-[#0F172A]">
                          Academic Research Paper Search (arXiv Verified)
                        </h3>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Official Academic Archive
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={paperQuery}
                        onChange={(e) => setPaperQuery(e.target.value)}
                        placeholder="Search topics, algorithms, or tech (e.g. Transformer Neural Networks)..."
                        className="flex-1 px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:ring-2 focus:ring-[#0F766E]"
                      />
                      <button
                        type="submit"
                        disabled={papersLoading || !paperQuery.trim()}
                        className="px-4 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>{papersLoading ? 'Searching...' : 'Search'}</span>
                      </button>
                    </div>
                  </form>

                  {papersError && <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200">{papersError}</p>}

                  {/* Papers List */}
                  <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                    {papers.length > 0 ? (
                      papers.map((p) => (
                        <div key={p.id} className="bg-white border border-[#DCE3EE] rounded-xl p-4 shadow-xs space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#EEF3F8] text-[#0F766E] font-bold">
                              {p.journalOrCategory} · {p.year}
                            </span>
                            {p.pdfUrl && (
                              <a
                                href={p.pdfUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:underline"
                              >
                                <Download className="w-3 h-3" />
                                <span>Download PDF</span>
                              </a>
                            )}
                          </div>

                          <h4 className="font-display text-sm font-bold text-[#0F172A] leading-snug">
                            {p.title}
                          </h4>

                          <p className="text-[11px] text-[#475569] font-medium">
                            Authors: {p.authors.slice(0, 4).join(', ')} {p.authors.length > 4 ? `+${p.authors.length - 4} more` : ''}
                          </p>

                          <p className="text-xs text-[#334155] leading-relaxed line-clamp-3">
                            {p.abstract}
                          </p>

                          <div className="pt-2 border-t border-[#EEF3F8] flex items-center justify-between text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setEngine('chat');
                                sendChatMessage(`Please summarize and explain the key findings of this academic paper:\n"${p.title}"\nAbstract: ${p.abstract.slice(0, 300)}...`);
                              }}
                              className="text-[#0F766E] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              <span>Summarize with AI</span>
                            </button>

                            <a
                              href={p.sourceLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#64748B] hover:text-[#0F172A] inline-flex items-center gap-1 font-medium"
                            >
                              <span>View Paper Source</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ))
                    ) : (
                      !papersLoading && (
                        <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2 text-[#64748B]">
                          <BookOpen className="w-8 h-8 text-[#94A3B8]" />
                          <p className="text-xs">
                            Search for peer-reviewed research papers across Artificial Intelligence, Web Systems, Databases, Robotics, and Computer Science.
                          </p>
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* ================= MODE 6: ORDER ₹0 DIGITAL CRAFT SERVICE (PRESERVED) ================= */}
              {engine === 'order' && (
                <div className="flex-1 p-4 flex flex-col h-full overflow-y-auto space-y-4">
                  {stepIdx < totalQ ? (
                    <div className="bg-white border border-[#DCE3EE] rounded-xl p-5 shadow-xs space-y-4">
                      <div className="flex items-center justify-between border-b border-[#DCE3EE] pb-2 text-xs">
                        <span className="font-mono font-bold text-[#0F766E]">{currentQuestion.hint}</span>
                        <span className="text-[#64748B]">{Math.round(((stepIdx + 1) / totalQ) * 100)}%</span>
                      </div>

                      <h3 className="font-display text-base font-bold text-[#0F172A]">
                        {currentQuestion.prompt}
                      </h3>

                      {currentQuestion.type === 'select' ? (
                        <select
                          value={intake[currentQuestion.key] as string}
                          onChange={(e) => setIntake({ ...intake, [currentQuestion.key]: e.target.value })}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-xs bg-[#F7F9FC]"
                        >
                          {services.map((s) => (
                            <option key={s.title} value={s.title}>
                              {s.title} (First Order: ₹0 Free)
                            </option>
                          ))}
                        </select>
                      ) : currentQuestion.type === 'textarea' ? (
                        <textarea
                          rows={3}
                          value={intake[currentQuestion.key] as string}
                          onChange={(e) => setIntake({ ...intake, [currentQuestion.key]: e.target.value })}
                          placeholder={currentQuestion.placeholder}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-xs bg-[#F7F9FC]"
                        />
                      ) : (
                        <input
                          type={currentQuestion.type}
                          value={intake[currentQuestion.key] as string}
                          onChange={(e) => setIntake({ ...intake, [currentQuestion.key]: e.target.value })}
                          placeholder={currentQuestion.placeholder}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] text-xs bg-[#F7F9FC]"
                        />
                      )}

                      {intakeError && <p className="text-xs text-red-600">{intakeError}</p>}

                      <div className="flex items-center justify-between pt-2">
                        <button
                          type="button"
                          disabled={stepIdx === 0}
                          onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                          className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#334155] disabled:opacity-40 cursor-pointer"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIntakeError('');
                            if (currentQuestion.required && !intake[currentQuestion.key]) {
                              setIntakeError('Please answer this question to proceed.');
                              return;
                            }
                            setStepIdx((i) => i + 1);
                          }}
                          className="px-5 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Review & Confirm */
                    <div className="bg-white border border-[#DCE3EE] rounded-xl p-5 shadow-xs space-y-4">
                      <div className="flex items-center gap-2 text-emerald-800 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200 text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                        <span><strong>₹0 Free First Order Eligible:</strong> All 11 intake details captured!</span>
                      </div>
                      <div className="space-y-2 text-xs text-[#334155]">
                        <p><strong>Name:</strong> {intake.name}</p>
                        <p><strong>Email:</strong> {intake.email}</p>
                        <p><strong>LinkedIn:</strong> {intake.linkedinProfileUrl}</p>
                        <p><strong>Service:</strong> {intake.websiteCategory}</p>
                        <p><strong>Description:</strong> {intake.projectDescription}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('/request-project')}
                        className="w-full py-2.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] cursor-pointer"
                      >
                        Proceed to Final Review & Instant Submission
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Floating Mascot Trigger Button */}
      {!isOpen && (
        <motion.button
          type="button"
          onClick={() => onOpenChange(true)}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          aria-label="Open BridgeMate AI Assistant"
          className="glow-button group flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#0B1320] text-white border border-[#2DD4BF]/40 shadow-2xl hover:border-[#2DD4BF] transition-all cursor-pointer"
        >
          <div className="relative">
            <BridgeMateMascotIcon className="w-7 h-7" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#2DD4BF] animate-pulse" />
          </div>
          <div className="text-left hidden sm:block">
            <p className="text-xs font-bold text-white tracking-tight flex items-center gap-1">
              <span>{assistantName}</span>
              <Sparkles className="w-3 h-3 text-[#2DD4BF]" />
            </p>
            <p className="text-[10px] text-[#2DD4BF] font-mono">
              AI Project & Research Guide
            </p>
          </div>
        </motion.button>
      )}
    </div>
  );
};
