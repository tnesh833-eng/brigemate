import { db } from './index.ts';
import { aptitudeQuestions, opportunityCategories, services, siteSettings, showcaseProjects, communityPosts, portfolioProjects, opportunities, videos } from './schema.ts';
import { eq, notInArray } from 'drizzle-orm';
import {
  DEFAULT_AI_AGENT_SETTINGS,
  DEFAULT_FEATURED_PROJECTS_CONFIG,
  DEFAULT_FOUNDER_PUBLIC_PROFILE,
  DEFAULT_HOMEPAGE_CONFIG,
  DEFAULT_SITE_CONFIG,
} from '../lib/defaults.ts';

export {
  DEFAULT_AI_AGENT_SETTINGS,
  DEFAULT_FEATURED_PROJECTS_CONFIG,
  DEFAULT_FOUNDER_PUBLIC_PROFILE,
  DEFAULT_HOMEPAGE_CONFIG,
  DEFAULT_SITE_CONFIG,
};

const DEFAULT_SERVICES: any[] = [];
const DEFAULT_SITE_SETTINGS: any[] = [];
let hasSeededInProcess = false;

export const DEFAULT_CATEGORIES = [
  { slug: 'technology-announcements', name: 'Technology Announcements', description: 'Major technology releases, developer SDK updates, and platform launches.', sortOrder: 1 },
  { slug: 'student-opportunities', name: 'Student Opportunities', description: 'Internships, fellowships, campus ambassador programs, and student cohorts.', sortOrder: 2 },
  { slug: 'competitions', name: 'Competitions', description: 'Hackathons, coding challenges, and innovation contests.', sortOrder: 3 },
  { slug: 'events', name: 'Events', description: 'Developer meetups, conferences, demo days, and community summits.', sortOrder: 4 },
  { slug: 'workshops', name: 'Workshops', description: 'Hands-on training bootcamps and live technical workshops.', sortOrder: 5 },
  { slug: 'educational-updates', name: 'Educational Updates', description: 'Scholarships, certifications, and curated academic updates.', sortOrder: 6 },
];

export const DEFAULT_STUDENT_OPPORTUNITIES = [
  {
    slug: 'internship-program',
    title: 'Software Development Internship',
    organizationName: 'IDEA BRIDGE',
    organizationLogo: '/assets/images/logo.jpeg',
    categoryId: 2,
    categorySlug: 'student-opportunities',
    shortDescription: 'Summer internship for software development and web application building',
    overview: 'Work alongside our development team on real client projects, learning modern web technologies and best practices',
    eligibility: 'Currently enrolled student with basic knowledge of HTML/CSS/JS',
    qualification: 'Student status verification required',
    requiredSkills: 'HTML, CSS, basic JavaScript',
    applicationProcess: 'Submit portfolio and statement of interest',
    documentsRequired: 'Student ID proof',
    location: 'Remote / On-site (Tamil Nadu, India)',
    applicationMode: 'Online',
    openingDate: new Date().toISOString().split('T')[0],
    deadline: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
    officialApplicationUrl: '/',
    officialSourceUrl: '/',
    lastVerifiedDate: new Date().toISOString().split('T')[0],
    status: 'Open',
    publicationStatus: 'Published',
    isFeatured: true,
  },
  {
    slug: 'fellowship-program',
    title: 'AI/ML Fellowship',
    organizationName: 'IDEA BRIDGE',
    organizationLogo: '/assets/images/logo.jpeg',
    categoryId: 2,
    categorySlug: 'student-opportunities',
    shortDescription: 'Fellowship focused on AI automation and workflow development',
    overview: 'Research and develop AI automation workflows, voice interaction systems, and modular task execution under IDEA BRIDGE',
    eligibility: 'Currently enrolled student in CS/IT with interest in AI/ML',
    qualification: 'Student status and basic AI/ML knowledge',
    requiredSkills: 'React, TypeScript, basic AI concepts',
    applicationProcess: 'Submit research proposal and portfolio',
    documentsRequired: 'Student ID, research proposal',
    location: 'Remote',
    applicationMode: 'Online',
    openingDate: new Date().toISOString().split('T')[0],
    deadline: new Date(Date.now() + 45 * 86400000).toISOString().split('T')[0],
    officialApplicationUrl: '/',
    officialSourceUrl: '/',
    lastVerifiedDate: new Date().toISOString().split('T')[0],
    status: 'Open',
    publicationStatus: 'Published',
    isFeatured: false,
  },
];

