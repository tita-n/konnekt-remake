#!/usr/bin/env node
/**
 * Generates a fresh VAPID key pair for Web Push.
 *
 * Run this yourself. Put VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY into the
 * staging/production environment as Sensitive secrets in GitHub and Vercel.
 * Never commit the output, and never put the private key in a NEXT_PUBLIC_
 * variable. Replacing the pair invalidates every existing subscription.
 */
import webpush from "web-push";

const keys = webpush.generateVAPIDKeys();
console.log("VAPID_PUBLIC_KEY=" + keys.publicKey);
console.log("VAPID_PRIVATE_KEY=" + keys.privateKey);
// The contact follows the deployment's own domain; never bake one in.
const host = (() => {
  try {
    return new URL(process.env.APP_URL || "").hostname.toLowerCase();
  } catch {
    return "localhost";
  }
})();
console.log(`VAPID_SUBJECT=mailto:no-reply@${host}`);
