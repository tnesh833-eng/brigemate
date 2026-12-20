import React, { useEffect, useState } from 'react';
import {
  Users,
  UsersTwo,
  GraduationCap,
  Folder,
  GitBranch,
  Linkedin,
  Trophy,
  MessageCircle,
  Shield,
  Photo,
  Upload,
  Download,
  Settings,
  LogOut,
  Heart,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { useToast } from '@/components/ui/use-toast';
import { useLoggedInUser } from '../lib/auth-context';
import { fetchWithAuth } from '../lib/api';

interface StudentProfile {
  fullName: string;
  collegeName?: string;
  department?: string;
  graduationYear?: string;
  skills?: string[];
  achievements?: string[];
  githubUrl?: string;
  linkedinUrl?: string;
  avatarUrl?: string;
  portfolioUrl?: string;
}

interface OpportunitySave {
  id: string;
  title: string;
  organizationName: string;
  savedAt: string;
}

interface ProjectPerformance {
  id: string;
  title: string;
  category: string;
  progress: number;
  views: number;
  likes: number;
  comments: number;
}

const StudentDashboardPage: React.FC = () => {
  const { t } = useLanguage();
  const { user, loading } = useLoggedInUser();
  const { toast } = useToast();

  const [studentTab, setStudentTab] = useState<'profile' 'opportunities 'projects' 'analytics'>('profile');
  const [profile, setProfile] = useState<StudentProfile>({
    fullName: user?.fullName || '',
    skills: [],
    achievements: [],
  });
  const [opportunities, setOpportunities] = useState<OpportunitySave[]>([]);
  const [projects, setProjects] = useState<ProjectPerformance[]>([]);
  const [notifications, setNotifications] = useState<{ id: string; type: string; title: string; message: string; read: boolean; createdAt: string }[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Initialize data
  useEffect(() => {
    if (!loading && user) {
      fetchProfile();
      fetchSavedOpportunities();
      fetchStudentProjects();
      fetchNotifications();
    }
  }, [user, loading, fetchProfile, fetchSavedOpportunities, fetchStudentProjects, fetchNotifications]);

  const fetchProfile = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/student-profile');
      if (!res.ok) throw new Error('Unable to load profile');
      const data = await res.json();
      setProfile(data.profile || {
        fullName: user?.fullName || '',
        skills: data.skills || [],
        achievements: data.achievements || [],
      });
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load profile', variant: 'destructive' });
    } finally {
      setLoadingData(false);
    }
  }, [toast, user]);

  const fetchSavedOpportunities = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/student-opportunities');
      if (!res.ok) throw new Error('Unable to load saved opportunities');
      const data = await res.json();
      setOpportunities(data.opportunities || []);
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load opportunities', variant: 'destructive' });
    }
  }, [toast]);

  const fetchStudentProjects = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/student-projects');
      if (!res.ok) throw new Error('Unable to load projects');
      const data = await res.json();
      setProjects(data.projects || []);
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load projects', variant: 'destructive' });
    }
  }, [toast]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetchWithAuth('/api/notifications');
      if (!res.ok) throw new Error('Unable to load notifications');
      const data = await res.json();
      setNotifications(data.notifications || []);
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to load notifications', variant: 'destructive' });
    }
  }, [toast]);

  const handleUpdateProfile = useCallback(async (updates: Partial<StudentProfile>) => {
    try {
      const res = await fetchWithAuth('/api/student-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error('Profile update failed');
      const data = await res.json();
      setProfile(data.profile || profile);
      toast({ title: 'Success', description: 'Profile updated successfully' });
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Profile update failed', variant: 'destructive' });
    }
  }, [toast, profile]);

  const handleSaveOpportunity = useCallback(async (oppId: string) => {
    try {
      const res = await fetchWithAuth(`/api/opportunities/${oppId}/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('Save failed');
      const data = await res.json();
      toast({ title: 'Success', description: 'Opportunity saved' });
      fetchSavedOpportunities();
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Save failed', variant: 'destructive' });
    }
  }, [toast, fetchSavedOpportunities]);

  const handleDeleteOpportunity = useCallback(async (oppId: string) => {
    try {
      const res = await fetchWithAuth(`/api/opportunities/${oppId}/unsave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error('Unsave failed');
      const data = await res.json();
      toast({ title: 'Success', description: 'Opportunity removed from saved' });
      fetchSavedOpportunities();
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Unsave failed', variant: 'destructive' });
    }
  }, [toast, fetchSavedOpportunities]);

  const handleLogout = useCallback(async () => {
    try {
      await fetchWithAuth('/api/auth/linkedin/logout', {
        method: 'POST',
      });
      setStudentTab('profile');
      toast({ title: 'Success', description: 'Logged out successfully' });
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Logout failed', variant: 'destructive' });
    }
  }, [toast]);

  return (
    <div className="min-h-screen bg-[#F7F9FC]">
      <nav className="bg-white border-b border-[#CBD5E1]/30 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <UsersTwo className="w-6 h-6 text-[#0F766E]" aria-hidden="true" />
              <span className="font-display font-semibold text-[#0F172A]">IdeaBridge</span>
            </div>
            <div className="flex items-center gap-4">
              {loading ? (
                <div className="h-8 w-8 rounded-full bg-gray-200 animate-pulse" aria-hidden="true" />
              ) : user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  className="h-8 w-8 rounded-full object-cover border border-white"
                />
              ) : (
                <div className="h-8 w-8 rounded-full bg-[#0F766E] text-white flex items-center justify-center font-semibold">
                  {user?.fullName?.slice(0, 2).toUpperCase() || 'S'}
                </div>
              )}
              <span className="text-sm text-[#667082]">Hello, {user?.fullName || 'Student'}</span>
              <button
                type="button"
                onClick={() => setStudentTab('profile')}
                className="text-sm text-[#0F766E] hover:underline cursor-pointer"
              >
                {t.studentProfile}
              </button>
              <button
                type="button"
                onClick={() => setStudentTab('opportunities')}
                className="text-sm text-[#0F766E] hover:underline cursor-pointer"
              >
                {t.savedOpportunities}
              </button>
              <button
                type="button"
                onClick={() => setStudentTab('projects')}
                className="text-sm text-[#0F766E] hover:underline cursor-pointer"
              >
                {t.uploadedProjects}
              </button>
              <button
                type="button"
                onClick={() => setStudentTab('analytics')}
                className="text-sm text-[#0F766E] hover:underline cursor-pointer"
              >
                {t.performanceAnalytics}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="text-xs text-[#667082] hover:text-red-600 cursor-pointer"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </nav>

      <div class="p-4 sm:p-6 lg:p-8">
        {/* Tab navigation */}
        <div className="bg-white rounded-xl border border-[#CBD5E1]/30 mb-8 shadow-sm">
          <div className="flex border-b border-[#CBD5E1]/20">
            <button
              type="button"
              onClick={() => setStudentTab('profile')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                studentTab === 'profile'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {t.studentProfile}
            </button>
            <button
              type="button"
              onClick={() => setStudentTab('opportunities')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                studentTab === 'opportunities'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {t.savedOpportunities}
              {studentTab === 'opportunities' && <span className="ml-2 text-xs font-medium bg-[#0F766E] text-white rounded-pile w-2 h-2">}</span>
            </button>
            <button
              type="button"
              onClick={() => setStudentTab('projects')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                studentTab === 'projects'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {t.uploadedProjects}
              {studentTab === 'projects' && <span className="ml-2 text-xs font-medium bg-[#0F766E] text-white rounded-pile w-2 h-2">}</span>
            </button>
            <button
              type="button"
              onClick={() => setStudentTab('analytics')}
              className={`py-3 px-4 text-sm font-medium transition-colors ${
                studentTab === 'analytics'
                  ? 'text-[#0F766E] border-b-2 border-[#0F766E]'
                  : 'text-[#334155] border-b-2 transparent'
              }`}
            >
              {t.performanceAnalytics}
            </button>
          </div>
        </div>

        {/* Profile Tab */}
        {studentTab === 'profile' && (
          <div className="space-y-6">
            {/* Profile Edit Form */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 mb-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-6">{t.editProfile}</h2>
              
              <form onSubmit={e => {
                e.preventDefault();
                handleUpdateProfile({
                  fullName: (document.getElementById('fullName') as HTMLInputElement).value,
                  collegeName: (document.getElementById('collegeName') as HTMLInputElement).value,
                  department: (document.getElementById('department') as HTMLInputElement).value,
                  graduationYear: (document.getElementById('graduationYear') as HTMLInputElement).value,
                });
              }}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.fullName}</label>
                    <input
                      type="text"
                      id="fullName"
                      value={profile.fullName}
                      onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                      placeholder="Full name"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.collegeName}</label>
                    <input
                      type="text"
                      id="collegeName"
                      value={profile.collegeName || ''}
                      onChange={(e) => setProfile({ ...profile, collegeName: e.target.value })}
                      placeholder="College name"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.department}</label>
                    <input
                      type="text"
                      id="department"
                      value={profile.department || ''}
                      onChange={(e) => setProfile({ ...profile, department: e.target.value })}
                      placeholder="Department"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.graduationYear}</label>
                    <input
                      type="text"
                      id="graduationYear"
                      value={profile.graduationYear || ''}
                      onChange={(e) => setProfile({ ...profile, graduationYear: e.target.value })}
                      placeholder="Graduation year (e.g., 2025)"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      maxLength="4"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.skills}</label>
                    <input
                      type="text"
                      placeholder="e.g., React, Node.js, Python"
                      value={profile.skills?.join(', ') || ''}
                      onChange={(e) => setProfile({ ...profile, skills: e.target.value.split(',').map(s => s.trim()).filter(s => s.length > 0) })}
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      maxLength="100"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.achievements}</label>
                    <input
                      type="text"
                      placeholder="e.g., Dean's List, Hackathon Winner"
                      value={profile.achievements?.join(', ') || ''}
                      onChange={(e) => setProfile({ ...profile, achievements: e.target.value.split(',').map(a => a.trim()).filter(a => a.length > 0) })}
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      maxLength="100"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[#334155] mb-2">{t.githubLinkedin}</label>
                    <div className="space-y-2">
                      <input
                        type="text"
                        placeholder="GitHub profile URL"
                        value={profile.githubUrl || ''}
                        onChange={(e) => setProfile({ ...profile, githubUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      />
                      <input
                        type="text"
                        placeholder="LinkedIn profile URL"
                        value={profile.linkedinUrl || ''}
                        onChange={(e) => setProfile({ ...profile, linkedinUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <button
                    type="submit"
                    className="w-full py-3 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-[#115E59] transition-colors"
                  >
                    {t.saveChanges}
                  </button>
                </button>
              </form>
            </div>

            {/* Privacy Controls */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{t.privacyControls}</h2>
              
              <div className="space-y-4">
                <div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" className="rounded border-gray-300 w-4 h-4" />
                    <span>{t.makePortfolioPublic}</span>
                  </label>
                  <p className="text-xs text-[#667082] mt-1">Allow your projects to be visible to the community</p>
                </div>

                <div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" className="rounded border-gray-300 w-4 h-4" checked />
                    <span>{t.allowContactFromRecruiters}</span>
                  </label>
                  <p className="text-xs text-[#667082] mt-1">Recruiters can contact you via LinkedIn</p>
                </div>

                <div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" className="rounded border-gray-300 w-4 h-4" checked />
                    <span>{t.showGraduationYear}</span>
                  </label>
                  <p className="text-xs text-[#667082] mt-1">Display graduation year on profile</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Opportunities Tab */}
        {studentTab === 'opportunities' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{t.savedOpportunities}</h2>
              
              {loadingData ? (
                <div className="h-20 w-full rounded-2xl bg-gray-200 animate-pulse" />
              ) : opportunities.length === 0 ? (
                <p className="text-[#667082] text-sm">
                  {t.noSavedOpportunities}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {opportunities.map((opp) => (
                    <div
                      key={opp.id}
                      className="bg-[#F7F9FC] rounded-xl border border-[#DCE3EE] p-4 hover:bg-white transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-bg-[#0F766E] text-white text-sm font-medium flex items-center justify-center">
                          {opp.title.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <h3 className="font-display font-medium text-[#0F172A] line-clamp-2">{opp.title}</h3>
                          <p className="text-sm text-[#334155]">{t.organization}: {opp.organizationName}</p>
                        </div>
                      </div>
                      <div className="mt-3 pt-3 border-t border-[#DCE3EE]">
                        <button
                          onClick={() => handleSaveOpportunity(opp.id)}
                          className="text-xs text-[#0F766E] hover:underline cursor-pointer"
                        >
                          {t.saved ? t.saved : t.save}
                        </button>
                        {!opp.savedAt && (
                          <button
                            onClick={() => handleSaveOpportunity(opp.id)}
                            className="text-xs text-[#0F766E] hover:underline cursor-pointer"
                          >
                            {t.save}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add New Opportunity */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{t.addNewOpportunity}</h2>
              
              <form className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#334155] mb-2">{t.opportunityTitle}</label>
                  <input
                    type="text"
                    placeholder="e.g., Google Cloud Scholarship"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-[#334155] mb-2">{t.category}</label>
                  <select
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]/40 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  >
                    <option value="Internship">{t.internship}</option>
                    <option value="Scholarship">{t.scholarship}</option>
                    <option value="Hackathon">{t.hackathon}</option>
                    <option value="Competition">{t.competition}</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-3 rounded-lg bg-[#0F766E] text-white font-medium hover:bg-[#115E59] transition-colors"
                >
                  {t.addOpportunity}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Projects Tab */}
        {studentTab === 'projects' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{t.uploadedProjects}</h2>
              
              {loadingData ? (
                <div className="h-20 w-full rounded-2xl bg-gray-200 animate-pulse" />
              ) : projects.length === 0 ? (
                <p className="text-[#667082] text-sm">
                  {t.noProjectsYet}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {projects.map((project) => (
                    <div
                      key={project.id}
                      className="bg-[#F7F9FC] rounded-xl border border-[#DCE3EE] p-4 hover:bg-white transition-colors"
                    >
                      <h3 className="font-display font-medium text-[#0F172A] line-clamp-2">{project.title}</h3>
                      <p className="text-sm text-[#334155] line-clamp-1">{project.category}</p>
                      <progress
                        value={project.progress}
                        max="100"
                        className="w-full h-2 rounded-md mt-2 bg-gray-200"
                      />
                      <p className="text-xs text-[#667082] mt-1">{project.progress}% {t.views} views</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upload Project */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{t.uploadProject}</h2>
              
              <p className="text-[#667082] mb-4">{t.uploadProjectDesc}</p>
              <button
                type="button"
                className="w-full py-3 rounded-lg bg-[#0F766E] text-white text-sm font-medium hover:bg-[#115E59] transition-colors"
              >
                {t.selectFiles}
              </button>
            </div>
          </div>
        )}

        {/* Analytics Tab */}
        {studentTab === 'analytics' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-[#0F172A] mb-4">{t.performanceAnalytics}</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <div className="p-4 bg-[#F7F9FC] rounded-xl">
                  <p className="text-2xl font-bold text-[#0F172A]">{projects.length}</p>
                  <p className="text-xs text-[#667082]">{t.totalProjects}</p>
                </div>
                <div className="p-4 bg-[#F7F9FC] rounded-xl">
                  <p className="text-2xl font-bold text-[#0F172A]">{opportunities.length}</p>
                  <p className="text-xs text-[#667082]">{t.totalSaved}</p>
                </div>
                <div className="p-4 bg-[#F7F9FC] rounded-xl">
                  <p className="text-2xl font-bold text-[#0F172A]">{notifications.length}</p>
                  <p className="text-xs text-[#667082]">{t.totalNotifications}</p>
                </div>
                <div className="p-4 bg-[#F7F9FC] rounded-xl">
                  <p className="text-2xl font-bold text-[#0F172A]">1,247</p>
                  <p className="text-xs text-[#667082]">{t.profileViews}</p>
                </div>
              </div>
            </div>

            {/* Project Performance Chart Placeholder */}
            <div className="bg-white rounded-2xl border border-[#CBD5E1]/30 p-6 sm:p-8 shadow-sm">
              <h3 className="font-display font-medium text-[#0F172A] mb-4">{t.projectPerformance}</h3>
              <p className="text-[#667082] text-sm">
                {t.performanceChartDesc}
              </p>
              <div className="h-64 w-full bg-gray-200 rounded-xl animate-pulse" aria-hidden="true" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentDashboardPage;