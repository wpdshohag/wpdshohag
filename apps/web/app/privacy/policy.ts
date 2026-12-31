/** The 14 days are AccountEraser::DAYS on the server. Change this text whenever the product starts to collect or send something else. */
type Policy = { title: string; date: string; lead: string; sections: { id: string; title: string; body?: string[]; list?: [string, string][] }[] };

const bn: Policy = {
  title: "প্রাইভেসি পলিসি",
  date: "কার্যকর: ৩১ ডিসেম্বর ২০২৬",
  lead: "Khatapati (khatapati.floeb.com ওয়েবসাইট আর Android অ্যাপ) দোকানের বিক্রি, বাকি, স্টক আর লাভের হিসাব রাখে। কী তথ্য নেওয়া হয়, কেন, আর আপনি কীভাবে তা মুছতে পারেন, এখানে লেখা আছে। আমরা কারও তথ্য বিক্রি করি না, আর অ্যাপে কোনো বিজ্ঞাপন নেই।",
  sections: [
    { id: "collect", title: "যে তথ্য রাখা হয়", list: [
      ["আপনার অ্যাকাউন্ট", "নাম, মোবাইল নম্বর আর পাসওয়ার্ড। পাসওয়ার্ড এমনভাবে রাখা হয় যে আমরাও পড়তে পারি না।"],
      ["Google দিয়ে ঢুকলে", "শুধু আপনি এই পথ বেছে নিলে: Google অ্যাকাউন্টের ইমেইল ও পরিচয় নম্বর, আর শুরুতে নামটা, যা আপনি বদলাতে পারেন। আপনার Gmail, কন্টাক্ট বা অন্য কিছু আমরা দেখতে পাই না।"],
      ["দোকান", "নাম, ধরন, ঠিকানা, ফোন, আর দিলে ভ্যাট নম্বর ও লোগো।"],
      ["দোকানের হিসাব", "পণ্য, স্টক, বিক্রি, কেনা, খরচ, জমা, বাকি আর কর্মচারীর হাজিরা ও বেতন, যা আপনি বা আপনার কর্মচারী লেখেন।"],
      ["ক্রেতা ও মহাজন", "নাম, ফোন, ঠিকানা, নোট আর লেনদেন, যতটুকু আপনি লেখেন।"],
      ["প্ল্যান কেনা", "ওয়েবসাইটে প্ল্যান কিনলে টাকার অঙ্ক, পাঠানোর নম্বর ও Transaction ID। কার্ডের নম্বর আমরা দেখি না, রাখিও না।"],
      ["নিরাপত্তার তথ্য", "লগইনের সময়, IP ঠিকানা আর ফোনের মডেল বা ব্রাউজারের নাম।"],
    ] },
    { id: "phone", title: "ফোনের অনুমতি", list: [
      ["ক্যামেরা", "শুধু বারকোড পড়তে। ছবি তোলা, রাখা বা পাঠানো হয় না। অনুমতি না দিলেও নাম লিখে বিক্রি চলে।"],
      ["ইন্টারনেট ছাড়া বিক্রি", "পণ্য, ক্রেতা আর না পাঠানো বিক্রি ফোনের ভেতরে অ্যাপের নিজের জায়গায় থাকে। লগআউট করলে মুছে যায়।"],
      ["যা নেওয়া হয় না", "লোকেশন, কন্টাক্ট, SMS, মাইক্রোফোন আর ফোনের ছবি বা ফাইল। দোকানের লোগো দিলে শুধু আপনার বেছে দেওয়া ওই একটা ছবিই আমাদের কাছে আসে।"],
    ] },
    { id: "use", title: "কেন লাগে", body: ["হিসাব রাখা ও দেখানো, লগইন নিরাপদ রাখা, আপনি চাইলে ক্রেতাকে তাগাদা পাঠানো আর আপনার প্রশ্নের উত্তর দেওয়া। আর কোনো কাজে নয়।"] },
    { id: "share", title: "কার কাছে যায়", body: ["এক দোকানের হিসাব অন্য দোকান দেখতে পায় না। কর্মচারী দেখেন ততটুকু, মালিক যতটুকু অনুমতি দেন। কাজ চালাতে এই প্রতিষ্ঠানগুলোর কাছে দরকারি অংশটুকু যায়:"], list: [
      ["সার্ভার", "সব তথ্য থাকে আমাদের ভাড়া করা হোস্টিংয়ে, যা বাংলাদেশের বাইরে হতে পারে।"],
      ["SMS কোম্পানি", "লগইনের কোড বা তাগাদা পাঠাতে ফোন নম্বর আর বার্তা।"],
      ["পেমেন্ট গেটওয়ে", "ওয়েবসাইটে অনলাইনে প্ল্যান কিনলে সেই পেমেন্টের তথ্য।"],
      ["AI সেবা", "শুধু ওয়েবসাইটে, মালিক নিজে চালু করলে: লেখা প্রশ্ন আর উত্তরের জন্য দরকারি হিসাব।"],
      ["Google", "অ্যাপের বারকোড স্ক্যানার Google-এর ML Kit দিয়ে চলে। ছবি ফোনের ভেতরেই পড়া হয়, কোথাও যায় না। তবে ML Kit নিজের মান দেখতে কিছু কারিগরি তথ্য Google-কে পাঠায়: ফোনের মডেল ও Android ভার্সন, অ্যাপের ভার্সন, এই ইনস্টলের একটা নম্বর, স্ক্যানের গতি আর ভুলের কোড।"],
      ["Google দিয়ে লগইন", "লগইন ও নতুন অ্যাকাউন্টের পাতায় Google-এর বাটন থাকলে সেটা Google থেকেই আসে, তাই Google আপনার IP ঠিকানা ও ব্রাউজারের তথ্য পায়। বাটন চাপলে Google জানে আপনি Khatapati-তে ঢুকছেন। দোকানের কোনো হিসাব Google-এর কাছে যায় না।"],
      ["আইন", "আইনত বাধ্য হলে সরকারি কর্তৃপক্ষ।"],
    ] },
    { id: "safe", title: "নিরাপত্তা", body: ["ফোন থেকে সার্ভার পর্যন্ত সব তথ্য এনক্রিপ্ট হয়ে (HTTPS) যায়। প্রতিটি দোকানের তথ্য ডেটাবেসেও আলাদা করে আটকানো।"] },
    { id: "delete", title: "তথ্য কত দিন থাকে, কীভাবে মোছে", body: [
      "অ্যাকাউন্ট যত দিন আছে, তথ্য তত দিন থাকে। অ্যাপের আরও > অ্যাকাউন্ট মুছুন থেকে, অথবা নিচের পাতা থেকে মোছার অনুরোধ করা যায়। ১৪ দিনের মধ্যে আবার লগইন করলে অনুরোধ বাতিল হয়।",
      "১৪ দিন পর আপনার নাম, নম্বর, পাসওয়ার্ড, Google-এর ইমেইল ও পরিচয় নম্বর আর আপনার মালিকানার দোকানের সব হিসাব চিরতরে মুছে যায়। আপনার যাচাই না হওয়া কোনো পেমেন্ট থাকলে সেটা মেটার পর মোছা হয়।",
      "থেকে যায় শুধু এটুকু: আপনি আমাদের যে প্ল্যানের টাকা দিয়েছেন তার বিল, নাম ও নম্বর ছাড়া, কারণ সেটা আমাদের নিজের হিসাব। আর অন্যের দোকানে কাজ করে থাকলে সেই দোকানের লেনদেন, আপনার অ্যাকাউন্টের নাম ও নম্বর ছাড়া। দোকান নিজে কর্মচারীর তালিকায় বা কাগজে যা লিখেছে, সেটা সেই দোকানের। হোস্টিংয়ের ব্যাকআপ কপিতে মোছা তথ্য আরও কিছুদিন থাকতে পারে।",
    ] },
    { id: "customers", title: "আপনি যদি কোনো দোকানের ক্রেতা হন", body: ["আপনার নাম আর বাকির হিসাব লিখেছে সেই দোকান। দেখতে, ঠিক করতে বা মুছতে আগে দোকানদারকে বলুন। তাতে কাজ না হলে আমাদের জানান।"] },
    { id: "children", title: "শিশু", body: ["Khatapati ব্যবসার কাজের জন্য, ১৮ বছরের কম বয়সীদের জন্য নয়।"] },
    { id: "changes", title: "পলিসি বদলালে", body: ["নতুন লেখা আর তার তারিখ এই পাতাতেই থাকবে। বড় বদল হলে অ্যাপ বা ওয়েবসাইটেও জানানো হবে।"] },
    { id: "contact", title: "যোগাযোগ", body: ["প্রশ্ন বা অনুরোধ থাকলে লিখুন। লগইন করা থাকলে ওয়েবসাইটের সাহায্য পাতা থেকেও লেখা যায়।"] },
  ],
};

