import { PrimaryButton } from "@/components";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
    COMPONENT_SIZE,
    RADIUS,
    SPACING,
    TYPOGRAPHY,
    useTheme,
    withAlpha,
} from "@/utils/theme";
import { useUploadAdMediaToR2 } from "@/services/r2UploadHooks";
import { useCreateAd } from "@/services/adHooksRefactored";
import { useAuth } from "@/utils/auth/useAuth";
import useUser from "@/utils/useUser";
import { canCreateAds } from "@/utils/permissions";
import { useReducedMotion } from "@/utils/accessibility";
import { FONT_SCALE, useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router, useFocusEffect } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    BackHandler,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { Sparkles, TrendingUp, AlertCircle, CheckCircle, Lightbulb } from "lucide-react-native";

// ============================================================================
// INDUSTRY-STANDARD AD CONFIGURATION
// ============================================================================

/** Ad placement types following app placements */
type AdPlacement = "home" | "feed" | "survey" | "video" | "question" | "profile" | "explore";

/** Pricing models */
type PricingModel = "cpm" | "cpc" | "cpa" | "flat";

/** Call-to-action button types */
type CTAType = "learn_more" | "shop_now" | "sign_up" | "download" | "contact_us" | "get_offer" | "book_now" | "watch_more" | "apply_now" | "subscribe" | "get_quote";

/** Target audience age ranges */
type AgeRange = "13-17" | "18-24" | "25-34" | "35-44" | "45-54" | "55-64" | "65+";

/** Target audience gender */
type Gender = "all" | "male" | "female" | "other";

interface FormState {
  // Basic Info
  title: string;
  description: string;
  targetUrl: string;
  type: "regular" | "featured" | "banner" | "compact";
  placement: AdPlacement;
  sponsored: boolean;
  isActive: boolean;
  
  // Schedule
  startDate?: Date;
  endDate?: Date;
  
  // Budget & Bidding
  pricingModel: PricingModel;
  budget: string;
  bidAmount: string;
  dailyBudgetLimit: string;
  
  // Creative
  callToAction: CTAType;
  headline: string;
  
  // Targeting
  targetAgeRanges: AgeRange[];
  targetGender: Gender;
  targetLocations: string[];
  targetInterests: string[];
  
  // Advanced
  priority: number;
  frequencyCap: string;
  enableRetargeting: boolean;
}

interface FormErrors {
  title?: string;
  description?: string;
  media?: string;
  targetUrl?: string;
  dates?: string;
  budget?: string;
  bidAmount?: string;
  dailyBudgetLimit?: string;
  headline?: string;
}

type MediaKind = "image" | "video" | null;
type FocusableField = "headline" | "title" | "description" | "targetUrl" | "budget" | "bidAmount" | "dailyBudgetLimit" | "frequencyCap" | null;

const VIDEO_EXT_PATTERN = /\.(mp4|mov|webm|m4v)(\?|$)/i;

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return parsed.hostname === "localhost" || parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

function isVideoAsset(asset: { type?: string | null; mimeType?: string | null; uri: string }): boolean {
  return (
    asset.type === "video" ||
    Boolean(asset.mimeType?.toLowerCase().startsWith("video/")) ||
    VIDEO_EXT_PATTERN.test(asset.uri)
  );
}

// Configuration constants
const typeLabels: Record<FormState["type"], { label: string; description: string; icon: string; bestFor: string; recommended?: boolean }> = {
  regular: { label: "Regular", description: "Standard ad blended into the content feed", icon: "card-text-outline", bestFor: "Brand awareness" },
  featured: { label: "Featured", description: "Premium highlighted card with larger visuals", icon: "star-circle", bestFor: "Product launches", recommended: true },
  banner: { label: "Banner", description: "Full-width strip at top or bottom of screen", icon: "page-layout-header", bestFor: "Promotions & sales" },
  compact: { label: "Compact", description: "Minimal inline unit with small footprint", icon: "card-outline", bestFor: "Retargeting" },
};

const placementLabels: Record<AdPlacement, { label: string; icon: string; description: string; reach: string }> = {
  home: { label: "Home Feed", icon: "home", description: "Top of dashboard — highest visibility", reach: "High" },
  feed: { label: "Content Feed", icon: "view-list", description: "Between feed items — natural scroll", reach: "High" },
  survey: { label: "Survey", icon: "poll", description: "Between surveys — engaged users", reach: "Medium" },
  video: { label: "Video", icon: "play-circle", description: "Before or between videos", reach: "Medium" },
  question: { label: "Q&A", icon: "help-circle", description: "Within Q&A section", reach: "Medium" },
  profile: { label: "Profile", icon: "account", description: "On user profile pages", reach: "Low" },
  explore: { label: "Explore", icon: "compass", description: "In the explore/discover tab", reach: "High" },
};

const pricingLabels: Record<PricingModel, { label: string; description: string }> = {
  cpm: { label: "CPM", description: "Cost per 1,000 impressions" },
  cpc: { label: "CPC", description: "Cost per click" },
  cpa: { label: "CPA", description: "Cost per action" },
  flat: { label: "Flat", description: "Fixed daily rate" },
};

const ctaOptions: Record<CTAType, string> = {
  learn_more: "Learn More",
  shop_now: "Shop Now",
  sign_up: "Sign Up",
  download: "Download",
  contact_us: "Contact Us",
  get_offer: "Get Offer",
  book_now: "Book Now",
  watch_more: "Watch More",
  apply_now: "Apply Now",
  subscribe: "Subscribe",
  get_quote: "Get Quote",
};

const ageRangeOptions: AgeRange[] = ["13-17", "18-24", "25-34", "35-44", "45-54", "55-64", "65+"];

const interestCategories = [
  "Technology", "Sports", "Entertainment", "Fashion", "Food", "Travel",
  "Health", "Business", "Education", "Gaming", "Music", "Finance"
];

// Form step configuration
const FORM_STEPS = [
  { key: "media", label: "Creative", icon: "image" },
  { key: "details", label: "Details", icon: "text" },
  { key: "targeting", label: "Targeting", icon: "target" },
  { key: "budget", label: "Budget", icon: "wallet" },
  { key: "review", label: "Review", icon: "check-circle" },
] as const;

type FormStep = typeof FORM_STEPS[number]["key"];

// ============================================================================
// AI-POWERED SUGGESTIONS
// ============================================================================

interface AISuggestion {
  type: 'success' | 'warning' | 'tip' | 'improvement';
  title: string;
  description: string;
}

/** Generate AI suggestions based on form state */
function generateAISuggestions(form: FormState, hasMedia: boolean, mediaKind: MediaKind): AISuggestion[] {
  const suggestions: AISuggestion[] = [];

  // Title suggestions
  if (form.title.length > 0 && form.title.length < 20) {
    suggestions.push({
      type: 'tip',
      title: 'Expand your headline',
      description: 'Titles with 40-60 characters tend to perform 23% better. Consider adding more descriptive words.',
    });
  }
  if (form.title && !form.title.match(/\d/)) {
    suggestions.push({
      type: 'improvement',
      title: 'Add numbers for impact',
      description: 'Headlines with numbers get 36% more clicks. Example: "Save 50%" or "Join 10,000+ users".',
    });
  }

  // Description suggestions
  if (form.description.length > 0 && form.description.length < 50) {
    suggestions.push({
      type: 'tip',
      title: 'Enrich your description',
      description: 'Ads with 80-120 character descriptions see 18% higher engagement. Tell users the value proposition.',
    });
  }
  if (form.description && !form.description.includes('!') && !form.description.includes('?')) {
    suggestions.push({
      type: 'improvement',
      title: 'Add emotion',
      description: 'Questions and exclamations increase CTR by 14%. Ask users a question or excite them!',
    });
  }

  // CTA suggestions
  if (form.callToAction === 'learn_more') {
    suggestions.push({
      type: 'tip',
      title: 'Consider a stronger CTA',
      description: '"Shop Now" and "Get Offer" buttons convert 27% better than "Learn More" for e-commerce.',
    });
  }

  // Targeting suggestions
  if (form.targetAgeRanges.length === ageRangeOptions.length) {
    suggestions.push({
      type: 'warning',
      title: 'Targeting is too broad',
      description: 'Selecting all age groups reduces relevance. Focus on your core demographic for better ROI.',
    });
  }
  if (form.targetInterests.length === 0) {
    suggestions.push({
      type: 'improvement',
      title: 'Add interest targeting',
      description: 'Interest-based targeting improves conversion rates by 40%. Select relevant interests.',
    });
  }

  // Budget suggestions (UGX)
  const budget = Number(form.budget) || 0;
  const bidAmount = Number(form.bidAmount) || 0;
  if (budget > 0 && budget < 20_000) {
    suggestions.push({
      type: 'warning',
      title: 'Budget may be too low',
      description: 'Campaigns under UGX 20,000 have limited reach. Consider UGX 50,000+ for meaningful results.',
    });
  }
  if (form.pricingModel === 'cpm' && bidAmount > 0 && bidAmount > 15_000) {
    suggestions.push({
      type: 'tip',
      title: 'High CPM bid',
      description: 'Average CPM in this category is UGX 5,000–12,000. You might be overpaying. Consider reducing your bid.',
    });
  }
  if (form.pricingModel === 'cpc' && bidAmount > 0 && bidAmount < 300) {
    suggestions.push({
      type: 'warning',
      title: 'Low CPC bid',
      description: 'Very low CPC bids may result in limited delivery. Consider UGX 500+ for better reach.',
    });
  }

  // Media suggestions
  if (!hasMedia) {
    suggestions.push({
      type: 'warning',
      title: 'Add creative assets',
      description: 'Ads with images get 94% more views. Video ads have 20% higher engagement rates.',
    });
  }
  if (mediaKind === 'video') {
    suggestions.push({
      type: 'success',
      title: 'Great choice: Video ad',
      description: 'Video ads have 20% higher engagement and 27% better recall. Keep videos under 15 seconds for best results.',
    });
  }

  // Placement-specific suggestions
  if (form.placement === 'video' && budget > 0 && budget < 50_000) {
    suggestions.push({
      type: 'tip',
      title: 'Video ads need higher budget',
      description: 'Video ad placements work best with UGX 50,000+ budgets due to higher user expectations.',
    });
  }
  if (form.placement === 'home' && mediaKind !== 'video') {
    suggestions.push({
      type: 'improvement',
      title: 'Home placement works better with video',
      description: 'Home placements see 3x more engagement with video content vs. static images.',
    });
  }

  // Frequency cap suggestions
  const frequencyCap = Number(form.frequencyCap) || 0;
  if (frequencyCap > 5) {
    suggestions.push({
      type: 'warning',
      title: 'Frequency cap is high',
      description: 'Showing an ad more than 5 times can cause ad fatigue. Recommended: 2-3 per day.',
    });
  }

  // Success indicators
  if (form.title.length >= 30 && form.description.length >= 80 && hasMedia && form.targetInterests.length > 0) {
    suggestions.push({
      type: 'success',
      title: 'Looking good!',
      description: 'Your ad is well-configured for optimal performance. Expected CTR: 2.5-3.5%.',
    });
  }

  return suggestions.slice(0, 3); // Limit to 3 suggestions at a time
}

