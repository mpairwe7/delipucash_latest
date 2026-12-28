# Google Play Billing Integration with RevenueCat

This document explains how to set up and configure Google Play Billing for DelipuCash using RevenueCat.

## Overview

The app uses **RevenueCat** to manage in-app purchases and subscriptions. RevenueCat abstracts the complexity of Google Play Billing (Android) and App Store (iOS) into a simple API.

### Why RevenueCat?

1. **Cross-platform** - Single API for iOS and Android
2. **Analytics** - Track revenue, conversions, and churn
3. **Webhooks** - Real-time subscription updates to your backend
4. **Receipt validation** - Server-side validation included
5. **Free tier** - Up to $2.5k/month revenue at no cost

### Payment Methods in Uganda

In Uganda, Google Play accepts eligible international Visa/Mastercard/Amex debit or credit cards and Google Play gift card balances. Direct MTN/Airtel carrier billing is not currently supported natively by Google Play in Uganda.

## Setup Steps

### 1. Create RevenueCat Account

1. Go to [https://app.revenuecat.com](https://app.revenuecat.com)
2. Create a free account
3. Create a new project for "DelipuCash"

### 2. Connect Google Play Console

1. In RevenueCat Dashboard → **Project Settings** → **Apps**
2. Click **"Add App"** → Select **Android**
3. Enter your app's **package name**: `com.yourname.delipucash`
4. Follow the guide to create a service account in Google Play Console
5. Upload the service account JSON to RevenueCat

### 3. Create Products in Google Play Console

Go to **Google Play Console** → **Your App** → **Monetize** → **Products** → **Subscriptions**

Create these subscription products:

| Product ID | Name | Price (Uganda) | Period |
|------------|------|----------------|--------|
| `survey_subscription_daily` | Daily Survey Access | UGX 300 | 1 day |
| `survey_subscription_weekly` | Weekly Survey Access | UGX 1,500 | 1 week |
| `survey_subscription_monthly` | Monthly Survey Access | UGX 5,000 | 1 month |
| `survey_subscription_quarterly` | Quarterly Survey Access | UGX 12,000 | 3 months |
| `survey_subscription_half_yearly` | Half Yearly Survey Access | UGX 22,000 | 6 months |
| `survey_subscription_yearly` | Yearly Survey Access | UGX 40,000 | 1 year |

**Optional:** Create one-time products:

| Product ID | Name | Price (Uganda) |
|------------|------|----------------|
| `survey_single_access` | Single Survey | UGX 500 |
| `survey_lifetime_access` | Lifetime Access | UGX 150,000 |

### 4. Configure RevenueCat Products

1. In RevenueCat Dashboard → **Products**
2. Click **"Import from Store"** to automatically import products
3. Create an **Offering** called "default" (or "survey_plans")
4. Add packages to the offering:
   - Daily package → `survey_subscription_daily`
   - Weekly package → `survey_subscription_weekly`
   - Monthly package → `survey_subscription_monthly`
   - Quarterly package → `survey_subscription_quarterly`
   - Half Yearly package → `survey_subscription_half_yearly`
   - Annual package → `survey_subscription_yearly`

### 5. Create Entitlements

1. In RevenueCat Dashboard → **Entitlements**
2. Create an entitlement called `survey_creator`
3. Attach all subscription products to this entitlement

### 6. Get API Keys

1. In RevenueCat Dashboard → **Project Settings** → **API Keys**
2. Copy the **Android SDK Key** (starts with `goog_`)
3. **Never commit this key to git!**

### 7. Configure the App

Add the API key to your environment:

```bash
# In .env file (create if not exists)
EXPO_PUBLIC_REVENUECAT_ANDROID_KEY=goog_your_api_key_here
```

Or update directly in [services/purchasesService.ts](../services/purchasesService.ts):

```typescript
const REVENUECAT_API_KEYS = {
  android: 'goog_your_actual_api_key',
  ios: 'appl_your_ios_api_key', // Add later for iOS
};
```

## File Structure

```
services/
├── purchasesService.ts     # RevenueCat SDK wrapper
├── purchasesHooks.ts       # React Query hooks for purchases
├── index.ts                # Exports all services

components/payment/
├── SubscriptionPackageCard.tsx  # RevenueCat package display

app/
├── _layout.tsx             # RevenueCat initialization
├── subscription.tsx        # New subscription screen (Play Billing)
├── survey-payment.tsx      # Old mobile money screen (kept for reference)
```

## Usage in Components

### Check Subscription Status

```tsx
import { useSurveyCreatorAccess } from '@/services/purchasesHooks';

function MyComponent() {
  const { canCreateSurvey, isLoading } = useSurveyCreatorAccess();
  
  if (!canCreateSurvey) {
    return <SubscriptionPrompt />;
  }
  
  return <SurveyCreator />;
}
```

### Display Subscription Options

```tsx
import { useOfferings, usePurchase } from '@/services/purchasesHooks';

function SubscriptionOptions() {
  const { data: offerings } = useOfferings();
  const { mutate: purchase } = usePurchase();
  
  const packages = offerings?.current?.availablePackages ?? [];
  
  return packages.map(pkg => (
    <Button 
      key={pkg.identifier}
      onPress={() => purchase(pkg)}
    >
      {pkg.product.priceString}
    </Button>
  ));
}
```

### Restore Purchases

```tsx
import { useRestorePurchases } from '@/services/purchasesHooks';

function RestoreButton() {
  const { mutate: restore, isPending } = useRestorePurchases();
  
  return (
    <Button onPress={restore} disabled={isPending}>
      Restore Purchases
    </Button>
  );
}
```

### Link User ID (After Login)

```tsx
import { purchasesService } from '@/services/purchasesService';

// After user logs in
async function onLogin(userId: string) {
  await purchasesService.login(userId);
}

// After user logs out
async function onLogout() {
  await purchasesService.logout();
}
```

## Testing

### Test on Android

1. Build a release APK: `eas build --platform android --profile preview`
2. Install on a real device (not emulator)
3. Use test email in Google Play Console → License Testing

### RevenueCat Sandbox

- Use the RevenueCat SDK in debug mode (enabled by default in DEV)
- All purchases in sandbox mode are free
- Subscriptions renew quickly for testing (5 min instead of 1 week)

## Backend Integration

The Express backend exposes unified Google Play Billing, RevenueCat, and revenue collection endpoints mounted at `/api/billing`:

| Endpoint | Auth | Purpose |
|----------|------|---------|
| `GET /api/billing/status` | Bearer JWT | Returns per-feature Survey/Video status, `manageUrl`, provider config status, and latest 10 receipts |
| `POST /api/billing/sync` | Bearer JWT | Authoritatively syncs entitlements via RevenueCat REST API and/or Play Developer API v3 |
| `POST /api/billing/google-play/verify` | Bearer JWT | Verifies Play `purchaseToken` via `subscriptionsv2.get` / `products.get`, auto-acknowledges, prevents cross-user hijacking |
| `POST /api/billing/webhooks/revenuecat` | Bearer token or HMAC (`X-RevenueCat-Webhook-Signature`) | Handles `INITIAL_PURCHASE`, `RENEWAL`, `NON_RENEWING_PURCHASE`, `CANCELLATION`, `BILLING_ISSUE`, `EXPIRATION`, `REFUND`, `TRANSFER`, `TEST` |
| `POST /api/billing/webhooks/google-play` | Google Pub/Sub OIDC JWT | Handles Play RTDN `subscriptionNotification`, `oneTimeProductNotification`, `voidedPurchaseNotification`, `testNotification` |
| `GET /api/billing/admin/revenue` | Bearer JWT (`ADMIN` only) | Gross/net UGX collections (15% estimated store fee on store rows), active subscribers, channel/feature breakdowns |

### RevenueCat Dashboard Setup

1. RevenueCat Dashboard → **Project Settings** → **Webhooks**
2. Set URL: `https://delipucash-latest.vercel.app/api/billing/webhooks/revenuecat`
3. Set Authorization header matching `REVENUECAT_WEBHOOK_AUTH_TOKEN` (and/or configure HMAC secret `REVENUECAT_WEBHOOK_SECRET`).
4. Set `REVENUECAT_SECRET_API_KEY` on the server so `POST /api/billing/sync` fetches authoritative subscriber state from `GET /v1/subscribers/{app_user_id}`.

### Google Play Console RTDN (Pub/Sub Push) Setup

1. Create a Google Cloud Pub/Sub topic and grant `google-play-developer-notifications@system.gserviceaccount.com` the **Pub/Sub Publisher** role.
2. Link the topic in Google Play Console → **Monetization setup** → **Real-time developer notifications**.
3. Create an authenticated push subscription targeting `https://delipucash-latest.vercel.app/api/billing/webhooks/google-play` using a service account OIDC token.
4. Set server env vars:
   - `GOOGLE_PLAY_PACKAGE_NAME=com.arolainc.DelipuCash`
   - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (service account with Android Publisher access)
   - `GOOGLE_PLAY_PUBSUB_AUDIENCE` (exact push endpoint audience)
   - `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL` (expected push sender email)

## Play Store Compliance Flag (`EXPO_PUBLIC_ENABLE_DIRECT_MOMO`)

Direct MTN/Airtel Mobile Money subscription checkout is gated by `isDirectMoMoEnabled()` (`utils/billingConfig.ts`):
- `production` (AAB for Play Store): `EXPO_PUBLIC_ENABLE_DIRECT_MOMO=false` — Google Play Billing only (credit/debit cards and eligible Google Play payment methods).
- `development`, `preview`, `production-apk` (sideloaded APKs) and web: `EXPO_PUBLIC_ENABLE_DIRECT_MOMO=true`.

## Screens

- `/subscription` (`app/subscription.tsx`) — unified Survey & Video Premium hub, billing-issue recovery, restore purchases, Google Play subscription management deep link, recent receipts.
- `/admin-revenue` (`app/admin-revenue.tsx`) — strict `ADMIN`-only revenue collections dashboard.

## Migration Notes

### Old System (Direct Mobile Money)

The old payment system used:
- [app/survey-payment.tsx](../app/survey-payment.tsx) - UI for MTN/Airtel selection
- [services/surveyPaymentApi.ts](../services/surveyPaymentApi.ts) - Direct mobile money API
- [services/surveyPaymentHooks.ts](../services/surveyPaymentHooks.ts) - React Query hooks

**This violates Google Play policy for digital goods.**

### New System (Google Play Billing)

The new system uses:
- [app/subscription.tsx](../app/subscription.tsx) - Google Play Billing UI
- [services/purchasesService.ts](../services/purchasesService.ts) - RevenueCat SDK
- [services/purchasesHooks.ts](../services/purchasesHooks.ts) - React Query hooks

**Compliant with Google Play policies.**

### What to Do

1. Keep both screens during transition
2. Use `subscription.tsx` for production Play Store release
3. Optionally keep `survey-payment.tsx` for:
   - Web version (no Play Store requirement)
   - Sideloaded APKs (direct distribution)

## Support

- [RevenueCat Documentation](https://docs.revenuecat.com/)
- [Google Play Billing Guide](https://developer.android.com/google/play/billing)
- [RevenueCat Discord](https://discord.gg/revenuecat)
