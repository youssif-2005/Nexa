/** Shared data models. The real backend must return these shapes. */

export type Tone = 'friendly' | 'formal' | 'youthful' | 'premium';
export type ContentLanguage = 'egyptian' | 'msa' | 'english';
export type BusinessType = 'cafe' | 'restaurant' | 'pharmacy' | 'online_store' | 'services' | 'other';

/** How the brand looks and sounds (CLAUDE.md section 3). */
export interface BrandKit {
  brand_name: string;
  business_type: BusinessType;
  colors: { primary: string; secondary: string; accent: string };
  fonts: { heading: string; body: string };
  tone: Tone;
  language: ContentLanguage;
  style: string;
  logo_url: string;
}

export type BrandColors = BrandKit['colors'];

/** What the business is (kept apart from the Brand Kit). */
export interface BusinessProfile {
  name: string;
  type: BusinessType;
  description: string;
  city: string;
  offering: 'products' | 'services' | 'both';
  website?: string;
  audience: { ageRange: [number, number]; interests: string[]; area: string };
  goal: 'sales' | 'followers' | 'messages' | 'awareness';
  monthlyBudget?: number;
  competitors: string[];
}

/** A font pairing the Brand Kit can use (names match the self-hosted fonts). */
export interface FontPairing {
  id: string;
  heading: string;
  body: string;
}

/** Result of the (mock) AI logo analysis in onboarding Path A. */
export interface LogoAnalysis {
  colors: { primary: string; secondary: string; accent: string };
  styleTags: string[];
  tone: Tone;
  /** True when the colors could not be read reliably; the UI then asks for manual colors. */
  lowConfidence: boolean;
}

/** Options proposed by the (mock) AI brand builder in onboarding Path B. */
export interface BrandProposal {
  /** Generated placeholder logo styles (rendered in the UI from the brand name). */
  logos: ('monogram' | 'wordmark' | 'badge')[];
  palettes: { primary: string; secondary: string; accent: string }[];
  fonts: FontPairing[];
  tone: Tone;
  styleTags: string[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  phone?: string;
  plan: 'free' | 'pro' | 'business';
  /** From the backend session: the two required onboarding steps are done. */
  onboardingComplete?: boolean;
  workspace?: { id: string; name: string; role: 'owner' | 'editor' | 'viewer'; plan: 'free' | 'pro' | 'business'; timezone: string; onboardingComplete: boolean };
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  /** Egyptian mobile (WhatsApp), optional. */
  phone?: string;
  plan?: 'free' | 'pro' | 'business';
}

export interface Credits {
  used: number;
  total: number;
  renewsAt: string;
}

export type NotificationKind = 'approval' | 'occasion' | 'publish_failed' | 'credits_low' | 'autopilot_stopped' | 'message' | 'support' | 'video_ready' | 'video_failed';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  /** Values interpolated into the translated message. */
  params: Record<string, string | number>;
  createdAt: string;
  read: boolean;
  href: string;
}

export type Platform = 'telegram' | 'facebook' | 'instagram' | 'whatsapp';
export type PostStatus = 'draft' | 'pending' | 'scheduled' | 'published' | 'failed' | 'missed';

export interface ScheduledPost {
  id: string;
  caption: string;
  /** "image:<id>" for an Image Studio image, or a URL. */
  imageUrl?: string;
  platform: Platform;
  scheduledAt: string;
  status: PostStatus;
  /** Who made it: the owner, Autopilot, or an occasion campaign. */
  source?: 'manual' | 'autopilot' | 'occasion';
  /** Religious or national occasion: always waits for approval. */
  sensitive?: boolean;
  /** The occasion campaign this post belongs to. */
  occasionId?: string;
  /** Why a post is missed or failed: paused, not_approved_in_time, unknown_outcome, not_connected, ... */
  failReason?: string;
  /** Bumped on every edit (old approvals and jobs no longer apply). */
  version?: number;
  publishedAt?: string;
}

export type OccasionType = 'religious' | 'national' | 'social' | 'commercial' | 'global' | 'business';