/** AI Suggestions Panel Component */
const AISuggestionsPanel: React.FC<{
  suggestions: AISuggestion[];
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
}> = ({ suggestions, colors, reduceMotion }) => {
  if (suggestions.length === 0) return null;

  const getIcon = (type: AISuggestion['type']) => {
    switch (type) {
      case 'success': return <CheckCircle size={18} color={colors.success} />;
      case 'warning': return <AlertCircle size={18} color={colors.warning} />;
      case 'tip': return <Lightbulb size={18} color={colors.primaryAccent} />;
      case 'improvement': return <TrendingUp size={18} color={colors.info} />;
    }
  };

  const getBgColor = (type: AISuggestion['type']) => {
    switch (type) {
      case 'success': return withAlpha(colors.success, 0.1);
      case 'warning': return withAlpha(colors.warning, 0.1);
      case 'tip': return withAlpha(colors.primary, 0.1);
      case 'improvement': return withAlpha(colors.info, 0.1);
    }
  };

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.delay(200).duration(300)}
      style={{
        marginBottom: SPACING.md,
        padding: SPACING.md,
        backgroundColor: colors.card,
        borderRadius: RADIUS.lg,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginBottom: SPACING.sm }}>
        <Sparkles size={18} color={colors.primaryAccent} />
        <Text
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={{ fontFamily: TYPOGRAPHY.fontFamily.medium, fontSize: TYPOGRAPHY.fontSize.sm, color: colors.text }}
        >
          AI Suggestions
        </Text>
      </View>

      {suggestions.map((suggestion, index) => (
        <View
          key={suggestion.title}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: SPACING.sm,
            paddingVertical: SPACING.sm,
            paddingHorizontal: SPACING.sm,
            marginBottom: index < suggestions.length - 1 ? SPACING.xs : 0,
            backgroundColor: getBgColor(suggestion.type),
            borderRadius: RADIUS.md,
          }}
        >
          <View style={{ marginTop: 2 }}>
            {getIcon(suggestion.type)}
          </View>
          <View style={{ flex: 1 }}>
            <Text
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={{ fontFamily: TYPOGRAPHY.fontFamily.medium, fontSize: TYPOGRAPHY.fontSize.sm, color: colors.text }}
            >
              {suggestion.title}
            </Text>
            <Text
              maxFontSizeMultiplier={FONT_SCALE.body}
              style={{ fontFamily: TYPOGRAPHY.fontFamily.regular, fontSize: TYPOGRAPHY.fontSize.xs, color: colors.textMuted, marginTop: 2, lineHeight: 16 }}
            >
              {suggestion.description}
            </Text>
          </View>
        </View>
      ))}
    </Animated.View>
  );
};

const INITIAL_FORM_STATE: FormState = {
  title: "",
  description: "",
  targetUrl: "",
  type: "regular",
  placement: "feed",
  sponsored: true,
  isActive: true,
  pricingModel: "cpm",
  budget: "",
  bidAmount: "",
  dailyBudgetLimit: "",
  callToAction: "learn_more",
  headline: "",
  targetAgeRanges: ["18-24", "25-34"],
  targetGender: "all",
  targetLocations: [],
  targetInterests: [],
  priority: 5,
  frequencyCap: "3",
  enableRetargeting: false,
};

const ESTIMATED_CTR = 0.02;
const ESTIMATED_CLICKS_PER_CONVERSION = 10;

const GENDER_LABELS: Record<Gender, string> = {
  all: "All",
  male: "Male",
  female: "Female",
  other: "Other",
};

