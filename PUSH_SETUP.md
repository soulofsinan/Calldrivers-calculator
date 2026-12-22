# Optional closed-app notifications

The code is inert until there is a public Web Push certificate and the server
functions are deployed. Local chat alerts continue without this infrastructure.

1. Check the Firebase project’s plan. Deploying Cloud Functions requires a
   Blaze project; this is not a reason to upgrade billing without approval.
   If a plan change is approved, set budget alerts and review usage first.
2. In Firebase Console → Project settings → Cloud Messaging → Web Push
   certificates, use the existing public VAPID key (or authorize creating
   one if none exists). Copy **only the public key** into `push-config.js`.
   Keep Firebase Cloud Messaging and its registration API enabled. Never
   copy a service account JSON, private VAPID key or old server key into this
   repository. Functions use the deployment's service identity.
3. Deploy the Firestore access rules and the Functions together before
   exposing the opt-in. Match the Functions region to your Firestore region.
   Give the runtime permission to read current Auth/Firestore roles and send
   FCM with its service identity.
4. Each device must opt in from each app's Settings. On iPhone or iPad use
   iOS/iPadOS 16.4+ and Add to Home Screen, then open the installed app and
   tap Enable. Browser/OS permission or battery settings can affect
   delivery. Nothing bypasses notification permission.
5. Validate with test accounts and two devices: driver and admin chat in
   both directions, admin sends a trip offer to its chosen driver, driver
   updates a trip and the originating admin is notified. Repeat with the app
   closed, revoked role, disabled account, and a shared device signed out.
   Notifications show generic events only. Open the app to see details
   after authorization. Foreground notifications continue using in-app
   alerts, to avoid duplicate banners.

The Web Push worker is scoped to `push-cd/`, separate from both navigation
workers, and holds only opaque per-role binding data in Cache Storage.
Device registrations expire after 30 days without an authorized app visit.
Logout removes the local binding first, then attempts to delete the owner's
Firestore registration. Switching users cannot deliver the previous user's
generic alerts after local binding is revoked.

References: [Firebase Web setup](https://firebase.google.com/docs/cloud-messaging/web/get-started),
[receiving FCM messages](https://firebase.google.com/docs/cloud-messaging/web/receive-messages),
[Firebase Functions get started](https://firebase.google.com/docs/functions/get-started),
[iPhone/iPad Home Screen Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