export interface Occasion {
  id: string;
  nameKey: string;
  date: string;
  type: OccasionType;
  businessTypes: BusinessType[] | 'all';
  /** Religious and national occasions always need approval. */
  sensitive: boolean;
  /** The date depends on moon sighting, so it may move by a day. */
  approximate?: boolean;
}

export interface SalesRecord {
  product: string;
  units: number;
  revenue: number;
  month: string;
}

/** Why the Data Analyst refused a file (each has an owner-friendly message in analyst.failReason). */
export type DataFailReason = 'corrupted' | 'empty' | 'macros' | 'too_big' | 'too_many_rows' | 'too_many_columns' | 'too_many_sheets' | 'timeout' | 'unsupported';

export interface UploadedFile {
  id: string;
  name: string;
  sizeBytes: number;
  kind: 'xlsx' | 'csv' | 'docx';
  status: 'uploading' | 'analyzing' | 'ready' | 'failed';
  uploadedAt: string;
  /** Why a file failed, shown with a Retry button. */
  failReason?: DataFailReason | null;
  /** Where the backend serves the file (files uploaded to the real API). */
  url?: string;
}

export type PlanId = 'free' | 'pro' | 'business';

/** Placeholder pricing (demo only, no real payment). */
export interface Plan {
  id: PlanId;
  monthlyPrice: number;
  /** Price per month when billed yearly. */
  yearlyMonthlyPrice: number;
  credits: number;
  recommended?: boolean;
  /** Feature ids shown on the card (translated in marketing.pricing.features). */
  highlights: string[];
}

/** One row of the comparison table: a value per plan (true/false or a number). */
export interface PlanFeatureRow {
  id: string;
  values: Record<PlanId, boolean | number | 'unlimited'>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  /** Small chart or table shown under an answer (rendered by the screen that owns the chat). */
  attachment?: string;
  /** True while the answer is still being written (streamed). */
  streaming?: boolean;
  /** MINTA Assistant: an action card under the answer that hands the result to another tool. */
  card?: AssistantCard;
  /** MINTA Assistant: follow-up prompts shown as chips under the latest answer. */
  followUps?: string[];
}

/** A "this week" recommendation on the dashboard. Text is translated from kind + params. */
export interface Suggestion {
  id: string;
  kind: 'post_top_product' | 'best_time' | 'occasion' | 'first_post' | 'connect_telegram';
  params: Record<string, string | number>;
  href: string;
}

/** Short summary of the last analyzed file, shown on the dashboard. */
export interface DataInsight {
  fileName: string;
  analyzedAt: string;
  records: SalesRecord[];
  /** Revenue of the whole file (the records may be only the top products). */
  revenueTotal?: number;
}

/** Everything the dashboard needs in one call. */
export interface DashboardSummary {
  /** True for an account that has not used the tools yet: the dashboard shows a setup checklist. */
  isNewAccount: boolean;
  stats: { scheduledPosts: number; pendingApprovals: number; newMessages: number };
  /** Change vs last week, as fractions (0.25 = +25%). */
  trends: { scheduledPosts?: number; newMessages?: number };
  insight: DataInsight | null;
  suggestions: Suggestion[];
  setup: { brandKit: boolean; telegram: boolean; dataFile: boolean; firstPost: boolean; autopilot: boolean; competitors: boolean };
}

/** The home page's numbers, all counted by the server from this account's own rows. */
export interface Overview {
  /** The last 7 days (today last): customer messages, and how many were handed to the owner (orders, special requests). */
  week: { date: string; messages: number; handed: number }[];
  /** The same 7 days, next to the 7 days before them. */
  totals: { messages: number; messagesBefore: number; replies: number; aiReplies: number; published: number; publishedBefore: number; images: number };
  /** The posts as they are now. */
  posts: { draft: number; pending: number; scheduled: number; published: number; stuck: number };
  /** What happened to the posts prepared in the last `days` days. */
  funnel: { days: number; prepared: number; approved: number; published: number };
  /** Posts published in the last 30 days, per channel. */
  channels: Partial<Record<ContentPlatform, number>>;
  /** Customer chats waiting for the owner. */
  needsYou: number;
}

