import { Redirect } from 'expo-router';
import { useAuth } from '@/utils/auth/useAuth';

export default function VideoIndexRoute() {
  const { isReady, isAuthenticated } = useAuth();
  if (!isReady) return null;
  return <Redirect href={isAuthenticated ? '/(tabs)/videos-new' : '/(auth)/login'} />;
}
