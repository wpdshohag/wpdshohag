/** What only this app says: [Bangla, English]. Everything else comes from apps/web/lib/strings.ts. */
export const own = {
  "scan.ask": ["বারকোড স্ক্যান করতে ক্যামেরার অনুমতি দিন।", "Allow the camera to scan barcodes."],
  "scan.allow": ["অনুমতি দিন", "Allow"],
  "scan.settings": ["ফোনের সেটিংস খুলুন", "Open phone settings"],
  "scan.aim": ["বারকোডটা দাগের ভেতর ধরুন", "Hold the barcode inside the frame"],
  "scan.light": ["আলো", "Light"],
  "more.web": ["মাল কেনা, খরচ, ক্যাশ বই, রিপোর্ট ও কর্মচারী এখনো অ্যাপে আসেনি। ওগুলোর জন্য ওয়েবসাইট খুলুন।", "Purchases, expenses, the cash book, reports and staff are not in this app yet. Open the website for them."],
  "more.web.open": ["ওয়েবসাইট খুলুন", "Open the website"],
  "more.version": ["অ্যাপ ভার্সন", "App version"],
  "more.shop": ["দোকান", "Shop"],
  "update.ready": ["অ্যাপের নতুন ভার্সন এসেছে", "A new version of the app is ready"],
  "update.get": ["নামিয়ে নিন", "Download"],
  "theme.phone": ["ফোনের মতো", "Like the phone"],
  "receipt.share": ["রসিদ পাঠান", "Send receipt"],
  "date.none": ["তারিখ নেই", "No date"],
  "date.kept": ["এখনকার তারিখ", "Current date"],
  "home.sell": ["নতুন বিক্রি", "New sale"],
  "logout.ask": ["এই ফোন থেকে লগআউট করবেন?", "Log out of this phone?"],
  "print.failed": ["প্রিন্ট করা যায়নি।", "It could not be printed."],
  "open.failed": ["এই ফোনে এটা খোলার অ্যাপ নেই।", "This phone has no app to open it."],
  "bill.kept": ["আগের বিলটা রাখা আছে", "Your unfinished bill is still here"],
} as const satisfies Record<string, readonly [string, string]>;
export type OwnKey = keyof typeof own;
