import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  BookOpen,
  Building2,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  ArrowLeft,
  ArrowRight,
  GraduationCap,
  Linkedin,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
  Eye,
  Heart,
  Link2,
  MessageSquare,
} from 'lucide-react';
import { SHOWCASE_CATEGORIES, type ShowcaseProject } from '../types/platform';
import {
  sanitizeHttpUrl,
  sanitizeLinkedInProfileUrl,
  sanitizeLocalOrHttpUrl,
} from '../lib/validation';
import { useLinkedInAuth } from '../lib/linkedinAuth';
import { useLanguage } from '../lib/i18n';
const useToast = () => ({ toast: (_args: any) => {} });

interface ShowcasePageProps {
  onNavigate?: (path: string) => void;
}

export const ShowcasePage: React.FC<ShowcasePageProps> = ({ onNavigate }) => {
  const { user, connected, startLinkedInAuth } = useLinkedInAuth();
  const { t } = useLanguage();
  const s = t.showcase;

  const [tab, setTab] = useState<'browse' | 'submit'>('browse');
  const [projects, setProjects] = useState<ShowcaseProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // View Project Modal (Details, Screenshots & Documentation PDF)
  const [docProject, setDocProject] = useState<ShowcaseProject | null>(null);

  // Submission Form State (Public by Default)
  const [submitting, setSubmitting] = useState(false);
  const [uploadingShot, setUploadingShot] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<{
    ok: boolean;
    text: string;
    submissionCode?: string;
    createdAt?: string;
  } | null>(null);
  const [screenshotInput, setScreenshotInput] = useState('');
  const [showFullscreenShot, setShowFullscreenShot] = useState(false);
  const [shotFullscreen, setShotFullscreen] = useState('');
  const [shotFullscreenIndex, setShotFullscreenIndex] = useState(0);
  const [showFullscreenShotNav, setShowFullscreenShotNav] = useState(false);
  const [form, setForm] = useState({
    title: '',
    category: SHOWCASE_CATEGORIES[0] as string,
    technologiesUsed: '',
    displayName: '',
    institutionName: '',
    collegeName: '',
    contactEmail: '',
    contactNumber: '',
    linkedinUrl: '',
    githubUrl: '',
    demoUrl: '',
    linkedinProfileUrl: '',
    summary: '',
    documentation: '',
    screenshots: [] as string[],
    documentationFiles: [] as Array<{ name: string; url: string }>,
    projectImageUrl: '',
    creatorProfileImageUrl: '',
    bookmarked: false,
    projectVisibility: 'public',
  });

  useEffect(() => {
    if (connected && user) {
      setForm((prev) => ({
        ...prev,
        displayName: prev.displayName || user.fullName || '',
        contactEmail: prev.contactEmail || user.email || '',
        linkedinUrl: prev.linkedinUrl || user.linkedinProfileUrl || '',
        contactNumber: prev.contactNumber || user.phone || '',
      }));
    }
  }, [connected, user]);

  const [loadError, setLoadError] = useState('');

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const params = new URLSearchParams();
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/showcase?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Unable to load project showcase.');
      }
      const items = Array.isArray(data.items) ? data.items : [];
      // Defensive client-side dedupe by id.
      const seen = new Set<string | number>();
      setProjects(items.filter((p: any) => {
        const key = p?.id ?? p?.slug ?? p?.submissionCode;
        if (key === undefined || key === null) return true;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }));
    } catch (err) {
      console.error('Showcase load failed:', err);
      setLoadError(err instanceof Error ? err.message : 'Unable to load project showcase.');
      setProjects([]);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, search]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const addScreenshotUrl = () => {
    const trimmed = screenshotInput.trim();
    if (!trimmed) return;
    if (form.screenshots.length >= 4) {
      setSubmitMessage({ ok: false, text: 'Maximum 4 project screenshots allowed.' });
      return;
    }
    setForm((prev) => ({ ...prev, screenshots: [...prev.screenshots, trimmed] }));
    setScreenshotInput('');
  };

  const uploadImageToServer = async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/uploads?kind=image', { method: 'POST', body: fd, credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) throw new Error(data?.error || 'Image upload failed.');
    return String(data.url);
  };

  const handleUploadScreenshot = async (file: File) => {
    if (form.screenshots.length >= 4) {
      setSubmitMessage({ ok: false, text: 'Maximum 4 screenshots allowed per showcase project.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setSubmitMessage({ ok: false, text: 'Screenshot is too large. Please upload an image under 2MB.' });
      return;
    }
    setUploadingShot(true);
    setSubmitMessage(null);
    try {
      const url = await uploadImageToServer(file);
      setForm((prev) => ({ ...prev, screenshots: [...prev.screenshots, url], projectImageUrl: prev.projectImageUrl || url }));
    } catch (err) {
      setSubmitMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to upload screenshot.',
      });
    } finally {
      setUploadingShot(false);
    }
  };

  const handleUploadProjectImage = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setSubmitMessage({ ok: false, text: 'Project image is too large. Please upload an image under 2MB.' });
      return;
    }
    setUploadingShot(true);
    setSubmitMessage(null);
    try {
      const url = await uploadImageToServer(file);
      setForm((prev) => ({ ...prev, projectImageUrl: url, screenshots: prev.screenshots.length ? prev.screenshots : [url] }));
    } catch (err) {
      setSubmitMessage({ ok: false, text: err instanceof Error ? err.message : 'Unable to upload project image.' });
    } finally {
      setUploadingShot(false);
    }
  };

  const handleUploadCreatorImage = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setSubmitMessage({ ok: false, text: 'Profile image is too large. Please upload an image under 2MB.' });
      return;
    }
    setUploadingShot(true);
    setSubmitMessage(null);
    try {
      const url = await uploadImageToServer(file);
      setForm((prev) => ({ ...prev, creatorProfileImageUrl: url }));
    } catch (err) {
      setSubmitMessage({ ok: false, text: err instanceof Error ? err.message : 'Unable to upload profile image.' });
    } finally {
      setUploadingShot(false);
    }
  };

  const openScreenshotFullscreen = (url: string, idx: number) => {
    setShotFullscreen(url);
    setShotFullscreenIndex(idx);
    setShowFullscreenShot(true);
  };

  const closeScreenshotFullscreen = () => {
    setShowFullscreenShot(false);
    setShotFullscreen('');
    setShotFullscreenIndex(0);
    setShowFullscreenShotNav(false);
  };

  const toggleScreenshotNav = () => {
    setShowFullscreenShotNav(prev => !prev);
  };

  const handleUploadDoc = async (file: File) => {
    if (form.documentationFiles.length >= 4) {
      setSubmitMessage({ ok: false, text: 'Maximum 4 documentation files allowed.' });
      return;
    }
    setUploadingDoc(true);
    setSubmitMessage(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads?kind=document', {
        method: 'POST',
        body: fd,
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Document upload failed.');
      }
      setForm((prev) => ({
        ...prev,
        documentationFiles: [
          ...prev.documentationFiles,
          { name: data.name || file.name, url: data.url },
        ],
      }));
    } catch (err) {
      setSubmitMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to upload documentation file.',
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmitProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termsAccepted) {
      setSubmitMessage({ ok: false, text: 'You must read and accept the Project Showcase Terms & Conditions.' });
      return;
    }
    // Client-side validation before submission
    if (!form.title.trim()) {
      setSubmitMessage({ ok: false, text: 'Project name is required.' });
      return;
    }
    if (!form.category) {
      setSubmitMessage({ ok: false, text: 'Category is required.' });
      return;
    }
    if (!form.contactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail)) {
      setSubmitMessage({ ok: false, text: 'A valid contact email is required.' });
      return;
    }
    if (!form.summary.trim() || form.summary.trim().length < 10) {
      setSubmitMessage({ ok: false, text: 'Short description must be at least 10 characters.' });
      return;
    }
    if (!form.displayName.trim()) {
      setSubmitMessage({ ok: false, text: 'Your full name is required.' });
      return;
    }
    if (!form.projectImageUrl) {
      setSubmitMessage({ ok: false, text: 'Project image/thumbnail is required.' });
      return;
    }
    if (!form.creatorProfileImageUrl) {
      setSubmitMessage({ ok: false, text: 'Creator profile image is required.' });
      return;
    }
    if (!form.demoUrl.trim()) {
      setSubmitMessage({ ok: false, text: 'Application/website URL is required.' });
      return;
    }
    if (!form.linkedinUrl.trim()) {
      setSubmitMessage({ ok: false, text: 'LinkedIn profile URL is required.' });
      return;
    }
    setSubmitting(true);
    setSubmitMessage(null);
    try {
      const res = await fetch('/api/showcase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...form,
          termsAccepted,
          riskAccepted,
          isDraft: false,
          isAnonymous: false,
          showContactEmailPublicly: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // Show specific error from backend, or generic message if none provided
        const backendError = data.error || (res.status === 429 ? 'Too many submissions. Please wait a minute before trying again.' : 'Submission failed.');
        throw new Error(backendError);
      }
      setSubmitMessage({
        ok: true,
        submissionCode: data.submissionCode,
        createdAt: data.createdAt,
        text: data.message || 'Project submitted for admin approval. It will appear on the Project Showcase after approval.',
      });
      setForm({
        title: '',
        category: SHOWCASE_CATEGORIES[0] as string,
        technologiesUsed: '',
        displayName: user?.fullName || '',
        institutionName: '',
        collegeName: '',
        contactEmail: user?.email || '',
        contactNumber: user?.phone || '',
        linkedinUrl: user?.linkedinProfileUrl || '',
        githubUrl: '',
        demoUrl: '',
        linkedinProfileUrl: user?.linkedinProfileUrl || '',
        summary: '',
        documentation: '',
        screenshots: [],
        documentationFiles: [],
        projectImageUrl: '',
        creatorProfileImageUrl: '',
        bookmarked: false,
        projectVisibility: 'public',
      });
      await loadProjects();
    } catch (err) {
      setSubmitMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to submit project.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#F7F9FC] min-h-screen py-12 lg:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#0F766E]">
              <span className="h-px w-8 bg-[#0F766E]" aria-hidden="true" />
              <span>{t.nav.showcase}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#0F172A]">
              {s.title}
            </h1>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate?.('/videos')}
                className="px-3.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#0F172A] hover:bg-[#EEF3F8] cursor-pointer"
              >
                {t.nav.tutorials}
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('/community')}
                className="px-3.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-semibold text-[#0F172A] hover:bg-[#EEF3F8] cursor-pointer"
              >
                {t.nav.community}
              </button>
            </div>
          </div>

          <div className="inline-flex bg-white border border-[#DCE3EE] rounded-xl p-1 shrink-0 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setTab('browse')}
              className={`px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'browse'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-[#0F172A] hover:bg-[#EEF3F8]'
              }`}
            >
              {s.browseTab} ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('submit')}
              className={`px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'submit'
                  ? 'bg-[#0F766E] text-white'
                  : 'text-[#0F172A] hover:bg-[#EEF3F8]'
              }`}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {s.submitTab}
            </button>
          </div>
        </header>

        {tab === 'browse' ? (
          <div className="space-y-8">
            {/* Search & Category Filter */}
            <div className="bg-white border border-[#CBD5E1]/30 rounded-xl p-4 flex flex-col md:flex-row gap-3">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-[#334155]/50 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={s.searchPlaceholder}
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3.5 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white md:w-64"
                aria-label={s.allCategories}
              >
                <option value="all">{s.allCategories}</option>
                {SHOWCASE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-80 rounded-2xl bg-white/70 border border-[#CBD5E1]/20 animate-pulse"
                  />
                ))}
              </div>
            ) : projects.length === 0 ? (
              <div className="bg-white border border-[#CBD5E1]/30 rounded-2xl p-10 text-center space-y-4">
                <ShieldCheck className="w-8 h-8 text-[#0F766E] mx-auto" aria-hidden="true" />
                <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
                  {loadError ? 'Unable to load projects' : s.emptyTitle}
                </h2>
                <p className="text-sm text-[#334155]/75 max-w-xl mx-auto">
                  {loadError || s.emptyDesc}
                </p>
                {loadError && (
                  <button
                    type="button"
                    onClick={() => { void loadProjects(); }}
                    className="px-5 py-2.5 rounded-lg bg-[#0F172A] text-white text-sm font-semibold"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTab('submit')}
                  className="px-5 py-2.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] cursor-pointer"
                >
                  {s.submitNow}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {projects.map((proj) => {
                  const firstShot = sanitizeLocalOrHttpUrl((proj as any).projectImageUrl || proj.screenshots?.[0]);
                  const creatorAvatar = sanitizeLocalOrHttpUrl((proj as any).creatorProfileImageUrl);
                  const safeDemo = sanitizeHttpUrl(proj.demoUrl);
                  const safeGithub = sanitizeHttpUrl(proj.githubUrl);
                  const safeLinkedin =
                    sanitizeLinkedInProfileUrl(proj.linkedinUrl) || sanitizeHttpUrl(proj.linkedinUrl);

                  return (
                    <article
                      key={proj.id}
                      className="bg-white border border-[#CBD5E1]/30 rounded-2xl overflow-hidden flex flex-col justify-between"
                    >
                      <div>
                        {firstShot ? (
                          <div className="aspect-[16/10] bg-[#0B1320] overflow-hidden border-b border-[#CBD5E1]/20">
                            <img
                              src={firstShot}
                              alt={`${proj.title}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                              loading="lazy"
                              onError={(e) => {
                                const el = e.currentTarget;
                                el.onerror = null;
                                el.style.transition = 'opacity 0.5s ease';
                                el.style.opacity = '0';
                                setTimeout(() => {
                                  el.style.display = 'none';
                                  const parent = el.parentElement;
                                  if (parent) {
                                    parent.classList.add('flex', 'items-center', 'justify-center', 'p-6', 'text-center');
                                    parent.innerHTML = `<span class="font-display text-lg text-[#0F172A]/70">Project Preview</span>`;
                                  }
                                }, 1500);
                              }}
                            />
                          </div>
                        ) : (
                          <div className="aspect-[16/10] bg-[#EEF3F8]/45 border-b border-[#CBD5E1]/20 flex items-center justify-center p-6 text-center">
                            <span className="font-display text-lg text-[#0F172A]/70">
                              {proj.title}
                            </span>
                          </div>
                        )}

                        <div className="p-6 space-y-3">
                          <div className="flex items-center justify-between gap-2 text-xs text-[#0F766E] font-semibold">
                            <span>{proj.category}</span>
                            {proj.screenshots && proj.screenshots.length > 1 && (
                              <span className="font-mono text-[#334155]/60">
                                {proj.screenshots.length} {s.shotsCount}
                              </span>
                            )}
                          </div>

                          <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                            {proj.title}
                          </h2>

                          <p className="text-sm text-[#334155]/80 leading-relaxed line-clamp-3">
                            {proj.summary}
                          </p>

                          {proj.technologiesUsed && (
                            <p className="text-xs font-mono text-[#0F172A] bg-[#F7F9FC] border border-[#CBD5E1]/25 rounded-lg px-3 py-1.5 flex items-start gap-1.5">
                              <Code2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mt-0.5" aria-hidden="true" />
                              <span className="line-clamp-2">{proj.technologiesUsed}</span>
                            </p>
                          )}

                          <div className="pt-1 space-y-1 text-xs text-[#334155]/75">
                            <p className="flex items-center gap-2 font-medium text-[#0F172A]">
                              {creatorAvatar ? (
                                <img src={creatorAvatar} alt={`${proj.displayName} profile`} className="w-6 h-6 rounded-full object-cover border border-[#DCE3EE]" loading="lazy" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                              )}
                              {proj.displayName}
                            </p>
                            {proj.institutionName && (
                              <p className="flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                                {proj.institutionName}
                              </p>
                            )}
                            {proj.collegeName && (
                              <p className="flex items-center gap-1.5">
                                <GraduationCap className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                                {proj.collegeName}
                              </p>
                            )}
                            {proj.contactEmail && (
                              <p className="flex items-center gap-1.5 break-all">
                                <Mail className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                                {proj.contactEmail}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="px-6 pb-6 pt-3 border-t border-[#DCE3EE] space-y-3">
                        {(safeDemo || safeGithub || safeLinkedin || proj.contactEmail) && (
                          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                            {safeDemo && (
                              <a
                                href={safeDemo}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0F766E] hover:underline"
                              >
                                View Project
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            )}
                            {safeGithub && (
                              <a
                                href={safeGithub}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0F172A] hover:underline"
                              >
                                <GitBranch className="w-3 h-3" aria-hidden="true" />
                                {s.githubLink}
                              </a>
                            )}
                            {safeLinkedin ? (
                              <a
                                href={safeLinkedin}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0A66C2] hover:underline"
                              >
                                <Linkedin className="w-3 h-3" aria-hidden="true" />
                                View LinkedIn Profile
                              </a>
                            ) : proj.contactEmail ? (
                              <a
                                href={`mailto:${proj.contactEmail}?subject=Inquiry regarding project: ${encodeURIComponent(proj.title)}`}
                                className="inline-flex items-center gap-1 text-[#0F766E] hover:underline"
                              >
                                <Mail className="w-3 h-3" aria-hidden="true" />
                                Contact via Email
                              </a>
                            ) : null}
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => setDocProject(proj)}
                          className="w-full px-3 py-2.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                          {s.viewProject}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Public Project Submission Form */
          <form
            onSubmit={handleSubmitProject}
            className="bg-white border border-[#CBD5E1]/30 rounded-2xl p-6 sm:p-8 space-y-8 max-w-4xl"
          >
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
                {s.formHeading}
              </h2>
              <p className="text-xs text-[#334155]/75 mt-1">{s.formSub}</p>
            </div>

            {submitMessage && (
              <div
                className={`rounded-xl p-4 text-xs font-medium space-y-2 ${
                  submitMessage.ok
                    ? 'bg-[#EEF3F8]/75 border border-[#0F766E]/35 text-[#0F172A]'
                    : 'bg-red-50 border border-red-200 text-red-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#0F766E]" aria-hidden="true" />
                  <span>{submitMessage.text}</span>
                </div>
                {submitMessage.submissionCode && (
                  <div className="pl-6 flex flex-wrap gap-4 font-mono text-[11px]">
                    <span>
                      {s.submissionIdLabel} <strong>{submitMessage.submissionCode}</strong>
                    </span>
                    {submitMessage.createdAt && (
                      <span>
                        {s.recordedLabel} {new Date(submitMessage.createdAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Section 1: PROJECT DETAILS */}
            <section className="space-y-4">
              <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#0F766E] border-b border-[#DCE3EE] pb-2">
                {s.section1}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.projectName}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder={s.projectNamePh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.category}
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  >
                    {SHOWCASE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.visibility}
                  </label>
                  <select
                    value={form.projectVisibility}
                    onChange={(e) => setForm({ ...form, projectVisibility: e.target.value as 'public' | 'featured' | 'private' })}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  >
                    <option value="public">{s.publicProject}</option>
                    <option value="featured">{s.featuredProject}</option>
                    <option value="private">{s.privateProject}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  {s.technologies}
                </label>
                <input
                  type="text"
                  required
                  value={form.technologiesUsed}
                  onChange={(e) => setForm({ ...form, technologiesUsed: e.target.value })}
                  placeholder={s.technologiesPh}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  {s.shortDesc}
                </label>
                <textarea
                  rows={3}
                  required
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  placeholder={s.shortDescPh}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                  {s.projectDetails}
                </label>
                <textarea
                  rows={4}
                  value={form.documentation}
                  onChange={(e) => setForm({ ...form, documentation: e.target.value })}
                  placeholder={s.projectDetailsPh}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                />
              </div>

              {/* Required images */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#0F172A]">Project Image / Thumbnail <span className="text-red-600">*</span></label>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-20 rounded-lg border border-[#CBD5E1]/50 bg-[#F7F9FC] overflow-hidden flex items-center justify-center shrink-0">
                      {form.projectImageUrl ? <img src={form.projectImageUrl} alt="Project thumbnail preview" className="w-full h-full object-cover" /> : <span className="text-[10px] text-[#64748B] text-center px-1">No image</span>}
                    </div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#EEF3F8] text-[#0F172A] text-xs font-semibold cursor-pointer hover:bg-[#E2E8F0]">
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      {uploadingShot ? 'Uploading...' : 'Upload Image'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploadingShot}
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUploadProjectImage(f); e.currentTarget.value=''; }} />
                    </label>
                  </div>
                  <p className="text-[11px] text-[#64748B]">Used as the main project card image. Max 2MB.</p>
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#0F172A]">Creator Profile Image</label>
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-20 rounded-full border border-[#CBD5E1]/50 bg-[#F7F9FC] overflow-hidden flex items-center justify-center shrink-0">
                      {form.creatorProfileImageUrl ? <img src={form.creatorProfileImageUrl} alt="Creator profile preview" className="w-full h-full object-cover" /> : <span className="text-[10px] text-[#64748B] text-center px-1">No photo</span>}
                    </div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#EEF3F8] text-[#0F172A] text-xs font-semibold cursor-pointer hover:bg-[#E2E8F0]">
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      {uploadingShot ? 'Uploading...' : 'Upload Photo'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploadingShot}
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUploadCreatorImage(f); e.currentTarget.value=''; }} />
                    </label>
                  </div>
                  <p className="text-[11px] text-[#64748B]">Optional but recommended for the public showcase card.</p>
                </div>
              </div>

              {/* Project Screenshots */}
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-[#0F172A]">
                  {s.screenshotsLabel}
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={screenshotInput}
                    onChange={(e) => setScreenshotInput(e.target.value)}
                    placeholder={s.screenshotUrlPh}
                    className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-[#CBD5E1]/40 text-sm"
                  />
                  <button
                    type="button"
                    onClick={addScreenshotUrl}
                    disabled={form.screenshots.length >= 4}
                    className="px-4 py-2 rounded-lg border border-[#0F766E]/40 text-xs font-semibold text-[#0F766E] hover:bg-[#EEF3F8] disabled:opacity-50"
                  >
                    {s.addUrl}
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EEF3F8] text-[#0F172A] text-xs font-semibold cursor-pointer hover:bg-[#dcd0b6]">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {uploadingShot ? s.uploadingShot : s.uploadShot}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadingShot || form.screenshots.length >= 4}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadScreenshot(f);
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                </div>
                {form.screenshots.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 max-w-xl">
                    {form.screenshots.map((shot, idx) => (
                      <div
                        key={idx}
                        className="relative rounded-lg overflow-hidden cursor-pointer"
                        onClick={() => openScreenshotFullscreen(shot, idx)}
                      >
                        <img
                          src={sanitizeLocalOrHttpUrl(shot)}
                          alt={`Screenshot ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover hover:opacity-90 transition-opacity duration-300"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              screenshots: prev.screenshots.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label="Remove screenshot"
                          className="absolute top-1.5 right-1.5 p-1 rounded bg-white/90 text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Fullscreen Screenshot Preview Modal */}
                {showFullscreenShot && (
                  <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 transition-opacity duration-300" onClick={closeScreenshotFullscreen} aria-label="Close fullscreen preview">
                    <button
                      type="button"
      onClick={e => e.stopPropagation()}
      className="absolute top-4 right-4 text-white text-2xl hover:text-gray-300"
    >
      <X className="w-6 h-6" aria-hidden="true" />
    </button>
                    <img
                      src={sanitizeLocalOrHttpUrl(shotFullscreen)}
                      alt={`Project screenshot ${shotFullscreenIndex + 1}`}
                      className="max-w-full max-h-full object-contain rounded-lg"
                    />
                    {showFullscreenShotNav && (
                      <div className="absolute top-1/2 -left-4 transform -translate-y-1/2 text-3xl text-white hover:text-gray-300">
                        <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                        <div className="absolute top-1/2 -right-4 transform -translate-y-1/2 text-3xl text-white hover:text-gray-300">
                          <ArrowRight className="w-5 h-5" aria-hidden="true" />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Project Documentation / PDF Upload */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[#0F172A]">
                    {s.docsLabel}
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EEF3F8] text-[#0F172A] text-xs font-semibold cursor-pointer hover:bg-[#dcd0b6]">
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    {uploadingDoc ? s.uploadingDoc : s.uploadDoc}
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md"
                      className="sr-only"
                      disabled={uploadingDoc || form.documentationFiles.length >= 4}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadDoc(f);
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                </div>
                {form.documentationFiles.length > 0 && (
                  <ul className="space-y-1.5">
                    {form.documentationFiles.map((doc, idx) => (
                      <li
                        key={doc.url + idx}
                        className="flex items-center justify-between gap-2 bg-[#F7F9FC] border border-[#CBD5E1]/30 rounded-lg px-3 py-2 text-xs"
                      >
                        <span className="truncate font-medium text-[#0F172A]">{doc.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              documentationFiles: prev.documentationFiles.filter((_, i) => i !== idx),
                            }))
                          }
                          className="text-red-700 hover:underline shrink-0"
                          aria-label="Remove document"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Section 2: CREATOR DETAILS */}
            <section className="bg-[#F7F9FC]/80 border border-[#CBD5E1]/30 rounded-xl p-5 space-y-4">
              <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#0F766E]">
                {s.section2}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.fullName}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.displayName}
                    onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                    placeholder={s.fullNamePh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.institution}
                  </label>
                  <input
                    type="text"
                    value={form.institutionName}
                    onChange={(e) => setForm({ ...form, institutionName: e.target.value })}
                    placeholder={s.institutionPh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.college}
                  </label>
                  <input
                    type="text"
                    value={form.collegeName}
                    onChange={(e) => setForm({ ...form, collegeName: e.target.value })}
                    placeholder={s.collegePh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.email}
                  </label>
                  <input
                    type="email"
                    required
                    value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                    placeholder={s.emailPh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.phone}
                  </label>
                  <input
                    type="tel"
                    value={form.contactNumber}
                    onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
                    placeholder={s.phonePh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.linkedinUrl} <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="url"
                    required
                    value={form.linkedinUrl}
                    onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })}
                    placeholder={s.linkedinUrlPh}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm bg-white"
                  />
                </div>
              </div>
            </section>

            {/* Section 3: PROJECT URLS */}
            <section className="space-y-4">
              <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#0F766E] border-b border-[#DCE3EE] pb-2">
                {s.section3}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.liveUrlLabel} <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="url"
                    required
                    value={form.demoUrl}
                    onChange={(e) => setForm({ ...form, demoUrl: e.target.value })}
                    placeholder="https://your-live-project.vercel.app"
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                    {s.githubUrlLabel}
                  </label>
                  <input
                    type="url"
                    value={form.githubUrl}
                    onChange={(e) => setForm({ ...form, githubUrl: e.target.value })}
                    placeholder="https://github.com/username/project"
                    className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1]/40 text-sm"
                  />
                </div>
              </div>
            </section>

            {/* Section 4: LinkedIn Auth (Optional) & T&C Acceptance */}
            <div className="space-y-6 pt-4 border-t border-[#DCE3EE]">
              {!connected || !user ? (
                <div className="bg-[#F7F9FC] border border-[#CBD5E1]/40 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2 text-[#0F172A] font-semibold text-xs uppercase tracking-wider">
                    <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                    <span>LinkedIn Authentication (Optional)</span>
                  </div>
                  <p className="text-xs text-[#334155]/80 leading-relaxed">
                    You can optionally authenticate with LinkedIn to verify your identity and auto-fill your creator profile. We never collect passwords.
                  </p>
                  <button
                    type="button"
                    onClick={() => startLinkedInAuth()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0A66C2] text-white text-xs font-semibold hover:bg-[#004182] cursor-pointer"
                  >
                    <Linkedin className="w-3.5 h-3.5" />
                    Authenticate with LinkedIn (Optional)
                  </button>
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-emerald-900 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    <span>LinkedIn Connected: {user.fullName} ({user.email || user.linkedinProfileUrl || 'Verified Profile'})</span>
                  </div>
                  <span className="font-mono text-emerald-700 font-bold px-2 py-0.5 rounded bg-emerald-100">
                    Verified Creator
                  </span>
                </div>
              )}

              <div className="bg-[#F7F9FC] border border-[#CBD5E1]/40 rounded-xl p-5 space-y-4">
                <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#0F766E]">
                  Project Showcase Terms & Conditions & Creator Declarations
                </h3>
                <div className="space-y-3 text-xs text-[#334155] leading-relaxed">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-0.5 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
                    />
                    <span>
                      <strong className="text-[#0F172A]">Mandatory Terms Acceptance:</strong> I have read and agree to the <button type="button" onClick={() => setShowTermsModal(true)} className="text-[#0F766E] font-semibold underline cursor-pointer">Project Showcase Terms & Conditions</button>. I confirm that I am the creator or have explicit permission to showcase this project, that IP ownership remains with the creator, and that IDEA BRIDGE may display approved projects publicly.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={riskAccepted}
                      onChange={(e) => setRiskAccepted(e.target.checked)}
                      className="mt-0.5 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
                    />
                    <span>
                      <strong className="text-[#0F172A]">Optional Risk & Responsibility Declaration:</strong> I understand that showcasing my project is my choice. I am responsible for the information, files, content, and intellectual property rights associated with my submission. I understand that external individuals, recruiters, or organizations may contact me regarding my project via my LinkedIn profile.
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || uploadingShot || uploadingDoc || !termsAccepted}
              className="px-6 py-3 rounded-lg bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#115E59] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? s.submittingBtn : s.submitBtn}
            </button>
          </form>
        )}
      </div>

      {/* View Project Details Modal */}
      {docProject && (
        <div className="fixed inset-0 z-50 bg-[#0B1320]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1]/40 rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 sm:p-8 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#DCE3EE] pb-4">
              <div>
                <p className="text-xs font-semibold text-[#0F766E] uppercase tracking-wider">
                  {docProject.category}
                  {docProject.submissionCode ? ` · ${docProject.submissionCode}` : ''}
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#0F172A]">
                  {docProject.title}
                </h3>
                <p className="text-xs text-[#334155]/75 mt-1">
                  {docProject.displayName}
                  {docProject.institutionName ? ` · ${docProject.institutionName}` : ''}
                  {docProject.collegeName ? ` · ${docProject.collegeName}` : ''}
                </p>
                {docProject.technologiesUsed && (
                  <p className="text-xs font-mono text-[#0F766E] mt-1">
                    {s.modalTech} {docProject.technologiesUsed}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDocProject(null)}
                className="p-2 rounded-lg hover:bg-[#EEF3F8]"
                aria-label={s.closeDetails}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {docProject.screenshots && docProject.screenshots.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {docProject.screenshots.map((src, i) => (
                  <img
                    key={i}
                    src={sanitizeLocalOrHttpUrl(src)}
                    alt={`${docProject.title} ${i + 1}`}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full rounded-xl border border-[#CBD5E1]/30 object-cover aspect-video"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                ))}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#0F766E] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                {s.modalDetailsTitle}
              </h4>
              <p className="text-sm text-[#334155]/85 leading-relaxed whitespace-pre-line">
                {docProject.documentation || docProject.summary}
              </p>
            </div>

            {Array.isArray(docProject.documentationFiles) &&
              docProject.documentationFiles.length > 0 && (
                <div className="space-y-2 bg-[#F7F9FC] border border-[#CBD5E1]/30 rounded-xl p-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#0F172A]">
                    {s.modalPdfsTitle}
                  </h4>
                  <ul className="space-y-1.5">
                    {docProject.documentationFiles.map((file, idx) => {
                      const safeUrl = sanitizeLocalOrHttpUrl(file.url);
                      if (!safeUrl) return null;
                      return (
                        <li key={idx}>
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            download
                            className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F766E] hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {file.name || s.downloadDoc}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

            <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-[#DCE3EE]">
              <div className="flex flex-wrap gap-3 text-xs font-semibold">
                {sanitizeHttpUrl(docProject.demoUrl) && (
                  <a
                    href={sanitizeHttpUrl(docProject.demoUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#0F766E] hover:underline inline-flex items-center gap-1"
                  >
                    {s.openLiveProject} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
                {sanitizeHttpUrl(docProject.githubUrl) && (
                  <a
                    href={sanitizeHttpUrl(docProject.githubUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#0F172A] hover:underline inline-flex items-center gap-1"
                  >
                    {s.viewGithub} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
                {(() => {
                  const modalLinkedin = sanitizeLinkedInProfileUrl(docProject.linkedinUrl) || sanitizeHttpUrl(docProject.linkedinUrl);
                  const modalEmail = docProject.contactEmail;
                  return modalLinkedin ? (
                    <a
                      href={modalLinkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#0A66C2] hover:underline inline-flex items-center gap-1"
                    >
                      <Linkedin className="w-3.5 h-3.5" aria-hidden="true" /> Contact via LinkedIn
                    </a>
                  ) : modalEmail ? (
                    <a
                      href={`mailto:${modalEmail}?subject=Inquiry regarding project: ${encodeURIComponent(docProject.title)}`}
                      className="text-[#0F766E] hover:underline inline-flex items-center gap-1"
                    >
                      <Mail className="w-3.5 h-3.5" aria-hidden="true" /> Contact via Email
                    </a>
                  ) : null;
                })()}
              </div>
              <button
                type="button"
                onClick={() => setDocProject(null)}
                className="px-4 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
              >
                {s.closeDetails}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Terms & Conditions Modal */}
      {showTermsModal && (
        <div className="fixed inset-0 z-50 bg-[#0B1320]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#CBD5E1]/40 rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 sm:p-8 space-y-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[#DCE3EE] pb-4">
              <div>
                <p className="text-xs font-semibold text-[#0F766E] uppercase tracking-wider">
                  IDEA BRIDGE · Legal Policy
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#0F172A] mt-1">
                  Project Showcase Terms & Conditions
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="p-2 rounded-lg hover:bg-[#EEF3F8] text-[#334155]"
                aria-label="Close terms modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs sm:text-sm text-[#334155]/85 leading-relaxed">
              <div className="space-y-2">
                <h4 className="font-semibold text-[#0F172A] text-sm">1. LinkedIn Authentication (Optional)</h4>
                <p>
                  You may optionally authenticate via LinkedIn to verify your identity and creator profile. IDEA BRIDGE never collects or stores your LinkedIn password.
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-[#0F172A] text-sm">2. Project Ownership & Intellectual Property</h4>
                <p>
                  You confirm that you are the original creator or have explicit authorization to showcase the submitted project. Intellectual property and ownership remain fully with the creator. IDEA BRIDGE does not automatically acquire ownership of your work.
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-[#0F172A] text-sm">3. External Contact & Career Opportunities</h4>
                <p>
                  Recruiters, companies, or interested collaborators viewing your showcased project may contact you directly through your linked LinkedIn profile. IDEA BRIDGE does not guarantee employment, offers, or commercial opportunities.
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="font-semibold text-[#0F172A] text-sm">4. Prohibited Content & Removal</h4>
                <p>
                  Submitters must not upload copyrighted third-party assets without permission. IDEA BRIDGE reserves the right to review, approve, reject, or remove any project submission at its sole discretion.
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-4 border-t border-[#DCE3EE]">
              <button
                type="button"
                onClick={() => {
                  setTermsAccepted(true);
                  setShowTermsModal(false);
                }}
                className="px-5 py-2.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] cursor-pointer"
              >
                Accept Terms & Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
