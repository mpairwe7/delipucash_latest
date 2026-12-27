import { Redirect } from 'expo-router';
import { useAuth } from '@/utils/auth/useAuth';

export default function InviteIndexRoute() {
  const { isReady, isAuthenticated } = useAuth();
  if (!isReady) return null;
  return <Redirect href={isAuthenticated ? '/referrals' : '/(auth)/signup'} />;
}