function AdRegistrationContent(): React.ReactElement {
  const reduceMotion = useReducedMotion();
  const { isTablet, contentMaxWidth } = useResponsiveLayout();
  const { colors, statusBarStyle } = useTheme();
  const { data: user, loading: userLoading } = useUser();
  const isSubmittingRef = useRef(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const scrollViewRef = useRef<ScrollView>(null);
  const titleInputRef = useRef<TextInput>(null);
  const descriptionInputRef = useRef<TextInput>(null);
  const targetUrlInputRef = useRef<TextInput>(null);

  const { mutateAsync: uploadAdMedia, isPending: uploading, progress: uploadProgress } = useUploadAdMediaToR2();

  const createAdMutation = useCreateAd();
  const { auth } = useAuth();
  const userId = auth?.user?.id ?? user?.id;
  const isStaff = canCreateAds(user?.role ?? auth?.user?.role);

  const [currentStep, setCurrentStep] = useState<FormStep>("media");
  const [focusedField, setFocusedField] = useState<FocusableField>(null);
  const [form, setForm] = useState<FormState>(INITIAL_FORM_STATE);
  const [errors, setErrors] = useState<FormErrors>({});
  const [mediaUri, setMediaUri] = useState<string>("");
  const [mediaKind, setMediaKind] = useState<MediaKind>(null);
  const [mediaLabel, setMediaLabel] = useState<string>("");
  const [uploadedUrl, setUploadedUrl] = useState<string>("");
  const [r2Metadata, setR2Metadata] = useState<{
    key?: string;
    etag?: string;
    mimeType?: string;
    size?: number;
  } | null>(null);
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const hasMedia = Boolean(mediaUri || uploadedUrl);
  const hasUploadedMedia = Boolean(uploadedUrl);
  const currentStepIndex = FORM_STEPS.findIndex(s => s.key === currentStep);
  const isFirstStep = currentStepIndex === 0;
  const isLastStep = currentStepIndex === FORM_STEPS.length - 1;
  const tabletConstraintStyle = useMemo(
    () => (isTablet ? { maxWidth: contentMaxWidth, width: "100%" as const, alignSelf: "center" as const } : undefined),
    [isTablet, contentMaxWidth]
  );

  const isDirty = useMemo(
    () =>
      Boolean(
        hasMedia ||
        form.title.trim() ||
        form.headline.trim() ||
        form.description.trim() ||
        form.targetUrl.trim() ||
        form.budget.trim() ||
        form.bidAmount.trim() ||
        form.dailyBudgetLimit.trim() ||
        form.startDate ||
        form.endDate ||
        form.type !== INITIAL_FORM_STATE.type ||
        form.placement !== INITIAL_FORM_STATE.placement ||
        form.pricingModel !== INITIAL_FORM_STATE.pricingModel ||
        form.callToAction !== INITIAL_FORM_STATE.callToAction ||
        form.targetGender !== INITIAL_FORM_STATE.targetGender ||
        form.targetAgeRanges.join(",") !== INITIAL_FORM_STATE.targetAgeRanges.join(",") ||
        form.priority !== INITIAL_FORM_STATE.priority ||
        form.frequencyCap !== INITIAL_FORM_STATE.frequencyCap ||
        form.sponsored !== INITIAL_FORM_STATE.sponsored ||
        form.isActive !== INITIAL_FORM_STATE.isActive ||
        form.enableRetargeting !== INITIAL_FORM_STATE.enableRetargeting ||
        form.targetInterests.length > 0 ||
        form.targetLocations.length > 0
      ),
    [form, hasMedia]
  );

  const themedStyles = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    scrollViewRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
  }, [currentStep, reduceMotion]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  const confirmExit = useCallback(() => {
    if (!isDirty) {
      uploadAbortRef.current?.abort();
      router.back();
      return;
    }
    Alert.alert(
      "Discard campaign?",
      "Your unsaved changes will be lost.",
      [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => {
            uploadAbortRef.current?.abort();
            router.back();
          },
        },
      ]
    );
  }, [isDirty]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!isFirstStep) {
          setCurrentStep(FORM_STEPS[currentStepIndex - 1].key);
          return true;
        }
        confirmExit();
        return true;
      });
      return () => subscription.remove();
    }, [isFirstStep, currentStepIndex, confirmExit])
  );

  const handleBack = useCallback(() => {
    if (!isFirstStep) {
      setCurrentStep(FORM_STEPS[currentStepIndex - 1].key);
    } else {
      confirmExit();
    }
  }, [isFirstStep, currentStepIndex, confirmExit]);

  const handleNext = useCallback(() => {
    if (!isLastStep) {
      setCurrentStep(FORM_STEPS[currentStepIndex + 1].key);
    }
  }, [isLastStep, currentStepIndex]);

  const updateField = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    }
    if ((key === "startDate" || key === "endDate") && errors.dates) {
      setErrors((prev) => ({ ...prev, dates: undefined }));
    }
    if (key === "pricingModel" && value === "flat" && errors.bidAmount) {
      setErrors((prev) => ({ ...prev, bidAmount: undefined }));
    }
  }, [errors]);

  const toggleArrayField = useCallback(<K extends keyof FormState>(
    key: K, 
    value: FormState[K] extends (infer U)[] ? U : never
  ) => {
    setForm((prev) => {
      const arr = prev[key] as unknown[];
      if (arr.includes(value)) {
        return { ...prev, [key]: arr.filter(v => v !== value) };
      } else {
        return { ...prev, [key]: [...arr, value] };
      }
    });
  }, []);

  const validateBudgetFields = useCallback((next: FormErrors) => {
    const budgetVal = Number(form.budget);
    if (!form.budget.trim() || !Number.isFinite(budgetVal) || budgetVal <= 0) {
      next.budget = "Enter a valid budget amount";
    }
    if (form.pricingModel !== "flat") {
      const bidVal = Number(form.bidAmount);
      if (!form.bidAmount.trim() || !Number.isFinite(bidVal) || bidVal <= 0) {
        next.bidAmount = "Enter a valid bid amount";
      }
    } else if (form.bidAmount.trim()) {
      const bidVal = Number(form.bidAmount);
      if (!Number.isFinite(bidVal) || bidVal < 0) {
        next.bidAmount = "Enter a valid rate";
      }
    }
    if (form.dailyBudgetLimit.trim()) {
      const dailyVal = Number(form.dailyBudgetLimit);
      if (!Number.isFinite(dailyVal) || dailyVal <= 0) {
        next.dailyBudgetLimit = "Daily limit must be greater than 0";
      } else if (Number.isFinite(budgetVal) && budgetVal > 0 && dailyVal > budgetVal) {
        next.dailyBudgetLimit = "Daily limit cannot exceed total budget";
      }
    }
    if (form.startDate && form.endDate && form.startDate > form.endDate) {
      next.dates = "End date must be after start date";
    }
  }, [form]);

  const validateStep = useCallback((step: FormStep): boolean => {
    const next: FormErrors = {};
    
    switch (step) {
      case "media":
        if (uploading) next.media = "Please wait for media upload to finish";
        else if (!hasUploadedMedia) next.media = "Please upload an image or video";
        break;
      case "details":
        if (!form.title.trim()) next.title = "Title is required";
        else if (form.title.trim().length < 5) next.title = "Title must be at least 5 characters";
        if (!form.description.trim()) next.description = "Description is required";
        else if (form.description.trim().length < 10) next.description = "Description must be at least 10 characters";
        if (!form.targetUrl.trim()) next.targetUrl = "Destination URL is required";
        else if (!isValidHttpUrl(form.targetUrl)) next.targetUrl = "Enter a valid http(s) URL";
        if (form.headline.trim() && form.headline.trim().length < 3) next.headline = "Headline must be at least 3 characters";
        break;
      case "budget":
        validateBudgetFields(next);
        break;
    }
    
    setErrors(next);
    return Object.keys(next).length === 0;
  }, [form, hasUploadedMedia, uploading, validateBudgetFields]);

  const validate = useCallback((): boolean => {
    const next: FormErrors = {};
    if (uploading) next.media = "Please wait for media upload to finish";
    else if (!hasUploadedMedia) next.media = "Please upload an image or video";
    if (!form.title.trim()) next.title = "Title is required";
    else if (form.title.trim().length < 5) next.title = "Title must be at least 5 characters";
    if (!form.description.trim()) next.description = "Description is required";
    else if (form.description.trim().length < 10) next.description = "Description must be at least 10 characters";
    if (!form.targetUrl.trim()) next.targetUrl = "Destination URL is required";
    else if (!isValidHttpUrl(form.targetUrl)) next.targetUrl = "Enter a valid http(s) URL";
    if (form.headline.trim() && form.headline.trim().length < 3) next.headline = "Headline must be at least 3 characters";
    validateBudgetFields(next);
    setErrors(next);
    return Object.keys(next).length === 0;
  }, [form, hasUploadedMedia, uploading, validateBudgetFields]);

  const clearMedia = useCallback(() => {
    uploadAbortRef.current?.abort();
    setMediaUri("");
    setMediaKind(null);
    setMediaLabel("");
    setUploadedUrl("");
    setR2Metadata(null);
    setErrors((prev) => ({ ...prev, media: undefined }));
  }, []);

  const pickMedia = useCallback(async () => {
    if (!userId) {
      Alert.alert("Session required", "Please sign in again before uploading ad media.");
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Permission needed", "Media access is required to upload creatives.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.85,
    });

    if (result.canceled || !result.assets.length) return;
    const asset = result.assets[0];
    const isVideo = isVideoAsset(asset);
    const prevState = {
      mediaUri,
      mediaKind,
      mediaLabel,
      uploadedUrl,
      r2Metadata,
    };

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setErrors((prev) => ({ ...prev, media: undefined }));

    try {
      const uploadResult = await uploadAdMedia({
        mediaUri: asset.uri,
        userId,
        fileName: asset.fileName ?? asset.uri.split("/").pop() ?? undefined,
        mimeType: asset.mimeType ?? (isVideo ? 'video/mp4' : 'image/jpeg'),
        isVideo,
        fileSize: asset.fileSize,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      setMediaUri(asset.uri);
      setMediaKind(isVideo ? "video" : "image");
      setMediaLabel(asset.fileName ?? asset.uri.split("/").pop() ?? (isVideo ? "Video creative" : "Image creative"));
      setUploadedUrl(uploadResult.data.url);
      setR2Metadata({
        key: uploadResult.data.key,
        etag: uploadResult.data.etag,
        mimeType: uploadResult.data.mimeType,
        size: uploadResult.data.size,
      });
      setErrors((prev) => ({ ...prev, media: undefined }));
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("Upload error", error);
      setMediaUri(prevState.mediaUri);
      setMediaKind(prevState.mediaKind);
      setMediaLabel(prevState.mediaLabel);
      setUploadedUrl(prevState.uploadedUrl);
      setR2Metadata(prevState.r2Metadata);
      const message = error instanceof Error ? error.message : "Please try again.";
      Alert.alert(
        "Upload failed",
        prevState.uploadedUrl
          ? `${message} Your previous creative was kept.`
          : message
      );
    }
  }, [uploadAdMedia, userId, mediaUri, mediaKind, mediaLabel, uploadedUrl, r2Metadata]);

  const mediaPreview = useMemo(() => {
    if (!hasMedia) return null;
    const uri = uploadedUrl || mediaUri;
    const showVideoCard = mediaKind === "video" || VIDEO_EXT_PATTERN.test(uri);
    const isMediaStep = currentStep === "media";

    return (
      <View
        style={[
          themedStyles.preview,
          { borderColor: colors.border, backgroundColor: colors.secondary },
        ]}
        accessible
        accessibilityLabel={showVideoCard ? "Selected video creative preview" : "Selected image creative preview"}
      >
        {showVideoCard ? (
          <View style={[themedStyles.videoPreviewCard, { backgroundColor: withAlpha(colors.primary, 0.14) }]}>
            <View style={[themedStyles.videoPreviewIconWrap, { backgroundColor: colors.primary }]}>
              <Ionicons name="videocam" size={28} color={colors.primaryText} />
            </View>
            <Text
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[themedStyles.videoPreviewTitle, { color: colors.text }]}
              numberOfLines={1}
            >
              {mediaLabel || "Video creative ready"}
            </Text>
            {r2Metadata?.size ? (
              <Text
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[themedStyles.videoPreviewMeta, themedStyles.tabularText, { color: colors.textMuted }]}
              >
                {(r2Metadata.size / (1024 * 1024)).toFixed(1)} MB
              </Text>
            ) : null}
          </View>
        ) : (
          <Image
            source={{ uri }}
            style={themedStyles.previewImage}
            contentFit="cover"
            transition={reduceMotion ? 0 : 180}
          />
        )}

        {showVideoCard && (
          <View style={[themedStyles.previewBadge, { backgroundColor: withAlpha(colors.primary, 0.92) }]}>
            <Ionicons name="videocam" size={14} color={colors.primaryText} />
            <Text
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[themedStyles.previewBadgeText, { color: colors.primaryText }]}
            >
              Video
            </Text>
          </View>
        )}

        {isMediaStep && (
          <TouchableOpacity
            style={[themedStyles.removeMediaButton, { backgroundColor: withAlpha("#000000", 0.68) }]}
            onPress={clearMedia}
            disabled={uploading}
            accessibilityRole="button"
            accessibilityLabel="Remove selected media"
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        <View style={[themedStyles.ctaOverlay, { backgroundColor: withAlpha(colors.primary, 0.92) }]}>
          <Text
            maxFontSizeMultiplier={FONT_SCALE.button}
            style={[themedStyles.ctaOverlayText, { color: colors.primaryText }]}
          >
            {ctaOptions[form.callToAction]}
          </Text>
        </View>

        {uploading && (
          <View style={[themedStyles.uploadOverlay, { backgroundColor: withAlpha("#000000", 0.65) }]}>
            <ActivityIndicator size="large" color="#FFFFFF" />
            <Text
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[themedStyles.uploadOverlayText, themedStyles.tabularText]}
            >
              Uploading... {Math.round(uploadProgress)}%
            </Text>
            <View style={[themedStyles.progressBar, { backgroundColor: withAlpha("#FFFFFF", 0.25) }]}>
              <View
                style={[
                  themedStyles.progressFill,
                  { backgroundColor: "#FFFFFF", width: `${Math.min(100, Math.max(0, uploadProgress))}%` },
                ]}
              />
            </View>
          </View>
        )}
      </View>
    );
  }, [colors, currentStep, hasMedia, mediaKind, mediaLabel, mediaUri, uploadedUrl, r2Metadata?.size, themedStyles, form.callToAction, reduceMotion, clearMedia, uploading, uploadProgress]);

  // Estimated reach calculation based on targeting
  const estimatedReach = useMemo(() => {
    const baseReach = 10000;
    let multiplier = 1;
    
    // Fewer age ranges = more targeted = lower reach
    multiplier *= Math.max(0.3, form.targetAgeRanges.length / ageRangeOptions.length);
    
    // Gender targeting
    if (form.targetGender !== "all") multiplier *= 0.5;
    
    // More interests = more targeted
    if (form.targetInterests.length > 0) {
      multiplier *= Math.max(0.4, 1 - (form.targetInterests.length * 0.08));
    }
    
    // Location targeting
    if (form.targetLocations.length > 0) {
      multiplier *= 0.7;
    }
    
    // Placement affects reach
    const placementMultipliers: Record<AdPlacement, number> = {
      home: 1,
      feed: 0.9,
      survey: 0.5,
      video: 0.6,
      question: 0.7,
      profile: 0.4,
      explore: 0.8,
    };
    multiplier *= placementMultipliers[form.placement];
    
    return Math.round(baseReach * multiplier);
  }, [form.targetAgeRanges.length, form.targetGender, form.targetInterests.length, form.targetLocations.length, form.placement]);

  // Estimated cost calculation
  const estimatedCost = useMemo(() => {
    const budget = Number(form.budget) || 0;
    const bidAmount = Number(form.bidAmount) || 0;
    
    if (budget <= 0) return { impressions: 0, clicks: 0, cost: 0 };
    if (form.pricingModel !== "flat" && bidAmount <= 0) return { impressions: 0, clicks: 0, cost: 0 };
    
    let impressions = 0;
    let clicks = 0;
    
    switch (form.pricingModel) {
      case "cpm":
        impressions = Math.round((budget / bidAmount) * 1000);
        clicks = Math.round(impressions * ESTIMATED_CTR);
        break;
      case "cpc":
        clicks = Math.round(budget / bidAmount);
        impressions = Math.round(clicks / ESTIMATED_CTR);
        break;
      case "cpa":
        clicks = Math.round((budget / bidAmount) * ESTIMATED_CLICKS_PER_CONVERSION);
        impressions = Math.round(clicks / ESTIMATED_CTR);
        break;
      case "flat":
        impressions = estimatedReach;
        clicks = Math.round(estimatedReach * ESTIMATED_CTR);
        break;
    }
    
    return { impressions, clicks, cost: budget };
  }, [form.budget, form.bidAmount, form.pricingModel, estimatedReach]);

  // AI-powered suggestions based on current form state
  const aiSuggestions = useMemo(() => {
    return generateAISuggestions(form, hasMedia, mediaKind);
  }, [form, hasMedia, mediaKind]);

  const handleSubmit = useCallback(async () => {
    if (isSubmittingRef.current || submitting) return;
    if (!userId) {
      Alert.alert("Session required", "Please sign in again before launching a campaign.");
      return;
    }
    if (!validate()) return;
    isSubmittingRef.current = true;
    setSubmitting(true);
    
    try {
      // Use TanStack Query mutation for optimized caching and state management
      await createAdMutation.mutateAsync({
        title: form.title.trim(),
        headline: form.headline.trim() || undefined,
        description: form.description.trim(),
        imageUrl: mediaKind === 'image' ? uploadedUrl : undefined,
        videoUrl: mediaKind === 'video' ? uploadedUrl : undefined,
        type: form.type,
        placement: form.placement,
        sponsored: form.sponsored,
        isActive: form.isActive,
        targetUrl: form.targetUrl.trim() || undefined,
        callToAction: form.callToAction,
        startDate: form.startDate?.toISOString(),
        endDate: form.endDate?.toISOString(),
        pricingModel: form.pricingModel,
        totalBudget: parseFloat(form.budget) || 0,
        bidAmount: parseFloat(form.bidAmount) || 0,
        dailyBudgetLimit: form.dailyBudgetLimit ? parseFloat(form.dailyBudgetLimit) : undefined,
        targetAgeRanges: form.targetAgeRanges,
        targetGender: form.targetGender,
        targetLocations: form.targetLocations.length > 0 ? form.targetLocations : undefined,
        targetInterests: form.targetInterests.length > 0 ? form.targetInterests : undefined,
        enableRetargeting: form.enableRetargeting,
        priority: form.priority,
        frequency: Number(form.frequencyCap) || undefined,
        userId,
        // R2 Storage Metadata (Cloudflare R2 / S3-compatible) - similar to Video screen
        ...(r2Metadata && mediaKind === 'image' && {
          r2ImageKey: r2Metadata.key,
          r2ImageEtag: r2Metadata.etag,
          imageMimeType: r2Metadata.mimeType,
          imageSizeBytes: r2Metadata.size,
          storageProvider: 'r2',
        }),
        ...(r2Metadata && mediaKind === 'video' && {
          r2VideoKey: r2Metadata.key,
          r2VideoEtag: r2Metadata.etag,
          videoMimeType: r2Metadata.mimeType,
          videoSizeBytes: r2Metadata.size,
          storageProvider: 'r2',
        }),
      });
      
      Alert.alert("Ad Campaign Created!", "Your campaign is now under review and will be live within 24 hours.", [
        { text: "View Campaigns", onPress: () => router.replace("/admin-ad-review") },
        { text: "Create Another", onPress: () => {
          setForm(INITIAL_FORM_STATE);
          setMediaUri("");
          setMediaLabel("");
          setUploadedUrl("");
          setR2Metadata(null);
          setMediaKind(null);
          setErrors({});
          setCurrentStep("media");
        }},
      ]);
    } catch (error) {
      console.error("Submit error", error);
      Alert.alert("Error", error instanceof Error ? error.message : "Could not create ad. Please retry.");
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  }, [submitting, userId, validate, createAdMutation, form, mediaKind, uploadedUrl, r2Metadata]);

  if (userLoading) {
    return (
      <SafeAreaView style={[themedStyles.safeArea, { alignItems: "center", justifyContent: "center" }]} edges={['top', 'bottom']}>
        <StatusBar style={statusBarStyle} />
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (!isStaff) {
    return (
      <SafeAreaView
        style={[
          themedStyles.safeArea,
          { alignItems: "center", justifyContent: "center", paddingHorizontal: SPACING["2xl"] },
        ]}
        edges={['top', 'bottom']}
      >
        <StatusBar style={statusBarStyle} />
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fontFamily.bold,
            fontSize: TYPOGRAPHY.fontSize.xl,
            color: colors.text,
            marginBottom: SPACING.sm,
          }}
        >
          Access Denied
        </Text>
        <Text
          style={{
            fontFamily: TYPOGRAPHY.fontFamily.regular,
            fontSize: TYPOGRAPHY.fontSize.base,
            color: colors.textMuted,
            textAlign: "center",
            marginBottom: SPACING.lg,
          }}
        >
          Only administrators and moderators can create ad campaigns.
        </Text>
        <PrimaryButton title="Go Back" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={themedStyles.safeArea} edges={['top', 'bottom']}> 
      <StatusBar style={statusBarStyle} />
      <KeyboardAvoidingView
        style={themedStyles.flex}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        {/* Header */}
        <View style={[themedStyles.header, tabletConstraintStyle]}>
          <TouchableOpacity
            style={themedStyles.iconButton}
            onPress={confirmExit}
            accessibilityLabel="Close campaign creator"
            accessibilityRole="button"
          >
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.title, { color: colors.text }]}>
            Create Campaign
          </Text>
          <TouchableOpacity
            style={themedStyles.iconButton}
            onPress={() => Alert.alert("Need help?", "Contact support for campaign setup.")}
            accessibilityLabel="Help"
            accessibilityRole="button"
          >
            <Feather name="help-circle" size={22} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Step Indicator */}
        <View
          style={[themedStyles.stepIndicator, tabletConstraintStyle]}
          accessibilityRole="tablist"
          accessibilityLabel="Campaign creation steps"
        >
          {FORM_STEPS.map((step, index) => {
            const isActive = currentStep === step.key;
            const isCompleted = index < currentStepIndex;
            return (
              <TouchableOpacity 
                key={step.key} 
                style={themedStyles.stepItem}
                onPress={() => {
                  if (index > currentStepIndex) {
                    for (let i = currentStepIndex; i < index; i++) {
                      if (!validateStep(FORM_STEPS[i].key)) {
                        setCurrentStep(FORM_STEPS[i].key);
                        return;
                      }
                    }
                  }
                  setCurrentStep(step.key);
                }}
                accessibilityRole="tab"
                accessibilityLabel={`Step ${index + 1}: ${step.label}`}
                accessibilityState={{ selected: isActive }}
              >
                <View style={[
                  themedStyles.stepCircle,
                  { 
                    backgroundColor: isCompleted ? colors.success : isActive ? colors.primary : colors.border,
                    borderColor: isActive ? colors.primary : "transparent",
                  },
                ]}>
                  {isCompleted ? (
                    <Ionicons name="checkmark" size={14} color={colors.onSuccess} />
                  ) : (
                    <Text
                      maxFontSizeMultiplier={FONT_SCALE.label}
                      style={[themedStyles.stepNumber, { color: isActive ? colors.primaryText : colors.textMuted }]}
                    >
                      {index + 1}
                    </Text>
                  )}
                </View>
                <Text
                  maxFontSizeMultiplier={FONT_SCALE.label}
                  style={[
                    themedStyles.stepLabel,
                    { color: isActive ? colors.primaryAccent : colors.textMuted },
                  ]}
                  numberOfLines={1}
                >
                  {step.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            themedStyles.scroll,
            tabletConstraintStyle,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* AI Suggestions Panel */}
          <AISuggestionsPanel
            suggestions={aiSuggestions}
            colors={colors}
            reduceMotion={reduceMotion}
          />

          {/* Step 1: Media/Creative */}
          {currentStep === "media" && (
            <Animated.View entering={reduceMotion ? undefined : FadeInDown.springify()}>
              <View style={[themedStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}> 
                <View style={themedStyles.sectionHeader}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text }]}>
                    Creative Assets
                  </Text>
                  <TouchableOpacity
                    style={themedStyles.tertiaryButton}
                    onPress={pickMedia}
                    disabled={uploading}
                    accessibilityRole="button"
                    accessibilityLabel={hasMedia ? "Replace creative media" : "Upload creative media"}
                    accessibilityState={{ disabled: uploading, busy: uploading }}
                  >
                    {uploading ? (
                      <ActivityIndicator size="small" color={colors.primaryAccent} />
                    ) : (
                      <>
                        <Ionicons name="cloud-upload" size={16} color={colors.primaryAccent} />
                        <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.tertiaryLabel, { color: colors.primaryAccent }]}>
                          {hasMedia ? "Replace" : "Upload"}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>

                {!hasMedia && (
                  <TouchableOpacity 
                    style={[themedStyles.uploadPlaceholder, { borderColor: colors.borderStrong }]}
                    onPress={pickMedia}
                    disabled={uploading}
                    accessibilityRole="button"
                    accessibilityLabel="Upload image or video creative"
                    accessibilityState={{ disabled: uploading, busy: uploading }}
                  >
                    {uploading ? (
                      <>
                        <ActivityIndicator size="large" color={colors.primaryAccent} />
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.label}
                          style={[themedStyles.uploadPlaceholderText, themedStyles.tabularText, { color: colors.primaryAccent, marginTop: SPACING.sm }]}
                        >
                          Uploading to R2... {Math.round(uploadProgress)}%
                        </Text>
                        <View style={[themedStyles.progressBar, { backgroundColor: colors.border }]}>
                          <View
                            style={[
                              themedStyles.progressFill,
                              { backgroundColor: colors.primary, width: `${Math.min(100, Math.max(0, uploadProgress))}%` }
                            ]}
                          />
                        </View>
                      </>
                    ) : (
                      <>
                          <MaterialCommunityIcons name="image-plus" size={48} color={colors.textMuted} />
                          <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.uploadPlaceholderText, { color: colors.textMuted }]}>
                            Tap to upload image or video
                          </Text>
                          <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.uploadHint, { color: colors.textMuted }]}>
                            Recommended: 1200x628px (1.91:1) or 1080x1080 (1:1)
                          </Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
                {mediaPreview}
                {errors.media && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.media}
                  </Text>
                )}

                {/* Call-to-Action Selection */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginTop: SPACING.md }]}>
                  Call-to-Action Button
                </Text>
                <View style={themedStyles.ctaGrid} accessibilityRole="radiogroup" accessibilityLabel="Call-to-action button options">
                  {(Object.keys(ctaOptions) as CTAType[]).map((cta) => {
                    const active = form.callToAction === cta;
                    return (
                      <TouchableOpacity
                        key={cta}
                        style={[
                          themedStyles.ctaChip,
                          {
                            borderColor: active ? colors.primary : colors.borderStrong,
                            backgroundColor: active ? withAlpha(colors.primary, 0.12) : colors.background,
                          },
                        ]}
                        onPress={() => updateField("callToAction", cta)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={ctaOptions[cta]}
                      >
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.button}
                          style={[themedStyles.ctaChipText, { color: active ? colors.primaryAccent : colors.text }]}
                        >
                          {ctaOptions[cta]}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Placement Selection */}
                <View style={{ marginTop: SPACING.md }}>
                  <View style={themedStyles.placementSectionHeader}>
                    <View>
                      <Text
                        maxFontSizeMultiplier={FONT_SCALE.label}
                        style={[themedStyles.label, { color: colors.text, marginBottom: 0 }]}
                        accessibilityRole="header"
                      >
                        Ad Placement
                      </Text>
                      <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.placementSubtitle, { color: colors.textMuted }]}>
                        Choose where your ad appears in the app
                      </Text>
                    </View>
                    {form.placement && (
                      <View style={[
                        themedStyles.placementReachBadge,
                        {
                          backgroundColor: placementLabels[form.placement].reach === 'High'
                            ? withAlpha(colors.success, 0.12)
                            : placementLabels[form.placement].reach === 'Medium'
                            ? withAlpha(colors.warning, 0.12)
                            : withAlpha(colors.textMuted, 0.12),
                        },
                      ]}>
                        <MaterialCommunityIcons
                          name="signal"
                          size={14}
                          color={
                            placementLabels[form.placement].reach === 'High'
                              ? colors.success
                              : placementLabels[form.placement].reach === 'Medium'
                              ? colors.warning
                              : colors.textMuted
                          }
                        />
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.label}
                          style={[
                            themedStyles.placementReachText,
                            {
                              color: placementLabels[form.placement].reach === 'High'
                                ? colors.success
                                : placementLabels[form.placement].reach === 'Medium'
                                ? colors.warning
                                : colors.textMuted,
                            },
                          ]}
                        >
                          {placementLabels[form.placement].reach} reach
                        </Text>
                      </View>
                    )}
                  </View>

                  <View
                    style={themedStyles.placementGrid}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Ad placement options"
                  >
                    {(Object.keys(placementLabels) as AdPlacement[]).map((placement) => {
                      const active = form.placement === placement;
                      const config = placementLabels[placement];
                      const reachColor =
                        config.reach === 'High' ? colors.success
                        : config.reach === 'Medium' ? colors.warning
                        : colors.textMuted;
                      return (
                        <TouchableOpacity
                          key={placement}
                          style={[
                            themedStyles.placementCard,
                            {
                              borderColor: active ? colors.primary : colors.borderStrong,
                              backgroundColor: active ? withAlpha(colors.primary, 0.08) : colors.card,
                            },
                            active && { borderWidth: 2 },
                          ]}
                          onPress={() => updateField("placement", placement)}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                          accessibilityLabel={`${config.label} placement. ${config.description}. ${config.reach} reach`}
                          accessibilityHint="Double tap to select this placement"
                        >
                          <View style={[
                            themedStyles.placementIconWrap,
                            { backgroundColor: active ? withAlpha(colors.primary, 0.15) : withAlpha(colors.textMuted, 0.08) },
                          ]}>
                            <MaterialCommunityIcons
                              name={config.icon as any}
                              size={22}
                              color={active ? colors.primaryAccent : colors.textMuted}
                            />
                          </View>
                          <View style={themedStyles.placementTextWrap}>
                            <Text
                              maxFontSizeMultiplier={FONT_SCALE.label}
                              style={[
                                themedStyles.placementLabel,
                                { color: active ? colors.primaryAccent : colors.text },
                              ]}
                              numberOfLines={1}
                            >
                              {config.label}
                            </Text>
                            <Text
                              maxFontSizeMultiplier={FONT_SCALE.body}
                              style={[themedStyles.placementDesc, { color: colors.textMuted }]}
                              numberOfLines={2}
                            >
                              {config.description}
                            </Text>
                          </View>
                          <View style={[
                            themedStyles.placementReachDot,
                            { backgroundColor: reachColor },
                          ]} />
                          {active && (
                            <View style={[
                              themedStyles.placementCheckmark,
                              { backgroundColor: colors.primary },
                            ]}>
                              <Ionicons name="checkmark" size={12} color={colors.primaryText} />
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>
            </Animated.View>
          )}

          {/* Step 2: Details */}
          {currentStep === "details" && (
            <Animated.View entering={reduceMotion ? undefined : FadeInDown.springify()}>
              <View style={[themedStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}> 
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text }]}>
                  Ad Copy
                </Text>

                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Headline (optional)
                </Text>
                <TextInput
                  style={[
                    themedStyles.input,
                    {
                      borderColor: errors.headline ? colors.error : focusedField === "headline" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="Short attention-grabbing headline"
                  placeholderTextColor={colors.textMuted}
                  value={form.headline}
                  onChangeText={(t) => updateField("headline", t)}
                  onFocus={() => setFocusedField("headline")}
                  onBlur={() => setFocusedField((prev) => (prev === "headline" ? null : prev))}
                  returnKeyType="next"
                  onSubmitEditing={() => titleInputRef.current?.focus()}
                  maxLength={40}
                  accessibilityLabel="Headline"
                />
                {errors.headline && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.headline}
                  </Text>
                )}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.charCount, themedStyles.tabularText, { color: colors.textMuted }]}>
                  {form.headline.length}/40
                </Text>

                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Title *
                </Text>
                <TextInput
                  ref={titleInputRef}
                  style={[
                    themedStyles.input,
                    {
                      borderColor: errors.title ? colors.error : focusedField === "title" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="Campaign title (shown in listings)"
                  placeholderTextColor={colors.textMuted}
                  value={form.title}
                  onChangeText={(t) => updateField("title", t)}
                  onFocus={() => setFocusedField("title")}
                  onBlur={() => setFocusedField((prev) => (prev === "title" ? null : prev))}
                  returnKeyType="next"
                  onSubmitEditing={() => descriptionInputRef.current?.focus()}
                  maxLength={60}
                  accessibilityLabel="Campaign title"
                />
                {errors.title && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.title}
                  </Text>
                )}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.charCount, themedStyles.tabularText, { color: colors.textMuted }]}>
                  {form.title.length}/60
                </Text>

                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Description *
                </Text>
                <TextInput
                  ref={descriptionInputRef}
                  style={[
                    themedStyles.inputMultiline,
                    {
                      borderColor: errors.description ? colors.error : focusedField === "description" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="Describe your offer - what makes it compelling?"
                  placeholderTextColor={colors.textMuted}
                  value={form.description}
                  onChangeText={(t) => updateField("description", t)}
                  onFocus={() => setFocusedField("description")}
                  onBlur={() => setFocusedField((prev) => (prev === "description" ? null : prev))}
                  multiline
                  numberOfLines={4}
                  maxLength={240}
                  textAlignVertical="top"
                  accessibilityLabel="Ad description"
                />
                {errors.description && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.description}
                  </Text>
                )}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.charCount, themedStyles.tabularText, { color: colors.textMuted }]}>
                  {form.description.length}/240
                </Text>

                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Destination URL *
                </Text>
                <TextInput
                  ref={targetUrlInputRef}
                  style={[
                    themedStyles.input,
                    {
                      borderColor: errors.targetUrl ? colors.error : focusedField === "targetUrl" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="https://your-website.com/landing-page"
                  placeholderTextColor={colors.textMuted}
                  value={form.targetUrl}
                  onChangeText={(t) => updateField("targetUrl", t)}
                  onFocus={() => setFocusedField("targetUrl")}
                  onBlur={() => setFocusedField((prev) => (prev === "targetUrl" ? null : prev))}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  returnKeyType="done"
                  accessibilityLabel="Destination URL"
                />
                {errors.targetUrl && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.targetUrl}
                  </Text>
                )}

                <View style={{ marginTop: SPACING.md }}>
                  <View style={themedStyles.adTypeSectionHeader}>
                    <View>
                      <Text
                        maxFontSizeMultiplier={FONT_SCALE.label}
                        style={[themedStyles.label, { color: colors.text, marginBottom: 0 }]}
                        accessibilityRole="header"
                      >
                        Ad Type
                      </Text>
                      <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.adTypeSubtitle, { color: colors.textMuted }]}>
                        Select the format that best fits your campaign goal
                      </Text>
                    </View>
                  </View>

                  <View
                    style={themedStyles.adTypeGrid}
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Ad type options"
                  >
                    {(Object.keys(typeLabels) as FormState["type"][]).map((type) => {
                      const active = form.type === type;
                      const config = typeLabels[type];
                      return (
                        <TouchableOpacity
                          key={type}
                          style={[
                            themedStyles.adTypeCard,
                            {
                              borderColor: active ? colors.primary : colors.borderStrong,
                              backgroundColor: active ? withAlpha(colors.primary, 0.08) : colors.card,
                            },
                            active && { borderWidth: 2 },
                          ]}
                          onPress={() => updateField("type", type)}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                          accessibilityLabel={`${config.label} ad type. ${config.description}. Best for ${config.bestFor}${config.recommended ? '. Recommended' : ''}`}
                          accessibilityHint="Double tap to select this ad type"
                        >
                          {config.recommended && (
                            <View style={[themedStyles.adTypeRecommendedBadge, { backgroundColor: colors.success }]}>
                              <Text
                                maxFontSizeMultiplier={FONT_SCALE.label}
                                style={[themedStyles.adTypeRecommendedText, { color: colors.onSuccess }]}
                              >
                                Recommended
                              </Text>
                            </View>
                          )}
                          <View style={[
                            themedStyles.adTypeIconWrap,
                            { backgroundColor: active ? withAlpha(colors.primary, 0.15) : withAlpha(colors.textMuted, 0.08) },
                          ]}>
                            <MaterialCommunityIcons
                              name={config.icon as any}
                              size={24}
                              color={active ? colors.primaryAccent : colors.textMuted}
                            />
                          </View>
                          <Text
                            maxFontSizeMultiplier={FONT_SCALE.label}
                            style={[
                              themedStyles.adTypeLabel,
                              { color: active ? colors.primaryAccent : colors.text },
                            ]}
                          >
                            {config.label}
                          </Text>
                          <Text
                            maxFontSizeMultiplier={FONT_SCALE.body}
                            style={[themedStyles.adTypeDesc, { color: colors.textMuted }]}
                            numberOfLines={2}
                          >
                            {config.description}
                          </Text>
                          <View style={[
                            themedStyles.adTypeBestFor,
                            { backgroundColor: active ? withAlpha(colors.primary, 0.1) : withAlpha(colors.textMuted, 0.06) },
                          ]}>
                            <Ionicons
                              name="flash"
                              size={12}
                              color={active ? colors.primaryAccent : colors.textMuted}
                            />
                            <Text
                              maxFontSizeMultiplier={FONT_SCALE.label}
                              style={[
                                themedStyles.adTypeBestForText,
                                { color: active ? colors.primaryAccent : colors.textMuted },
                              ]}
                            >
                              {config.bestFor}
                            </Text>
                          </View>
                          {active && (
                            <View style={[themedStyles.adTypeCheckmark, { backgroundColor: colors.primary }]}>
                              <Ionicons name="checkmark" size={12} color={colors.primaryText} />
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>
            </Animated.View>
          )}

          {/* Step 3: Targeting */}
          {currentStep === "targeting" && (
            <Animated.View entering={reduceMotion ? undefined : FadeInDown.springify()}>
              <View style={[themedStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}> 
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text }]}>
                  Audience Targeting
                </Text>

                {/* Estimated Reach */}
                <View style={[themedStyles.reachCard, { backgroundColor: withAlpha(colors.primary, 0.08) }]}>
                  <MaterialCommunityIcons name="account-group" size={24} color={colors.primaryAccent} />
                  <View style={themedStyles.reachInfo}>
                    <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reachLabel, { color: colors.textMuted }]}>
                      Estimated Daily Reach
                    </Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.reachValue, themedStyles.tabularText, { color: colors.primaryAccent }]}>
                      {estimatedReach.toLocaleString()} users
                    </Text>
                  </View>
                </View>

                {/* Gender Selection */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Gender
                </Text>
                <View style={themedStyles.chipRow} accessibilityRole="radiogroup" accessibilityLabel="Target gender">
                  {(["all", "male", "female", "other"] as Gender[]).map((gender) => {
                    const active = form.targetGender === gender;
                    return (
                      <TouchableOpacity
                        key={gender}
                        style={[
                          themedStyles.chip,
                          {
                            borderColor: active ? colors.primary : colors.borderStrong,
                            backgroundColor: active ? withAlpha(colors.primary, 0.1) : colors.background,
                          },
                        ]}
                        onPress={() => updateField("targetGender", gender)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={GENDER_LABELS[gender]}
                      >
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.button}
                          style={[themedStyles.chipLabel, { color: active ? colors.primaryAccent : colors.text }]}
                        >
                          {GENDER_LABELS[gender]}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Age Ranges */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginTop: SPACING.md }]}>
                  Age Ranges
                </Text>
                <View style={themedStyles.ageRangeGrid}>
                  {ageRangeOptions.map((age) => {
                    const active = form.targetAgeRanges.includes(age);
                    return (
                      <TouchableOpacity
                        key={age}
                        style={[
                          themedStyles.ageChip,
                          {
                            borderColor: active ? colors.primary : colors.borderStrong,
                            backgroundColor: active ? withAlpha(colors.primary, 0.1) : colors.background,
                          },
                        ]}
                        onPress={() => toggleArrayField("targetAgeRanges", age)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={`Age range ${age}`}
                      >
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.button}
                          style={[themedStyles.ageChipText, themedStyles.tabularText, { color: active ? colors.primaryAccent : colors.text }]}
                        >
                          {age}
                        </Text>
                        {active && <Ionicons name="checkmark-circle" size={16} color={colors.primaryAccent} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Interests */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginTop: SPACING.md }]}>
                  Interests (optional)
                </Text>
                <View style={themedStyles.interestsGrid}>
                  {interestCategories.map((interest) => {
                    const active = form.targetInterests.includes(interest);
                    return (
                      <TouchableOpacity
                        key={interest}
                        style={[
                          themedStyles.interestChip,
                          {
                            borderColor: active ? colors.success : colors.borderStrong,
                            backgroundColor: active ? withAlpha(colors.success, 0.12) : colors.background,
                          },
                        ]}
                        onPress={() => toggleArrayField("targetInterests", interest)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={interest}
                      >
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.button}
                          style={[themedStyles.interestText, { color: active ? colors.success : colors.text }]}
                        >
                          {interest}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Retargeting */}
                <View style={[themedStyles.switchRow, { marginTop: SPACING.md }]}>
                  <View style={themedStyles.switchLabel}>
                    <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginBottom: 0 }]}>
                      Enable Retargeting
                    </Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.switchHint, { color: colors.textMuted }]}>
                      Show ads to users who previously interacted
                    </Text>
                  </View>
                  <Switch
                    value={form.enableRetargeting}
                    onValueChange={(value) => updateField("enableRetargeting", value)}
                    trackColor={{ true: withAlpha(colors.primary, 0.4), false: colors.borderStrong }}
                    thumbColor={form.enableRetargeting ? colors.primary : colors.textMuted}
                    accessibilityLabel="Enable retargeting"
                  />
                </View>
              </View>
            </Animated.View>
          )}

          {/* Step 4: Budget */}
          {currentStep === "budget" && (
            <Animated.View entering={reduceMotion ? undefined : FadeInDown.springify()}>
              <View style={[themedStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}> 
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text }]}>
                  Budget & Schedule
                </Text>

                {/* Pricing Model */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Pricing Model
                </Text>
                <View style={themedStyles.pricingGrid} accessibilityRole="radiogroup" accessibilityLabel="Pricing model">
                  {(Object.keys(pricingLabels) as PricingModel[]).map((model) => {
                    const active = form.pricingModel === model;
                    const config = pricingLabels[model];
                    return (
                      <TouchableOpacity
                        key={model}
                        style={[
                          themedStyles.pricingCard,
                          {
                            borderColor: active ? colors.primary : colors.borderStrong,
                            backgroundColor: active ? withAlpha(colors.primary, 0.08) : colors.card,
                          },
                        ]}
                        onPress={() => updateField("pricingModel", model)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={`${config.label}. ${config.description}`}
                      >
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.label}
                          style={[themedStyles.pricingLabel, { color: active ? colors.primaryAccent : colors.text }]}
                        >
                          {config.label}
                        </Text>
                        <Text
                          maxFontSizeMultiplier={FONT_SCALE.body}
                          style={[themedStyles.pricingDesc, { color: colors.textMuted }]}
                        >
                          {config.description}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Budget Amount */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginTop: SPACING.md }]}>
                  Total Budget (UGX) *
                </Text>
                <TextInput
                  style={[
                    themedStyles.input,
                    themedStyles.tabularText,
                    {
                      borderColor: errors.budget ? colors.error : focusedField === "budget" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="e.g., 500000"
                  placeholderTextColor={colors.textMuted}
                  value={form.budget}
                  onChangeText={(t) => updateField("budget", t.replace(/[^0-9]/g, ""))}
                  onFocus={() => setFocusedField("budget")}
                  onBlur={() => setFocusedField((prev) => (prev === "budget" ? null : prev))}
                  keyboardType="numeric"
                  accessibilityLabel="Total budget in UGX"
                />
                {errors.budget && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.budget}
                  </Text>
                )}

                {/* Bid Amount */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  {form.pricingModel === "flat"
                    ? "Daily Flat Rate (UGX, optional)"
                    : `Bid Amount (UGX per ${form.pricingModel === "cpm" ? "1,000 impressions" : form.pricingModel === "cpc" ? "click" : "action"}) *`}
                </Text>
                <TextInput
                  style={[
                    themedStyles.input,
                    themedStyles.tabularText,
                    {
                      borderColor: errors.bidAmount ? colors.error : focusedField === "bidAmount" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder={form.pricingModel === "cpm" ? "e.g., 5000" : form.pricingModel === "flat" ? "Optional flat rate" : "e.g., 500"}
                  placeholderTextColor={colors.textMuted}
                  value={form.bidAmount}
                  onChangeText={(t) => updateField("bidAmount", t.replace(/[^0-9]/g, ""))}
                  onFocus={() => setFocusedField("bidAmount")}
                  onBlur={() => setFocusedField((prev) => (prev === "bidAmount" ? null : prev))}
                  keyboardType="numeric"
                  accessibilityLabel="Bid amount in UGX"
                />
                {errors.bidAmount && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.bidAmount}
                  </Text>
                )}

                {/* Daily Budget Limit */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Daily Budget Limit (optional)
                </Text>
                <TextInput
                  style={[
                    themedStyles.input,
                    themedStyles.tabularText,
                    {
                      borderColor: errors.dailyBudgetLimit ? colors.error : focusedField === "dailyBudgetLimit" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="Leave empty for no daily limit"
                  placeholderTextColor={colors.textMuted}
                  value={form.dailyBudgetLimit}
                  onChangeText={(t) => updateField("dailyBudgetLimit", t.replace(/[^0-9]/g, ""))}
                  onFocus={() => setFocusedField("dailyBudgetLimit")}
                  onBlur={() => setFocusedField((prev) => (prev === "dailyBudgetLimit" ? null : prev))}
                  keyboardType="numeric"
                  accessibilityLabel="Daily budget limit in UGX"
                />
                {errors.dailyBudgetLimit && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.dailyBudgetLimit}
                  </Text>
                )}

                {/* Estimated Performance */}
                {Number(form.budget) > 0 && (form.pricingModel === "flat" || Number(form.bidAmount) > 0) && (
                  <View style={[themedStyles.estimateCard, { backgroundColor: withAlpha(colors.success, 0.08) }]}>
                    <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.estimateTitle, { color: colors.success }]}>
                      Estimated Performance
                    </Text>
                    <View style={themedStyles.estimateGrid}>
                      <View style={themedStyles.estimateItem}>
                        <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.estimateValue, themedStyles.tabularText, { color: colors.text }]}>
                          {estimatedCost.impressions.toLocaleString()}
                        </Text>
                        <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.estimateLabel, { color: colors.textMuted }]}>
                          Impressions
                        </Text>
                      </View>
                      <View style={themedStyles.estimateItem}>
                        <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.estimateValue, themedStyles.tabularText, { color: colors.text }]}>
                          {estimatedCost.clicks.toLocaleString()}
                        </Text>
                        <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.estimateLabel, { color: colors.textMuted }]}>
                          Est. Clicks
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* Schedule */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginTop: SPACING.md }]}>
                  Campaign Schedule
                </Text>
                <View style={themedStyles.dateRow}>
                  <View style={themedStyles.dateColumn}>
                    <TouchableOpacity
                      style={[themedStyles.dateButton, { borderColor: colors.borderStrong }]}
                      onPress={() => setShowStartPicker(true)}
                      accessibilityRole="button"
                      accessibilityLabel={form.startDate ? `Start date ${form.startDate.toLocaleDateString()}` : "Select start date"}
                    >
                      <Ionicons name="calendar" size={16} color={colors.textMuted} />
                      <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.dateLabel, themedStyles.tabularText, { color: colors.text }]}>
                        {form.startDate ? form.startDate.toLocaleDateString() : "Start date"}
                      </Text>
                    </TouchableOpacity>
                    {form.startDate && (
                      <TouchableOpacity
                        style={themedStyles.clearDateButton}
                        onPress={() => updateField("startDate", undefined)}
                        accessibilityRole="button"
                        accessibilityLabel="Clear start date"
                      >
                        <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.clearDateText, { color: colors.primaryAccent }]}>
                          Clear start date
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <View style={themedStyles.dateColumn}>
                    <TouchableOpacity
                      style={[themedStyles.dateButton, { borderColor: colors.borderStrong }]}
                      onPress={() => setShowEndPicker(true)}
                      accessibilityRole="button"
                      accessibilityLabel={form.endDate ? `End date ${form.endDate.toLocaleDateString()}` : "Select end date"}
                    >
                      <Ionicons name="calendar" size={16} color={colors.textMuted} />
                      <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.dateLabel, themedStyles.tabularText, { color: colors.text }]}>
                        {form.endDate ? form.endDate.toLocaleDateString() : "End date"}
                      </Text>
                    </TouchableOpacity>
                    {form.endDate && (
                      <TouchableOpacity
                        style={themedStyles.clearDateButton}
                        onPress={() => updateField("endDate", undefined)}
                        accessibilityRole="button"
                        accessibilityLabel="Clear end date"
                      >
                        <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.clearDateText, { color: colors.primaryAccent }]}>
                          Clear end date
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
                {errors.dates && (
                  <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[themedStyles.error, { color: colors.error }]}>
                    {errors.dates}
                  </Text>
                )}

                {showStartPicker && (
                  <View>
                    <DateTimePicker
                      value={form.startDate || new Date()}
                      mode="date"
                      minimumDate={new Date()}
                      onChange={(event: DateTimePickerEvent, date?: Date) => {
                        if (Platform.OS !== "ios" || event.type === "dismissed") {
                          setShowStartPicker(false);
                        }
                        if (event.type === "set" && date) updateField("startDate", date);
                      }}
                    />
                    {Platform.OS === "ios" && (
                      <TouchableOpacity
                        style={[themedStyles.clearDateButton, { alignSelf: "flex-end" }]}
                        onPress={() => setShowStartPicker(false)}
                        accessibilityRole="button"
                        accessibilityLabel="Done picking start date"
                      >
                        <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.clearDateText, { color: colors.primaryAccent }]}>
                          Done
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {showEndPicker && (
                  <View>
                    <DateTimePicker
                      value={form.endDate || form.startDate || new Date()}
                      mode="date"
                      minimumDate={form.startDate || new Date()}
                      onChange={(event: DateTimePickerEvent, date?: Date) => {
                        if (Platform.OS !== "ios" || event.type === "dismissed") {
                          setShowEndPicker(false);
                        }
                        if (event.type === "set" && date) updateField("endDate", date);
                      }}
                    />
                    {Platform.OS === "ios" && (
                      <TouchableOpacity
                        style={[themedStyles.clearDateButton, { alignSelf: "flex-end" }]}
                        onPress={() => setShowEndPicker(false)}
                        accessibilityRole="button"
                        accessibilityLabel="Done picking end date"
                      >
                        <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.clearDateText, { color: colors.primaryAccent }]}>
                          Done
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {/* Advanced Settings */}
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text, marginTop: SPACING.lg }]}>
                  Advanced
                </Text>
                
                <View style={themedStyles.switchRow}>
                  <View style={themedStyles.switchLabel}>
                    <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginBottom: 0 }]}>
                      Sponsored Label
                    </Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.switchHint, { color: colors.textMuted }]}>
                      Shows &quot;Sponsored&quot; badge on ad
                    </Text>
                  </View>
                  <Switch
                    value={form.sponsored}
                    onValueChange={(value) => updateField("sponsored", value)}
                    trackColor={{ true: withAlpha(colors.primary, 0.4), false: colors.borderStrong }}
                    thumbColor={form.sponsored ? colors.primary : colors.textMuted}
                    accessibilityLabel="Show Sponsored label"
                  />
                </View>

                <View style={themedStyles.switchRow}>
                  <View style={themedStyles.switchLabel}>
                    <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text, marginBottom: 0 }]}>
                      Start Immediately
                    </Text>
                    <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.switchHint, { color: colors.textMuted }]}>
                      Ad goes live after approval
                    </Text>
                  </View>
                  <Switch
                    value={form.isActive}
                    onValueChange={(value) => updateField("isActive", value)}
                    trackColor={{ true: withAlpha(colors.primary, 0.4), false: colors.borderStrong }}
                    thumbColor={form.isActive ? colors.primary : colors.textMuted}
                    accessibilityLabel="Start immediately after approval"
                  />
                </View>

                {/* Frequency Cap */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, { color: colors.text }]}>
                  Frequency Cap (per user/day)
                </Text>
                <TextInput
                  style={[
                    themedStyles.input,
                    themedStyles.tabularText,
                    {
                      borderColor: focusedField === "frequencyCap" ? colors.borderFocus : colors.borderStrong,
                      color: colors.text,
                    },
                  ]}
                  placeholder="3"
                  placeholderTextColor={colors.textMuted}
                  value={form.frequencyCap}
                  onChangeText={(t) => updateField("frequencyCap", t.replace(/[^0-9]/g, ""))}
                  onFocus={() => setFocusedField("frequencyCap")}
                  onBlur={() => setFocusedField((prev) => (prev === "frequencyCap" ? null : prev))}
                  keyboardType="numeric"
                  maxLength={2}
                  accessibilityLabel="Frequency cap per user per day"
                />

                {/* Priority Selector */}
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.label, themedStyles.tabularText, { color: colors.text }]}>
                  Priority: {form.priority}/10
                </Text>
                <View style={themedStyles.priorityRow}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => (
                    <TouchableOpacity
                      key={p}
                      style={themedStyles.priorityTouch}
                      onPress={() => updateField("priority", p)}
                      accessibilityRole="button"
                      accessibilityLabel={`Set priority to ${p} out of 10`}
                      accessibilityState={{ selected: p === form.priority }}
                    >
                      <View
                        style={[
                          themedStyles.priorityDot,
                          { backgroundColor: p <= form.priority ? colors.primary : colors.borderStrong },
                        ]}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </Animated.View>
          )}

          {/* Step 5: Review */}
          {currentStep === "review" && (
            <Animated.View entering={reduceMotion ? undefined : FadeInDown.springify()}>
              {/* Ad Preview */}
              <View style={[themedStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}> 
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text }]}>
                  Ad Preview
                </Text>
                {mediaPreview}
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.previewTitle, { color: colors.text }]}>
                  {form.headline || form.title || "Your Ad Title"}
                </Text>
                <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.previewDesc, { color: colors.textMuted }]} numberOfLines={2}>
                  {form.description || "Your ad description will appear here"}
                </Text>
              </View>

              {/* Campaign Summary */}
              <View style={[themedStyles.card, { backgroundColor: colors.card, borderColor: colors.border, marginTop: SPACING.md }]}> 
                <Text maxFontSizeMultiplier={FONT_SCALE.heading} style={[themedStyles.sectionTitle, { color: colors.text }]}>
                  Campaign Summary
                </Text>
                
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Ad Type</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, { color: colors.text }]}>{typeLabels[form.type].label}</Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Placement</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, { color: colors.text }]}>{placementLabels[form.placement].label}</Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Call-to-Action</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, { color: colors.text }]}>{ctaOptions[form.callToAction]}</Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Target Audience</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, { color: colors.text }]}>
                    {form.targetGender === "all" ? "All genders" : GENDER_LABELS[form.targetGender]}, {form.targetAgeRanges.length > 0 ? form.targetAgeRanges.join(", ") : "All ages"}
                  </Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Pricing Model</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, { color: colors.text }]}>{pricingLabels[form.pricingModel].label}</Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Total Budget</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, themedStyles.tabularText, { color: colors.primaryAccent }]}>
                    UGX {Number(form.budget || 0).toLocaleString()}
                  </Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Schedule</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, themedStyles.tabularText, { color: colors.text }]}>
                    {form.startDate ? form.startDate.toLocaleDateString() : "ASAP"} → {form.endDate ? form.endDate.toLocaleDateString() : "Ongoing"}
                  </Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Est. Reach</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, themedStyles.tabularText, { color: colors.success }]}>
                    ~{estimatedReach.toLocaleString()} users/day
                  </Text>
                </View>
                <View style={themedStyles.reviewRow}>
                  <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[themedStyles.reviewLabel, { color: colors.textMuted }]}>Status</Text>
                  <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.reviewValue, { color: form.isActive ? colors.success : colors.warning }]}>
                    {form.isActive ? "Will go live after approval" : "Paused (manual activation)"}
                  </Text>
                </View>
              </View>

              {/* Terms */}
              <View style={[themedStyles.termsCard, { backgroundColor: withAlpha(colors.warning, 0.08), borderColor: colors.warning }]}> 
                <Ionicons name="information-circle" size={20} color={colors.warning} />
                <Text maxFontSizeMultiplier={FONT_SCALE.body} style={[themedStyles.termsText, { color: colors.text }]}>
                  By creating this campaign, you agree to our Advertising Policies. Ads are subject to review and may be rejected if they violate our guidelines.
                </Text>
              </View>
            </Animated.View>
          )}
        </ScrollView>

        {/* Footer Navigation */}
        <View style={[themedStyles.footer, { backgroundColor: colors.card, borderColor: colors.border }]}> 
          <View style={[themedStyles.footerButtons, tabletConstraintStyle]}>
            {!isFirstStep && (
              <TouchableOpacity
                style={[themedStyles.secondaryButton, { borderColor: colors.borderStrong }]}
                onPress={handleBack}
                accessibilityRole="button"
                accessibilityLabel="Go to previous step"
              >
                <Ionicons name="arrow-back" size={18} color={colors.text} />
                <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.secondaryButtonText, { color: colors.text }]}>
                  Back
                </Text>
              </TouchableOpacity>
            )}
            <View style={themedStyles.footerSpacer} />
            {isLastStep ? (
              <PrimaryButton
                title={submitting ? "Creating..." : "Launch Campaign"}
                onPress={handleSubmit}
                disabled={submitting || uploading}
              />
            ) : (
              <TouchableOpacity
                style={[
                  themedStyles.primaryButtonCustom,
                  { backgroundColor: colors.primary, opacity: uploading ? 0.5 : 1 },
                ]}
                disabled={uploading}
                onPress={() => {
                  if (validateStep(currentStep)) {
                    handleNext();
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={uploading ? "Uploading media" : "Continue to next step"}
                accessibilityState={{ disabled: uploading, busy: uploading }}
              >
                <Text maxFontSizeMultiplier={FONT_SCALE.button} style={[themedStyles.primaryButtonText, { color: colors.primaryText }]}>
                  {uploading ? "Uploading..." : "Continue"}
                </Text>
                <Ionicons name="arrow-forward" size={18} color={colors.primaryText} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function AdRegistrationScreen(): React.ReactElement {
  return (
    <ErrorBoundary screenName="AdRegistration">
      <AdRegistrationContent />
    </ErrorBoundary>
  );
}

const createStyles = (colors: ReturnType<typeof useTheme>["colors"]) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    flex: { flex: 1 },
    tabularText: {
      fontVariant: ["tabular-nums"],
    },
    scroll: {
      padding: SPACING.lg,
      paddingBottom: SPACING["2xl"],
      gap: SPACING.lg,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: SPACING.lg,
      paddingVertical: SPACING.sm,
    },
    title: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.xl,
    },
    iconButton: {
      width: COMPONENT_SIZE.touchTarget,
      height: COMPONENT_SIZE.touchTarget,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: withAlpha(colors.primary, 0.08),
    },
    // Step Indicator Styles
    stepIndicator: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingHorizontal: SPACING.md,
      paddingVertical: SPACING.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    stepItem: {
      alignItems: "center",
      justifyContent: "center",
      minHeight: COMPONENT_SIZE.touchTarget,
      flex: 1,
    },
    stepCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      marginBottom: 4,
    },
    stepNumber: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    stepLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: 11,
    },
    card: {
      borderRadius: RADIUS.lg,
      padding: SPACING.lg,
      borderWidth: 1,
      gap: SPACING.sm,
    },
    sectionHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: SPACING.sm,
    },
    sectionTitle: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.lg,
    },
    tertiaryButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: COMPONENT_SIZE.touchTarget,
      gap: SPACING.xs,
      paddingVertical: SPACING.xs,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.full,
      backgroundColor: withAlpha(colors.primary, 0.08),
    },
    tertiaryLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    label: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
      marginBottom: SPACING.xs,
    },
    input: {
      borderWidth: 1,
      borderRadius: RADIUS.md,
      padding: SPACING.md,
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.base,
    },
    inputMultiline: {
      borderWidth: 1,
      borderRadius: RADIUS.md,
      padding: SPACING.md,
      minHeight: 100,
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.base,
    },
    charCount: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      textAlign: "right",
      marginTop: 2,
    },
    error: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      marginTop: 2,
    },
    // Upload Placeholder
    uploadPlaceholder: {
      borderWidth: 2,
      borderStyle: "dashed",
      borderRadius: RADIUS.lg,
      padding: SPACING.xl,
      alignItems: "center",
      justifyContent: "center",
      minHeight: 160,
    },
    uploadPlaceholderText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.base,
      marginTop: SPACING.md,
    },
    uploadHint: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      marginTop: SPACING.xs,
    },
    progressBar: {
      width: "80%",
      height: 4,
      borderRadius: 2,
      marginTop: SPACING.md,
      overflow: "hidden",
    },
    progressFill: {
      height: "100%",
      borderRadius: 2,
    },
    // CTA Grid
    ctaGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.xs,
      marginTop: SPACING.xs,
    },
    ctaChip: {
      minHeight: COMPONENT_SIZE.touchTarget,
      justifyContent: "center",
      paddingVertical: SPACING.sm,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.full,
      borderWidth: 1,
    },
    ctaChipText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    ctaOverlay: {
      position: "absolute",
      bottom: SPACING.md,
      left: SPACING.md,
      paddingHorizontal: SPACING.md,
      paddingVertical: SPACING.sm,
      borderRadius: RADIUS.md,
    },
    ctaOverlayText: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    // Placement Section
    placementSectionHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      marginBottom: SPACING.md,
    },
    placementSubtitle: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      marginTop: 2,
    },
    placementReachBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: SPACING.sm,
      paddingVertical: 4,
      borderRadius: RADIUS.full,
    },
    placementReachText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    placementGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.sm,
    },
    placementCard: {
      width: "48%" as any,
      flexGrow: 1,
      flexDirection: "row",
      alignItems: "center",
      padding: SPACING.md,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      minHeight: COMPONENT_SIZE.touchTarget + SPACING.md,
      position: "relative" as const,
      overflow: "hidden" as const,
    },
    placementIconWrap: {
      width: 40,
      height: 40,
      borderRadius: RADIUS.md,
      alignItems: "center",
      justifyContent: "center",
      marginRight: SPACING.sm,
    },
    placementTextWrap: {
      flex: 1,
      marginRight: SPACING.sm,
    },
    placementLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    placementDesc: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: 11,
      lineHeight: 14,
      marginTop: 2,
    },
    placementReachDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      position: "absolute" as const,
      top: SPACING.sm,
      right: SPACING.sm,
    },
    placementCheckmark: {
      position: "absolute" as const,
      bottom: 0,
      right: 0,
      width: 22,
      height: 22,
      borderTopLeftRadius: RADIUS.md,
      alignItems: "center",
      justifyContent: "center",
    },
    // Chip Row
    chipRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.sm,
      marginVertical: SPACING.xs,
    },
    chip: {
      minHeight: COMPONENT_SIZE.touchTarget,
      justifyContent: "center",
      paddingVertical: SPACING.sm,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      alignItems: "center",
    },
    chipLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    chipDesc: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      marginTop: 2,
    },
    typeChip: {
      flex: 1,
      paddingVertical: SPACING.md,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      alignItems: "center",
    },
    // Ad Type Section
    adTypeSectionHeader: {
      marginBottom: SPACING.md,
    },
    adTypeSubtitle: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      marginTop: 2,
    },
    adTypeGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.sm,
    },
    adTypeCard: {
      width: "48%" as any,
      flexGrow: 1,
      alignItems: "center",
      padding: SPACING.md,
      borderRadius: RADIUS.lg,
      borderWidth: 1,
      position: "relative" as const,
      overflow: "hidden" as const,
      minHeight: 150,
    },
    adTypeIconWrap: {
      width: 48,
      height: 48,
      borderRadius: RADIUS.lg,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: SPACING.sm,
    },
    adTypeLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.base,
      marginBottom: 4,
      textAlign: "center",
    },
    adTypeDesc: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: 11,
      lineHeight: 15,
      textAlign: "center",
      marginBottom: SPACING.sm,
    },
    adTypeBestFor: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: SPACING.sm,
      paddingVertical: 4,
      borderRadius: RADIUS.full,
    },
    adTypeBestForText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: 11,
    },
    adTypeRecommendedBadge: {
      position: "absolute" as const,
      top: 0,
      left: 0,
      right: 0,
      paddingVertical: 3,
      alignItems: "center",
    },
    adTypeRecommendedText: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: 11,
      textTransform: "uppercase" as const,
      letterSpacing: 0.5,
    },
    adTypeCheckmark: {
      position: "absolute" as const,
      bottom: 0,
      right: 0,
      width: 22,
      height: 22,
      borderTopLeftRadius: RADIUS.md,
      alignItems: "center",
      justifyContent: "center",
    },
    // Targeting Styles
    reachCard: {
      flexDirection: "row",
      alignItems: "center",
      padding: SPACING.md,
      borderRadius: RADIUS.lg,
      marginBottom: SPACING.md,
    },
    reachInfo: {
      marginLeft: SPACING.md,
    },
    reachLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    reachValue: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.lg,
    },
    ageRangeGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.sm,
    },
    ageChip: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: COMPONENT_SIZE.touchTarget,
      gap: SPACING.xs,
      paddingVertical: SPACING.sm,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.full,
      borderWidth: 1,
    },
    ageChipText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    interestsGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.xs,
    },
    interestChip: {
      minHeight: COMPONENT_SIZE.touchTarget,
      justifyContent: "center",
      paddingVertical: SPACING.xs,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.full,
      borderWidth: 1,
    },
    interestText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    // Switch Row
    switchRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: SPACING.sm,
    },
    switchLabel: {
      flex: 1,
      marginRight: SPACING.md,
    },
    switchHint: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      marginTop: 2,
    },
    // Pricing Grid
    pricingGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: SPACING.sm,
    },
    pricingCard: {
      width: "48%",
      paddingVertical: SPACING.md,
      paddingHorizontal: SPACING.sm,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      alignItems: "center",
    },
    pricingLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.base,
    },
    pricingDesc: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
      textAlign: "center",
      marginTop: 2,
    },
    // Estimate Card
    estimateCard: {
      padding: SPACING.md,
      borderRadius: RADIUS.lg,
      marginTop: SPACING.md,
    },
    estimateTitle: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.sm,
      marginBottom: SPACING.sm,
    },
    estimateGrid: {
      flexDirection: "row",
      justifyContent: "space-around",
    },
    estimateItem: {
      alignItems: "center",
    },
    estimateValue: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.xl,
    },
    estimateLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    // Date Row
    dateRow: {
      flexDirection: "row",
      gap: SPACING.sm,
    },
    dateColumn: {
      flex: 1,
      gap: SPACING.xs,
    },
    dateButton: {
      minHeight: COMPONENT_SIZE.touchTarget,
      flexDirection: "row",
      alignItems: "center",
      gap: SPACING.sm,
      padding: SPACING.md,
      borderWidth: 1,
      borderRadius: RADIUS.md,
    },
    clearDateButton: {
      minHeight: COMPONENT_SIZE.touchTarget,
      justifyContent: "center",
      alignSelf: "flex-start",
      paddingHorizontal: SPACING.xs,
    },
    clearDateText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    dateLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    // Priority Row
    priorityRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      marginTop: SPACING.xs,
    },
    priorityTouch: {
      flex: 1,
      minHeight: COMPONENT_SIZE.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    priorityDot: {
      width: 22,
      height: 22,
      borderRadius: 11,
    },
    // Review Styles
    reviewRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: SPACING.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    reviewLabel: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    reviewValue: {
      flex: 1,
      textAlign: "right",
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    previewTitle: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.lg,
      marginTop: SPACING.md,
    },
    previewDesc: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.sm,
      marginTop: SPACING.xs,
    },
    termsCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: SPACING.sm,
      padding: SPACING.md,
      borderRadius: RADIUS.md,
      borderWidth: 1,
      marginTop: SPACING.md,
    },
    termsText: {
      flex: 1,
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    // Preview Styles
    preview: {
      borderWidth: 1,
      borderRadius: RADIUS.md,
      overflow: "hidden",
      height: 180,
      position: "relative",
    },
    previewImage: {
      width: "100%",
      height: "100%",
    },
    videoPreviewCard: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: SPACING.lg,
      gap: SPACING.xs,
    },
    videoPreviewIconWrap: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: SPACING.xs,
    },
    videoPreviewTitle: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    videoPreviewMeta: {
      fontFamily: TYPOGRAPHY.fontFamily.regular,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    removeMediaButton: {
      position: "absolute",
      top: SPACING.xs,
      left: SPACING.xs,
      width: COMPONENT_SIZE.touchTarget,
      height: COMPONENT_SIZE.touchTarget,
      borderRadius: RADIUS.full,
      alignItems: "center",
      justifyContent: "center",
    },
    uploadOverlay: {
      ...StyleSheet.absoluteFillObject,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: SPACING.lg,
    },
    uploadOverlayText: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.sm,
      color: "#FFFFFF",
      marginTop: SPACING.sm,
    },
    previewBadge: {
      position: "absolute",
      top: SPACING.sm,
      right: SPACING.sm,
      backgroundColor: withAlpha(colors.primary, 0.85),
      borderRadius: RADIUS.full,
      paddingHorizontal: SPACING.sm,
      paddingVertical: SPACING.xs,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    previewBadgeText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.xs,
    },
    // Footer Styles
    footer: {
      borderTopWidth: 1,
      padding: SPACING.md,
      borderColor: colors.border,
    },
    footerButtons: {
      flexDirection: "row",
      alignItems: "center",
    },
    footerSpacer: {
      flex: 1,
    },
    secondaryButton: {
      minHeight: COMPONENT_SIZE.touchTarget,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: SPACING.xs,
      paddingVertical: SPACING.sm,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.md,
      borderWidth: 1,
    },
    secondaryButtonText: {
      fontFamily: TYPOGRAPHY.fontFamily.medium,
      fontSize: TYPOGRAPHY.fontSize.sm,
    },
    primaryButtonCustom: {
      minHeight: COMPONENT_SIZE.touchTarget,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: SPACING.xs,
      paddingVertical: SPACING.md,
      paddingHorizontal: SPACING.xl,
      borderRadius: RADIUS.md,
    },
    primaryButtonText: {
      fontFamily: TYPOGRAPHY.fontFamily.bold,
      fontSize: TYPOGRAPHY.fontSize.base,
    },
  });
