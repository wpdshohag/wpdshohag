import type { Language } from "@/lib/i18n";

/** Words of the front page. They are kept apart from lib/strings so that shop screens do not carry them. */
const bn = {
  nav: { day: "একটা দিন", shops: "কোন দোকানে", price: "দাম", questions: "প্রশ্ন", login: "লগইন", start: "ফ্রি শুরু করুন", open: "আমার দোকান খুলুন", menu: "পাতার অংশ" },
  hero: {
    lines: [["আপনি বিক্রি করুন।"], ["বাকি", " হিসাব Khatapati-র।"]],
    lead: "একটা বিক্রি লিখলেই ক্যাশ, বাকি খাতা, স্টক আর লাভ নিজে থেকে মিলে যায়। ইন্টারনেট চলে গেলেও বিক্রি থামে না।",
    photo: "মুদি দোকানে বসে একজন দোকানদার ল্যাপটপে Khatapati-তে আজকের হিসাব দেখছেন, বাইরে সন্ধ্যা নেমেছে",
    try: "নিজে বিক্রি করে দেখুন",
    figures: [["আজ বিক্রি", "3844"], ["বাকি পাওনা", "6587"], ["আজ হাতে লাভ", "436"]] as [string, string][],
  },
  till: {
    title: "বিক্রি", hint: "পণ্যে চাপ দিন", left: "{stock} আছে", empty: "বিলে কিছু নেই। ওপরের পণ্যে চাপ দিন।", total: "মোট", less: "{name} কমান", add: "{name} যোগ করুন",
    cash: "নগদে বিক্রি", credit: "রহিমার বাকিতে লিখুন",
    book: "আজকের খাতা", sample: "নমুনা দোকান", col: ["সময়", "কী হলো", "টাকা"], sold: "নগদ বিক্রি", owed: "রহিমা নিলেন, বাকি", opening: "সকাল থেকে বিক্রি",
    cashBox: "ক্যাশ বাক্স", due: "রহিমার বাকি", profit: "আজকের লাভ", now: "এইমাত্র",
    after: "একবার চাপ, চার জায়গার হিসাব ঠিক।", before: "বিক্রি করুন, এই পাতা নিজে লেখা হবে।",
    products: { rice: "চাল", egg: "ডিম", oil: "তেল", dal: "ডাল", sugar: "চিনি", bread: "পাউরুটি" }, units: { kg: "কেজি", pc: "পিস" },
  },
  day: {
    title: "দোকানের একটা দিন", lead: "শাটার তোলা থেকে রাতে ক্যাশ গোনা পর্যন্ত। নিচের হিসাবটা একই দিনের, প্রতিটি টাকা মিলিয়ে দেখতে পারেন।",
    cash: "ক্যাশ বাক্সে", sales: "আজ বিক্রি",
    scenes: [
      { time: "৮:১৫", part: "সকাল", title: "মহাজনের গাড়ি এল", body: "৫০ কেজি চাল তুললেন, কিছু টাকা দিলেন, কিছু রইল। স্টক বাড়ল, মহাজনের খাতায় দেনা উঠল, আর পুরোনো ও নতুন দামের চাল মিলিয়ে গড় কেনা দাম বসে গেল। লাভের হিসাব এই দাম ধরেই হয়।" },
      { time: "১১:৩০", part: "বেলা", title: "দোকানে ভিড়, নেট নেই", body: "ফোনের ক্যামেরায় বারকোড ধরুন বা নাম লিখুন, বিক্রি চলবে। নেট না থাকলে বিক্রি ফোনেই জমা থাকে। নেট ফিরলে একবারই খাতায় ওঠে, দুইবার নয়।" },
      { time: "৩:০০", part: "দুপুর", title: "করিম সাহেব বাকি নিলেন", body: "আগের বাকি, আজকের বাকি, আজকের জমা: জের নিজে নামে। কবে দেবেন বলেছেন, সেটাও লেখা থাকে। সেদিন মনে করিয়ে দেবে, আর তাগাদার লেখা WhatsApp-এ তৈরি পাবেন।" },
      { time: "৭:৩০", part: "সন্ধ্যা", title: "একটু ফাঁক, একটা প্রশ্ন", body: "হিসাব খুঁজতে পাতা ওল্টাতে হয় না। প্রশ্নে চাপ দিন, উত্তর আসে আপনার নিজের খাতা থেকে।" },
      { time: "১০:০০", part: "রাত", title: "শাটার নামল, হিসাব মিলল", body: "বিক্রি মানেই লাভ নয়। মালের কেনা দাম আর খরচ বাদ দিয়ে যা থাকে, সেটাই লাভ। ক্যাশ গুনে লিখুন, কম-বেশি থাকলে সঙ্গে সঙ্গে দেখবেন।" },
    ],
    purchase: { title: "মাল কেনা", from: "মেসার্স হক ট্রেডার্স", item: "মিনিকেট চাল, ৫০ কেজি, দর ৳৭২", paid: "নগদ দিলেন", due: "মহাজনের পাওনা", average: "গড় কেনা দাম", old: "আগে ছিল ৩০ কেজি, দর ৳৬৮", now: "এখন ৮০ কেজি" },
    offline: { net: "ইন্টারনেট", on: "আছে", off: "নেই", sell: "একটা বিক্রি করুন", waiting: "ফোনে জমা আছে", saved: "খাতায় উঠেছে", sale: "বিক্রি {n}", hint: "নেট এখন বন্ধ। কয়েকটা বিক্রি করুন, তারপর চালু করে দেখুন।", done: "নেট ফিরতেই সব উঠে গেছে।", status: "{n}টি অপেক্ষায়", clear: "সব খাতায় উঠেছে" },
    ledger: { title: "করিম সাহেবের খাতা", rows: ["আগের বাকি", "আজ মাল নিলেন", "আজ জমা দিলেন"], col: ["লেনদেন", "টাকা", "জের"], promise: "দেওয়ার কথা ৩১ ডিসেম্বর", message: "প্রিয় করিম সাহেব, ভাই ভাই স্টোরে আপনার বাকি আছে ৳১,২০০। সুবিধামতো পরিশোধ করলে উপকার হবে। ধন্যবাদ।", tag: "তাগাদার লেখা" },
    ask: { label: "যা জানতে চান", items: [
      { q: "আজ কত লাভ হলো?", rows: [["বিক্রি", "8450"], ["মালের কেনা দাম", "-7180"], ["খরচ", "-200"], ["লাভ", "1070"]] },
      { q: "কার কাছে সবচেয়ে বেশি বাকি?", rows: [["হোটেল মায়ের দোয়া", "3450"], ["মাস্টার বাড়ি (আলম)", "2207"], ["করিম সাহেব", "1200"]] },
      { q: "কোন মহাজন কত পাবেন?", rows: [["মেসার্স হক ট্রেডার্স", "1600"], ["ঢাকা অয়েল মিল", "950"]] },
    ] },
    close: { sales: "বিক্রি", cost: "মালের কেনা দাম", expense: "খরচ (ভ্যান ভাড়া, চা-নাশতা)", profit: "আজ হাতে লাভ", expected: "খাতা বলছে ক্যাশে থাকবে", counted: "গুনে পেলেন", match: "মিলে গেছে" },
  },
  real: { title: "ভেতরটা দেখতে এমন", body: "রাতের জন্য গাঢ় রং, দিনের জন্য উজ্জ্বল। একই দোকান ফোনে, ট্যাবে আর কম্পিউটারে।", caption: "Khatapati-র আসল পর্দা, নমুনা দোকানের হিসাবসহ", app: "Android অ্যাপ নামান", appNote: "Android ৮ বা তার পরের ফোনে চলে। অ্যাপ ছাড়াও ব্রাউজারে সবই পাবেন।", desktop: "কম্পিউটারে আজকের হিসাবের পাতা", phone: "ফোনে বিক্রির পাতা" },
  shops: {
    title: "যেমন দোকান, তেমন খাতা", lead: "ওষুধের মেয়াদ, কাপড়ের সাইজ, মোবাইলের IMEI। যার যেটা লাগে, সেটাই সামনে থাকে।", pick: "আপনার দোকানটা কেমন?",
    rows: [
      ["মুদি ও জেনারেল", "মেয়াদ আগে যার শেষ, সেটা আগে বিক্রি হয়", "কেজি, গ্রাম, লিটারে খোলা মাল", "নাম না লিখে শুধু টাকার অঙ্কে বিক্রি"],
      ["ওষুধের দোকান", "প্রতিটি ব্যাচের আলাদা মেয়াদ", "যে ব্যাচের মেয়াদ আগে শেষ, সেটা আগে বিক্রি হয়", "মেয়াদ ফুরানোর আগেই খবর"],
      ["কাপড় ও জুতা", "প্রতিটি সাইজ আর রঙের আলাদা স্টক", "নিজের দোকানের নামে বারকোড লেবেল", "একটা রসিদের একটা জিনিসও ফেরত নেওয়া যায়"],
      ["কসমেটিকস", "শেড আর সাইজ আলাদা", "মেয়াদ শেষ হওয়ার আগেই খবর", "স্টক কমলে তালিকায় ওঠে"],
      ["মোবাইল ও ইলেকট্রনিকস", "প্রতিটি সেটের IMEI", "ওয়ারেন্টি কবে শেষ, নম্বর দিলেই জানা যায়", "কিস্তিতে বিক্রি, কিস্তির তারিখসহ"],
      ["পাইকারি", "কোটেশন থেকে এক চাপে বিক্রি", "ডেলিভারি চালান আর কুরিয়ারের টাকার হিসাব", "ভ্যাটের মূসক ৬.৩ ফরম"],
    ],
  },
  index: {
    title: "সূচিপত্র", lead: "খাতার ভেতরে আর যা যা আছে",
    groups: [
      ["বিক্রি", ["ক্যামেরায় বারকোড স্ক্যান", "নগদের সঙ্গে bKash, Nagad বা ব্যাংক", "আংশিক টাকা, আংশিক বাকি", "রসিদ প্রিন্ট বা WhatsApp-এ", "ফেরত আর বাতিল, দুটোরই দাগ থাকে"]],
      ["বাকি", ["ক্রেতার আলাদা খাতা", "সর্বোচ্চ কত বাকি, সীমা বেঁধে দিন", "দেওয়ার তারিখ আর তাগাদা", "পুরোনো বাকি তুলে শুরু"]],
      ["মাল", ["Excel থেকে পণ্য এনে শুরু", "স্টক কমার খবর", "গুনে মিলিয়ে নেওয়া", "মহাজনকে মাল ফেরত", "এক শাখা থেকে আরেক শাখায়"]],
      ["টাকা", ["ক্যাশ বই আর দিনশেষে গোনা", "দোকানের খরচ", "মহাজনের দেনা-পাওনা", "দিন ও মাসের লাভ-ক্ষতি"]],
      ["লোকজন", ["কর্মচারীর আলাদা লগইন", "কে কী দেখবে, আপনি ঠিক করেন", "হাজিরা, বেতন, অগ্রিম", "বিক্রির ওপর কমিশন"]],
      ["কাগজপত্র", ["নিজের ডেটা নামিয়ে নেওয়া", "মূসক ৬.৩, ৬.৭ আর ৬.২.১", "কোটেশন ও চালান", "বারকোড লেবেল"]],
    ] as [string, string[]][],
  },
  promise: {
    title: "হিসাব নিয়ে চারটা কথা",
    rows: [
      ["কিছু মুছে যায় না।", "ভুল বিক্রি বাতিল করলে উল্টো হিসাব লেখা হয়, পুরোনো দাগ থেকে যায়।"],
      ["আপনার খাতা আপনার।", "এক দোকানের হিসাব আরেক দোকান দেখতে পায় না। যেদিন ইচ্ছা, সব নামিয়ে নিন।"],
      ["কর্মচারী ততটাই দেখেন, যতটা আপনি দেন।", "ক্যাশিয়ার বিক্রি করবেন, লাভ দেখবেন না।"],
      ["প্ল্যান শেষ হলেও দোকান বন্ধ হয় না।", "বিক্রি, বাকি খাতা আর পুরোনো হিসাব চালু থাকে।"],
    ],
  },
  price: {
    title: "দাম", lead: "নতুন দোকান প্রথম {days} দিন বড় প্ল্যান ফ্রি চালায়। তারপর ফ্রি-তে থাকুন বা একটা বেছে নিন।", month: "মাসে", free: "ফ্রি", products: "পণ্য", staff: "লোক", branches: "শাখা", sms: "মাসে SMS", questions: "AI প্রশ্ন", unlimited: "যত খুশি",
    reminders: "বাকির তারিখে নিজে থেকে SMS", every: "বিক্রি, বাকি খাতা, স্টক, লাভ-ক্ষতি আর অফলাইন বিক্রি সব প্ল্যানেই আছে।", failed: "এই মুহূর্তে দামের তালিকা আনা গেল না।", retry: "আবার আনুন", loading: "দাম আনা হচ্ছে",
  },
  faq: {
    title: "যা সবাই জানতে চান",
    items: [
      ["ইন্টারনেট না থাকলে কী হবে?", "যে ফোনে একবার লগইন করে দোকান খুলেছেন, সেখানে নেট ছাড়াই বিক্রি চলবে। নেট এলে বিক্রিগুলো নিজে থেকে খাতায় ওঠে। স্টক নিয়ে গরমিল হলে বিক্রি হারায় না, আপনাকে দেখানো হয়।"],
      ["আলাদা মেশিন কিনতে হবে?", "না। Android ফোন হলেই চলে, বারকোড ফোনের ক্যামেরায় পড়া যায়। কম্পিউটার, স্ক্যানার বা রসিদ প্রিন্টার থাকলে সেগুলোও ব্যবহার করতে পারবেন।"],
      ["পুরোনো খাতার বাকি তুলব কীভাবে?", "ক্রেতার নাম আর এখন কত বাকি লিখলেই হয়। তালিকা Excel-এ থাকলে কপি করে একবারে বসিয়ে দিন।"],
      ["কর্মচারী কি লাভ দেখতে পাবে?", "ক্যাশিয়ার পাবে না। কে বিক্রি করবে, কে দাম বদলাবে, কে রিপোর্ট দেখবে, প্রত্যেকের জন্য আলাদা করে ঠিক করা যায়।"],
      ["টাকা না দিলে হিসাব আটকে যাবে?", "না। প্ল্যান শেষ হলে শুধু ফ্রি সীমার বেশি নতুন পণ্য বা কর্মচারী যোগ করা যায় না। আগের সবকিছু চালু থাকে।"],
      ["আমার হিসাব কি নিয়ে যেতে পারব?", "যেকোনো দিন। পণ্য, ক্রেতা, বিক্রি, খরচ আলাদা ফাইলে নামে, Excel-এ খোলে।"],
    ],
  },
  end: { title: "কাল সকালে শাটার তুলুন নতুন খাতা নিয়ে।", body: "পণ্যের নাম আর দাম লিখলেই প্রথম বিক্রি করা যায়।", phone: "কথা বলতে চাইলে", privacy: "প্রাইভেসি পলিসি", made: "বাংলাদেশের দোকানের জন্য বানানো" },
  other: "English", otherShort: "EN",
};