const en: Policy = {
  title: "Privacy policy",
  date: "In force from 31 December 2026",
  lead: "Khatapati (the website khatapati.floeb.com and the Android app) keeps a shop's sales, credit, stock and profit. This page says what we collect, why, and how you can have it erased. We do not sell anyone's data, and there is no advertising.",
  sections: [
    { id: "collect", title: "What we keep", list: [
      ["Your account", "name, mobile number and password. The password is stored in a form that we cannot read either."],
      ["If you sign in with Google", "only if you choose to: the email and ID number of your Google account, and at the start your name, which you can change. We cannot see your Gmail, contacts or anything else."],
      ["The shop", "name, type, address, phone and, if you give them, the VAT number and the logo."],
      ["The shop's accounts", "products, stock, sales, purchases, expenses, payments, credit, and staff attendance and wages, as you or your staff write them."],
      ["Customers and suppliers", "name, phone, address, notes and transactions, as far as you write them."],
      ["Buying a plan", "if you buy a plan on the website: the amount, the number you paid from and the transaction ID. We never see or keep card numbers."],
      ["Security records", "time of sign-in, IP address, and the phone model or browser name."],
    ] },
    { id: "phone", title: "Permissions on your phone", list: [
      ["Camera", "only to read barcodes. No picture is taken, kept or sent. Without the permission you can still sell by typing a name."],
      ["Selling without internet", "products, customers and unsent sales are kept in the app's own private storage. Logging out removes them."],
      ["What we do not take", "location, contacts, SMS, microphone, or the photos and files on your phone. If you add a shop logo, we receive only the one picture you choose."],
    ] },
    { id: "use", title: "Why we need it", body: ["To keep and show your accounts, to keep sign-in safe, to send your customers a reminder when you ask for it, and to answer your questions. For nothing else."] },
    { id: "share", title: "Who receives it", body: ["No shop can see the accounts of another. Staff see what the owner allows. To run the service, these companies receive the part they need:"], list: [
      ["Servers", "all data is on hosting that we rent, which may be outside Bangladesh."],
      ["SMS company", "the phone number and the message, to send a sign-in code or a reminder."],
      ["Payment gateway", "details of the payment, if you buy a plan online on the website."],
      ["AI service", "only on the website, and only if the owner turns it on: the written question and the figures needed to answer it."],
      ["Google", "the barcode scanner in the app is Google's ML Kit. The picture is read on the phone and goes nowhere. To watch its own quality, ML Kit sends Google technical data: phone model and Android version, app version, a number for this installation, scanning speed and error codes."],
      ["Sign in with Google", "where the login and sign-up pages show Google's button, it comes from Google itself, so Google receives your IP address and browser details. If you use it, Google knows that you sign in to Khatapati. None of the shop's accounts go to Google."],
      ["The law", "public authorities, when the law obliges us."],
    ] },
    { id: "safe", title: "Security", body: ["All data travels encrypted (HTTPS) between your phone and the server. The database itself also keeps each shop's records apart."] },
    { id: "delete", title: "How long we keep it, and how to erase it", body: [
      "We keep your data for as long as you have an account. To erase it, choose More > Delete account in the app, or use the page below. Logging in again within 14 days cancels the request.",
      "After 14 days your name, number, password and Google email and ID, and all accounts of the shops you own, are erased for good. If a payment of yours has not been checked yet, this happens once it is settled.",
      "Only this stays: bills for plans you paid us for, without your name or number, because they belong to our own accounts; and, if you worked in someone else's shop, that shop's transactions without the name and number of your account. What a shop itself wrote in its staff list or papers belongs to that shop. Erased data may remain for a while in backup copies of the hosting.",
    ] },
    { id: "customers", title: "If you are a customer of a shop", body: ["Your name and credit were written by that shop. To see, correct or erase them, ask the shopkeeper first. If that does not help, tell us."] },
    { id: "children", title: "Children", body: ["Khatapati is a tool for business and is not meant for anyone under 18."] },
    { id: "changes", title: "If this policy changes", body: ["The new text and its date will stand on this page. We announce larger changes in the app or on the website too."] },
    { id: "contact", title: "Contact", body: ["Write to us with any question or request. If you are signed in, you can also use the Help page of the website."] },
  ],
};

export const policy = { bn, en };
