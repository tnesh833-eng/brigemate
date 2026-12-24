export interface OpportunityCategory {
  id: number;
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface Opportunity {
  id: number;
  slug: string;
  title: string;
  organizationName: string;
  organizationLogo: string;
  categoryId: number | null;
  categorySlug: string;
  shortDescription: string;
  overview: string;
  eligibility: string;
  qualification: string;
  requiredSkills: string;
  applicationProcess: string;
  documentsRequired: string;
  location: string;
  applicationMode: string;
  openingDate: string;
  deadline: string;
  officialApplicationUrl: string;
  officialSourceUrl: string;
  lastVerifiedDate: string;
  status: 'Open' | 'Closing Soon' | 'Closed' | string;
  publicationStatus: 'Draft' | 'Published' | 'Scheduled' | 'Closed' | string;
  isFeatured: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LinkedInUser {
  linkedinSub: string;
  email: string;
  fullName: string;
  headline: string;
  avatarUrl: string;
  linkedinProfileUrl: string;
  phone: string;
  isAuthorizedPublisher: boolean;
  role: string;
}

export interface VideoCommentItem {
  id: number;
  videoId: number;
  authorSub: string;
  authorName: string;
  authorAvatar: string;
  authorLinkedinUrl: string;
  content: string;
  createdAt: string;
}

export interface VideoTutorial {
  id: number;
  slug: string;
  title: string;
  youtubeUrl: string;
  videoFileUrl?: string;
  description: string;
  category: string;
  duration: string;
  thumbnailUrl: string;
  opportunityId: number | null;
  opportunityTitle?: string | null;
  opportunitySlug?: string | null;
  authorSub?: string;
  authorName?: string;
  authorAvatar?: string;
  authorLinkedinUrl?: string;
  shareCount?: number;
  likeCount?: number;
  likedByMe?: boolean;
  comments?: VideoCommentItem[];
  publishedDate: string;
  publicationStatus: string;
  isFeatured: boolean;
  createdAt: string;
}

export interface Announcement {
  id: number;
  title: string;
  organizationName: string;
  content: string;
  category: string;
  eligibility: string;
  importantDates: string;
  linkUrl: string;
  youtubeUrl: string;
  lastVerifiedDate: string;
  publishedDate: string;
  expiresAt: string;
  authorSub?: string;
  authorName?: string;
  authorLinkedinUrl?: string;
  isPublished: boolean;
  createdAt: string;
}

export interface WebService {
  id: number;
  slug: string;
  title: string;
  description: string;
  basePriceInr: number;
  eligibleForFreeFirst: boolean;
  deliverables: string[];
  sortOrder: number;
  isActive: boolean;
}

export interface PortfolioProject {
  id: number;
  slug: string;
  title: string;
  category: string;
  clientName: string;
  summary: string;
  liveUrl: string;
  demoUrl: string;
  imageUrl: string;
  techStack: string;
  deliveryYear: string;
  isPublished: boolean;
  createdAt: string;
}

export interface ClientInquiry {
  id: number;
  inquiryCode: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  educationBackground: string;
  linkedinSub?: string;
  linkedinProfileUrl?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  otherLinks?: string[];
  projectTitle: string;
  websiteCategory: string;
  projectDescription: string;
  additionalRequirements?: string;
  requiredPages: string;
  requiredFunctionality: string;
  requiredFeatures: string;
  referenceWebsites: string;
  referenceFiles?: Array<{ name: string; url: string }>;
  pptTopic?: string;
  slideCount?: number;
  preferredDeliveryDate: string;
  isFirstProject: boolean;
  orderNumberForCustomer?: number;
  pricingTier?: string;
  calculatedPriceInr?: number;
  previousProjectRef: string;
  projectSummary: string;
  emailDeliveryStatus: string;
  eligibilityStatus: string;
  sheetsSyncStatus?: string;
  adminNotes: string;
  createdAt: string;
}

export interface ProjectRequirement {
  id: number;
  requirementCode: string;
  fullName: string;
  email: string;
  contactNumber: string;
  whatsappNumber: string;
  projectName: string;
  projectCategory: string;
  projectDescription: string;
  requiredServices: string[];
  technologies: string;
  projectFeatures: string;
  budget: string;
  expectedDeliveryDate: string;
  additionalRequirements: string;
  referenceFiles: Array<{ name: string; url: string }>;
  status: 'New' | 'Reviewing' | 'Contacted' | 'Accepted' | 'Rejected' | 'Completed' | string;
  sheetsSyncStatus: string;
  adminNotes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminNotification {
  id: number;
  type: 'requirement' | 'service_order' | 'showcase' | string;
  referenceId: number;
  referenceCode: string;
  personName: string;
  summary: string;
  isRead: boolean;
  createdAt: string;
}

export interface GoogleSheetLink {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  sheetTabName?: string;
}

export interface GoogleSheetsConfig {
  orders?: GoogleSheetLink;
  showcase?: GoogleSheetLink;
  requirements?: GoogleSheetLink;
  lastSyncedAt?: string;
}

export interface PaymentMilestone {
  id: number;
  projectId: number;
  milestoneNumber: number;
  title: string;
  amountInr: number;
  status: 'Pending' | 'Invoiced' | 'Paid' | string;
  dueDate: string;
  paidAt: string | null;
}

export interface WebsiteProject {
  id: number;
  inquiryId: number | null;
  projectCode: string;
  clientName: string;
  clientEmail: string;
  title: string;
  category: string;
  isFreeFirstProject: boolean;
  totalPriceInr: number;
  thirdPartyCostsNote: string;
  status: string;
  targetDeliveryDate: string;
  milestones: PaymentMilestone[];
  createdAt: string;
}

export interface ContactMessage {
  id: number;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
}

export interface HomepageSectionItem {
  id: string;
  label: string;
  visible: boolean;
  order: number;
}

export interface HomepageConfig {
  heroHeadline: string;
  heroSubheading: string;
  primaryCtaLabel: string;
  primaryCtaLink: string;
  secondaryCtaLabel: string;
  secondaryCtaLink: string;
  heroImageUrl: string;
  welcomeTitle: string;
  welcomeDescription: string;
  whyTitle: string;
  whyDescription: string;
  sections: HomepageSectionItem[];
}

export interface SiteConfig {
  brandName: string;
  tagline: string;
  domainName: string;
  adminNotificationEmail: string;
  officialContactEmail?: string;
  independentDisclaimer: string;
  defaultPaidProjectPriceInr: number;
  milestoneSplitCount: number;
  thirdPartyDisclosure: string;
}

export interface GitHubProjectItem {
  name: string;
  description: string;
  repoUrl: string;
  demoUrl: string;
  techStack: string;
}

export interface FounderExperienceItem {
  role: string;
  organization: string;
  period: string;
  summary: string;
}

export interface FounderCompletedProjectItem {
  title: string;
  category: string;
  summary: string;
  techStack: string;
  demoUrl: string;
  repoUrl: string;
  screenshotUrl: string;
}

export interface FounderProfile {
  fullName: string;
  designation: string;
  brand: string;
  bio: string;
  aboutMe?: string;
  brandStatement: string;
  skills?: string[];
  technicalSkills: string[];
  experience?: FounderExperienceItem[];
  completedProjects?: FounderCompletedProjectItem[];
  achievements?: string[];
  githubProjects: GitHubProjectItem[];
  developmentJourney: string;
  vision: string;
  photoUrl: string;
  showContactPublicly: boolean;
  publicEmail: string;
  publicPhone: string;
  publicLocation: string;
  githubUrl: string;
  linkedinUrl: string;
  youtubeUrl: string;
  websiteUrl: string;
}

export interface AiAgentSettings {
  assistantName: string;
  welcomeMessage: string;
  guidanceTone: string;
  voiceEnabledByDefault: boolean;
  enabled: boolean;
  customInstructions: string;
}

export interface ShowcaseProject {
  id: number;
  submissionCode?: string;
  slug: string;
  title: string;
  category: string;
  technologiesUsed?: string;
  displayName: string;
  isAnonymous: boolean;
  institutionName: string;
  collegeName?: string;
  contactEmail?: string;
  contactNumber?: string;
  showContactEmailPublicly?: boolean;
  authorSub?: string;
  creatorUserId?: string;
  linkedinUrl: string;
  githubUrl: string;
  demoUrl: string;
  summary: string;
  documentation: string;
  documentationFiles?: Array<{ name: string; url: string }>;
  screenshots: string[];
  projectImageUrl?: string;
  creatorProfileImageUrl?: string;
  visibility?: 'public' | 'featured' | 'private' | string;
  moderationStatus: 'Pending Review' | 'Approved' | 'Rejected' | 'Published' | 'Draft' | string;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'PUBLISHED' | 'REJECTED' | string;
  rejectionReason?: string;
  publishedAt?: string | null;
  sheetsSyncStatus?: string;
  adminNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ShowcaseInquiry {
  id: number;
  projectId: number;
  projectTitle?: string;
  senderName: string;
  senderEmail: string;
  organization: string;
  message: string;
  emailDeliveryStatus: string;
  createdAt: string;
}

export interface CommunityComment {
  id: number;
  postId: number;
  authorSub: string;
  authorName: string;
  authorAvatar: string;
  authorLinkedinUrl: string;
  content: string;
  createdAt: string;
}

export interface CommunityPost {
  id: number;
  authorSub: string;
  authorName: string;
  authorAvatar: string;
  authorHeadline: string;
  authorLinkedinUrl: string;
  category: 'Project Update' | 'Achievement' | 'Technical Post' | string;
  content: string;
  imageUrl: string;
  shareCount: number;
  likeCount: number;
  likedByMe: boolean;
  comments: CommunityComment[];
  moderationStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface PptSlideItem {
  slideNumber: number;
  heading: string;
  bullets: string[];
  visualCue: string;
  speakerNotes: string;
}

export interface PptOutlineDeck {
  title: string;
  subtitle: string;
  slideCount: number;
  slides: PptSlideItem[];
}

export interface AptitudeQuestion {
  id: number;
  companyName: string;
  topic: string;
  difficulty: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  isActive: boolean;
  createdAt: string;
}

export interface FeaturedProjectItem {
  id: 'rathima' | 'rankholder';
  name: string;
  category: string;
  shortDescription: string;
  fullDescription: string;
  logoUrl: string;
  screenshots: string[];
  technologyOverview: string;
  demoUrl: string;
  websiteUrl: string;
}

export interface FeaturedProjectsConfig {
  rathima: FeaturedProjectItem;
  rathimaWorkflowInstructions: string;
  rankholder: FeaturedProjectItem;
  rankholderCompanies: string[];
  rankholderAiQuestionSettings: {
    defaultQuestionCount: number;
    enableVoiceInteraction: boolean;
    customInstructions: string;
  };
}

export interface BootstrapData {
  categories: OpportunityCategory[];
  services: WebService[];
  homepage: HomepageConfig;
  site: SiteConfig;
  founder: FounderProfile;
  aiAgentSettings: AiAgentSettings;
  featuredProjects: FeaturedProjectsConfig;
  opportunities: Opportunity[];
  videos: VideoTutorial[];
  announcements: Announcement[];
  portfolio: PortfolioProject[];
}

export const VIDEO_CATEGORIES = [
  'Website Development Tutorials',
  'Student Project Walkthroughs',
  'Portfolio & Design Tips',
  'PPT & Document Guides',
  'Competition & Event Recaps',
  'Tech Career Insights',
] as const;

export const PROGRAM_CATEGORIES = [
  'Technology Announcements',
  'Student Opportunities',
  'Competitions',
  'Events',
  'Workshops',
  'Educational Updates',
] as const;

export const COMMUNITY_CATEGORIES = [
  'Project Update',
  'Achievement',
  'Technical Post',
] as const;

export const SHOWCASE_CATEGORIES = [
  'Web Application',
  'Portfolio Website',
  'Full-Stack Platform',
  'Student Capstone',
  'Open Source Tool',
  'UI/UX Prototype',
] as const;

export const APTITUDE_TOPICS = [
  'Quantitative Aptitude',
  'Logical Reasoning',
  'Verbal Ability',
  'Problem Solving',
] as const;

export const DIGITAL_SERVICE_OPTIONS = [
  'Project Development',
  'Website Development',
  'Portfolio Development',
  'PPT Presentation Creation',
  'Document Writing & Creation',
  'Custom Website Development / Build My Website',
] as const;

export const REQUIREMENT_CATEGORIES = [
  'Web Application',
  'Portfolio Website',
  'Academic / Capstone Project',
  'Business / Startup Website',
  'PPT Presentation & Slides',
  'Technical / Academic Document',
  'AI / Automation System',
  'Custom Software Build',
] as const;

export const REQUIREMENT_STATUSES = [
  'New',
  'Reviewing',
  'Contacted',
  'Accepted',
  'Rejected',
  'Completed',
] as const;

export interface CallBooking {
  id: number;
  bookingCode: string;
  fullName: string;
  email: string;
  phone: string;
  whatsappNumber: string;
  callTopic: string;
  meetingMode: string;
  preferredDate: string;
  preferredTimeSlot: string;
  notes: string;
  status: 'Requested' | 'Confirmed' | 'Completed' | 'Cancelled' | string;
  adminNotes: string;
  createdAt: string;
  updatedAt?: string;
}

export const CALL_BOOKING_TOPICS = [
  'Website Development Consultation',
  'Portfolio Website Planning',
  'Academic / Capstone Project Scoping',
  '8–16 Slide PPT & Documentation',
  'Custom Web Application / AI Workflow',
  'General IDEA BRIDGE Discovery Call',
] as const;

export const CALL_MEETING_MODES = [
  'Google Meet',
  'Phone Call',
  'WhatsApp Call',
] as const;

export const CALL_TIME_SLOTS = [
  '10:00 AM – 11:00 AM IST',
  '12:00 PM – 01:00 PM IST',
  '03:00 PM – 04:00 PM IST',
  '05:30 PM – 06:30 PM IST',
  '07:30 PM – 08:30 PM IST',
] as const;

export const CALL_BOOKING_STATUSES = [
  'Requested',
  'Confirmed',
  'Completed',
  'Cancelled',
] as const;
