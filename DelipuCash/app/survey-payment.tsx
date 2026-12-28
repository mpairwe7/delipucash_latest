/**
 * Survey Payment Screen — DEPRECATED
 *
 * This screen previously handled direct mobile money payments for survey subscriptions.
 * All subscription purchases are now handled through Google Play Billing via RevenueCat
 * (see /subscription screen). This file redirects to the new subscription screen.
 *
 * Google Play policy requires digital goods to be purchased through Google Play Billing.
 */

import React from 'react';
import { Redirect } from 'expo-router';

export default function SurveyPaymentRedirect() {
  return <Redirect href="/subscription" />;
}