export interface MonthlyPoint {
  /** YYYY-MM */
  month: string;
  revenue: number;
}

export interface WeekdayPoint {
  /** 0 = Sunday */
  day: number;
  orders: number;
}

export type InsightKind = 'top_product' | 'growth' | 'decline' | 'best_day' | 'low_product' | 'doc_praise' | 'doc_request';

/** One highlighted finding. Text is translated from kind + params. */
export interface AnalysisInsight {
  kind: InsightKind;
  tone: 'positive' | 'attention';
  params: Record<string, string | number>;
}

/** Generic stats for one column of a non-sales sheet ('table' kind). */
export interface TableColumnStats {
  name: string;
  type: 'number' | 'date' | 'text';
  filled: number;
  missing: number;
  sum?: number;
  mean?: number | null;
  min?: number | null;
  max?: number | null;
  from?: string;
  to?: string;
  distinct?: number;
  top?: { value: string; count: number }[];
}

/** What the analyst returns for a file (numbers computed on the server, in code). */
export interface FileAnalysis {
  fileId: string;
  /** Sales sheets get numbers and charts; other sheets get column stats; Word documents get a summary and findings. */
  kind: 'sales' | 'table' | 'document';
  rows: number;
  /** Rows we could not use (totals rows, rows with no product or amount). */
  skippedRows?: number;
  /** The model's summary sentence; missing when the model was unavailable (the screen uses its template). */
  summaryText?: string | null;
  table?: { columns: TableColumnStats[] };
  findings?: string[];
  period?: { from: string; to: string } | null;
  metrics?: { revenue: number; orders: number; avgOrder: number; topProduct: string; growth: number };
  byProduct?: SalesRecord[];
  byMonth?: MonthlyPoint[];
  byWeekday?: WeekdayPoint[];
  document?: { pages: number; responses: number };
  insights: AnalysisInsight[];
}

export type AnswerIntent = 'top_product' | 'best_day' | 'growth' | 'decline' | 'low_product' | 'document' | 'unknown';

/** An answer from "chat with your data", computed on the server. `text` is the model's sentence (C3);
 * without it the screen writes the sentence from intent + params. */
export interface AnalystAnswer {
  text?: string;
  intent: AnswerIntent;
  params: Record<string, string | number>;
  attachment?: 'products' | 'weekdays' | 'months' | 'table';
}

// ---------- Content Studio ----------

export type ContentKind = 'post' | 'ad' | 'reel' | 'hashtags';
export type ContentPlatform = 'instagram' | 'facebook' | 'telegram';
export type ContentGoal = BusinessProfile['goal'];

/** What the owner asks for; tone and language default from the Brand Kit. */
export interface ContentBrief {
  kind: ContentKind;
  topic: string;
  platform: ContentPlatform;
  goal: ContentGoal;
  tone: Tone;
  language: ContentLanguage;
}

/** One generated result. Fields used depend on the kind. */
export interface ContentVariant {
  id: string;
  kind: ContentKind;
  /** Post caption, ad primary text, or reel caption. Empty for hashtag sets. */
  text: string;
  /** Ad headline, or the name of a hashtag set. */
  headline?: string;
  /** Ad call to action button text. */
  cta?: string;
  /** Reel: first 3 seconds and the shots that follow. */
  hook?: string;
  scenes?: string[];
  durationSec?: number;
  hashtags: string[];
}

export interface SavedContent extends ContentVariant {
  brief: ContentBrief;
  savedAt: string;
}

/** Credits each generation costs, shown before generating. */
export const contentCost: Record<ContentKind, number> = { post: 1, ad: 1, reel: 2, hashtags: 1 };

/** One try at turning a saved reel idea into a clip (made in the background). */
export interface ReelVideo {
  id: string;
  contentId: string;
  status: 'queued' | 'generating' | 'ready' | 'failed';
  seconds: number;
  productId: string | null;
  /** A free sample, made while no video model is connected. */
  demo: boolean;
  error: string | null;
  url: string | null;
  createdAt: string;
}