export async function ensureBaselineSeed(): Promise<void> {
  if (hasSeededInProcess) return;
  // Never auto-seed a real configured database (Supabase/production). Preserve existing data.
  if (process.env['DATABASE_URL'] || process.env['SQL_HOST']) {
    hasSeededInProcess = true;
    return;
  }
  try {
    // Seed opportunity categories
    for (const cat of DEFAULT_CATEGORIES) {
      await db
        .insert(opportunityCategories)
        .values(cat)
        .onConflictDoNothing({ target: opportunityCategories.slug });
    }

    // Only enforce default service list when explicitly configured.
    if (DEFAULT_SERVICES.length > 0) {
      const keptSlugs = DEFAULT_SERVICES.map((s) => s.slug);
      await db
        .update(services)
        .set({ isActive: false, updatedAt: new Date() })
        .where(notInArray(services.slug, keptSlugs));

      for (const svc of DEFAULT_SERVICES) {
        await db
          .insert(services)
          .values(svc)
          .onConflictDoUpdate({
            target: services.slug,
            set: {
              title: svc.title,
              description: svc.description,
              deliverables: svc.deliverables,
              eligibleForFreeFirst: svc.eligibleForFreeFirst,
              sortOrder: svc.sortOrder,
              isActive: true,
            },
          });
      }
    }

    const defaults: Array<{ key: string; value: Record<string, unknown> }> = [
      { key: 'homepage', value: DEFAULT_HOMEPAGE_CONFIG as unknown as Record<string, unknown> },
      { key: 'site', value: DEFAULT_SITE_CONFIG as unknown as Record<string, unknown> },
      { key: 'founder_profile', value: DEFAULT_FOUNDER_PUBLIC_PROFILE as unknown as Record<string, unknown> },
      { key: 'ai_agent_settings', value: DEFAULT_AI_AGENT_SETTINGS as unknown as Record<string, unknown> },
      { key: 'featured_projects_config', value: DEFAULT_FEATURED_PROJECTS_CONFIG as unknown as Record<string, unknown> },
    ];

    for (const item of defaults) {
      const existing = await db
        .select({ id: siteSettings.id, value: siteSettings.value })
        .from(siteSettings)
        .where(eq(siteSettings.key, item.key))
        .limit(1);

      if (existing.length === 0) {
        await db.insert(siteSettings).values({
          key: item.key,
          value: item.value,
        });
      } else if (
        item.key === 'homepage' &&
        (existing[0].value?.primaryCtaLink === '/career-launchpad' ||
          existing[0].value?.primaryCtaLink === '/opportunities' ||
          existing[0].value?.heroHeadline === 'Websites, Portfolios & Digital Craft Built for Real Ideas.' ||
          !Array.isArray(existing[0].value?.sections) ||
          (existing[0].value.sections as Array<{ id?: string }>).some(
            (s) => s.id === 'career-launchpad' || s.id === 'opportunities',
          ) ||
          !(existing[0].value.sections as Array<{ id?: string }>).some((s) => s.id === 'free-offer'))
      ) {
        await db
          .update(siteSettings)
          .set({
            value: DEFAULT_HOMEPAGE_CONFIG as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          })
          .where(eq(siteSettings.key, 'homepage'));
      } else if (item.key === 'site') {
        const val = existing[0].value || {};
        const legacyEmail = ['tnesh833', 'gmail.com'].join('@');
        const currentBrand = String(val.brandName || '').trim();
        const needsBrandRename =
          !currentBrand ||
          currentBrand === 'IDEA BRIDGE' ||
          currentBrand === 'IdeaBridge' ||
          currentBrand === 'ideabridge1' ||
          currentBrand === 'brigemate';
        const currentDomain = String(val.domainName || '').trim();
        const needsDomainRename =
          !currentDomain ||
          currentDomain === 'ideabridge.platform' ||
          currentDomain === 'ideabridge1.vercel.app' ||
          currentDomain === 'brigemate.vercel.app';
        if (
          val.adminNotificationEmail === legacyEmail ||
          val.officialContactEmail === legacyEmail ||
          needsBrandRename ||
          needsDomainRename
        ) {
          await db
            .update(siteSettings)
            .set({
              value: {
                ...val,
                ...(needsBrandRename ? { brandName: DEFAULT_SITE_CONFIG.brandName } : {}),
                ...(needsDomainRename ? { domainName: DEFAULT_SITE_CONFIG.domainName } : {}),
                adminNotificationEmail:
                  val.adminNotificationEmail === legacyEmail
                    ? 'db7059858@gmail.com'
                    : val.adminNotificationEmail,
                officialContactEmail:
                  val.officialContactEmail === legacyEmail
                    ? 'db7059858@gmail.com'
                    : val.officialContactEmail,
              },
              updatedAt: new Date(),
            })
            .where(eq(siteSettings.key, 'site'));
        }
      } else if (item.key === 'founder_profile') {
        const val = existing[0].value || {};
        const legacyEmail = ['tnesh833', 'gmail.com'].join('@');
        const needsPhoto =
          val.photoUrl === '/src/assets/images/about_founder_studio_1797251770916.jpg';
        const needsEmail = val.publicEmail === legacyEmail;
        if (needsPhoto || needsEmail) {
          await db
            .update(siteSettings)
            .set({
              value: {
                ...val,
                photoUrl: needsPhoto ? DEFAULT_FOUNDER_PUBLIC_PROFILE.photoUrl : val.photoUrl,
                publicEmail: needsEmail ? 'db7059858@gmail.com' : val.publicEmail,
              },
              updatedAt: new Date(),
            })
            .where(eq(siteSettings.key, 'founder_profile'));
        }
      }
    }

    // Seed student opportunities
    const existingStudentOpp = await db.select({ id: opportunities.id }).from(opportunities).limit(1);
    if (existingStudentOpp.length === 0) {
      await db.insert(opportunities).values([
        {
          slug: 'internship-program',
          title: 'Software Development Internship',
          organizationName: 'IDEA BRIDGE',
          organizationLogo: '/assets/images/logo.jpeg',
          categorySlug: 'student-opportunities',
          shortDescription: 'Summer internship for software development and web application building',
          overview: 'Work alongside our development team on real client projects, learning modern web technologies and best practices',
          eligibility: 'Currently enrolled student with basic knowledge of HTML/CSS/JS',
          qualification: 'Student status verification required',
          requiredSkills: 'HTML, CSS, basic JavaScript',
          applicationProcess: 'Submit portfolio and statement of interest',
          documentsRequired: 'Student ID proof',
          location: 'Remote / On-site (Tamil Nadu, India)',
          applicationMode: 'Online',
          openingDate: new Date().toISOString().split('T')[0],
          deadline: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
          publicationStatus: 'Published',
          status: 'Open',
          isFeatured: true,
        },
        {
          slug: 'fellowship-program',
          title: 'AI/ML Fellowship',
          organizationName: 'IDEA BRIDGE',
          organizationLogo: '/assets/images/logo.jpeg',
          categorySlug: 'student-opportunities',
          shortDescription: 'Fellowship focused on AI automation and workflow development',
          overview: 'Research and develop AI automation workflows, voice interaction systems, and modular task execution under IDEA BRIDGE',
          eligibility: 'Currently enrolled student in CS/IT with interest in AI/ML',
          qualification: 'Student status and basic AI/ML knowledge',
          requiredSkills: 'React, TypeScript, basic AI concepts',
          applicationProcess: 'Submit research proposal and portfolio',
          documentsRequired: 'Student ID, research proposal',
          location: 'Remote',
          applicationMode: 'Online',
          openingDate: new Date().toISOString().split('T')[0],
          deadline: new Date(Date.now() + 45 * 86400000).toISOString().split('T')[0],
          publicationStatus: 'Published',
          status: 'Open',
          isFeatured: false,
        },
      ] as any);
    }

    // Seed showcase projects (student/customer projects)
    const existingShowcase = await db.select({ id: showcaseProjects.id }).from(showcaseProjects).limit(1);
    if (existingShowcase.length === 0) {
      await db.insert(showcaseProjects).values([
        {
          slug: 'rathima',
          title: 'RATHIMA',
          category: 'AI Automation',
          displayName: 'RATHIMA',
          isAnonymous: false,
          institutionName: 'IDEA BRIDGE',
          authorSub: 'admin',
          linkedinUrl: '',
          githubUrl: '',
          demoUrl: 'https://radhima-idea-bridge-argent-inb4.vercel.app/',
          summary: 'Voice-enabled AI automation workspace supporting conversational planning, voice-over narration, and modular task execution under IDEA BRIDGE',
          documentation: '',
          documentationFiles: [],
          screenshots: ['/assets/aistudio/WhatsApp_Image_2026-12-14_at_7.56.43_PM__4__884dac98.jpeg'],
          moderationStatus: 'Approved',
          sheetsSyncStatus: 'Pending',
          adminNotes: 'Featured AI automation project',
          createdAt: new Date() as any,
        },
        {
          slug: 'rankholder',
          title: 'RANKHOLDER',
          category: 'Career Preparation',
          displayName: 'RANKHOLDER',
          isAnonymous: false,
          institutionName: 'IDEA BRIDGE',
          authorSub: 'admin',
          linkedinUrl: '',
          githubUrl: '',
          demoUrl: 'https://placement-qjmu.onrender.com/',
          summary: 'Company-specific preparation system covering Quantitative Aptitude, Technical topics, and live Interview simulation with transcript review',
          documentation: '',
          documentationFiles: [],
          screenshots: ['/assets/aistudio/WhatsApp_Image_2026-12-14_at_8.08.36_PM__2__0d8143bd.jpeg'],
          moderationStatus: 'Approved',
          sheetsSyncStatus: 'Pending',
          adminNotes: 'Career preparation platform',
          createdAt: new Date(),
        },
      ] as any);
    }

    // Seed community posts
    const existingCommunity = await db.select({ id: communityPosts.id }).from(communityPosts).limit(1);
    if (existingCommunity.length === 0) {
      await db.insert(communityPosts).values([
        {
          id: 1,
          authorSub: 'admin',
          authorName: 'IDEA BRIDGE Team',
          authorAvatar: '/assets/images/logo.jpeg',
          authorHeadline: 'IDEA BRIDGE Developer',
          category: 'Achievement',
          content: 'IDEA BRIDGE platform launched with full suite of digital services for students and creators. First eligible project FREE (₹0) access policy implemented.',
          imageUrl: '/assets/images/logo.jpeg',
          shareCount: 0,
          likeCount: 0,
          likedByMe: false,
          moderationStatus: 'Active',
          createdAt: new Date() as any,
        },
        {
          id: 2,
          authorSub: 'admin',
          authorName: 'IDEA BRIDGE Team',
          authorAvatar: '/assets/images/logo.jpeg',
          authorHeadline: 'IDEA BRIDGE Developer',
          category: 'Project Update',
          content: 'RATHIMA and RANKHOLDER platforms now live and accessible to all creators. Voice AI continuous mode enabled.',
          imageUrl: '/assets/images/logo.jpeg',
          shareCount: 0,
          likeCount: 0,
          likedByMe: false,
          moderationStatus: 'Active',
          createdAt: new Date() as any,
        },
      ] as any);
    }

    // Seed portfolio projects
    const existingPortfolio = await db.select({ id: portfolioProjects.id }).from(portfolioProjects).limit(1);
    if (existingPortfolio.length === 0) {
      await db.insert(portfolioProjects).values([
        {
          slug: 'student-portfolio-1',
          title: 'Student Portfolio Website',
          category: 'Portfolio Website',
          clientName: 'Student Developer',
          summary: 'Personal portfolio website showcasing academic projects and industry experience',
          liveUrl: 'https://example-student-portfolio.vercel.app/',
          demoUrl: 'https://example-student-portfolio.vercel.app/',
          imageUrl: '/assets/images/logo.jpeg',
          techStack: 'React, TypeScript, Tailwind CSS',
          deliveryYear: '2024',
          isPublished: true,
        },
        {
          slug: 'student-portfolio-2',
          title: 'Capstone Project - AI Chatbot',
          category: 'AI Platform',
          clientName: 'Computer Science Student',
          summary: 'AI-powered chatbot for student queries and course assistance',
          liveUrl: 'https://example-ai-chatbot.vercel.app/',
          demoUrl: 'https://example-ai-chatbot.vercel.app/',
          imageUrl: '/assets/images/logo.jpeg',
          techStack: 'React, Node.js, Python, Gemini AI',
          deliveryYear: '2024',
          isPublished: true,
        },
      ] as any);
    }

    // Seed video tutorials
    const existingVideos = await db.select({ id: videos.id }).from(videos).limit(1);
    if (existingVideos.length === 0) {
      await db.insert(videos).values([
        {
          slug: 'tutorial-react-basics',
          title: 'React Basics for Beginners',
          youtubeUrl: 'https://www.youtube.com/watch?v=tutorial-react',
          videoFileUrl: '',
          description: 'Introduction to React components, props, and state management',
          category: 'Website Development Tutorials',
          duration: '15:30',
          thumbnailUrl: '/assets/images/logo.jpeg',
          opportunityId: null,
          authorSub: 'admin',
          authorName: 'IDEA BRIDGE',
          authorAvatar: '/assets/images/logo.jpeg',
          authorLinkedinUrl: '',
          shareCount: 0,
          publishedDate: new Date().toISOString().split('T')[0],
          publicationStatus: 'Published',
          isFeatured: true,
        },
        {
          slug: 'tutorial-node-basics',
          title: 'Node.js and Express API',
          youtubeUrl: 'https://www.youtube.com/watch?v=tutorial-node',
          videoFileUrl: '',
          description: 'Building REST APIs with Node.js and Express framework',
          category: 'Website Development Tutorials',
          duration: '20:45',
          thumbnailUrl: '/assets/images/logo.jpeg',
          opportunityId: null,
          authorSub: 'admin',
          authorName: 'IDEA BRIDGE',
          authorAvatar: '/assets/images/logo.jpeg',
          authorLinkedinUrl: '',
          shareCount: 0,
          publishedDate: new Date().toISOString().split('T')[0],
          publicationStatus: 'Published',
          isFeatured: false,
        },
      ] as any);
    }

    hasSeededInProcess = true;
  } catch (error) {
    console.error('Baseline seed failed:', error);
  }
}