const en: typeof bn = {
  nav: { day: "One day", shops: "Shop types", price: "Price", questions: "Questions", login: "Log in", start: "Start free", open: "Open my shop", menu: "Page sections" },
  hero: {
    lines: [["You do the selling."], ["Baki", " and books are on us."]],
    lead: "Write one sale, and the cash box, Baki khata, stock and profit agree by themselves. Selling goes on when the internet does not.",
    photo: "A shopkeeper in a grocery shop looks at today's accounts in Khatapati on a laptop as evening falls",
    try: "Try a sale yourself",
    figures: [["Sold today", "3844"], ["Baki to collect", "6587"], ["Profit today", "436"]],
  },
  till: {
    title: "Sell", hint: "Tap a product", left: "{stock} left", empty: "The bill is empty. Tap a product above.", total: "Total", less: "One less {name}", add: "Add {name}",
    cash: "Sell for cash", credit: "Put it on Rahima's Baki",
    book: "Today's khata", sample: "Example shop", col: ["Time", "What happened", "Taka"], sold: "Cash sale", owed: "Rahima, on credit", opening: "Sales since morning",
    cashBox: "Cash box", due: "Rahima owes", profit: "Profit today", now: "Just now",
    after: "One tap, four records settled.", before: "Make a sale and this page writes itself.",
    products: { rice: "Rice", egg: "Egg", oil: "Oil", dal: "Lentils", sugar: "Sugar", bread: "Bread" }, units: { kg: "kg", pc: "pc" },
  },
  day: {
    title: "One day in the shop", lead: "From raising the shutter to counting the cash. The figures below belong to one day, and every taka adds up.",
    cash: "In the cash box", sales: "Sold today",
    scenes: [
      { time: "8:15", part: "Morning", title: "The supplier's van arrives", body: "You take 50 kg of rice, pay part of it and owe the rest. Stock goes up, the debt is in the supplier's khata, and old and new rice settle on one average cost. Profit is worked out from that cost." },
      { time: "11:30", part: "Late morning", title: "A full shop and no internet", body: "Point the phone's camera at a barcode or type a name, and keep selling. Without internet, sales wait on the phone. When it returns they enter the khata once, never twice." },
      { time: "3:00", part: "Afternoon", title: "Mr Karim buys on credit", body: "Old due, today's credit, today's payment: the balance works itself out. The day he promised to pay is written down too. You are reminded that day, with the WhatsApp message ready." },
      { time: "7:30", part: "Evening", title: "A quiet minute, a question", body: "No turning pages to find a figure. Tap a question, and the answer comes from your own khata." },
      { time: "10:00", part: "Night", title: "Shutter down, books balanced", body: "Sales are not profit. Profit is what remains after the cost of the goods and the day's expenses. Count the cash, write it in, and any difference shows at once." },
    ],
    purchase: { title: "Purchase", from: "Haque Traders", item: "Miniket rice, 50 kg at ৳72", paid: "Paid in cash", due: "Owed to the supplier", average: "Average cost", old: "Before: 30 kg at ৳68", now: "Now 80 kg" },
    offline: { net: "Internet", on: "on", off: "off", sell: "Make a sale", waiting: "Kept on the phone", saved: "In the khata", sale: "Sale {n}", hint: "The internet is off. Make a few sales, then switch it on.", done: "It came back, and every sale went in.", status: "{n} waiting", clear: "All in the khata" },
    ledger: { title: "Mr Karim's khata", rows: ["Earlier due", "Bought today", "Paid today"], col: ["Entry", "Taka", "Balance"], promise: "Promised on 31 December", message: "Dear Mr Karim, your balance at Bhai Bhai Store is ৳1,200. Please pay at your convenience. Thank you.", tag: "Reminder" },
    ask: { label: "Ask your khata", items: [
      { q: "How much did I earn today?", rows: [["Sales", "8450"], ["Cost of goods", "-7180"], ["Expenses", "-200"], ["Profit", "1070"]] },
      { q: "Who owes me the most?", rows: [["Hotel Mayer Doa", "3450"], ["Master Bari (Alam)", "2207"], ["Mr Karim", "1200"]] },
      { q: "What do I owe suppliers?", rows: [["Haque Traders", "1600"], ["Dhaka Oil Mill", "950"]] },
    ] },
    close: { sales: "Sales", cost: "Cost of goods", expense: "Expenses (van fare, tea)", profit: "Net profit today", expected: "The khata expects", counted: "You counted", match: "It matches" },
  },
  real: { title: "This is what it looks like", body: "Dark for the night, bright for the day. The same shop on a phone, a tablet and a computer.", caption: "Real Khatapati screens with an example shop's records", app: "Get the Android app", appNote: "For Android 8 and later. Everything works in the browser too.", desktop: "Today's figures on a computer", phone: "The till on a phone" },
  shops: {
    title: "Every shop keeps its own kind of khata", pick: "What kind of shop is yours?", lead: "Expiry for medicine, sizes for clothing, IMEI for phones. You see what your trade needs.",
    rows: [
      ["Grocery and general", "Goods that expire first are sold first", "Loose goods by kilo, gram and litre", "Sell by amount alone, without naming the product"],
      ["Pharmacy", "An expiry date for every batch", "The batch that expires first is sold first", "Notice before medicine expires"],
      ["Clothing and shoes", "Separate stock for every size and colour", "Barcode labels with your shop's name", "Take back a single item from a receipt"],
      ["Cosmetics", "Shades and sizes kept apart", "Notice before goods expire", "Low stock goes on a list"],
      ["Mobile and electronics", "The IMEI of every set", "Type the number to see when the warranty ends", "Instalments with their dates"],
      ["Wholesale", "Turn a quotation into a sale in one tap", "Delivery challans and money held by couriers", "Mushak 6.3 VAT invoices"],
    ],
  },
  index: {
    title: "Contents", lead: "What else is in the khata",
    groups: [
      ["Selling", ["Scan barcodes with the camera", "Cash together with bKash, Nagad or bank", "Part paid, part on credit", "Receipt on paper or WhatsApp", "Returns and cancellations leave a trace"]],
      ["Baki", ["A khata for each customer", "Set the most a customer may owe", "Promised dates and reminders", "Start from the old balance"]],
      ["Goods", ["Bring products from Excel", "Low stock notices", "Count and correct stock", "Return goods to a supplier", "Move goods between branches"]],
      ["Money", ["Cash book and end-of-day count", "Shop expenses", "What you owe suppliers", "Profit and loss by day and month"]],
      ["People", ["A login for each employee", "You decide who sees what", "Attendance, wages, advances", "Commission on sales"]],
      ["Papers", ["Download your own records", "Mushak 6.3, 6.7 and 6.2.1", "Quotations and challans", "Barcode labels"]],
    ],
  },
  promise: {
    title: "Four promises about your records",
    rows: [
      ["Nothing is erased.", "Cancelling a wrong sale writes a reversal, and the first entry stays."],
      ["Your khata is yours.", "No shop can see another's records. Download everything on any day you like."],
      ["Staff see only what you allow.", "A cashier sells without seeing your profit."],
      ["A plan that ends never closes your shop.", "Sales, the Baki khata and your records keep working."],
    ],
  },
  price: {
    title: "Price", lead: "A new shop gets a larger plan free for {days} days. After that, stay on Free or pick one.", month: "a month", free: "Free", products: "Products", staff: "People", branches: "Branches", sms: "SMS a month", questions: "AI questions", unlimited: "No limit",
    reminders: "Automatic SMS on the promised day", every: "Selling, the Baki khata, stock, profit and loss and offline sales are in every plan.", failed: "The prices could not be loaded just now.", retry: "Try again", loading: "Loading prices",
  },
  faq: {
    title: "What people ask",
    items: [
      ["What if there is no internet?", "On a phone where you have logged in and opened the shop once, you can sell without internet. The sales enter the khata by themselves when it returns. If stock does not agree, no sale is lost and you are shown what to check."],
      ["Do I have to buy a machine?", "No. An Android phone is enough, and its camera reads barcodes. A computer, a scanner or a receipt printer works too if you have one."],
      ["How do I bring in old Baki?", "Write the customer's name and what they owe now. If the list is in Excel, paste it in one go."],
      ["Can staff see my profit?", "A cashier cannot. You decide for each person who sells, who changes prices and who reads reports."],
      ["Will my records be locked if I stop paying?", "No. You just cannot add products or staff beyond the free limits. Everything you had keeps working."],
      ["Can I take my records away?", "Any day. Products, customers, sales and expenses download as files that open in Excel."],
    ],
  },
  end: { title: "Raise the shutter tomorrow with a new khata.", body: "Write a product and its price, and you can make your first sale.", phone: "To talk to us", privacy: "Privacy policy", made: "Made for the shops of Bangladesh" },
  other: "বাংলা", otherShort: "বাং",
};

export type Copy = typeof bn;
export const copy: Record<Language, Copy> = { bn, en };
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