export interface VideoOptions {
  demo: boolean;
  /** Made from the product's own pictures, not by a video model. */
  standard: boolean;
  /** What the connected model can make, with the credits of each length. */
  lengths: { seconds: number; credits: number }[];
}

// ---------- Image Studio ----------

export type ImageRatio = 'post' | 'story' | 'cover';
export type ImageStyle = 'minimal' | 'bold' | 'photo' | 'illustration' | 'festive';

export interface ImageRequest {
  prompt: string;
  ratio: ImageRatio;
  style: ImageStyle;
  useBrand: boolean;
  /** The logo on the picture: off by default (the same rule as the product ads). */
  logo?: boolean;
}

export type OverlayPosition = 'top' | 'center' | 'bottom';

/** The words printed on an image; editing them redraws the image without a new generation. */
export interface ImageOverlay {
  text: string;
  position: OverlayPosition;
}

/**
 * A generated image. The backend returns `url` (the final picture with the text and logo burned in);
 * images without `url` (still-mocked occasion campaigns) are drawn in the browser from these fields.
 */
export interface GeneratedImage extends ImageRequest {
  id: string;
  seed: number;
  /** Colors the image was made with (brand colors, or the style's own palette). */
  colors: { primary: string; secondary: string; accent: string };
  brandName: string;
  logoUrl: string;
  url?: string;
  /** The provider's picture before the overlay. */
  baseUrl?: string;
  overlay?: ImageOverlay;
  createdAt: string;
}

export const imageCost = 2;
export const imagesPerRun = 4;

/** Ads with the real product. Code designs are free (always 4); each AI picture costs this many credits. */
export const productAdAiCost = 1;
export type ProductAdMode = 'real_photo' | 'ai_same' | 'ai_scene';
export type ProductAdFormat = '1:1' | '4:5' | '9:16';
export interface ProductAdRequest {
  photoId?: string;
  format?: ProductAdFormat;
  templateIds?: string[];
  text: { headline: boolean; headlineText?: string; price: boolean; tagline: boolean; taglineText?: string; cta: boolean; ctaText?: string };
  mode: ProductAdMode;
  /** Code path only: the owner's Ad Templates, or the design engine's ideas. */
  style: 'template' | 'quick';
  logo: boolean;
  /** AI path only: 1 to 4 pictures. */
  count: number;
  closeness: 'close' | 'balanced' | 'bold';
  /** AI paths: an ad shoot, or a real-life photo like the owner's own posts. */
  look: 'studio' | 'natural';
  /** AI path: keep the product as the model drew it (checked), instead of putting the real photo back. */
  redrawProduct: boolean;
}
export interface ProductAdVariant extends GeneratedImage {
  source: 'real_photo' | 'ai_product';
  format: ProductAdFormat;
  templateId: string | null;
  idea?: string;
  quality: { flags?: string[]; [k: string]: unknown };
}
export interface ProductAdResult {
  variants: ProductAdVariant[];
  credits: number;
  photoId: string;
  kind?: string;
  warnings: string[];
}
/** Settings learned from the owner's old posts (each one can be changed on screen). */
export interface StyleDefaults {
  content: { tone?: Tone; language?: ContentLanguage; length?: string; emoji?: string; hashtags?: string; cta?: string };
  image: { format?: ProductAdFormat; ratio?: ImageRatio; style?: ImageStyle; cta?: string; logoPosition?: string };
  learned: string[];
  hasProfile: boolean;
}

// ---------- Scheduler and Autopilot ----------

export type AutopilotMode = 'manual' | 'approval' | 'auto';

export interface AutopilotSettings {
  mode: AutopilotMode;
  paused: boolean;
  /** The owner finished setting it up (the panel can fold). */
  configured: boolean;
  postsPerWeek: number;
  /** Preferred weekdays, 0 = Sunday. */
  days: number[];
  /** Preferred times, "HH:mm". */
  times: string[];
  platforms: ContentPlatform[];
  /** Sent once with mode 'auto': the owner confirmed fully automatic publishing (the server stores when). */
  autoConfirmed?: boolean;
  autoConfirmedAt?: string | null;
  /** Posts are only planned inside these local hours, "HH:mm". */
  activeFrom?: string;
  activeTo?: string;
}

