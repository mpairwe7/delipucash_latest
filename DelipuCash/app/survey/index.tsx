import { Redirect } from 'expo-router';
import { useAuth } from '@/utils/auth/useAuth';

export default function SurveyIndexRoute() {
  const { isReady, isAuthenticated } = useAuth();
  if (!isReady) return null;
  return <Redirect href={isAuthenticated ? '/(tabs)/surveys-new' : '/(auth)/login'} />;
}
