import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export const queryKeys = {
  me: ['me'] as const,
  brand: ['brand'] as const,
  business: ['business'] as const,
  credits: ['credits'] as const,
  notifications: ['notifications'] as const,
  posts: ['posts'] as const,
  occasions: ['occasions'] as const,
  files: ['files'] as const,
  sales: ['sales'] as const,
  chat: ['chat'] as const,
  plans: ['plans'] as const,
  planFeatures: ['planFeatures'] as const,
  dashboard: ['dashboard'] as const,
  savedContent: ['saved-content'] as const,
  images: ['images'] as const,
  videos: ['videos'] as const,
  autopilot: ['autopilot'] as const,
  competitors: ['competitors'] as const,
  assistant: ['assistant'] as const,
  telegram: ['telegram'] as const,
  chatbot: ['chatbot'] as const,
};

export const useMe = () => useQuery({ queryKey: queryKeys.me, queryFn: api.auth.me });
export const useBrandKit = () => useQuery({ queryKey: queryKeys.brand, queryFn: api.brand.get });
export const useCredits = () => useQuery({ queryKey: queryKeys.credits, queryFn: api.credits.get });
export const useNotifications = () => useQuery({ queryKey: queryKeys.notifications, queryFn: api.notifications.list });
export const usePosts = () => useQuery({ queryKey: queryKeys.posts, queryFn: api.posts.list });
export const useSales = () => useQuery({ queryKey: queryKeys.sales, queryFn: api.data.sales });
export const useFiles = () => useQuery({ queryKey: queryKeys.files, queryFn: api.data.files });
export const useAnalystFiles = () => useQuery({ queryKey: ['analyst-files'], queryFn: api.analyst.files });
export const useAnalysis = (fileId: string | undefined) =>
  useQuery({ queryKey: ['analysis', fileId], queryFn: () => api.analyst.analysis(fileId!), enabled: !!fileId });
export const useChat = () => useQuery({ queryKey: queryKeys.chat, queryFn: api.data.chat });
export const usePlans = () => useQuery({ queryKey: queryKeys.plans, queryFn: api.plans.list });
export const usePlanFeatures = () => useQuery({ queryKey: queryKeys.planFeatures, queryFn: api.plans.features });
export const useBusiness = () => useQuery({ queryKey: queryKeys.business, queryFn: api.brand.business });
export const useOccasions = () => useQuery({ queryKey: queryKeys.occasions, queryFn: api.occasions.list });
export const useDashboard = () => useQuery({ queryKey: queryKeys.dashboard, queryFn: api.dashboard.summary });
export const useOverview = () => useQuery({ queryKey: [...queryKeys.dashboard, 'overview'], queryFn: api.dashboard.overview });
export const useSavedContent = () => useQuery({ queryKey: queryKeys.savedContent, queryFn: api.content.saved });
export const useCanSchedule = () => useQuery({ queryKey: ['can-schedule'], queryFn: api.content.canSchedule });
export const useTopicIdeas = () => useQuery({ queryKey: ['topic-ideas'], queryFn: api.content.ideas });
export const useVideoOptions = (enabled: boolean) => useQuery({ queryKey: ['video-options'], queryFn: api.videos.options, enabled });
/** Checks again every few seconds while a clip is being made. */
export const useVideos = () =>
  useQuery({
    queryKey: queryKeys.videos,
    queryFn: api.videos.list,
    refetchInterval: (q) => (q.state.data?.some((v) => v.status === 'queued' || v.status === 'generating') ? 4000 : false),
  });
export const useImages = () => useQuery({ queryKey: queryKeys.images, queryFn: api.images.list });
export const useImageIdeas = () => useQuery({ queryKey: ['image-ideas'], queryFn: api.images.ideas });
export const useAutopilot = () => useQuery({ queryKey: queryKeys.autopilot, queryFn: api.autopilot.get });
export const useBestTime = () => useQuery({ queryKey: ['best-time'], queryFn: api.autopilot.bestTime });
export const useTelegramConnected = () => useQuery({ queryKey: ['telegram-connected'], queryFn: api.autopilot.telegram });
export const useOccasionSettings = () => useQuery({ queryKey: [...queryKeys.occasions, 'settings'], queryFn: api.occasions.settings });
export const useOccasionCampaign = (id: string) => useQuery({ queryKey: [...queryKeys.occasions, 'campaign', id], queryFn: () => api.occasions.campaign(id), staleTime: Infinity });
export const useCompetitors = () => useQuery({ queryKey: queryKeys.competitors, queryFn: api.competitors.list });
export const useCompetitorAnalysis = () => useQuery({ queryKey: [...queryKeys.competitors, 'analysis'], queryFn: api.competitors.analysis });
export const useConversations = () => useQuery({ queryKey: queryKeys.assistant, queryFn: api.assistant.conversations });
export const useTelegram = () => useQuery({ queryKey: queryKeys.telegram, queryFn: api.telegram.get });
export const useFacebook = () => useQuery({ queryKey: ['facebook'], queryFn: api.facebook.get });
export const useChatbot = () => useQuery({ queryKey: queryKeys.chatbot, queryFn: api.chatbot.get });
export const useStyle = () => useQuery({ queryKey: ['style'], queryFn: api.style.get });
export const useStyleVersions = () => useQuery({ queryKey: ['style', 'versions'], queryFn: api.style.versions });
export const useInbox = () => useQuery({ queryKey: ['inbox'], queryFn: api.inbox.list, refetchInterval: 15_000 });
export const useNotifyList = () => useQuery({ queryKey: ['notify-me'], queryFn: api.inbox.notifyList });

export const useCreditUsage = () => useQuery({ queryKey: ['credit-usage'], queryFn: api.credits.usage });
export const useNotificationPrefs = () => useQuery({ queryKey: ['notification-prefs'], queryFn: api.account.notificationPrefs });
export const useTeam = () => useQuery({ queryKey: ['team'], queryFn: api.team.list });
export const useTeamLimit = () => useQuery({ queryKey: ['team-limit'], queryFn: api.team.limit });
export const useInvoices = () => useQuery({ queryKey: ['invoices'], queryFn: api.billing.invoices });

export const useProducts = () => useQuery({ queryKey: ['products'], queryFn: api.products.list });
export const useStyleDefaults = () => useQuery({ queryKey: ['style-defaults'], queryFn: api.style.defaults, staleTime: 60_000 });
/** Polls while a cutout is still running in the background. */
export const useProduct = (id: string) =>
  useQuery({
    queryKey: ['products', id],
    queryFn: () => api.products.get(id),
    refetchInterval: (q) => (q.state.data?.photos.some((p) => p.cutoutStatus === 'pending') ? 2500 : false),
  });