export interface BestTime {
  /** 0 = Sunday. */
  day: number;
  time: string;
  /** default = a general suggestion; measured = from this audience's own data (not available yet). */
  source: 'default' | 'measured';
}

// ---------- Smart Occasions Calendar ----------

export type CampaignStatus = 'upcoming' | 'ready' | 'scheduled' | 'ignored' | 'off';

/** An occasion as the owner sees it this year. */
export interface OccasionView extends Occasion {
  daysLeft: number;
  /** Fits the owner's business type. */
  relevant: boolean;
  /** Suggestions on for this occasion this year. */
  enabled: boolean;
  /** "Never suggest this occasion": hidden from the timeline. */
  hidden: boolean;
  status: CampaignStatus;
  /** Posts already scheduled for it. */
  postCount: number;
}

export interface OccasionSettings {
  /** How many days before an occasion MINTA prepares the campaign and notifies. */
  leadDays: 7 | 10 | 14;
}

export interface OccasionCampaign {
  occasionId: string;
  /** Prepared by the daily job (free) or on request (costs credits). */
  preparedBy: 'auto' | 'owner';
  includeOffer: boolean;
  offer: { title: string; details: string };
  greeting: { text: string; /** Null when the picture could not be made yet. */ image: GeneratedImage | null; scheduledAt: string };
  announcement: { text: string; scheduledAt: string };
}

/** Preparing a campaign early costs credits; the daily job prepares it for free inside the reminder window. */
export const campaignCost = 3;

// ---------- Competitor Analysis ----------

/** Read only from text the owner pasted (C7). null = the text did not say ("not enough info"). */
export interface CompetitorProfile {
  products: string[] | null;
  /** 1 = budget, 2 = mid-range, 3 = premium. */
  priceLevel: 1 | 2 | 3 | null;
  postsPerWeek: number | null;
  themes: string[] | null;
  strengths: string[] | null;
}

export interface Competitor {
  id: string;
  name: string;
  link?: string | null;
  /** What the owner pasted about this competitor (posts, menu, prices, reviews). */
  pastedText?: string;
  profile: CompetitorProfile;
  addedAt: string;
}

export type RecommendationAction =
  | { tool: 'content'; kind: ContentKind; topic: string }
  | { tool: 'images'; prompt: string }
  | { tool: 'scheduler' }
  | { tool: 'occasions'; occasionId?: string };

export interface Recommendation {
  id: string;
  title: string;
  why: string;
  action: RecommendationAction;
}

export interface CompetitorAnalysis {
  updatedAt: string;
  /** Competitor ids the analysis covered (the list changed since if they differ). */
  covered: string[];
  you: CompetitorProfile;
  swot: { strengths: string[]; weaknesses: string[]; opportunities: string[]; threats: string[] };
  recommendations: Recommendation[];
  /** True when the pasted information was too thin for firm conclusions; `note` says what to add. */
  limitedData?: boolean;
  note?: string | null;
}

export const analysisCost = 2;
/** Most characters of pasted text per competitor (same as the server's COMPETITOR_PASTE_MAX_CHARS). */
export const competitorPasteMax = 6000;
export const maxCompetitors = 5;

// ---------- MINTA Assistant ----------

export type AssistantTool = 'analyst' | 'scheduler' | 'competitors' | 'occasions' | 'brand' | 'content' | 'images';

export type AssistantCard =
  | { kind: 'post'; caption: string; topic: string }
  | { kind: 'campaign'; occasionId: string; occasionName: string; date: string; sensitive: boolean; offer?: string; steps: { piece: 'announcement' | 'greeting'; at: string }[] }
  | { kind: 'chart'; title: string; source?: 'sales_by_product' | 'sales_by_month' | 'sales_by_weekday'; data: { label: string; value: number }[] }
  | { kind: 'image'; prompt: string }
  | { kind: 'tool'; tool: AssistantTool };

export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export type ConversationSummary = Omit<Conversation, 'messages'>;

// ---------- Customer Chatbot and Inbox ----------

