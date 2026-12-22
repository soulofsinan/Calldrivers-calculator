# Operational backup and restore
The site is not itself a trusted server. Backup and restore use authenticated
Firebase Functions in asia-south1. Do not publish credentials or use a public
bucket. Require authorization before linking billing (Blaze).

1. In the approved Firebase/Google Cloud project configure a **dedicated,
   private** Cloud Storage bucket in asia-south1 (uniform bucket-level access,
   public access prevention enforced, Google-managed encryption or approved
   KMS). Grant the Functions runtime access to this bucket only (object
   creator/viewer and authorized cleanup), plus Firestore/Auth access required
   by the functions. No service-account key files in the repo.
2. Set deployment parameter CD_BACKUP_BUCKET to the private bucket name.
   Review Firebase/Google Cloud budget alerts (alerts don't cap spend).
   Daily scheduled backup reads operating records and stores files. Choose a
   retention period consistent with driver consent and operations; e.g. 30
   days, then configure a bucket lifecycle after owner approval. Retain a
   separate disaster recovery plan for Firebase Auth/admin roles if needed.
3. Deploy new Firestore rules and indexes, then Functions. Verify against a
   demo project first (including private Storage/IAM); never test a restore
   against real drivers. Use Settings > Backups as original admin, enter
   password, then Create backup. The verified manifest lists count and size.
4. For a restore, select a backup and type RESTORE MISSING DATA and reauthenticate.
   No existing record is overwritten. Reinstates only scoped operational records
   under the same project, preserves counter monotonicity, keeps conflicting
   driver identity details intact, and cancels old active trips rather than
   dispatching them again. Auth accounts, admins, push credentials, live GPS and
   availability are excluded. Data should be checked after a restore; this is
   missing-record recovery, not a historical rollback.
5. If interrupted, resume after the ten-minute maintenance lease expires. A
   partial restore is safe to resume; existing identical docs are preserved.
   Backups are limited to 25,000 records or 64 MiB to prevent function memory
   exhaustion. For larger operational databases use managed Firestore export.
   Backup copies can contain sensitive licence/identity data: keep restricted.

Functions source and local tests do not activate billing, storage, or messaging.
Official docs: https://firebase.google.com/docs/functions/get-started
https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
https://firebase.google.com/docs/firestore/manage-data/export-import

## Free Spark-plan manual mode
Use the local manual tool instead of deploying Functions or creating a Cloud
Storage bucket. This requires an existing Google account with IAM access to the
project, but does not require a billing upgrade. Firestore usage applies to the
free quotas. Never send credentials or passphrases to chat.
On an authorized computer install Google Cloud CLI and Node.js, then:
```
gcloud auth application-default login
cd functions
npm ci
node local-backup.js backup ~/Documents/CallDrivers-YYYY-MM-DD.cdbackup
node local-backup.js inspect ~/Documents/CallDrivers-YYYY-MM-DD.cdbackup
# Only after explicitly deciding to restore missing records:
node local-backup.js restore ~/Documents/CallDrivers-YYYY-MM-DD.cdbackup
```
The backup uses authenticated AES-256-GCM encryption with a passphrase-derived
key. Keep the passphrase and file separately; there is no recovery if it's lost.
Do not commit backup files, local credentials, downloaded data, or passphrases.
CLI operations use the existing Google IAM identity and are interactive; the
restore prompt requires exact confirmation. No Firebase billing services are
enabled by these files.

The free app's **Settings → Data management → Download encrypted backup** is the easiest manual
export. Enter your current admin password and a separate 12+ character backup
passphrase. The app pauses operational writes using a maximum four-minute
server-checked lease while reading the snapshot. Do this outside busy periods;
an interrupted backup lease expires automatically. The downloaded .cdbackup
uses the same authenticated encryption format as the local CLI. Use the CLI
for inspection and actual missing-record restoration. Do not upload this file
to public sharing services.

Driver account activity introduced in v3.3.7 is not included in the manual archive.
The activity log is retained by customer-only resets and removed by an original administrator full reset.
