import React, { useCallback, useEffect, useState } from 'react';
import {
  Edit3,
  Heart,
  Image as ImageIcon,
  Linkedin,
  MessageCircle,
  Search,
  Send,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  COMMUNITY_CATEGORIES,
  type CommunityPost,
} from '../types/platform';
import { useLinkedInAuth } from '../lib/linkedinAuth';
import { LinkedInConnectCard } from '../components/LinkedInConnectCard';
import { sanitizeLinkedInProfileUrl, sanitizeLocalOrHttpUrl, resolveMediaUrl } from '../lib/validation';
import { useLanguage } from '../lib/i18n';

interface CommunityPageProps {
  onNavigate: (path: string) => void;
}

export const CommunityPage: React.FC<CommunityPageProps> = ({ onNavigate }) => {
  const { t } = useLanguage();
  const { user, connected, startLinkedInAuth } = useLinkedInAuth();

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [search, setSearch] = useState('');

  // Composer state
  const [composerCategory, setComposerCategory] = useState<string>(COMMUNITY_CATEGORIES[0]);
  const [composerContent, setComposerContent] = useState('');
  const [composerImageUrl, setComposerImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState('');
  const [composerError, setComposerError] = useState('');

  // Inline Edit & Comment state
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<string>(COMMUNITY_CATEGORIES[0]);
  const [editImageUrl, setEditImageUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [commentInputs, setCommentInputs] = useState<Record<number, string>>({});
  const [openComments, setOpenComments] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [feedNotice, setFeedNotice] = useState('');
  const [guestId] = useState<string>(() => { try { const k='ideabridge_guest_id'; const e=window.localStorage.getItem(k); if(e) return e; const c=`guest_${Date.now()}_${Math.random().toString(36).slice(2,8)}`; window.localStorage.setItem(k,c); return c; } catch { return `guest_${Date.now()}`; } });
  const [guestName, setGuestName] = useState<string>(() => { try { return window.localStorage.getItem('ideabridge_guest_name')||''; } catch { return ''; } });
  const [guestDisplayName, setGuestDisplayName] = useState<string>(() => { try { return window.localStorage.getItem('ideabridge_guest_display')||''; } catch { return ''; } });
  const [savedPostIds, setSavedPostIds] = useState<number[]>(() => { try { const v=JSON.parse(window.localStorage.getItem('ideabridge_saved_posts')||'[]'); return Array.isArray(v)?v:[]; } catch { return []; } });
  const [menuPostId, setMenuPostId] = useState<number | null>(null);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedCategory !== 'all') params.set('category', selectedCategory);
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/community/posts?${params.toString()}`, {
        credentials: 'include',
      });
      const data = await res.json();
      setPosts(data.items || []);
    } catch {
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, [selectedCategory, search]);

  useEffect(() => {
    loadPosts();
  }, [loadPosts]);

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setComposerError('Image is too large. Please upload an image under 2MB.');
      return;
    }
    setComposerError('');
    setUploadingImage(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Unable to read image file.'));
        reader.readAsDataURL(file);
      });
      if (!dataUrl.startsWith('data:image/')) {
        setComposerError('Invalid image file.');
        return;
      }
      setComposerImageUrl(dataUrl);
    } catch {
      setComposerError('Network error uploading image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setComposerError('');
    if (uploadingImage) {
      setComposerError('Please wait for the image upload to finish before publishing.');
      return;
    }
    if (composerContent.trim().length < 3) {
      setComposerError('Please write at least a short update before posting.');
      return;
    }
    // Use LinkedIn name if logged in, otherwise use saved guest display name
    const displayName = user?.fullName || (guestDisplayName.trim() || '').trim() || 'Guest Member';
    try { window.localStorage.setItem('ideabridge_guest_display', guestDisplayName.trim()); } catch {}
    setPublishing(true);
    try {
      const res = await fetch('/api/community/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          category: composerCategory,
          content: composerContent.trim(),
          imageUrl: composerImageUrl.trim(),
          authorName: displayName,
          authorLinkedinUrl: user?.linkedinProfileUrl || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setComposerError(data.error || 'Unable to publish post.');
        return;
      }
      setComposerContent('');
      setComposerImageUrl('');
      await loadPosts();
    } catch {
      setComposerError('Network error publishing post.');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleLike = async (postId: number) => {
    setFeedNotice('');
    try {
      const res = await fetch(`/api/community/posts/${postId}/like`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedNotice(data.error || 'Unable to update like.');
        return;
      }
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, likedByMe: Boolean(data.liked), likeCount: Number(data.likeCount ?? 0) }
            : p,
        ),
      );
    } catch {
      setFeedNotice('Network error toggling like.');
    }
  };

  const handleAddComment = async (postId: number, e: React.FormEvent) => {
    e.preventDefault();
    setFeedNotice('');
    const text = (commentInputs[postId] || '').trim();
    if (!text) return;

    try {
      const res = await fetch(`/api/community/posts/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedNotice(data.error || 'Unable to add comment.');
        return;
      }
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
      setOpenComments((prev) => ({ ...prev, [postId]: true }));
      if (data.comment) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, comments: [...(p.comments || []), data.comment] } : p,
          ),
        );
      }
    } catch {
      setFeedNotice('Network error adding comment.');
    }
  };

  const handleDeleteComment = async (postId: number, commentId: number) => {
    try {
      const res = await fetch(`/api/community/comments/${commentId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) return;
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
            : p,
        ),
      );
    } catch {
      // ignore
    }
  };

  const handleSaveEdit = async (postId: number) => {
    if (!editContent.trim()) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/community/posts/${postId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          content: editContent.trim(),
          category: editCategory,
        }),
      });
      if (res.ok) {
        setEditingPostId(null);
        await loadPosts();
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePost = async (postId: number) => {
    try {
      const res = await fetch(`/api/community/posts/${postId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setPosts((prev) => prev.filter((p) => p.id !== postId));
      }
    } catch {
      // ignore
    }
  };

  const handleSavePost = (postId: number) => { setSavedPostIds((prev)=>{ const next=prev.includes(postId)?prev.filter((id)=>id!==postId):[...prev,postId]; try{window.localStorage.setItem('ideabridge_saved_posts',JSON.stringify(next));}catch{} return next; }); setMenuPostId(null); };
  const handleShare = async (postId: number) => {
    const shareUrl = `${window.location.origin}/community#post-${postId}`;
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopiedId(postId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore
    }
    try {
      const res = await fetch(`/api/community/posts/${postId}/share`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setPosts((prev) =>
          prev.map((p) => (p.id === postId ? { ...p, shareCount: data.shareCount } : p)),
        );
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="bg-[#F7F9FC] min-h-screen py-12 lg:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Header */}
        <div className="max-w-3xl space-y-3">
          <p className="text-xs font-semibold tracking-widest uppercase text-[#0F766E]">
            {t.community.eyebrow}
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#0F172A]">
            {t.community.title}
          </h1>
          <p className="text-base text-[#334155]/80 leading-relaxed">
            {t.community.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Identity & Filter Rail */}
          <aside className="lg:col-span-4 space-y-6">
            <LinkedInConnectCard
              title={t.community.joinTitle}
              subtitle={t.community.joinSub}
              fallbackNotice={t.community.joinFallback}
            />

            <div className="bg-white border border-[#CBD5E1]/30 rounded-2xl p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                {t.community.filterHeading}
              </h2>
              <div className="relative">
                <Search
                  className="w-4 h-4 text-[#334155]/50 absolute left-3.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.community.searchPlaceholder}
                  className="w-full pl-10 pr-4 py-2 rounded-lg border border-[#CBD5E1]/40 bg-[#F7F9FC]/40 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-[#F7F9FC] text-[#334155] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {t.community.filterAll}
                </button>
                {COMMUNITY_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      selectedCategory === cat
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-[#F7F9FC] text-[#334155] hover:bg-[#E2E8F0]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="pt-3 border-t border-[#DCE3EE] flex flex-col gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onNavigate('/showcase')}
                  className="text-left font-semibold text-[#0F766E] hover:underline"
                >
                  {t.community.openShowcaseLink}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/videos')}
                  className="text-left font-semibold text-[#0F766E] hover:underline"
                >
                  {t.community.openVideosLink}
                </button>
              </div>
            </div>
          </aside>

          {/* Main Social Column */}
          <div className="lg:col-span-8 space-y-6">
            {/* Post Composer */}
            <form
              onSubmit={handlePublishPost}
              className="bg-white border border-[#CBD5E1]/35 rounded-2xl p-6 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                  {t.community.sharePostHeading}
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {COMMUNITY_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setComposerCategory(cat)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                        composerCategory === cat
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-[#F7F9FC] text-[#334155] hover:bg-[#E2E8F0]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {!connected && (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={guestDisplayName}
                    onChange={(e)=>setGuestDisplayName(e.target.value)}
                    placeholder="Your display name (optional, shows on your posts)"
                    className="w-full sm:max-w-xs rounded-lg border border-[#CBD5E1]/40 bg-[#F7F9FC]/30 px-3 py-2 text-sm text-[#334155] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                  <small className="text-xs text-[#64748B]">
                    Leaving blank will show "Guest Member" on your posts
                  </small>
                </div>
              )}
              <textarea
                rows={3}
                value={composerContent}
                onChange={(e) => setComposerContent(e.target.value)}
                placeholder={
                  connected
                    ? t.community.composerPlaceholderSignedIn
                    : 'Share a project update, achievement, or technical post...'
                }
                className="w-full rounded-xl border border-[#CBD5E1]/40 bg-[#F7F9FC]/30 p-3.5 text-sm text-[#334155] focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1]/40 bg-[#F7F9FC]/60 text-xs font-medium text-[#0F172A] cursor-pointer hover:bg-[#E2E8F0]">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {uploadingImage ? t.community.uploading : t.community.attachImage}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={uploadingImage}
                      onChange={(e) => handleImageUpload(e.target.files?.[0])}
                    />
                  </label>

                  <div className="flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-[#334155]/50" aria-hidden="true" />
                    <input
                      type="url"
                      value={composerImageUrl}
                      onChange={(e) => setComposerImageUrl(e.target.value)}
                      placeholder={t.community.pasteImagePh}
                      className="rounded-lg border border-[#CBD5E1]/35 bg-[#F7F9FC]/30 px-2.5 py-1.5 text-xs w-44 focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={publishing || uploadingImage || composerContent.trim().length < 3}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  {publishing ? t.community.publishingBtn : t.community.publishBtn}
                </button>
              </div>

              {composerImageUrl && (resolveMediaUrl(composerImageUrl) || sanitizeLocalOrHttpUrl(composerImageUrl)) && (
                <div className="relative rounded-xl overflow-hidden border border-[#CBD5E1]/30 max-h-60 bg-[#F8FAFC]">
                  <img
                    src={resolveMediaUrl(composerImageUrl) || sanitizeLocalOrHttpUrl(composerImageUrl)}
                    alt="Attachment preview"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-60 object-contain"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                  />
                  <button
                    type="button"
                    onClick={() => setComposerImageUrl('')}
                    className="absolute top-2 right-2 px-2.5 py-1 rounded bg-[#0B1320]/85 text-white text-xs font-medium"
                  >
                    {t.community.removeBtn}
                  </button>
                </div>
              )}

              {composerError && <p className="text-xs text-red-700 font-medium">{composerError}</p>}
            </form>

            {feedNotice && (
              <div className="rounded-xl bg-white border border-[#CBD5E1]/40 px-4 py-3 text-xs text-[#0F172A] flex items-center justify-between gap-3">
                <span>{feedNotice}</span>
                {!connected && (
                  <button
                    type="button"
                    onClick={startLinkedInAuth}
                    className="font-semibold text-[#0A66C2] hover:underline whitespace-nowrap shrink-0"
                  >
                    {t.community.continueLinkedIn}
                  </button>
                )}
              </div>
            )}

            {/* Posts List */}
            {loading ? (
              <div className="space-y-4">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-44 rounded-2xl bg-white/70 border border-[#CBD5E1]/20 animate-pulse"
                  />
                ))}
              </div>
            ) : posts.length > 0 ? (
              <div className="space-y-5">
                {posts.map((post) => {
                  const isOwner = Boolean(connected && user?.linkedinSub === post.authorSub);
                  const authorLinkedin = sanitizeLinkedInProfileUrl(post.authorLinkedinUrl);
                  // Display guest avatar or initials if no avatar
                  const avatar = post.authorAvatar ? sanitizeLocalOrHttpUrl(post.authorAvatar) : `
                    <div className="w-11 h-11 rounded-full bg-[#0F766E] text-white text-sm font-semibold flex items-center justify-center shrink-0">
                      ${post.authorName.slice(0, 2).toUpperCase()}
                    </div>
                  `.replace(/[<>&]/g, '') || sanitizeLocalOrHttpUrl(post.authorAvatar);
                  const postImage = resolveMediaUrl(post.imageUrl) || sanitizeLocalOrHttpUrl(post.imageUrl);
                  const commentsOpen = Boolean(openComments[post.id]);

                  return (
                    <article
                      key={post.id}
                      id={`post-${post.id}`}
                      className="bg-white border border-[#CBD5E1]/30 rounded-2xl p-6 space-y-4"
                    >
                      {/* Author Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {avatar ? (
                            <img
                              src={avatar}
                              alt={post.authorName}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-full object-cover border border-[#CBD5E1]/30 shrink-0"
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-[#0F766E] text-white text-sm font-semibold flex items-center justify-center shrink-0">
                              {post.authorName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-base font-semibold text-[#0F172A]">
                                {post.authorName}
                              </h3>
                              {authorLinkedin && (
                                <a
                                  href={authorLinkedin}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0A66C2] hover:underline"
                                >
                                  <Linkedin className="w-3.5 h-3.5" aria-hidden="true" />
                                  LinkedIn
                                </a>
                              )}
                            </div>
                            <p className="text-xs text-[#334155]/65 truncate">
                              {post.authorHeadline || 'IDEA BRIDGE Community Member'}
                            </p>
                            <p className="text-[11px] text-[#334155]/55 mt-0.5 tabular-nums">
                              {post.category} Â·{' '}
                              {new Date(post.createdAt).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </p>
                          </div>
                        </div>

                        {isOwner && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPostId(post.id);
                                setEditContent(post.content);
                                setEditCategory(post.category);
                                setEditImageUrl(post.imageUrl || '');
                              }}
                              className="p-1.5 rounded-lg text-[#334155]/65 hover:text-[#0F172A] hover:bg-[#EEF3F8]"
                              aria-label="Edit post"
                            >
                              <Edit3 className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePost(post.id)}
                              className="p-1.5 rounded-lg text-[#334155]/65 hover:text-red-700 hover:bg-red-50"
                              aria-label="Delete post"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Content or Edit Mode */}
                      {editingPostId === post.id ? (
                        <div className="space-y-3 bg-[#F7F9FC]/50 rounded-xl p-4">
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value)}
                            className="rounded-lg border border-[#CBD5E1]/40 bg-white px-3 py-1.5 text-xs"
                          >
                            {COMMUNITY_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <textarea
                            rows={3}
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            className="w-full rounded-lg border border-[#CBD5E1]/40 bg-white p-3 text-sm"
                          />
                          <div className="space-y-2">
                            <label className="text-xs font-medium text-[#334155]">Replace image (optional)</label>
                            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={async (e)=>{ const f=e.target.files?.[0]; if(!f) return; try{ setSavingEdit(true); const fd=new FormData(); fd.append('file',f); const r=await fetch('/api/uploads?kind=image',{method:'POST',body:fd}); const txt=await r.text(); let u=''; try{ const p=JSON.parse(txt); u=p.url||p.path||''; }catch{ u=txt; } if(!r.ok || !u) throw new Error('upload failed'); setEditImageUrl(u); } catch { setFeedNotice('Image upload failed. Please retry.'); } finally { setSavingEdit(false); e.target.value=''; } }} className="block text-xs" />
                            {editImageUrl ? <img src={resolveMediaUrl(editImageUrl)||editImageUrl} alt="Edit preview" className="max-h-40 rounded border object-contain bg-[#F8FAFC]" /> : <p className="text-xs text-[#64748B]">No image attached.</p>}
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingPostId(null)}
                              className="px-3 py-1.5 rounded-lg border border-[#CBD5E1]/40 text-xs font-medium"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit}
                              onClick={() => handleSaveEdit(post.id)}
                              className="px-4 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-semibold"
                            >
                              {savingEdit ? t.community.saving : t.community.saveChanges}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-sm sm:text-[15px] text-[#334155]/90 leading-relaxed whitespace-pre-line">
                            {post.content}
                          </p>
                          {post.imageUrl ? (
                            <div className="rounded-xl overflow-hidden border border-[#DCE3EE] bg-[#F7F9FC]/30">
                              {postImage ? (
                                <button type="button" onClick={() => setLightboxUrl(postImage)} className="block w-full text-left">
                                  <img
                                    src={postImage}
                                    alt={`${post.authorName} update attachment`}
                                    referrerPolicy="no-referrer"
                                    loading="lazy"
                                    className="w-full max-h-[32rem] object-contain bg-[#F8FAFC]"
                                    onLoad={(e) => { e.currentTarget.dataset.loaded = 'true'; }}
                                    onError={(e) => { e.currentTarget.style.display = 'none'; const fallback = e.currentTarget.parentElement?.nextElementSibling as HTMLElement | null; if (fallback) fallback.style.display = 'flex'; }}
                                  />
                                </button>
                              ) : null}
                              <div style={{display: postImage ? 'none' : 'flex'}} className="min-h-[180px] items-center justify-center text-sm text-[#64748B] bg-[#F8FAFC]">
                                Image unavailable
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}

                      {/* Interaction Row */}
                      <div className="pt-3 border-t border-[#DCE3EE] flex items-center justify-between gap-4 text-xs">
                        <div className="flex items-center gap-5">
                          <button
                            type="button"
                            onClick={() => handleToggleLike(post.id)}
                            className={`inline-flex items-center gap-1.5 font-medium transition-colors ${
                              post.likedByMe
                                ? 'text-red-700'
                                : 'text-[#334155]/75 hover:text-[#0F172A]'
                            }`}
                          >
                            <Heart
                              className={`w-4 h-4 ${post.likedByMe ? 'fill-current' : ''}`}
                              aria-hidden="true"
                            />
                            <span className="tabular-nums">{post.likeCount}</span>
                            <span>{t.community.like}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenComments((prev) => ({
                                ...prev,
                                [post.id]: !prev[post.id],
                              }))
                            }
                            className="inline-flex items-center gap-1.5 font-medium text-[#334155]/75 hover:text-[#0F172A]"
                          >
                            <MessageCircle className="w-4 h-4" aria-hidden="true" />
                            <span className="tabular-nums">{post.comments?.length || 0}</span>
                            <span>{t.community.comments}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleShare(post.id)}
                            className="inline-flex items-center gap-1.5 font-medium text-[#334155]/75 hover:text-[#0F172A]"
                          >
                            <Share2 className="w-4 h-4" aria-hidden="true" />
                            <span className="tabular-nums">
                              {copiedId === post.id ? t.community.copied : `${post.shareCount} ${t.community.share}`}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Comment Thread */}
                      {commentsOpen && (
                        <div className="pt-3 border-t border-[#DCE3EE]/70 space-y-3">
                          {post.comments && post.comments.length > 0 ? (
                            <ul className="space-y-2">
                              {post.comments.map((c) => {
                                const canDel = Boolean(
                                  connected && user?.linkedinSub === c.authorSub,
                                );
                                return (
                                  <li
                                    key={c.id}
                                    className="rounded-xl bg-[#F7F9FC]/70 px-3.5 py-2.5 text-xs flex items-start justify-between gap-2"
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="font-semibold text-[#0F172A]">
                                          {c.authorName}
                                        </span>
                                        {c.authorLinkedinUrl && (
                                          <a
                                            href={
                                              sanitizeLinkedInProfileUrl(c.authorLinkedinUrl) ||
                                              '#'
                                            }
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[11px] text-[#0A66C2] hover:underline"
                                          >
                                            LinkedIn
                                          </a>
                                        )}
                                      </div>
                                      <p className="text-[#334155]/85 leading-relaxed">
                                        {c.content}
                                      </p>
                                    </div>
                                    {canDel && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteComment(post.id, c.id)}
                                        className="text-[#334155]/50 hover:text-red-700 p-1 shrink-0"
                                        aria-label="Delete comment"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      </button>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="text-xs text-[#334155]/60">
                              {t.community.noComments}
                            </p>
                          )}

                          <form
                            onSubmit={(e) => handleAddComment(post.id, e)}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="text"
                              value={commentInputs[post.id] || ''}
                              onChange={(e) =>
                                setCommentInputs((prev) => ({
                                  ...prev,
                                  [post.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                connected
                                  ? t.community.commentPhSignedIn
                                  : t.community.commentPhGuest
                              }
                              className="flex-1 rounded-lg border border-[#CBD5E1]/40 bg-[#F7F9FC]/40 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                            />
                            <button
                              type="submit"
                              disabled={!commentInputs[post.id]?.trim()}
                              className="px-3.5 py-2 rounded-lg bg-[#0F766E] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              {t.community.commentBtn}
                            </button>
                          </form>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-[#CBD5E1]/30 rounded-2xl p-10 text-center space-y-3">
                <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
                  {t.community.emptyTitle}
                </h2>
                <p className="text-sm text-[#334155]/75 max-w-md mx-auto">
                  {t.community.emptyDesc}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      {lightboxUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setLightboxUrl('')}>
          <button type="button" className="absolute top-4 right-4 text-white text-sm bg-black/40 rounded px-3 py-2" onClick={() => setLightboxUrl('')}>Close</button>
          <img src={lightboxUrl} alt="Preview" className="max-w-full max-h-full object-contain rounded-lg" onClick={(e)=>e.stopPropagation()} />
        </div>
      )}
    </div>
  );
};