export interface TelegramConnection {
  connected: boolean;
  /** The bot's @username (without @). */
  botName?: string;
  botTitle?: string;
  /** Only the masked form comes back, e.g. "123456:••••wxyz". The full token is never shown again. */
  tokenMasked?: string;
  connectedAt?: string | null;
  /** The channel posts go to; ok = the bot is an admin there with permission to post. */
  channel?: { ref: string; title?: string | null; ok: boolean } | null;
  /** A channel where the bot was just made admin (private channels have no @username to type). */
  detectedChannel?: { id: string; title?: string | null; username?: string | null } | null;
  /** The owner's own Telegram chat is linked (approvals and alerts go there). */
  ownerLinked?: boolean;
  ownerName?: string | null;
  /** tg_not_admin, tg_cannot_post, tg_chat_not_found, tg_not_channel, bot_removed, invalid_token... */
  lastError?: string | null;
  /** Posts can go out: working bot + channel where it can post. */
  ready?: boolean;
}

/** Facebook Page connection (Meta app with Facebook Login for Business). Tokens never reach the browser. */
export interface FacebookConnection {
  /** The server has the Meta app details (META_APP_ID, META_APP_SECRET, META_CONFIG_ID). */
  configured: boolean;
  connected: boolean;
  /** Posts can go out to the page. */
  ready: boolean;
  page: { id: string; name: string } | null;
  /** Several pages were granted: the owner picks one. */
  choices: { id: string; name: string }[] | null;
  /** invalid_token (connect again), fb_permission... */
  lastError: string | null;
  connectedAt: string | null;
  /** The exact Valid OAuth Redirect URI to register in Meta. */
  redirectUri: string;
}

export interface TelegramLinkCode {
  code: string;
  /** Opens the bot in Telegram with the code filled in. */
  deepLink: string;
  expiresAt: string;
}

export interface TelegramTestResult extends TelegramConnection {
  test: { bot: boolean; owner: boolean; channel: string };
}

export interface Faq {
  id: string;
  q: string;
  a: string;
}

export interface ChatbotSettings {
  enabled: boolean;
  hours: string;
  location: string;
  menu: string;
  faqs: Faq[];
  tone: Tone;
  /** handover: tell the customer the owner will reply and notify the owner. collect: ask for a phone number. */
  fallback: 'handover' | 'collect';
  handoverMessage: string;
}

/** What the test chat gets back. */
export interface BotAnswer {
  text: string;
  /** The bot could not answer from the info and handed the chat to the owner. */
  handedOver: boolean;
  /** Which part of the info the answer came from (shown in the test chat). */
  source?: 'hours' | 'location' | 'menu' | 'faq' | 'greeting';
}

export type InboxChannel = 'telegram' | 'instagram' | 'facebook' | 'whatsapp';

export interface InboxMessage {
  id: string;
  from: 'customer' | 'bot' | 'owner';
  text: string;
  at: string;
}

export interface InboxConversation {
  id: string;
  customer: string;
  channel: InboxChannel;
  unread: number;
  status: 'bot' | 'needsYou' | 'done';
  tags: string[];
  /** All messages in the chat (the list shows the latest ones). */
  messageCount: number;
  firstSeen: string;
  messages: InboxMessage[];
}

// ---------- Settings and billing ----------

export type UsageTool = 'content' | 'images' | 'occasions' | 'competitors' | 'autopilot';

export interface CreditUsage {
  tool: UsageTool;
  credits: number;
}

export interface NotificationPrefs {
  approvals: boolean;
  occasions: boolean;
  failures: boolean;
  creditsLow: boolean;
  weekly: boolean;
  email: boolean;
  telegram: boolean;
}

export type TeamRole = 'owner' | 'editor' | 'viewer';

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  status: 'active' | 'invited';
}

export interface Invoice {
  id: string;
  date: string;
  plan: PlanId;
  amount: number;
  status: 'paid';
}

// ---------- Style learning from previous posts ----------

