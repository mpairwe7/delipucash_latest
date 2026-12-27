/**
 * UploadModal Component
 * Full-featured video upload modal with R2 cloud storage integration.
 *
 * Features:
 * - Video file picker with client + server validation
 * - Optional thumbnail/cover image picker
 * - Real upload progress via XHR (no fake intervals)
 * - Animated progress bar with percentage
 * - Premium tier file-size gating with upgrade prompt
 * - Uploads directly to Cloudflare R2 via presigned URL (bypasses Vercel body limit)
 */

import React, { memo, useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Image,
} from 'react-native';
import {
  X,
  Film,
  Image as ImageIcon,
  AlertTriangle,
  Crown,
  CheckCircle,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { StatusBar } from 'expo-status-bar';
import { router, Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStatusBar } from '@/hooks/useStatusBar';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  withAlpha,
  ICON_SIZE,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import {
  MAX_UPLOAD_SIZE_FREE,
  MAX_UPLOAD_SIZE_PREMIUM,
  MAX_RECORDING_DURATION,
  MAX_RECORDING_DURATION_PREMIUM,
  MAX_LIVESTREAM_DURATION,
  MAX_LIVESTREAM_DURATION_PREMIUM,
  formatFileSize,
} from '@/utils/video-utils';
import { useVideoPremiumAccess } from '@/services/purchasesHooks';
import { useVideoStore, selectCurrentUpload } from '@/store/VideoStore';
import { useToast } from '@/components/ui/Toast';
import { useAuthStore } from '@/utils/auth/store';
import {
  useUploadVideoToR2,
  useUploadMediaToR2,
  useValidateR2Upload,
} from '@/services/r2UploadHooks';

/**
 * Selected file info
 */
interface SelectedFileInfo {
  uri: string;
  name: string;
  size: number;
  type: string;
}

/**
 * Selected thumbnail info
 */
interface SelectedThumbnail {
  uri: string;
  name: string;
  type: string;
}

const NON_RETRYABLE_UPLOAD_ERROR_PATTERNS = [
  'validation',
  'authentication',
  'auth_required',
  'missing_user_id',
  'user_not_found',
  'user_mismatch',
  'file too large',
  'invalid file type',
  'invalid file',
  'user id is required',
  'user not found',
  'authenticated user does not match requested user',
  'unauthorized',
  'forbidden',
  'token expired',
  'not signed in',
  'failed to get upload url',
  'file not found in storage',
];

function isNonRetryableUploadError(message: string): boolean {
  const normalized = message.toLowerCase();
  return NON_RETRYABLE_UPLOAD_ERROR_PATTERNS.some(pattern => normalized.includes(pattern));
}

/**
 * Props for the UploadModal component
 */
export interface UploadModalProps {
  /** Whether the modal is visible */
  visible: boolean;
  /** Close handler */
  onClose: () => void;
  /** Called after a successful upload with the created video ID */
  onUploadComplete?: (videoId: string) => void;
  /** Maximum title length */
  maxTitleLength?: number;
  /** Maximum description length */
  maxDescriptionLength?: number;
  /** Callback when user needs to upgrade for larger files */
  onUpgradeRequired?: () => void;
  /** Test ID for testing */
  testID?: string;
}

function UploadModalComponent({
  visible,
  onClose,
  onUploadComplete,
  maxTitleLength = 100,
  maxDescriptionLength = 500,
  onUpgradeRequired,
  testID,
}: UploadModalProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const { style: statusBarStyle } = useStatusBar();
  const insets = useSafeAreaInsets();
  const { hasVideoPremium, maxUploadSize } = useVideoPremiumAccess();

  // Auth
  const userId = useAuthStore(s => s.auth?.user?.id);

  // Video store actions — use getState() for actions to avoid subscription-driven re-renders
  const storeCurrentUpload = useVideoStore(selectCurrentUpload);
  const startUpload = useVideoStore(s => s.startUpload);
  const cancelUpload = useVideoStore(s => s.cancelUpload);
  const completeUpload = useVideoStore(s => s.completeUpload);
  const failUpload = useVideoStore(s => s.failUpload);
  const setPremiumStatus = useVideoStore(s => s.setPremiumStatus);
  const { showToast } = useToast();

  // R2 upload hooks — real progress via XHR
  const {
    mutateAsync: uploadVideoOnly,
    progress: videoProgress,
    isUploading: isUploadingVideo,
    isProcessing: isProcessingVideo,
  } = useUploadVideoToR2();

  const {
    mutateAsync: uploadMedia,
    progress: mediaProgress,
    isUploading: isUploadingMedia,
    isProcessing: isProcessingMedia,
  } = useUploadMediaToR2();

  const validateR2Mutation = useValidateR2Upload();

  // Derived state
  const isUploading = isUploadingVideo || isUploadingMedia;
  const isProcessing = isProcessingVideo || isProcessingMedia;
  const uploadProgress = isUploadingMedia ? mediaProgress : videoProgress;

  // Upload phase for UI feedback
  const [uploadPhase, setUploadPhase] = useState<'idle' | 'uploading' | 'processing'>('idle');

  // Derive upload phase from hook states
  useEffect(() => {
    if (isProcessing) {
      setUploadPhase('processing');
    } else if (isUploading) {
      setUploadPhase('uploading');
    } else {
      setUploadPhase(prev => (prev === 'idle' ? prev : 'idle'));
    }
  }, [isUploading, isProcessing]);

  // Sync premium status with store
  useEffect(() => {
    setPremiumStatus({
      hasVideoPremium,
      maxUploadSize,
      maxRecordingDuration: hasVideoPremium ? MAX_RECORDING_DURATION_PREMIUM : MAX_RECORDING_DURATION,
      maxLivestreamDuration: hasVideoPremium ? MAX_LIVESTREAM_DURATION_PREMIUM : MAX_LIVESTREAM_DURATION,
    });
  }, [hasVideoPremium, maxUploadSize, setPremiumStatus]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState<SelectedFileInfo | null>(null);
  const [selectedThumbnail, setSelectedThumbnail] = useState<SelectedThumbnail | null>(null);
  const [autoThumbnail, setAutoThumbnail] = useState<SelectedThumbnail | null>(null);
  const [isGeneratingThumbnail, setIsGeneratingThumbnail] = useState(false);
  const [thumbnailGenFailed, setThumbnailGenFailed] = useState(false);
  const [fileSizeError, setFileSizeError] = useState<string | null>(null);

  // Auto-generate thumbnail when video is selected (if user hasn't picked one manually)
  useEffect(() => {
    if (!selectedFile) {
      setAutoThumbnail(null);
      setThumbnailGenFailed(false);
      return;
    }
    let cancelled = false;
    setIsGeneratingThumbnail(true);
    setThumbnailGenFailed(false);

    (async () => {
      try {
        const { uri } = await VideoThumbnails.getThumbnailAsync(selectedFile.uri, {
          time: 1000,
          quality: 0.8,
        });
        if (!cancelled) {
          setAutoThumbnail({
            uri,
            name: `thumb_${selectedFile.name.replace(/\.\w+$/, '.jpg')}`,
            type: 'image/jpeg',
          });
        }
      } catch {
        // Thumbnail generation failed — upload still works; surface a hint in
        // the picker so the user can add a cover manually (covers drive taps).
        if (!cancelled) {
          setAutoThumbnail(null);
          setThumbnailGenFailed(true);
        }
      } finally {
        if (!cancelled) setIsGeneratingThumbnail(false);
      }
    })();

    return () => { cancelled = true; };
  }, [selectedFile]);

  // Effective thumbnail: manual pick takes priority over auto-generated
  const effectiveThumbnail = selectedThumbnail || autoThumbnail;

  // Controls the in-flight upload XHR so cancel/close actually aborts the network
  // request instead of only mutating store state (which left the upload running
  // and able to finalize server-side after the user "cancelled").
  const abortControllerRef = useRef<AbortController | null>(null);

  // Synchronous double-tap guard: uploadPhase state updates async, so two
  // rapid taps could both pass validation and spawn concurrent uploads.
  const uploadInFlightRef = useRef(false);

  // Abort any in-flight upload if the modal unmounts (and drop the reference
  // so the controller doesn't outlive the component).
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const resetForm = useCallback(() => {
    // Abort the in-flight XHR before clearing local/store state so the request
    // stops consuming bandwidth and cannot finalize after cancellation.
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    abortControllerRef.current = null;
    setTitle('');
    setDescription('');
    setSelectedFile(null);
    setSelectedThumbnail(null);
    setAutoThumbnail(null);
    setIsGeneratingThumbnail(false);
    setThumbnailGenFailed(false);
    setFileSizeError(null);
    if (storeCurrentUpload) {
      cancelUpload(storeCurrentUpload.fileId);
    }
  }, [cancelUpload, storeCurrentUpload]);

  // ── Video file picker ──────────────────────────────────────────────────────
  const handleSelectFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['video/*'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const file = result.assets[0];
      const fileSize = file.size || 0;
      const fileName = file.name || 'video.mp4';
      const mimeType = file.mimeType || 'video/mp4';

      // Client-side size check (instant feedback)
      if (fileSize > maxUploadSize) {
        setFileSizeError(
          hasVideoPremium
            ? `File size (${formatFileSize(fileSize)}) exceeds maximum of ${formatFileSize(MAX_UPLOAD_SIZE_PREMIUM)}`
            : `File size (${formatFileSize(fileSize)}) exceeds free limit of ${formatFileSize(MAX_UPLOAD_SIZE_FREE)}. Upgrade to Video Premium for up to ${formatFileSize(MAX_UPLOAD_SIZE_PREMIUM)}.`
        );
        setSelectedFile(null);
        return;
      }

      // Server-side validation (tier + type + size) when auth context is available.
      if (userId) {
        try {
          const validation = await validateR2Mutation.mutateAsync({
            userId,
            fileSize,
            mimeType,
            fileName,
            type: 'video',
          });

          if (!validation.success || !validation.data?.valid) {
            setFileSizeError(validation.data?.message || validation.error || 'File validation failed');
            setSelectedFile(null);
            return;
          }
        } catch {
          // Offline fallback — client validation already passed
          if (__DEV__) console.warn('Server validation unavailable, using client-side only');
        }
      }

      setFileSizeError(null);
      setSelectedFile({ uri: file.uri, name: fileName, size: fileSize, type: mimeType });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Error', 'Failed to select video file. Please try again.');
    }
  }, [maxUploadSize, hasVideoPremium, validateR2Mutation, userId]);

  // ── Thumbnail picker ───────────────────────────────────────────────────────
  const handleSelectThumbnail = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.8,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      setSelectedThumbnail({
        uri: asset.uri,
        name: asset.fileName || asset.uri.split('/').pop() || 'thumbnail.jpg',
        type: asset.mimeType || 'image/jpeg',
      });
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      Alert.alert('Error', 'Failed to select thumbnail. Please try again.');
    }
  }, []);

  const handleRemoveThumbnail = useCallback(() => {
    setSelectedThumbnail(null);
  }, []);

  // Navigate to subscription screen for upgrade
  const handleUpgrade = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onUpgradeRequired?.();
    router.push('/(tabs)/videos-new' as Href);
  }, [onUpgradeRequired]);

  const handleClose = useCallback(() => {
    if (isUploading || isProcessing) {
      Alert.alert(
        uploadPhase === 'processing' ? 'Processing Video' : 'Upload in Progress',
        uploadPhase === 'processing'
          ? 'Your video is being processed on the server. Closing now may result in a lost upload.'
          : 'An upload is currently in progress. Are you sure you want to cancel?',
        [
          { text: 'Continue', style: 'cancel' },
          {
            text: 'Cancel Upload',
            style: 'destructive',
            onPress: () => {
              setUploadPhase('idle');
              resetForm();
              onClose();
            },
          },
        ]
      );
      return;
    }

    if (title || description || selectedFile) {
      Alert.alert(
        'Discard Changes?',
        'You have unsaved changes. Are you sure you want to close?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => { resetForm(); onClose(); },
          },
        ]
      );
    } else {
      onClose();
    }
  }, [title, description, selectedFile, isUploading, isProcessing, uploadPhase, resetForm, onClose]);

  // ── Upload handler — presigned URL flow (bypasses Vercel body limit) ────────
  const handleUpload = useCallback(async () => {
    if (uploadInFlightRef.current) return;
    if (!title.trim()) {
      Alert.alert('Validation Error', 'Please enter a title for your video');
      return;
    }
    if (!selectedFile) {
      Alert.alert('Validation Error', 'Please select a video to upload');
      return;
    }
    if (!userId) {
      Alert.alert('Authentication Required', 'You must be signed in to upload videos');
      return;
    }

    uploadInFlightRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setUploadPhase('uploading');

    // Track in VideoStore
    const upload = startUpload({
      name: selectedFile.name,
      size: selectedFile.size,
      uri: selectedFile.uri,
    });
    if (!upload?.fileId) {
      uploadInFlightRef.current = false;
      const uploadError = useVideoStore.getState().lastError || 'Unable to start upload';
      Alert.alert('Upload Error', uploadError);
      return;
    }
    const fileId = upload.fileId;

    // Fresh abort controller for this attempt — abort() is called from resetForm
    // (cancel/close) and on unmount.
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      useVideoStore.getState().updateUploadProgress(fileId, {
        status: 'uploading',
        error: undefined,
      });

      // Single call — hook internally does: presign → R2 upload → finalize
      // Thumbnail is included when available; hook uploads it via presigned URL first
      const result = effectiveThumbnail
        ? await uploadMedia({
            videoUri: selectedFile.uri,
            userId,
            title: title.trim(),
            description: description.trim(),
            fileName: selectedFile.name,
            mimeType: selectedFile.type,
            thumbnailUri: effectiveThumbnail.uri,
            thumbnailFileName: effectiveThumbnail.name,
            thumbnailMimeType: effectiveThumbnail.type,
            signal: abortController.signal,
          })
        : await uploadVideoOnly({
            videoUri: selectedFile.uri,
            userId,
            title: title.trim(),
            description: description.trim(),
            fileName: selectedFile.name,
            mimeType: selectedFile.type,
            signal: abortController.signal,
          });

      // Success — sync store, reset form, notify parent
      abortControllerRef.current = null;
      if (fileId) completeUpload(fileId, result.data?.videoUrl || '');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const videoId = result.data?.id || '';
      setUploadPhase('idle');
      setTitle('');
      setDescription('');
      setSelectedFile(null);
      setSelectedThumbnail(null);
      setFileSizeError(null);
      onUploadComplete?.(videoId);
      onClose();
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Upload failed');

      // User-initiated cancel (resetForm/unmount aborted the XHR) — clean up
      // quietly without an "Upload Failed" alert.
      const wasCancelled = abortController.signal.aborted || /cancel/i.test(error.message);
      abortControllerRef.current = null;
      if (wasCancelled) {
        setUploadPhase('idle');
        if (fileId) failUpload(fileId, 'Cancelled by user');
        return;
      }

      // Finalize-only failure: the file is already in R2 — queue just the
      // finalize call (idempotent server-side) instead of asking the user to
      // re-upload the whole video, and let them move on.
      const finalizePayload = (error as Error & { finalizePayload?: Record<string, unknown> })
        .finalizePayload;
      if (finalizePayload && userId && selectedFile) {
        useVideoStore.getState().enqueuePendingUpload({
          videoUri: selectedFile.uri,
          thumbnailUri: effectiveThumbnail?.uri,
          title: title.trim(),
          description: description.trim(),
          duration: Number(finalizePayload.duration) || 0,
          userId,
          finalizePayload,
        });
        if (fileId) completeUpload(fileId, String(finalizePayload.videoUrl || ''));
        setUploadPhase('idle');
        setTitle('');
        setDescription('');
        setSelectedFile(null);
        setSelectedThumbnail(null);
        setFileSizeError(null);
        showToast({
          message: 'Video uploaded — publishing will finish automatically.',
          type: 'info',
        });
        onClose();
        return;
      }

      setUploadPhase('idle');
      if (fileId) failUpload(fileId, error.message);

      let userMessage = error.message;
      let actions: { text: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' }[] = [
        { text: 'OK', style: 'cancel' }
      ];

      const msg = error.message.toLowerCase();
      if (msg.includes('network') || msg.includes('timeout') || msg.includes('timed out')) {
        userMessage = 'Upload failed due to network issues. Please check your connection and try again.';
        actions = [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: handleUpload },
        ];
      } else if (msg.includes('direct upload') || msg.includes('storage failed')) {
        userMessage = 'Upload to cloud storage failed. Please check your connection and try again.';
        actions = [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: handleUpload },
        ];
      } else if (msg.includes('server error') || msg.includes('finalize')) {
        userMessage = 'Server is temporarily unavailable. Please try again in a moment.';
        actions = [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: handleUpload },
        ];
      }

      Alert.alert('Upload Failed', userMessage, actions);
    } finally {
      uploadInFlightRef.current = false;
    }
  }, [
    title, description, selectedFile, effectiveThumbnail, userId,
    uploadVideoOnly, uploadMedia, startUpload, completeUpload, failUpload,
    onUploadComplete, onClose, showToast,
  ]);

  const isValid = title.trim().length > 0 && selectedFile !== null && !fileSizeError;

  // ── Sync R2 hook progress → VideoStore ─────────────────────────────────────
  // Use refs to avoid subscription-driven re-render loops
  const fileIdRef = useRef(storeCurrentUpload?.fileId);
  const lastSyncedProgressRef = useRef(-1);

  useEffect(() => {
    fileIdRef.current = storeCurrentUpload?.fileId;
  }, [storeCurrentUpload?.fileId]);

  // Sync progress to store via getState() — never subscribes, never re-triggers renders
  useEffect(() => {
    const fid = fileIdRef.current;
    if (!fid) return;

    // Upload bytes already sent; server is processing.
    if (isProcessing) {
      useVideoStore.getState().updateUploadProgress(fid, {
        progress: 100,
        status: 'processing',
      });
      return;
    }

    if (!isUploading) return;

    // Guard: skip if value hasn't changed (prevents infinite loop)
    if (uploadProgress === lastSyncedProgressRef.current) return;

    // Only sync if progress increased by at least 1% or hit terminal values.
    // This throttles ONLY the app-wide VideoStore mirror (mini-player etc.);
    // the modal's visible bar renders uploadProgress from the hook, which
    // updates on every XHR progress event — no perceived jumpiness.
    const diff = uploadProgress - lastSyncedProgressRef.current;
    if (diff >= 1 || uploadProgress === 100 || uploadProgress === 0) {
      lastSyncedProgressRef.current = uploadProgress;
      const currentUpload = useVideoStore.getState().currentUpload;
      const fileSize =
        currentUpload && currentUpload.fileId === fid
          ? currentUpload.fileSize
          : 0;
      const clampedProgress = Math.min(Math.max(uploadProgress, 0), 100);
      const uploadedBytes = Math.round((clampedProgress / 100) * fileSize);

      useVideoStore.getState().updateUploadProgress(fid, {
        progress: clampedProgress,
        uploadedBytes,
        status: clampedProgress >= 100 ? 'processing' : 'uploading',
      });
    }
  }, [uploadProgress, isUploading, isProcessing]);

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? 'none' : 'slide'}
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
      testID={testID}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior="padding"
      >
        <StatusBar style={statusBarStyle} animated />
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border, paddingTop: insets.top + SPACING.base }]}>
          <TouchableOpacity
            onPress={handleClose}
            style={styles.closeButton}
            accessibilityLabel="Close upload modal"
            accessibilityRole="button"
          >
            <X size={ICON_SIZE.lg} color={colors.text} strokeWidth={2} />
          </TouchableOpacity>

          <Text style={[styles.headerTitle, { color: colors.text }]}>
            Upload Video
          </Text>

          <TouchableOpacity
            onPress={handleUpload}
            disabled={!isValid || isUploading || isProcessing}
            style={[
              styles.uploadButton,
              {
                backgroundColor:
                  uploadPhase === 'processing' ? colors.warning :
                  isValid && !isUploading ? colors.primary : colors.border,
                opacity: isUploading || isProcessing ? 0.7 : 1,
              },
            ]}
            accessibilityLabel="Upload video"
            accessibilityRole="button"
            accessibilityState={{ disabled: !isValid || isUploading }}
          >
            <Text
              style={[
                styles.uploadButtonText,
                {
                  color: uploadPhase === 'idle'
                    ? (isValid ? colors.primaryText : colors.textMuted)
                    : colors.primaryText,
                },
              ]}
            >
              {uploadPhase === 'processing' ? 'Processing...' :
               isUploading && uploadProgress === 0 ? 'Preparing…' :
               isUploading ? `${uploadProgress}%` :
               'Upload'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Upload progress bar — stays visible during processing & retry */}
        {(isUploading || isProcessing) && (
          <View style={styles.progressBarContainer}>
            <View
              style={[
                styles.progressBar,
                {
                  backgroundColor:
                    uploadPhase === 'processing' ? colors.warning : colors.primary,
                  width: uploadPhase === 'processing' ? '100%' : `${uploadProgress}%`,
                },
              ]}
            />
          </View>
        )}

        {/* Upload phase status text */}
        {uploadPhase === 'processing' && (
          <View style={[styles.phaseStatusContainer, { backgroundColor: withAlpha(colors.warning, 0.1) }]}>
            <Text style={[styles.phaseStatusText, { color: colors.warning }]}>
              Video uploaded. Finalizing on server...
            </Text>
          </View>
        )}
        {/* Presign step runs before any bytes move — without this the modal
            sat on "0%" and read as frozen on slow networks */}
        {uploadPhase === 'uploading' && uploadProgress === 0 && (
          <View style={[styles.phaseStatusContainer, { backgroundColor: withAlpha(colors.primary, 0.1) }]}>
            <Text style={[styles.phaseStatusText, { color: colors.primary }]}>
              Preparing upload…
            </Text>
          </View>
        )}

        {/* Content */}
        <ScrollView
          style={styles.content}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Video selector */}
          <TouchableOpacity
            style={[
              styles.videoSelector,
              {
                borderColor: selectedFile
                  ? colors.success
                  : fileSizeError
                    ? colors.error
                    : colors.border,
                backgroundColor: selectedFile
                  ? withAlpha(colors.success, 0.1)
                  : fileSizeError
                    ? withAlpha(colors.error, 0.1)
                    : withAlpha(colors.card, 0.5),
              },
            ]}
            onPress={handleSelectFile}
            disabled={isUploading}
            accessibilityLabel="Select video to upload"
            accessibilityRole="button"
          >
            {selectedFile ? (
              <>
                <View style={[styles.selectorIcon, { backgroundColor: withAlpha(colors.success, 0.2) }]}>
                  <CheckCircle size={32} color={colors.success} strokeWidth={1.5} />
                </View>
                <Text style={[styles.selectorTitle, { color: colors.text }]} numberOfLines={1}>
                  {selectedFile.name}
                </Text>
                <Text style={[styles.selectorSubtitle, { color: colors.success }]}>
                  {formatFileSize(selectedFile.size)} {!isUploading && '• Tap to change'}
                </Text>
              </>
            ) : (
              <>
                <View style={[styles.selectorIcon, { backgroundColor: withAlpha(colors.primary, 0.1) }]}>
                  <Film size={32} color={colors.primary} strokeWidth={1.5} />
                </View>
                <Text style={[styles.selectorTitle, { color: colors.text }]}>
                  Tap to select video
                </Text>
                <Text style={[styles.selectorSubtitle, { color: colors.textMuted }]}>
                  MP4, MOV, WebM • Max {formatFileSize(maxUploadSize)}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {/* Thumbnail selector */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.text }]}>
              Cover Image
            </Text>
            <TouchableOpacity
              style={[
                styles.thumbnailSelector,
                {
                  borderColor: effectiveThumbnail ? colors.success : colors.border,
                  backgroundColor: effectiveThumbnail
                    ? withAlpha(colors.success, 0.05)
                    : withAlpha(colors.card, 0.5),
                },
              ]}
              onPress={handleSelectThumbnail}
              disabled={isUploading}
              accessibilityLabel="Select cover image"
              accessibilityRole="button"
            >
              {effectiveThumbnail ? (
                <View style={styles.thumbnailPreviewRow}>
                  <Image
                    source={{ uri: effectiveThumbnail.uri }}
                    style={styles.thumbnailPreview}
                  />
                  <View style={styles.thumbnailInfo}>
                    <Text style={[styles.thumbnailName, { color: colors.text }]} numberOfLines={1}>
                      {selectedThumbnail ? selectedThumbnail.name : 'Auto-generated'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
                      {!selectedThumbnail && (
                        <Text style={[styles.thumbnailAutoLabel, { color: colors.success }]}>
                          From video
                        </Text>
                      )}
                      <TouchableOpacity onPress={selectedThumbnail ? handleRemoveThumbnail : handleSelectThumbnail} disabled={isUploading}>
                        <Text style={[styles.thumbnailRemove, { color: selectedThumbnail ? colors.error : colors.primary }]}>
                          {selectedThumbnail ? 'Remove' : 'Change'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ) : isGeneratingThumbnail ? (
                <View style={styles.thumbnailPlaceholder}>
                  <Text style={[styles.thumbnailPlaceholderText, { color: colors.textMuted }]}>
                    Generating cover from video...
                  </Text>
                </View>
              ) : (
                <View style={styles.thumbnailPlaceholder}>
                  <ImageIcon size={20} color={thumbnailGenFailed ? colors.warning : colors.textMuted} strokeWidth={1.5} />
                  <Text style={[styles.thumbnailPlaceholderText, { color: thumbnailGenFailed ? colors.warning : colors.textMuted }]}>
                    {thumbnailGenFailed
                      ? "Couldn't generate a cover from the video — tap to add one"
                      : 'Add cover image (optional)'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          {/* File Size Error & Upgrade Prompt */}
          {fileSizeError && (
            <View style={[styles.errorContainer, { backgroundColor: withAlpha(colors.error, 0.1) }]}>
              <View style={styles.errorHeader}>
                <AlertTriangle size={20} color={colors.error} strokeWidth={2} />
                <Text style={[styles.errorTitle, { color: colors.error }]}>
                  File Too Large
                </Text>
              </View>
              <Text style={[styles.errorText, { color: colors.textMuted }]}>
                {fileSizeError}
              </Text>
              {!hasVideoPremium && (
                <TouchableOpacity
                  style={[styles.upgradeButton, { backgroundColor: colors.warning }]}
                  onPress={handleUpgrade}
                  accessibilityLabel="Upgrade to Video Premium"
                  accessibilityRole="button"
                >
                  <Crown size={18} color={colors.primaryText} strokeWidth={2} />
                  <Text style={[styles.upgradeButtonText, { color: colors.primaryText }]}>
                    Upgrade to Video Premium
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Free User Limit Notice */}
          {!hasVideoPremium && !fileSizeError && (
            <View style={[styles.limitNotice, { backgroundColor: withAlpha(colors.info, 0.1) }]}>
              <Text style={[styles.limitNoticeText, { color: colors.info }]}>
                Free users can upload videos up to {formatFileSize(MAX_UPLOAD_SIZE_FREE)}.
                {' '}
                <Text
                  style={{ textDecorationLine: 'underline' }}
                  onPress={handleUpgrade}
                >
                  Upgrade for larger uploads
                </Text>
              </Text>
            </View>
          )}

          {/* Title input */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.text }]}>
              Title <Text style={{ color: colors.error }}>*</Text>
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Add a title that describes your video"
              placeholderTextColor={colors.textMuted}
              maxLength={maxTitleLength}
              editable={!isUploading}
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              accessibilityLabel="Video title"
            />
            <Text style={[styles.charCount, { color: colors.textMuted }]}>
              {title.length}/{maxTitleLength}
            </Text>
          </View>

          {/* Description input */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.text }]}>
              Description
            </Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Tell viewers about your video"
              placeholderTextColor={colors.textMuted}
              maxLength={maxDescriptionLength}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              editable={!isUploading}
              style={[
                styles.textAreaInput,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              accessibilityLabel="Video description"
            />
            <Text style={[styles.charCount, { color: colors.textMuted }]}>
              {description.length}/{maxDescriptionLength}
            </Text>
          </View>

          {/* Tips section */}
          <View style={[styles.tipsSection, { backgroundColor: withAlpha(colors.info, 0.1) }]}>
            <Text style={[styles.tipsTitle, { color: colors.info }]}>
              Tips for better videos
            </Text>
            <Text style={[styles.tipText, { color: colors.textMuted }]}>
              {'\u2022'} Use clear, descriptive titles{'\n'}
              {'\u2022'} Add a cover image for higher engagement{'\n'}
              {'\u2022'} Keep videos under 10 minutes for best reach{'\n'}
              {'\u2022'} Use good lighting and clear audio
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.base,
    borderBottomWidth: 1,
  },
  closeButton: {
    padding: SPACING.sm,
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
  },
  uploadButton: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    minWidth: 72,
    alignItems: 'center',
  },
  uploadButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  progressBarContainer: {
    height: 3,
    backgroundColor: 'transparent',
  },
  progressBar: {
    height: 3,
    borderRadius: 1.5,
  },
  phaseStatusContainer: {
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.xs,
    alignItems: 'center',
  },
  phaseStatusText: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontWeight: '500' as const,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: SPACING.base,
    gap: SPACING.lg,
  },
  videoSelector: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING['2xl'],
    borderRadius: RADIUS.lg,
    borderWidth: 2,
    borderStyle: 'dashed',
    gap: SPACING.md,
  },
  selectorIcon: {
    padding: SPACING.lg,
    borderRadius: RADIUS.full,
  },
  selectorTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  selectorSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  thumbnailSelector: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  thumbnailPlaceholder: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  thumbnailPlaceholderText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  thumbnailPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.sm,
    gap: SPACING.md,
  },
  thumbnailPreview: {
    width: 80,
    height: 45,
    borderRadius: RADIUS.sm,
  },
  thumbnailInfo: {
    flex: 1,
    gap: SPACING.xs,
  },
  thumbnailName: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  thumbnailRemove: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  thumbnailAutoLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  inputGroup: {
    gap: SPACING.sm,
  },
  inputLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  textInput: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  textAreaInput: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    minHeight: 100,
  },
  charCount: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'right',
  },
  tipsSection: {
    padding: SPACING.lg,
    borderRadius: RADIUS.md,
    gap: SPACING.sm,
  },
  tipsTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  tipText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: TYPOGRAPHY.fontSize.sm * TYPOGRAPHY.lineHeight.relaxed,
  },
  errorContainer: {
    padding: SPACING.lg,
    borderRadius: RADIUS.md,
    gap: SPACING.sm,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  errorTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: TYPOGRAPHY.fontSize.sm * TYPOGRAPHY.lineHeight.relaxed,
  },
  upgradeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    marginTop: SPACING.sm,
    gap: SPACING.sm,
  },
  upgradeButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  limitNotice: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
  },
  limitNoticeText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
  },
});

export const UploadModal = memo(UploadModalComponent);