export interface StyleRect {
  /** Normalized 0..1 on the full screenshot. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StyleScreenshot {
  id: string;
  status: 'uploaded' | 'cropped' | 'confirmed';
  width: number;
  height: number;
  rects: { artwork: StyleRect; caption: StyleRect; product?: StyleRect } | null;
  /** Null once the owner confirmed (the original is deleted), unless they chose to keep it. */
  originalUrl: string | null;
  artworkUrl: string | null;
  captionImageUrl: string | null;
  ocrText: string | null;
  caption: string | null;
  keepOriginal: boolean;
  createdAt: string;
}

export type StyleGroup = 'palette' | 'layout' | 'photoStyle' | 'format' | 'nearestFont' | 'writingStyle';

export interface StyleBand {
  present: boolean;
  position: 'top' | 'bottom' | null;
  color: string | null;
  height_ratio: number;
  seen_in: number;
}

export interface StyleLayout {
  text_position: 'top' | 'center' | 'bottom' | 'none' | 'mixed';
  alignment: 'start' | 'center' | 'end' | 'mixed';
  text_weight: 'light' | 'regular' | 'bold' | 'heavy';
  text_style: 'plain' | 'outlined' | 'shadow' | 'boxed' | 'handwritten';
  text_color: string | null;
  band_shape: 'none' | 'straight' | 'rounded' | 'diagonal' | 'wave';
  logo_position: 'top_start' | 'top_end' | 'bottom_start' | 'bottom_end' | 'center' | 'none';
  logo_size: 'small' | 'medium' | 'large' | 'none';
  margins: 'tight' | 'normal' | 'wide';
  band: StyleBand;
}

export interface StylePhoto {
  lighting: 'bright' | 'soft' | 'natural' | 'dim' | 'dramatic' | 'studio';
  angle: 'top_down' | 'eye_level' | 'close_up' | 'wide' | 'angled' | 'mixed';
  saturation: 'muted' | 'natural' | 'vivid';
  contrast: 'low' | 'medium' | 'high';
  background: 'plain' | 'textured' | 'lifestyle' | 'outdoor' | 'studio' | 'graphic';
  mood: ('warm' | 'cozy' | 'fresh' | 'energetic' | 'calm' | 'luxurious' | 'playful' | 'minimal')[];
  subject: 'product' | 'food' | 'drink' | 'people' | 'place' | 'graphic' | 'text_only' | 'mixed';
  description: string;
}

export interface StyleWriting {
  language: 'egyptian' | 'msa' | 'english' | 'mixed';
  formality: 'casual' | 'friendly' | 'formal';
  sentence_length: 'short' | 'medium' | 'long';
  emoji_use: 'none' | 'few' | 'many';
  hashtag_habit: 'none' | 'few' | 'many';
  hashtag_position: 'end' | 'inline' | 'none';
  cta_style: 'none' | 'soft' | 'direct' | 'question';
  example_phrasings: string[];
}

export interface StylePalette {
  colors: { hex: string; ratio: number }[];
  pairs: { background: string; text: string; contrast: number }[];
}

export type StyleFormat = '1:1' | '4:5' | '9:16' | 'other';

export interface StyleValues {
  palette: StylePalette;
  layout: StyleLayout;
  photoStyle: StylePhoto;
  format: StyleFormat;
  nearestFont: string;
  writingStyle: StyleWriting;
}

export interface StyleField<G extends StyleGroup = StyleGroup> {
  value: StyleValues[G] | null;
  confidence: number | null;
  source: 'code' | 'ai' | 'owner' | 'not_analyzed';
  locked: boolean;
  /** AI was down: what code measured anyway (the band). */
  measured?: { band: StyleBand };
}

export interface StyleProfile {
  version: number;
  updatedAt: string;
  analyzedAt: string | null;
  change: 'analysis' | 'edit' | 'restore';
  screenshotCount: number;
  referenceCropIds: string[];
  aiUnavailable?: boolean;
  restoredFrom?: number;
  fields: { [G in StyleGroup]: StyleField<G> };
  /** One Ad Template per old ad (missing on profiles analyzed before templates existed). */
  templates?: AdTemplate[];
}

/** Normalized 0..1 on the artwork. */
export interface SlotBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type TemplateBackgroundType = 'solid' | 'gradient' | 'pattern' | 'photographic' | 'not_analyzed';
export type TemplateFrame = 'none' | 'border' | 'rounded_border' | 'corner_shapes' | 'circle_behind_product' | 'brush_stroke';
export type TemplateShadow = 'none' | 'soft' | 'contact' | 'hard';
export type TemplatePart = 'format' | 'bands' | 'productSlot' | 'background' | 'textSlots' | 'logoSlot' | 'frame';

export interface AdTemplateValue {
  format: StyleFormat;
  productSlot: (SlotBox & { rotation: number; shadow: TemplateShadow }) | null;
  background: { type: TemplateBackgroundType; colors: string[]; angle: number | null; approximate: boolean; platePrompt: string | null };
  textSlots: (SlotBox & { role: 'headline' | 'price' | 'tagline'; align: 'start' | 'center' | 'end'; sizeRatio: number; weight: 'regular' | 'bold' | 'heavy'; color: string | null })[];
  bands: { position: 'top' | 'bottom'; shape: 'straight' | 'rounded' | 'diagonal' | 'wave'; color: string; heightRatio: number }[];
  logoSlot: SlotBox | null;
  frame: TemplateFrame;
  margins: 'tight' | 'normal' | 'wide';
}

export interface AdTemplate {
  id: string;
  screenshotId: string;
  artworkFileId: string;
  aspect: number;
  value: AdTemplateValue;
  confidence: Partial<Record<TemplatePart, number | null>>;
  overallConfidence: number | null;
  source: Partial<Record<TemplatePart, 'code' | 'ai' | 'owner' | 'not_analyzed'>>;
  warnings: ('approximate_background' | 'not_analyzed' | 'low_confidence' | 'no_product_slot')[];
  locked: boolean;
  pinned: boolean;
}

export type StyleWarning = 'few_screenshots' | 'low_confidence' | 'not_analyzed';

export interface StyleState {
  profile: StyleProfile | null;
  screenshots: StyleScreenshot[];
  confirmedCount: number;
  minScreenshots: number;
  maxScreenshots: number;
  warnings: StyleWarning[];
}

export interface StyleVersion {
  version: number;
  createdAt: string;
  change: StyleProfile['change'] | null;
  screenshotCount: number | null;
}

export interface StyleSample {
  caption: string;
  headline: string;
  image: GeneratedImage | null;
  imageError: string | null;
  references: string[];
  credits: number;
}

// ---------- Product library (real product photos) ----------

export type ProductAngle = 'top' | 'front' | 'side' | 'detail' | 'packaged' | 'other';
export type PhotoQualityFlag = 'low_resolution' | 'blurry' | 'too_dark' | 'too_bright' | 'low_contrast' | 'clipped' | 'cluttered';
export type CutoutFlag = 'unstable_mask' | 'too_small' | 'background_not_found' | 'fragmented' | 'low_confidence' | 'manually_refined';

export interface ProductPhoto {
  id: string;
  productId: string;
  angle: ProductAngle;
  width: number;
  height: number;
  originalUrl: string | null;
  cutoutUrl: string | null;
  cutoutStatus: 'pending' | 'ready' | 'failed';
  cutoutProvider: string | null;
  cutoutConfidence: number | null;
  cutoutFlags: CutoutFlag[];
  refine: { feather: number; shrink: number; strokes: number };
  useOriginal: boolean;
  /** Tips come in the request's language; never blocking. */
  quality: { flags: PhotoQualityFlag[]; tips: string[]; metrics: Record<string, number> };
  light: { direction: string; temperature: 'warm' | 'neutral' | 'cool'; contrast: number; brightness: number; averageColor: string } | null;
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  /** Null when the owner did not enter one (never invented). */
  price: number | null;
  category: string;
  notes: string;
  photos: ProductPhoto[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductInput {
  name: string;
  description?: string;
  price?: number | null;
  category?: string;
  notes?: string;
}

export interface CutoutStroke {
  mode: 'erase' | 'restore';
  /** Brush radius as a share of the photo's longer side. */
  radius: number;
  /** Normalized 0..1 points on the photo. */
  points: [number, number][];
}

